package com.f7developer.bastioncore;

import android.app.Activity;
import androidx.annotation.NonNull;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Collections;
import java.util.List;

@CapacitorPlugin(name = "BastionBilling")
public class BastionBillingPlugin extends Plugin implements PurchasesUpdatedListener {

    private static final String REMOVE_ADS_PRODUCT_ID = "remove_ads_499";
    private BillingClient billingClient;
    private PluginCall pendingPurchaseCall;

    @Override
    public void load() {
        billingClient = BillingClient.newBuilder(getContext())
            .setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .build();
    }

    private void ensureConnected(Runnable onReady, PluginCall failCall) {
        if (billingClient != null && billingClient.isReady()) {
            onReady.run();
            return;
        }
        billingClient.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(@NonNull BillingResult result) {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    onReady.run();
                } else if (failCall != null) {
                    JSObject ret = new JSObject();
                    ret.put("owned", false);
                    ret.put("message", "Google Play Billing unavailable (" + result.getResponseCode() + ").");
                    failCall.resolve(ret);
                }
            }

            @Override
            public void onBillingServiceDisconnected() {
                // Reconnects automatically on next call
            }
        });
    }

    @PluginMethod
    public void queryRemoveAdsOwned(PluginCall call) {
        ensureConnected(() -> queryOwnedInternal(call, false), call);
    }

    @PluginMethod
    public void restorePurchases(PluginCall call) {
        ensureConnected(() -> queryOwnedInternal(call, true), call);
    }

    private void queryOwnedInternal(PluginCall call, boolean isRestore) {
        QueryPurchasesParams params = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.INAPP)
            .build();

        billingClient.queryPurchasesAsync(params, (billingResult, purchases) -> {
            boolean owned = false;
            if (billingResult.getResponseCode() == BillingClient.BillingResponseCode.OK && purchases != null) {
                for (Purchase p : purchases) {
                    if (p.getProducts().contains(REMOVE_ADS_PRODUCT_ID)
                        && p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                        owned = true;
                        acknowledgeIfNeeded(p);
                    }
                }
            }
            JSObject ret = new JSObject();
            ret.put("owned", owned);
            if (isRestore) {
                ret.put("message", owned
                    ? "Remove Ads purchase restored successfully!"
                    : "No previous Remove Ads purchase found on this Google account.");
            }
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void purchaseRemoveAds(PluginCall call) {
        ensureConnected(() -> {
            QueryProductDetailsParams.Product product = QueryProductDetailsParams.Product.newBuilder()
                .setProductId(REMOVE_ADS_PRODUCT_ID)
                .setProductType(BillingClient.ProductType.INAPP)
                .build();

            QueryProductDetailsParams queryParams = QueryProductDetailsParams.newBuilder()
                .setProductList(Collections.singletonList(product))
                .build();

            billingClient.queryProductDetailsAsync(queryParams, (result, productDetailsList) -> {
                if (result.getResponseCode() != BillingClient.BillingResponseCode.OK
                    || productDetailsList == null
                    || productDetailsList.isEmpty()) {
                    JSObject ret = new JSObject();
                    ret.put("owned", false);
                    ret.put("message", "Product remove_ads_499 ($4.99) is not yet published in Play Console.");
                    call.resolve(ret);
                    return;
                }

                Activity activity = getActivity();
                if (activity == null) {
                    JSObject ret = new JSObject();
                    ret.put("owned", false);
                    ret.put("message", "Activity unavailable.");
                    call.resolve(ret);
                    return;
                }

                ProductDetails details = productDetailsList.get(0);
                BillingFlowParams.ProductDetailsParams pdParams = BillingFlowParams.ProductDetailsParams.newBuilder()
                    .setProductDetails(details)
                    .build();

                BillingFlowParams flowParams = BillingFlowParams.newBuilder()
                    .setProductDetailsParamsList(Collections.singletonList(pdParams))
                    .build();

                pendingPurchaseCall = call;
                BillingResult launchResult = billingClient.launchBillingFlow(activity, flowParams);
                if (launchResult.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                    pendingPurchaseCall = null;
                    JSObject ret = new JSObject();
                    ret.put("owned", false);
                    ret.put("message", "Could not start Google Play checkout.");
                    call.resolve(ret);
                }
            });
        }, call);
    }

    @Override
    public void onPurchasesUpdated(@NonNull BillingResult result, List<Purchase> purchases) {
        PluginCall call = pendingPurchaseCall;
        pendingPurchaseCall = null;

        boolean owned = false;
        if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && purchases != null) {
            for (Purchase p : purchases) {
                if (p.getProducts().contains(REMOVE_ADS_PRODUCT_ID)
                    && p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                    owned = true;
                    acknowledgeIfNeeded(p);
                }
            }
        } else if (result.getResponseCode() == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
            owned = true;
        }

        if (call != null) {
            JSObject ret = new JSObject();
            ret.put("owned", owned);
            ret.put("message", owned
                ? "Thank you! Ads have been permanently removed."
                : "Purchase was cancelled.");
            call.resolve(ret);
        }
    }

    private void acknowledgeIfNeeded(Purchase purchase) {
        if (!purchase.isAcknowledged()) {
            AcknowledgePurchaseParams params = AcknowledgePurchaseParams.newBuilder()
                .setPurchaseToken(purchase.getPurchaseToken())
                .build();
            billingClient.acknowledgePurchase(params, r -> {});
        }
    }
}
