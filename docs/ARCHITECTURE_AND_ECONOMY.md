# Bastion Core: Idle Defense — Architecture, Economy & Wave Math Specification

## 1. Executive Architecture

- **Engine & Runtime:** TypeScript + HTML5 2D Canvas (locked 60 FPS fixed-timestep accumulator `dt <= 0.05s`, object pooling for projectiles, particles, floating damage numbers, arcing pickups, and enemies).
- **UI Layer:** Custom Blender-baked 9-slice metallic/tactical GUI frames, beveled buttons (normal / pressed / disabled), glowing segmented meters, and Nano Banana cel-shaded stat icons rendered with crisp CSS (`border-image-slice`, zero default flat boxes).
- **Mobile Wrapper:** Capacitor 7 Android (`com.f7developer.bastioncore`) targeting Android SDK 35 (minSdk 24), portrait-locked (`screenOrientation="portrait"`), edge-to-edge SafeArea insets, `@capacitor-community/admob` (Banner, Interstitial, Rewarded), and native Google Play Billing v7 plugin (`BastionBillingPlugin.java`) for `remove_ads_499` (USD 4.99) + Restore Purchase.
- **Audio Engine:** Pure Web Audio API procedural mechanical/sci-fi SFX & subtle outpost wind/reactor ambience — **zero musical instruments / no instrumental BGM**, respecting Manhaj Salaf audio preferences, with independent Ambience & SFX sliders + Mute toggle in Settings.
- **Save Reliability:** Dual-key localStorage + IndexedDB backup (`bastion_save_v1` & `bastion_save_v1_bak`) with schema version, checksum validation, atomic swap, auto-save on every wave clear, upgrade purchase, tab switch, visibilitychange/pause, and app backgrounding.

## 2. Screen Layout (Portrait 9:16, Minimal Scrolling)

- **Safe Top Header (inside arena top overlay):**
  - Left: Tier badge (`T1 OUTPOST`) + Wave progress bar (`WAVE 12 / BOSS IN 8`) + Difficulty/Biome indicator.
  - Center: Compact live Cash (`$`) & Permanent Coins (`⚙`) counters (target for arcing coin pickups).
  - Right: Game Speed toggle (`1x / 2x / 3x`), Settings gear, and quick HUD icons (Achievements, Daily Rewards, Stats/Menu).
- **Top 60% — Live Full-Animation 2D Tactical Defense Arena:**
  - Center-anchored **Bastion Core Fortress** (`cx = 50%`, `cy = 53%` of canvas) surrounded by subtle dashed tactical range ring, layered daylight outpost plateau terrain, parallax clouds/dust, and modular visibly-evolving attachments:
    1. Core Chassis (Tiers 1–3 visual upgrade by Workshop Core Level)
    2. Rotating Twin Autocannon (primary rapid-fire)
    3. Railgun Laser Turret (unlockable / super weapon & beam evolution)
    4. Homing Missile Pod (salvo missiles with smoke trails)
    5. Energy Shield Dome (hexagonal pulse shield around core)
    6. Shockwave Ring Emitter (expanding radial knockback wave)
    7. Orbiting Defense Drones (1–3 physical drones circling fortress, firing micro-bolts)
  - Active Play Elements in Arena:
    - Floating **Supply Air-Drop Pods** drifting across top/sides — tap for instant Cash burst or 30s *Overdrive Frenzy* (2x Fire Rate + 1.5x Cash).
    - Bottom-right arena floating **Super Weapon Overdrive** trigger buttons (Orbital Laser, Missile Barrage, EMP Shockwave) with cooldown arcs.
    - Boss Warning red strobe banner + mechanical siren SFX on waves 10, 20, 30...
- **Bottom 40% — Custom Blender-Baked Tactical Console:**
  - Top strip of console: Compact Fortress Status strip (HP segmented bar, Shield segmented bar, DPS & Wave Cash/min readout) + 4 custom-baked Tabs:
    1. **OFFENSE** (In-Run Cash upgrades — 2x4 compact grid, zero scroll needed on standard phones!)
    2. **DEFENSE** (In-Run Cash upgrades — 2x3 compact grid)
    3. **UTILITY** (In-Run Cash upgrades — 2x3 compact grid + Buy Multiplier `1x / 5x / 10x / MAX`)
    4. **META / LAB** (Sub-tabs: *Workshop* permanent Coins, *Offline Lab* 2–3 concurrent research slots, *Super Weapons & Modules* unlock/upgrade via wave milestones + blueprints, *Tiers & Biomes* selector)
- **Safe Bottom AdMob Banner Reserve:**
  - Dedicated `54px + env(safe-area-inset-bottom)` safe margin strip below console when ads are enabled (collapses cleanly when `Remove Ads` USD 4.99 is owned), guaranteeing AdMob Banner NEVER touches console buttons or Android system navigation bar.

## 3. Economy, Wave Scaling & Months-Long Progression Math

### 3.1 Enemy Wave Scaling
Let `w` = wave number (`1..∞`), `T` = Difficulty Tier (`1..5`), `tierScale = 3.2^(T - 1)`.
- **Enemy Base HP:**
  `HP(w, T) = 18 * tierScale * (1 + 0.19 * (w - 1)) * 1.072^(w - 1)`
- **Enemy Base Damage (per collision / siege shot):**
  `ATK(w, T) = 4 * 2.1^(T - 1) * (1 + 0.14 * (w - 1)) * 1.045^(w - 1)`
- **Enemy Count per Wave:**
  `Count(w) = floor(7 + 1.45 * w + 0.015 * w^2)` capped at `75` active budget (with spawn pacing tuned so waves last `18–26s` at `1x` speed).
- **Enemy Archetypes & Multipliers:**
  1. `scout_drone` (Wave 1+): HP `0.85x`, Speed `1.15x`, Cash `1.0x` — nimble flyer.
  2. `armored_crawler` (Wave 2+): HP `1.85x`, Speed `0.72x`, Cash `1.45x` — heavy walker.
  3. `fast_striker` (Wave 4+): HP `0.65x`, Speed `1.65x`, Cash `1.25x` — agile interceptor.
  4. `shielded_tank` (Wave 7+): HP `2.4x` (+ 40% front energy shield), Speed `0.62x`, Cash `2.1x` — armored hover-tank.
  5. `siege_artillery` (Wave 12+): HP `1.7x`, Speed `0.55x`, stops at `72%` fortress range and fires mortar shells — Cash `2.4x`.
  6. **Mega Bosses (Every 10 Waves: W10, W20, W30...):**
     - Wave 10, 40, 70...: **Goliath Dreadnought** (HP `14x`, Armor plating, missile volley)
     - Wave 20, 50, 80...: **Valkyrie Carrier** (HP `17x`, spawns mini-drones periodically)
     - Wave 30, 60, 90...: **Aegis Behemoth** (HP `21x`, regenerating shield phase + heavy ram)
     - Boss Cash Reward: `12x` normal enemy; Boss Coin Reward: `8 * T * (1 + 0.35 * floor(w / 10))` + Blueprint Drop on milestone clears!

### 3.2 In-Run Cash & Permanent Coin Economy
- **Cash per Kill:**
  `CashKill(w) = (4 + 0.85 * w) * cashKillMult * (overdrive ? 1.5 : 1)`
- **Wave Clear Bonus:**
  `WaveBonus(w) = (18 + 6.5 * w) * waveBonusMult`
- **Permanent Coins per Kill / Wave:**
  - Regular enemy: `10%` chance (guaranteed on Bosses & elites) to drop `ceil((1 + 0.14 * w) * tierCoinMult * coinMult)` Coins.
  - Wave Clear Coins: `ceil((3 + 0.75 * w) * tierCoinMult * coinMult)`.
  - Tier Coin Multipliers: `T1 = 1.0x`, `T2 = 2.2x` (unlock W15), `T3 = 4.8x` (unlock W30), `T4 = 10.5x` (unlock W50), `T5 = 24.0x` (unlock W80).
- **Offline Progression (Capped at 8h base, expandable to 12h via Lab):**
  - Passive Coins/hr = `max(24, bestCoinsPerHour * 0.45) * (1 + 0.15 * offlineLabLevel)`
  - Lab Research timers advance in real wall-clock seconds (`Date.now()`) while offline!
  - Returning after `>= 5 minutes` opens the **Offline Report Modal** with Claim and optional **2x Rewarded Ad**.

### 3.3 Upgrade Curves & Explosive Milestone Spikes
- **In-Run Upgrades (Cash):**
  - Cost formula: `floor(baseCost * growth^level)` with soft-cap ceilings so early 30-second loop grants 3–5 upgrades in Wave 1–2!
  - **Offense (7):** Damage (`base 8, g=1.18`), Fire Rate (`base 10, g=1.22`), Crit Chance (`base 15, g=1.25`), Crit Mult (`base 18, g=1.24`), Multi-Shot (`base 45, g=1.55`), Bounce Shot (`base 55, g=1.60`), Range (`base 12, g=1.26`).
  - **Defense (6):** Max HP (`base 8, g=1.18`), Armor/Absorb (`base 14, g=1.22`), Shield Regen (`base 12, g=1.21`), Knockback Force (`base 16, g=1.24`), Shockwave Pulse (`base 35, g=1.32`), Thorns (`base 15, g=1.23`).
  - **Utility (4):** Cash/Kill (`base 10, g=1.22`), Wave Bonus (`base 14, g=1.24`), Free Upgrade % (`base 28, g=1.30`), Coin Multiplier (`base 32, g=1.34`).
- **Permanent Workshop Upgrades (Coins):**
  - Permanently increase base starting levels/multipliers across ALL runs.
  - **Milestone Spikes:** Every **Lv 10, 25, 50, 100**, that Workshop stat receives a permanent **2x explosive multiplier badge**!
- **Offline Lab Research (Real-Time Queue, 2 slots -> 3rd via W25 milestone):**
  1. `game_speed`: Unlocks 1.5x (Lv1: 4m), 2.0x (Lv2: 20m), 2.5x (Lv3: 1h), 3.0x (Lv4: 3h)
  2. `auto_upgrade`: Auto-buys cheapest Offense/Defense/Utility every 12s -> 4s
  3. `crit_mastery`: +15% global Crit Damage per level
  4. `drone_bay`: Unlocks Orbiting Defense Drone #1 (Lv1), #2 (Lv2), #3 (Lv3)
  5. `coin_foundry`: +12% Permanent Coin Gain per level
  6. `offline_capacitor`: +1h Offline Cap & +15% Offline Yield per level
  7. `fortress_plating`: +18% Base HP & Shield capacity per level
  8. `boss_hunter`: +20% Damage to Mega Bosses & +1 Blueprint chance
- **Super Weapons & Modules (Zero Gacha — Earned strictly via Wave Milestones + Blueprints):**
  1. **Orbital Railgun Laser** (Unlocks Wave 10 clear or 3 Blueprints): Sweeping piercing thermal beam dealing `800%` DPS.
  2. **Homing Missile Barrage** (Unlocks Wave 20 clear or 6 Blueprints): Launches 6–14 heat-seeking missiles with splash blast.
  3. **EMP Shockwave Dome** (Unlocks Wave 30 clear or 10 Blueprints): Full-arena EMP ring stunning enemies 2.5s + heavy knockback + damage.
  4. **Defense Drone Squadron** (Unlocks via Lab or Wave 15 clear): Autonomous orbiting mechanical drones.
- **Difficulty Tiers & Biomes:**
  1. Tier 1: **Sunlit Ridge Outpost** (Daylight desert/limestone plateau) — 1.0x Coins
  2. Tier 2: **Highland Bastion** (Crisp alpine industrial plateau) — 2.2x Coins (Unlock: W15)
  3. Tier 3: **Canyon Foundry** (Amber sandstone dusk outpost) — 4.8x Coins (Unlock: W30)
  4. Tier 4: **Glacier Relay** (High-altitude arctic steel outpost) — 10.5x Coins (Unlock: W50)
  5. Tier 5: **Solar Citadel** (Golden-hour orbital defense deck) — 24.0x Coins (Unlock: W80)

### 3.4 Target Pacing Benchmarks (Verified by Automated Sim)
- **0:00–0:30 (Wave 1–2):** Immediate shooting, knockback, coins arcing to HUD, 3–5 rapid Cash upgrades bought.
- **Run 1 (Fresh Save):** Reaches Wave 6–9 naturally, earns ~70–130 Coins, upgrades Workshop Damage/HP/Cash -> unlocks clear sense of power surge.
- **Run 2–3:** Defeats first Mega Boss (Goliath Dreadnought) at Wave 10, earns first Blueprint + Orbital Laser unlock, starts first Lab research (`Game Speed` / `Drone Bay`).
- **Mid-to-Long Term (Weeks/Months):** Climbing Tiers 1→5, hitting Workshop Lv 10/25/50/100 2x milestones, maxing Lab queue, upgrading all 4 Super Weapons & 3 Drones, unlocking all 16 Achievements & Relics.
