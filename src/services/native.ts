import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Share } from '@capacitor/share';
import { Browser } from '@capacitor/browser';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  AdMob,
  BannerAdPosition,
  BannerAdSize,
  BannerAdPluginEvents,
  RewardAdPluginEvents,
} from '@capacitor-community/admob';

/**
 * Production AdMob IDs configuration.
 * Currently uses official Google AdMob Test Unit IDs so builds are 100% policy-safe
 * during QA & review. Replace with live F7 Developer AdMob Unit IDs before Play Store release.
 */
export const ADMOB_CONFIG = {
  isTesting: true,
  bannerId: 'ca-app-pub-3940256099942544/6300978111',
  interstitialId: 'ca-app-pub-3940256099942544/1033173712',
  rewardedId: 'ca-app-pub-3940256099942544/5224354917',
};

export const IAP_REMOVE_ADS_SKU = 'remove_ads_499';
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.f7developer.bastioncore';

interface BastionBillingPlugin {
  purchaseRemoveAds(): Promise<{ owned: boolean; message?: string }>;
  restorePurchases(): Promise<{ owned: boolean; message?: string }>;
  queryRemoveAdsOwned(): Promise<{ owned: boolean }>;
}

const BastionBilling = registerPlugin<BastionBillingPlugin>('BastionBilling');

class NativeService {
  public readonly isNative = Capacitor.isNativePlatform();
  private admobInitialized = false;
  private bannerVisible = false;
  private lastInterstitialAt = 0;
  private bannerHeightCallback: ((px: number) => void) | null = null;

  public async init(options: {
    removeAdsOwned: boolean;
    isDark: boolean;
    onPause: () => void;
    onBannerHeightChange: (px: number) => void;
  }): Promise<void> {
    this.bannerHeightCallback = options.onBannerHeightChange;

    if (!this.isNative) {
      // Web preview: reserve clean preview banner space only if ads enabled
      options.onBannerHeightChange(options.removeAdsOwned ? 0 : 0);
      return;
    }

    try {
      await StatusBar.setStyle({ style: options.isDark ? Style.Dark : Style.Light });
    } catch {
      // Ignore on unsupported webviews
    }

    App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) options.onPause();
    });

    try {
      await AdMob.initialize({
        initializeForTesting: ADMOB_CONFIG.isTesting,
      });
      this.admobInitialized = true;

      AdMob.addListener(BannerAdPluginEvents.SizeChanged, (info) => {
        if (this.bannerHeightCallback) {
          this.bannerHeightCallback(info.height || 54);
        }
      });

      if (!options.removeAdsOwned) {
        await this.showBanner();
        await this.prepareInterstitial();
        await this.prepareRewarded();
      }
    } catch {
      // Fail gracefully if offline or AdMob unavailable
    }
  }

  public async setStatusBarTheme(isDark: boolean): Promise<void> {
    if (!this.isNative) return;
    try {
      await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    } catch {
      // ignore
    }
  }

  public async showBanner(): Promise<void> {
    if (!this.isNative || !this.admobInitialized || this.bannerVisible) return;
    try {
      await AdMob.showBanner({
        adId: ADMOB_CONFIG.bannerId,
        adSize: BannerAdSize.ADAPTIVE_BANNER,
        position: BannerAdPosition.BOTTOM_CENTER,
        margin: 0,
        isTesting: ADMOB_CONFIG.isTesting,
      });
      this.bannerVisible = true;
      this.bannerHeightCallback?.(56);
    } catch {
      this.bannerHeightCallback?.(0);
    }
  }

  public async hideBanner(): Promise<void> {
    this.bannerHeightCallback?.(0);
    if (!this.isNative || !this.bannerVisible) return;
    try {
      await AdMob.removeBanner();
      this.bannerVisible = false;
    } catch {
      // ignore
    }
  }

  private async prepareInterstitial(): Promise<void> {
    if (!this.isNative || !this.admobInitialized) return;
    try {
      await AdMob.prepareInterstitial({
        adId: ADMOB_CONFIG.interstitialId,
        isTesting: ADMOB_CONFIG.isTesting,
      });
    } catch {
      // ignore
    }
  }

  private async prepareRewarded(): Promise<void> {
    if (!this.isNative || !this.admobInitialized) return;
    try {
      await AdMob.prepareRewardVideoAd({
        adId: ADMOB_CONFIG.rewardedId,
        isTesting: ADMOB_CONFIG.isTesting,
      });
    } catch {
      // ignore
    }
  }

  /**
   * Policy-compliant Interstitial: ONLY called at natural breaks (e.g., Run Summary exit)
   * with minimum 90s cooldown and NEVER mid-combat.
   */
  public async showInterstitialAtBreak(removeAdsOwned: boolean): Promise<void> {
    if (removeAdsOwned || !this.isNative || !this.admobInitialized) return;
    const now = Date.now();
    if (now - this.lastInterstitialAt < 90_000) return;
    this.lastInterstitialAt = now;
    try {
      await AdMob.showInterstitial();
    } catch {
      // ignore
    } finally {
      this.prepareInterstitial();
    }
  }

  /**
   * Rewarded Ad flow with clean fallback for browser/test mode or ad-free owners.
   * Owners of Remove Ads receive rewarded perks instantly without watching ads!
   */
  public async showRewardedAd(removeAdsOwned: boolean): Promise<boolean> {
    if (removeAdsOwned) return true;

    if (!this.isNative || !this.admobInitialized) {
      // Web / HTML5 preview fallback: simulate quick 1.2s ad check cleanly
      await new Promise((r) => setTimeout(r, 900));
      return true;
    }

    return new Promise<boolean>(async (resolve) => {
      let rewarded = false;
      const rewardHandle = await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => {
        rewarded = true;
      });
      const dismissHandle = await AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
        rewardHandle.remove();
        dismissHandle.remove();
        failHandle.remove();
        this.prepareRewarded();
        resolve(rewarded);
      });
      const failHandle = await AdMob.addListener(RewardAdPluginEvents.FailedToShow, () => {
        rewardHandle.remove();
        dismissHandle.remove();
        failHandle.remove();
        this.prepareRewarded();
        resolve(false);
      });

      try {
        await AdMob.prepareRewardVideoAd({
          adId: ADMOB_CONFIG.rewardedId,
          isTesting: ADMOB_CONFIG.isTesting,
        });
        await AdMob.showRewardVideoAd();
      } catch {
        rewardHandle.remove();
        dismissHandle.remove();
        failHandle.remove();
        resolve(false);
      }
    });
  }

  public async purchaseRemoveAds(): Promise<{ owned: boolean; message: string }> {
    if (!this.isNative) {
      return {
        owned: true,
        message: 'Remove Ads (USD 4.99) unlocked in Web Preview mode.',
      };
    }
    try {
      const res = await BastionBilling.purchaseRemoveAds();
      if (res.owned) await this.hideBanner();
      return {
        owned: Boolean(res.owned),
        message: res.message || (res.owned ? 'Thank you! Ads removed permanently.' : 'Purchase cancelled.'),
      };
    } catch (e) {
      return {
        owned: false,
        message: `Google Play Billing unavailable: ${e instanceof Error ? e.message : 'Try again later.'}`,
      };
    }
  }

  public async restorePurchases(): Promise<{ owned: boolean; message: string }> {
    if (!this.isNative) {
      return {
        owned: false,
        message: 'No previous Google Play purchases found in Web mode.',
      };
    }
    try {
      const res = await BastionBilling.restorePurchases();
      if (res.owned) await this.hideBanner();
      return {
        owned: Boolean(res.owned),
        message: res.message || (res.owned ? 'Remove Ads restored!' : 'No prior Remove Ads purchase found.'),
      };
    } catch {
      return { owned: false, message: 'Could not reach Google Play Billing.' };
    }
  }

  public async syncOwnedPurchases(): Promise<boolean> {
    if (!this.isNative) return false;
    try {
      const res = await BastionBilling.queryRemoveAdsOwned();
      return Boolean(res.owned);
    } catch {
      return false;
    }
  }

  public haptic(light = true, enabled = true): void {
    if (!enabled || !this.isNative) return;
    Haptics.impact({ style: light ? ImpactStyle.Light : ImpactStyle.Medium }).catch(() => {});
  }

  public async shareGame(bestWave: number): Promise<void> {
    const text = `I reached Wave ${bestWave} in Bastion Core: Idle Defense by F7 Developer! Can you hold the line?`;
    if (this.isNative) {
      try {
        await Share.share({
          title: 'Bastion Core: Idle Defense',
          text,
          url: PLAY_STORE_URL,
          dialogTitle: 'Share Bastion Core',
        });
        return;
      } catch {
        // fallback below
      }
    }
    if (navigator.share) {
      navigator.share({ title: 'Bastion Core: Idle Defense', text, url: PLAY_STORE_URL }).catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(`${text} ${PLAY_STORE_URL}`).catch(() => {});
    }
  }

  public async openRatePage(): Promise<void> {
    if (this.isNative) {
      try {
        await Browser.open({ url: PLAY_STORE_URL });
        return;
      } catch {
        // fallback
      }
    }
    window.open(PLAY_STORE_URL, '_blank', 'noopener');
  }
}

export const nativeService = new NativeService();
