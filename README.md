# Bastion Core: Idle Defense

**Bastion Core: Idle Defense** is a high-craft, full-animation 2D portrait idle fortress defense game for Android (Google Play APK & AAB) and Web/HTML5, crafted to **F7 Developer Standards**.

## Highlights

- **Full-Animation 2D Tactical Defense Arena (Top 60%):**
  - Evolving 3-tier mechanical **Bastion Core Fortress** with rotating **Twin Autocannon**, **Railgun Laser Turret**, **Homing Missile Pod**, **EMP Shockwave Emitter**, **Energy Shield Dome**, and **1–3 Orbiting Defense Drones**.
  - 5 distinct animated enemy archetypes (*Scout Drone*, *Armored Crawler*, *Fast Striker*, *Shielded Tank*, *Siege Artillery*) + 3 colossal **Mega Bosses** (*Goliath Dreadnought*, *Valkyrie Carrier*, *Aegis Behemoth*) arriving every 10 waves.
  - Rich combat juice: muzzle flashes, projectile tracers, knockback physics, hit-flash, floating crit/damage numbers, 4-frame explosions, arcing Coins & Blueprints to HUD, Boss warning strobe & camera shake, and tappable airborne **Supply Pods**.
- **Custom Art & Blender-Baked 9-Slice GUI Pipeline:**
  - All 16 tactical GUI frames, chamfered upgrade cards, beveled buttons (normal/pressed/disabled), segmented HP/Shield/Wave bars, and hex badges procedurally modeled and orthographic PBR-baked in **Blender 5.3** (`scripts/blender_bake_gui.py`).
  - High-craft cel-shaded battlefield sprites, arenas, VFX, and stat icons generated via **Nano Banana** and aligned with zero jitter via **Python Pillow** (`scripts/process_assets.py`).
- **Months-Long Progression Loop (Zero Paid Gacha / Gambling):**
  - **In-Run Upgrades (Cash):** 17 upgrades across *Offense*, *Defense*, and *Utility* (`1x / 5x / 10x / MAX`).
  - **Permanent Workshop (Coins):** Persistent stat scaling with **2x milestone spikes** at levels 10, 25, 50, and 100.
  - **Offline Lab Research Queue:** Real-time background research (*Chrono Speed up to 3x*, *Auto-Upgrade Bots*, *Orbital Drone Bay*, *Crit Mastery*, *Offline Capacitor*, etc.) that advances 24/7 while offline.
  - **Super Weapons & 5 Tiered Biomes:** Earned strictly through wave milestones and Blueprint drops.
  - **Offline Progression:** 8–12 hour passive Coin vault + Lab timer resolution on return.
- **Clean Audio:** Procedural Web Audio API mechanical/sci-fi SFX and subtle outpost wind ambience — zero instrumental music, with full volume and mute controls.
- **F7 Developer Standards:**
  - Sequential Dual Splash Screen (1. *Bastion Core: Idle Defense* -> 2. Official *F7 Developer* brand splash).
  - Default Light Mode + Dark Mode switcher, 3-step interactive onboarding, Achievements, 7-Day Daily Rewards, Settings, About, Rate, Share.
  - Policy-compliant AdMob (Banner with SafeArea margin, Interstitial on natural run breaks only, Rewarded Ads) + Native Google Play Billing v7 (`remove_ads_499` at USD 4.99 + Restore Purchase).

## Build & Development

```bash
# Install dependencies
npm install

# Run live web dev server
npm run dev

# Run automated economy & wave-pacing balance simulation
npm run sim:balance

# Build production web bundle & sync Capacitor Android
npm run build
npx cap sync android
```

### Android APK & AAB Release Build
1. Replace the Google Test AdMob IDs in `android/app/src/main/AndroidManifest.xml` and `src/services/native.ts` with your live F7 Developer AdMob Unit IDs before uploading to Google Play Console.
2. Create an in-app product `remove_ads_499` (USD 4.99) in Google Play Console.
3. Build signed APK & AAB:
```bash
cd android
./gradlew assembleRelease bundleRelease
```

---
© F7 Developer
