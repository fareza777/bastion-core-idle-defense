import {
  ACHIEVEMENTS,
  BIOMES,
  DAILY_REWARDS,
  IN_RUN_UPGRADES,
  LAB_RESEARCHES,
  MILESTONE_LEVELS,
  SUPER_WEAPONS,
  WORKSHOP_UPGRADES,
  createBountyForIndex,
  formatDuration,
  formatNumber,
  getBulkUpgradeCost,
  getLabCost,
  getLabDuration,
  getMaxLabSlots,
  getMaxUnlockedSpeed,
  getMilestoneMultiplier,
  getNextMilestone,
  getWorkshopCost,
  getWorkshopMultiplier,
} from '../config/economy';
import { loadSpriteAtlas, SpriteAtlas } from '../engine/assets';
import { BattleEngine, BattleSnapshot } from '../engine/battle';
import { audioEngine } from '../services/audio';
import { nativeService } from '../services/native';
import {
  calculateOfflineProgression,
  createDefaultSave,
  getTodayDateString,
  loadSave,
  persistSave,
  processLabTimers,
} from '../services/save';
import {
  BountyState,
  BuyMultiplier,
  ConsoleTab,
  MetaSubTab,
  OfflineReportData,
  RunSummaryData,
  SaveData,
  SuperWeaponId,
  TacticalPerkDef,
} from '../types/game';
import { playCinematicIntro } from './cinematicIntro';

export class BastionApp {
  private root: HTMLElement;
  private save: SaveData;
  private engine!: BattleEngine;
  private atlas!: SpriteAtlas;

  private activeTab: ConsoleTab = 'offense';
  private metaSubTab: MetaSubTab = 'workshop';
  private buyMult: BuyMultiplier = 1;
  private lastSnap: BattleSnapshot | null = null;
  private lastConsoleRenderAt = 0;

  // DOM refs
  private elCash!: HTMLElement;
  private elCoins!: HTMLElement;
  private elBp!: HTMLElement;
  private elTierHex!: HTMLElement;
  private elWaveFill!: HTMLElement;
  private elWaveLabel!: HTMLElement;
  private elBossWrap!: HTMLElement;
  private elBossName!: HTMLElement;
  private elBossPct!: HTMLElement;
  private elBossFill!: HTMLElement;
  private elHpFill!: HTMLElement;
  private elHpLabel!: HTMLElement;
  private elShFill!: HTMLElement;
  private elShLabel!: HTMLElement;
  private elDps!: HTMLElement;
  private elSpeedBtn!: HTMLButtonElement;
  private elOverdrive!: HTMLElement;
  private elStreak!: HTMLElement;
  private elTargetBtn!: HTMLButtonElement;
  private elBountyStrip!: HTMLElement;
  private elBountyProg!: HTMLElement;
  private elBountyLabel!: HTMLElement;
  private elBountyBtn!: HTMLButtonElement;
  private elSwBar!: HTMLElement;
  private elConsoleBody!: HTMLElement;
  private elToasts!: HTMLElement;
  private elModalBackdrop!: HTMLElement;
  private elModalBox!: HTMLElement;
  private elDailyDot!: HTMLElement;
  private elAchDot!: HTMLElement;

  constructor(root: HTMLElement) {
    this.root = root;
    this.save = loadSave();
    this.applyTheme(this.save.settings.theme);
    audioEngine.applySettings(this.save.settings);
    this.mountShell();
    this.boot();
  }

  private async boot(): Promise<void> {
    const isDemo = new URLSearchParams(window.location.search).get('demo') === '1';
    const atlasPromise = loadSpriteAtlas();
    const nativePromise = nativeService.init({
      removeAdsOwned: this.save.removeAdsOwned,
      isDark: this.save.settings.theme === 'dark',
      onPause: () => persistSave(this.save),
      onBannerHeightChange: (px) => {
        document.documentElement.style.setProperty('--ad-banner-height', `${px}px`);
        if (this.engine) this.engine.handleResize();
      },
    });

    nativeService.syncOwnedPurchases().then((owned) => {
      if (owned && !this.save.removeAdsOwned) {
        this.save.removeAdsOwned = true;
        nativeService.hideBanner();
        persistSave(this.save);
      }
    });

    if (!isDemo) {
      await this.playDualSplash();
    }

    this.atlas = await atlasPromise;
    await nativePromise;

    if (!isDemo && !this.save.introSeen) {
      await playCinematicIntro(this.atlas, this.save.settings.muted, this.save.settings.sfxVolume);
      this.save.introSeen = true;
      persistSave(this.save);
    }

    const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
    this.engine = new BattleEngine(canvas, this.atlas, this.save, {
      onHudTick: (snap) => this.updateHud(snap),
      onPickupArrived: (kind) => this.popHudPill(kind),
      onBountyEvent: (kind, amount) => this.handleBountyEvent(kind, amount),
      onOfferTacticalPerks: (options, wave) => this.openTacticalPerkModal(options, wave),
      onWaveCleared: (wave, freeName) => {
        if (freeName) {
          this.showToast(`AUTO-FABRICATOR: Free +1 ${freeName}!`, 'gold');
        }
        this.checkAutoUnlocks(wave);
        this.updateDots();
      },
      onOfferSecondWind: () => this.openSecondWindModal(),
      onRunEnded: (summary) => this.openRunSummaryModal(summary),
      onToast: (msg, tone) => this.showToast(msg, tone),
      onSaveRequested: () => persistSave(this.save),
    });

    window.addEventListener('resize', () => this.engine.handleResize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) persistSave(this.save);
    });
    window.addEventListener('beforeunload', () => persistSave(this.save));

    // Check Offline Progression & Lab Timers
    const offlineReport = calculateOfflineProgression(this.save);
    if (offlineReport) {
      persistSave(this.save);
    }

    this.engine.start();
    this.renderConsoleBody(true);
    this.renderBountyStrip();
    this.updateDots();

    // Live Lab countdown ticker (1 Hz)
    window.setInterval(() => {
      const done = processLabTimers(this.save);
      if (done.length > 0) {
        for (const item of done) {
          this.showToast(`LAB COMPLETE: ${item.name} Lv ${item.level}!`, 'gold');
        }
        persistSave(this.save);
        this.engine.recalcFortressVitals(false);
        this.renderConsoleBody(true);
        this.updateDots();
      } else if (this.activeTab === 'meta' && this.metaSubTab === 'lab') {
        this.renderConsoleBody(true);
      }
    }, 1000);

    // Show Onboarding (first run) or Offline Report (returning player)
    if (isDemo) {
      this.exposeDemoHook();
    } else if (!this.save.onboardingDone) {
      this.openOnboardingModal(0);
    } else if (offlineReport) {
      this.openOfflineModal(offlineReport);
    } else if (this.canClaimDaily()) {
      this.openDailyModal();
    }
  }

  private exposeDemoHook(): void {
    (window as unknown as Record<string, unknown>).__BASTION_DEMO__ = (preset: string) => {
      this.closeModal();
      this.save.coins = 14850;
      this.save.blueprints = 14;
      this.save.stats.highestWave = 54;
      this.save.highestTierUnlocked = 4;
      this.save.bestWavePerTier = { 1: 54, 2: 38, 3: 24, 4: 12 };
      this.save.workshopLevels = {
        ws_damage: 9,
        ws_fire_rate: 10,
        ws_crit: 10,
        ws_hp: 24,
        ws_shield: 12,
        ws_knockback: 9,
        ws_cash: 15,
        ws_coins: 10,
      };
      this.save.labLevels = {
        game_speed: 4,
        drone_bay: 3,
        forward_deploy: 3,
        auto_upgrade: 3,
        crit_mastery: 5,
        coin_foundry: 6,
      };
      this.save.selectedSpeed = 3;
      this.save.activeLabJobs = [
        { labId: 'crit_mastery', targetLevel: 6, startedAt: Date.now() - 420000, durationSec: 1800 },
        { labId: 'coin_foundry', targetLevel: 7, startedAt: Date.now() - 180000, durationSec: 2400 },
        { labId: 'boss_hunter', targetLevel: 2, startedAt: Date.now() - 90000, durationSec: 1200 },
      ];
      this.save.bounty = { ...this.save.bounty, progress: this.save.bounty.target };

      const setTab = (tab: ConsoleTab, msub?: MetaSubTab) => {
        this.activeTab = tab;
        if (msub) this.metaSubTab = msub;
        document.querySelectorAll('#console-tabs .baked-tab').forEach((b) =>
          b.classList.toggle('active', (b as HTMLElement).dataset.tab === tab)
        );
      };

      if (preset === 'dark_dusk') {
        this.save.settings.theme = 'dark';
        this.applyTheme('dark');
        setTab('offense');
        this.engine.stageDemoScene('dusk');
      } else if (preset === 'boss') {
        this.save.settings.theme = 'light';
        this.applyTheme('light');
        setTab('offense');
        this.engine.stageDemoScene('boss');
      } else if (preset === 'laser') {
        this.save.settings.theme = 'light';
        this.applyTheme('light');
        setTab('defense');
        this.engine.stageDemoScene('laser');
      } else if (preset === 'perks') {
        this.save.settings.theme = 'light';
        this.applyTheme('light');
        setTab('offense');
        this.engine.stageDemoScene('action');
        this.engine.paused = true;
        this.openTacticalPerkModal(
          [
            { id: 'perk_crit', name: 'Precision Optics', effect: '+40% Crit Damage', iconIndex: 2, stat: 'crit_dmg', bonus: 0.4 },
            { id: 'perk_kb', name: 'Kinetic Wall', effect: '+45% Knockback Force', iconIndex: 9, stat: 'knockback', bonus: 0.45 },
            { id: 'perk_boss', name: 'Titan Breaker', effect: '+45% Boss Damage', iconIndex: 3, stat: 'boss_dmg', bonus: 0.45 },
          ],
          15
        );
      } else if (preset === 'workshop') {
        this.save.settings.theme = 'light';
        this.applyTheme('light');
        setTab('meta', 'workshop');
        this.engine.stageDemoScene('action');
      } else if (preset === 'lab') {
        this.save.settings.theme = 'light';
        this.applyTheme('light');
        setTab('meta', 'lab');
        this.engine.stageDemoScene('laser');
      } else {
        this.save.settings.theme = 'light';
        this.applyTheme('light');
        setTab('offense');
        this.engine.stageDemoScene('action');
      }
      this.engine.paused = true;
      this.renderConsoleBody(true);
      this.renderBountyStrip();
      this.engine.emitHud();
    };
  }

  private async playDualSplash(): Promise<void> {
    // Splash 1: Game Logo ("Bastion Core: Idle Defense")
    await new Promise<void>((resolve) => {
      const el = document.createElement('div');
      el.className = 'splash-overlay splash-game';
      el.innerHTML = `
        <img src="./assets/brand/game_splash_logo.png" alt="Bastion Core: Idle Defense" />
        <div class="splash-skip-hint">Tap to Continue</div>
      `;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        audioEngine.unlock();
        el.classList.add('hidden');
        setTimeout(() => {
          el.remove();
          resolve();
        }, 320);
      };
      el.addEventListener('pointerdown', finish);
      document.body.appendChild(el);
      setTimeout(finish, 2100);
    });

    // Splash 2: Official F7 Developer Brand Splash Video (Silent MP4/WebM + PNG fallback on #07060C)
    await new Promise<void>((resolve) => {
      const el = document.createElement('div');
      el.className = 'splash-overlay splash-f7';
      el.innerHTML = `
        <video id="f7-splash-vid" playsinline muted autoplay preload="auto" poster="./assets/brand/f7_final_frame.png">
          <source src="./assets/brand/f7_splash_portrait.mp4" type="video/mp4" />
          <source src="./assets/brand/f7_splash_portrait.webm" type="video/webm" />
        </video>
        <div class="splash-skip-hint">F7 Developer • Tap to Skip</div>
      `;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        audioEngine.unlock();
        el.classList.add('hidden');
        setTimeout(() => {
          el.remove();
          resolve();
        }, 320);
      };
      el.addEventListener('pointerdown', finish);
      document.body.appendChild(el);

      const vid = el.querySelector('#f7-splash-vid') as HTMLVideoElement | null;
      if (vid) {
        vid.onended = finish;
        vid.onerror = finish;
        vid.play().catch(() => {
          setTimeout(finish, 1800);
        });
      }
      setTimeout(finish, 4600); // Safety timeout per F7 Brand README
    });
  }

  private mountShell(): void {
    this.root.innerHTML = `
      <div class="game-shell">
        <section class="arena-section">
          <canvas id="battle-canvas"></canvas>

          <div class="hud-top">
            <div class="hud-row">
              <div class="hud-currencies">
                <div class="hud-pill" title="In-Run Tactical Cash">
                  <img src="./assets/icons/stat_12.png" alt="" />
                  <span class="cash-val" id="hud-cash">$16</span>
                </div>
                <div class="hud-pill" title="Permanent Workshop Coins">
                  <img src="./assets/icons/icon_coin.png" alt="" />
                  <span class="coin-val" id="hud-coins">0</span>
                </div>
                <div class="hud-pill" title="Super Weapon Blueprints">
                  <img src="./assets/icons/icon_blueprint.png" alt="" />
                  <span class="bp-val" id="hud-bp">0</span>
                </div>
              </div>

              <div class="hud-actions">
                <button class="hud-icon-btn speed-btn" id="btn-speed" title="Game Speed">1x</button>
                <button class="hud-icon-btn" id="btn-daily" title="7-Day Daily Rewards">🎁<span class="hud-dot" id="dot-daily" style="display:none"></span></button>
                <button class="hud-icon-btn" id="btn-ach" title="Achievements">🏆<span class="hud-dot" id="dot-ach" style="display:none"></span></button>
                <button class="hud-icon-btn" id="btn-settings" title="Settings">⚙</button>
              </div>
            </div>

            <div class="wave-strip">
              <div class="tier-hex" id="hud-tier-hex">T1</div>
              <div class="wave-bar-wrap">
                <div class="baked-bar">
                  <div class="baked-bar-fill wave" id="hud-wave-fill" style="width:0%"></div>
                  <div class="baked-bar-label" id="hud-wave-label">WAVE 1 • BOSS IN 9</div>
                </div>
                <div class="boss-hp-wrap" id="hud-boss-wrap">
                  <div class="boss-hp-title">
                    <span id="hud-boss-name">MEGA BOSS</span>
                    <span id="hud-boss-pct">100%</span>
                  </div>
                  <div class="boss-hp-track">
                    <div class="boss-hp-fill" id="hud-boss-fill"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="toast-container" id="toast-container"></div>

          <div class="arena-bottom-overlay">
            <div class="arena-left-controls">
              <div class="overdrive-pill" id="hud-overdrive">⚡ OVERDRIVE 30s</div>
              <div class="streak-pill" id="hud-streak">🔥 x10 (+5% $)</div>
              <button class="target-btn" id="btn-target" title="Target Priority">🎯 NEAREST</button>
            </div>
            <div class="super-weapons-bar" id="hud-sw-bar"></div>
          </div>
        </section>

        <section class="console-section">
          <div class="vitals-strip">
            <div class="baked-bar">
              <div class="baked-bar-fill hp" id="hud-hp-fill"></div>
              <div class="baked-bar-label" id="hud-hp-label">HP 120/120</div>
            </div>
            <div class="baked-bar">
              <div class="baked-bar-fill shield" id="hud-sh-fill"></div>
              <div class="baked-bar-label" id="hud-sh-label">SH 28/28</div>
            </div>
            <div class="dps-chip" id="hud-dps">DPS 18</div>
          </div>

          <div class="bounty-strip" id="bounty-strip">
            <div class="bounty-prog-bg" id="bounty-prog" style="width:0%"></div>
            <span class="bounty-label" id="bounty-label">🎯 Bounty</span>
            <button class="bounty-claim-btn" id="bounty-claim-btn" disabled>⚙ +35</button>
          </div>

          <div class="tabs-row" id="console-tabs">
            <button class="baked-tab active" data-tab="offense">⚔ Offense</button>
            <button class="baked-tab" data-tab="defense">🛡 Defense</button>
            <button class="baked-tab" data-tab="utility">⚙ Utility</button>
            <button class="baked-tab" data-tab="meta">🔬 Lab & Hub</button>
          </div>

          <div class="console-body baked-panel" id="console-body"></div>
        </section>
      </div>

      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-box baked-panel" id="modal-box"></div>
      </div>
    `;

    this.elCash = document.getElementById('hud-cash')!;
    this.elCoins = document.getElementById('hud-coins')!;
    this.elBp = document.getElementById('hud-bp')!;
    this.elTierHex = document.getElementById('hud-tier-hex')!;
    this.elWaveFill = document.getElementById('hud-wave-fill')!;
    this.elWaveLabel = document.getElementById('hud-wave-label')!;
    this.elBossWrap = document.getElementById('hud-boss-wrap')!;
    this.elBossName = document.getElementById('hud-boss-name')!;
    this.elBossPct = document.getElementById('hud-boss-pct')!;
    this.elBossFill = document.getElementById('hud-boss-fill')!;
    this.elHpFill = document.getElementById('hud-hp-fill')!;
    this.elHpLabel = document.getElementById('hud-hp-label')!;
    this.elShFill = document.getElementById('hud-sh-fill')!;
    this.elShLabel = document.getElementById('hud-sh-label')!;
    this.elDps = document.getElementById('hud-dps')!;
    this.elSpeedBtn = document.getElementById('btn-speed') as HTMLButtonElement;
    this.elOverdrive = document.getElementById('hud-overdrive')!;
    this.elStreak = document.getElementById('hud-streak')!;
    this.elTargetBtn = document.getElementById('btn-target') as HTMLButtonElement;
    this.elBountyStrip = document.getElementById('bounty-strip')!;
    this.elBountyProg = document.getElementById('bounty-prog')!;
    this.elBountyLabel = document.getElementById('bounty-label')!;
    this.elBountyBtn = document.getElementById('bounty-claim-btn') as HTMLButtonElement;
    this.elSwBar = document.getElementById('hud-sw-bar')!;
    this.elConsoleBody = document.getElementById('console-body')!;
    this.elToasts = document.getElementById('toast-container')!;
    this.elModalBackdrop = document.getElementById('modal-backdrop')!;
    this.elModalBox = document.getElementById('modal-box')!;
    this.elDailyDot = document.getElementById('dot-daily')!;
    this.elAchDot = document.getElementById('dot-ach')!;

    // Tab listeners
    document.getElementById('console-tabs')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button[data-tab]') as HTMLButtonElement | null;
      if (!btn) return;
      audioEngine.unlock();
      audioEngine.playUiClick(false);
      this.activeTab = btn.dataset.tab as ConsoleTab;
      document.querySelectorAll('#console-tabs .baked-tab').forEach((b) => b.classList.toggle('active', b === btn));
      this.renderConsoleBody(true);
    });

    // Top icon buttons + Target Priority + Bounty Claim
    this.elSpeedBtn.addEventListener('click', () => this.cycleGameSpeed());
    this.elTargetBtn.addEventListener('click', () => {
      audioEngine.unlock();
      audioEngine.playUiClick(false);
      if (!this.engine) return;
      const next = this.engine.cycleTargetPriority();
      this.elTargetBtn.textContent = `🎯 ${next.toUpperCase()}`;
      this.showToast(`Target Priority: ${next.toUpperCase()}`, 'info');
    });
    this.elBountyBtn.addEventListener('click', () => this.claimBounty());
    document.getElementById('btn-daily')!.addEventListener('click', () => {
      audioEngine.unlock();
      audioEngine.playUiClick(false);
      this.openDailyModal();
    });
    document.getElementById('btn-ach')!.addEventListener('click', () => {
      audioEngine.unlock();
      audioEngine.playUiClick(false);
      this.openAchievementsModal();
    });
    document.getElementById('btn-settings')!.addEventListener('click', () => {
      audioEngine.unlock();
      audioEngine.playUiClick(false);
      this.openSettingsModal();
    });

    this.elModalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.elModalBackdrop && !this.elModalBackdrop.dataset.locked) {
        this.closeModal();
      }
    });
  }

  private cycleGameSpeed(): void {
    audioEngine.unlock();
    audioEngine.playUiClick(false);
    // Base allows 1x & 1.5x; Chrono Lab unlocks 2x, 2.5x, 3x!
    const maxUnlocked = Math.max(1.5, getMaxUnlockedSpeed(this.save));
    const steps = [1, 1.5, 2, 2.5, 3].filter((s) => s <= maxUnlocked + 0.01);
    const idx = steps.indexOf(this.save.selectedSpeed);
    const next = steps[(idx + 1) % steps.length];
    this.save.selectedSpeed = next;
    this.elSpeedBtn.textContent = `${next}x`;
    persistSave(this.save);
    if (maxUnlocked < 3 && next === 1) {
      this.showToast('Research Chrono Accelerator in Lab for 2x / 3x Speed!', 'info');
    }
  }

  private checkAutoUnlocks(wave: number): void {
    // Auto-unlock Orbital Laser on Wave 10 clear as a milestone thrill!
    if (wave >= 10 && this.save.superWeaponLevels.orbital_laser === 0) {
      this.save.superWeaponLevels.orbital_laser = 1;
      this.showToast('SUPER WEAPON UNLOCKED: Orbital Railgun Laser!', 'gold');
    }
    if (wave >= 20 && this.save.superWeaponLevels.missile_barrage === 0) {
      this.save.superWeaponLevels.missile_barrage = 1;
      this.showToast('SUPER WEAPON UNLOCKED: Homing Missile Barrage!', 'gold');
    }
    if (wave >= 30 && this.save.superWeaponLevels.emp_shockwave === 0) {
      this.save.superWeaponLevels.emp_shockwave = 1;
      this.showToast('SUPER WEAPON UNLOCKED: EMP Shockwave Dome!', 'gold');
    }
    if (wave >= 15 && this.save.superWeaponLevels.defense_drones === 0) {
      this.save.superWeaponLevels.defense_drones = 1;
      this.showToast('MODULE UNLOCKED: Defense Drone Squadron!', 'gold');
    }
  }

  private updateHud(snap: BattleSnapshot): void {
    this.lastSnap = snap;
    this.elCash.textContent = `$${formatNumber(snap.cash)}`;
    this.elCoins.textContent = formatNumber(this.save.coins);
    this.elBp.textContent = formatNumber(this.save.blueprints);
    this.elTierHex.textContent = `T${this.save.selectedTier}`;
    this.elSpeedBtn.textContent = `${this.save.selectedSpeed}x`;

    this.elWaveFill.style.width = `${Math.round(snap.waveProgress * 100)}%`;
    this.elWaveLabel.textContent =
      snap.bossInWaves === 0
        ? `WAVE ${snap.wave} • MEGA BOSS`
        : `WAVE ${snap.wave} • BOSS IN ${snap.bossInWaves}`;

    this.elBossWrap.classList.toggle('visible', snap.bossActive);
    if (snap.bossActive) {
      this.elBossName.textContent = snap.bossExposed ? `⚡ ${snap.bossName} • EXPOSED +50%!` : `⚠ ${snap.bossName}`;
      const pct = Math.max(0, Math.round(snap.bossHpRatio * 100));
      this.elBossPct.textContent = `${pct}%`;
      this.elBossFill.style.width = `${pct}%`;
    }

    const hpPct = Math.max(0, Math.min(100, (snap.hp / Math.max(1, snap.maxHp)) * 100));
    const shPct = Math.max(0, Math.min(100, (snap.shield / Math.max(1, snap.maxShield)) * 100));
    this.elHpFill.style.width = `${hpPct}%`;
    this.elHpLabel.textContent = `HP ${formatNumber(snap.hp)}/${formatNumber(snap.maxHp)}`;
    this.elShFill.style.width = `${shPct}%`;
    this.elShLabel.textContent = `SH ${formatNumber(snap.shield)}/${formatNumber(snap.maxShield)}`;
    this.elDps.textContent = `DPS ${formatNumber(snap.dps)}`;

    if (snap.thermalActiveLeft > 0) {
      this.elOverdrive.classList.add('visible');
      this.elOverdrive.textContent = `🔥 OVERCHARGE ${Math.ceil(snap.thermalActiveLeft)}s`;
    } else if (snap.overdriveLeft > 0) {
      this.elOverdrive.classList.add('visible');
      this.elOverdrive.textContent = `⚡ OVERDRIVE ${Math.ceil(snap.overdriveLeft)}s`;
    } else {
      this.elOverdrive.classList.remove('visible');
    }

    if (snap.killStreak >= 10) {
      const pctBonus = snap.killStreak >= 50 ? 15 : snap.killStreak >= 25 ? 10 : 5;
      this.elStreak.classList.add('visible');
      this.elStreak.textContent = `🔥 x${snap.killStreak} (+${pctBonus}% $)`;
    } else {
      this.elStreak.classList.remove('visible');
    }

    this.elTargetBtn.textContent = `🎯 ${snap.targetPriority.toUpperCase()}`;

    this.renderSuperWeaponButtons(snap);

    // Refresh upgrade button states at ~4Hz without janking scroll
    const now = performance.now();
    if (now - this.lastConsoleRenderAt > 260 && this.activeTab !== 'meta') {
      this.lastConsoleRenderAt = now;
      this.refreshInRunButtonStates();
    }
  }

  private renderSuperWeaponButtons(snap: BattleSnapshot): void {
    const activeWeapons: Array<{ id: SuperWeaponId; short: string }> = [
      { id: 'orbital_laser', short: 'LASER' },
      { id: 'missile_barrage', short: 'MISSILE' },
      { id: 'emp_shockwave', short: 'EMP' },
    ];
    const unlocked = activeWeapons.filter((w) => (this.save.superWeaponLevels[w.id] || 0) > 0);
    if (unlocked.length === 0) {
      if (this.elSwBar.childElementCount > 0) this.elSwBar.innerHTML = '';
      return;
    }

    if (this.elSwBar.childElementCount !== unlocked.length) {
      this.elSwBar.innerHTML = unlocked
        .map(
          (w) => `
          <button class="baked-btn baked-btn-accent sw-btn" data-sw="${w.id}">
            <span>${w.short}</span>
            <span class="sw-cd">READY</span>
          </button>`
        )
        .join('');
      this.elSwBar.querySelectorAll('button[data-sw]').forEach((b) => {
        b.addEventListener('click', () => {
          audioEngine.unlock();
          this.engine.triggerSuperWeapon((b as HTMLElement).dataset.sw as SuperWeaponId);
        });
      });
    }

    unlocked.forEach((w) => {
      const btn = this.elSwBar.querySelector(`button[data-sw="${w.id}"]`) as HTMLButtonElement | null;
      if (!btn) return;
      const cd = snap.weaponCooldowns[w.id] || 0;
      const cdSpan = btn.querySelector('.sw-cd')!;
      if (cd > 0.1) {
        btn.disabled = true;
        btn.classList.remove('ready');
        cdSpan.textContent = `${Math.ceil(cd)}s`;
      } else {
        btn.disabled = false;
        btn.classList.add('ready');
        cdSpan.textContent = 'FIRE!';
      }
    });
  }

  private renderConsoleBody(force = false): void {
    if (!force && !this.lastSnap) return;
    if (this.activeTab === 'meta') {
      this.renderMetaTab();
      return;
    }

    const cat = this.activeTab;
    const list = IN_RUN_UPGRADES.filter((u) => u.category === cat);
    const titleMap = {
      offense: 'Tactical Offense (In-Run Cash)',
      defense: 'Fortress Defense (In-Run Cash)',
      utility: 'Command Utility (In-Run Cash)',
    };

    this.elConsoleBody.innerHTML = `
      <div class="subbar-row">
        <span class="subbar-title">${titleMap[cat]}</span>
        <div class="mult-group">
          ${([1, 5, 10, 'max'] as BuyMultiplier[])
            .map((m) => `<button class="mult-btn ${this.buyMult === m ? 'active' : ''}" data-mult="${m}">${m === 'max' ? 'MAX' : `${m}x`}</button>`)
            .join('')}
        </div>
      </div>
      <div class="upgrade-grid" id="inrun-grid">
        ${list
          .map((u) => {
            const lv = this.engine ? this.engine.upgradeLevels[u.id] || 0 : 0;
            const val = this.engine ? this.engine.getStatValue(u.id) : u.baseValue;
            const valStr = u.format ? u.format(val) : `${formatNumber(val)}${u.unit}`;
            const { count, totalCost } = getBulkUpgradeCost(u, lv, this.buyMult, this.engine ? this.engine.cash : 0);
            const isMax = lv >= u.maxLevel;
            const canAfford = !isMax && (this.engine ? this.engine.cash >= totalCost : false);
            return `
              <div class="baked-card upg-card" data-upg="${u.id}">
                <div class="upg-top">
                  <img class="upg-icon" src="./assets/icons/stat_${u.iconIndex}.png" alt="" />
                  <div class="upg-info">
                    <div class="upg-name">${u.name}</div>
                    <div class="upg-meta">
                      <span class="upg-lv">Lv ${lv}</span>
                      <span class="upg-val">${valStr}</span>
                    </div>
                  </div>
                </div>
                <button class="baked-btn upg-buy-btn" data-buy="${u.id}" ${canAfford ? '' : 'disabled'}>
                  ${isMax ? 'MAXED' : `+${count} • $${formatNumber(totalCost)}`}
                </button>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    this.elConsoleBody.querySelectorAll('.mult-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioEngine.unlock();
        audioEngine.playUiClick(false);
        const raw = (btn as HTMLElement).dataset.mult!;
        this.buyMult = raw === 'max' ? 'max' : (Number(raw) as 1 | 5 | 10);
        this.renderConsoleBody(true);
      });
    });

    this.elConsoleBody.querySelectorAll('button[data-buy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioEngine.unlock();
        const id = (btn as HTMLElement).dataset.buy!;
        this.purchaseInRunUpgrade(id);
      });
    });
  }

  private refreshInRunButtonStates(): void {
    if (!this.engine) return;
    const cards = this.elConsoleBody.querySelectorAll('.upg-card[data-upg]');
    cards.forEach((card) => {
      const id = (card as HTMLElement).dataset.upg!;
      const u = IN_RUN_UPGRADES.find((x) => x.id === id);
      if (!u) return;
      const lv = this.engine.upgradeLevels[id] || 0;
      const val = this.engine.getStatValue(id);
      const valStr = u.format ? u.format(val) : `${formatNumber(val)}${u.unit}`;
      const { count, totalCost } = getBulkUpgradeCost(u, lv, this.buyMult, this.engine.cash);
      const isMax = lv >= u.maxLevel;
      const canAfford = !isMax && this.engine.cash >= totalCost;

      card.querySelector('.upg-lv')!.textContent = `Lv ${lv}`;
      card.querySelector('.upg-val')!.textContent = valStr;
      const btn = card.querySelector('button[data-buy]') as HTMLButtonElement;
      btn.disabled = !canAfford;
      btn.textContent = isMax ? 'MAXED' : `+${count} • $${formatNumber(totalCost)}`;
    });
  }

  private purchaseInRunUpgrade(id: string): void {
    const def = IN_RUN_UPGRADES.find((u) => u.id === id);
    if (!def || !this.engine) return;
    const lv = this.engine.upgradeLevels[id] || 0;
    if (lv >= def.maxLevel) return;
    const { count, totalCost } = getBulkUpgradeCost(def, lv, this.buyMult, this.engine.cash);
    if (count <= 0 || this.engine.cash < totalCost) return;

    this.engine.cash -= totalCost;
    this.engine.upgradeLevels[id] = lv + count;
    this.save.stats.totalUpgradesBought += count;
    audioEngine.playUpgradeClank();
    nativeService.haptic(true, this.save.settings.haptics);
    this.engine.onUpgradePurchased(id);
    this.refreshInRunButtonStates();
    const card = this.elConsoleBody.querySelector(`.upg-card[data-upg="${id}"]`);
    if (card) {
      card.classList.remove('bought-pop');
      void (card as HTMLElement).offsetWidth;
      card.classList.add('bought-pop');
    }
    this.updateDots();
  }

  private popHudPill(kind: 'cash' | 'coin' | 'blueprint'): void {
    const el = kind === 'cash' ? this.elCash.parentElement : kind === 'coin' ? this.elCoins.parentElement : this.elBp.parentElement;
    if (!el) return;
    el.classList.remove('hud-pop');
    void el.offsetWidth;
    el.classList.add('hud-pop');
  }

  private renderMetaTab(): void {
    const subTabs: Array<{ id: MetaSubTab; label: string }> = [
      { id: 'workshop', label: 'Workshop' },
      { id: 'lab', label: 'Offline Lab' },
      { id: 'weapons', label: 'Weapons' },
      { id: 'tiers', label: 'Biomes' },
    ];

    let innerHtml = '';

    if (this.metaSubTab === 'workshop') {
      innerHtml = `
        <div class="upgrade-grid">
          ${WORKSHOP_UPGRADES.map((w) => {
            const lv = this.save.workshopLevels[w.id] || 0;
            const cost = getWorkshopCost(w, lv);
            const mult = getWorkshopMultiplier(this.save, w.id);
            const nextM = getNextMilestone(lv);
            const curM = getMilestoneMultiplier(lv);
            const isMax = lv >= w.maxLevel;
            const canAfford = !isMax && this.save.coins >= cost;
            const prevM = MILESTONE_LEVELS.filter((m) => m <= lv).pop() || 0;
            const milePct = nextM ? Math.round(((lv - prevM) / (nextM - prevM)) * 100) : 100;
            const isNextSpike = nextM === lv + 1;
            return `
              <div class="baked-card upg-card ${isNextSpike && canAfford ? 'next-milestone' : ''}">
                <div class="upg-top">
                  <img class="upg-icon" src="./assets/icons/stat_${w.iconIndex}.png" alt="" />
                  <div class="upg-info">
                    <div class="upg-name">${w.name}</div>
                    <div class="upg-meta">
                      <span>Lv ${lv} ${curM > 1 ? `<span class="milestone-tag">${curM}x!</span>` : ''}</span>
                      <span class="upg-val">${mult.toFixed(2)}x</span>
                    </div>
                  </div>
                </div>
                <div>
                  <div style="font-size:11px;color:var(--text-muted);display:flex;justify-content:space-between;font-weight:800;">
                    <span>${nextM ? `Next 2x: ${lv}/${nextM}` : 'All 2x Earned'}</span>
                    <span>${isNextSpike ? '⚡ 2x NEXT!' : `${milePct}%`}</span>
                  </div>
                  <div class="ws-mile-track"><div class="ws-mile-fill" style="width:${milePct}%"></div></div>
                </div>
                <button class="baked-btn baked-btn-accent upg-buy-btn" data-ws="${w.id}" ${canAfford ? '' : 'disabled'}>
                  ${isMax ? 'MAXED' : `⚙ ${formatNumber(cost)} Coins`}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else if (this.metaSubTab === 'lab') {
      const maxSlots = getMaxLabSlots(this.save);
      const usedSlots = this.save.activeLabJobs.length;
      innerHtml = `
        <div class="subbar-row">
          <span class="subbar-title">Offline Research Queue (${usedSlots}/${maxSlots} Active)</span>
          <span style="font-size:11.5px;color:var(--accent-cyan);font-weight:900;">Runs 24/7 Offline</span>
        </div>
        <div class="upgrade-grid single-col">
          ${LAB_RESEARCHES.map((lab) => {
            const lv = this.save.labLevels[lab.id] || 0;
            const activeJob = this.save.activeLabJobs.find((j) => j.labId === lab.id);
            const isMax = lv >= lab.maxLevel;
            const cost = getLabCost(lab, lv);
            const dur = getLabDuration(lab, lv);
            const canStart = !isMax && !activeJob && usedSlots < maxSlots && this.save.coins >= cost;

            let actionHtml = '';
            if (activeJob) {
              const rem = Math.max(0, Math.ceil(activeJob.durationSec - (Date.now() - activeJob.startedAt) / 1000));
              actionHtml = `
                <button class="baked-btn baked-btn-accent" style="min-width:104px;font-size:12px;" data-lab-speedup="${lab.id}">
                  ⚡ ${formatDuration(rem)}<br/>${this.save.removeAdsOwned ? 'Finish Now' : 'Ad: Finish'}
                </button>
              `;
            } else if (isMax) {
              actionHtml = `<button class="baked-btn" disabled style="min-width:92px;font-size:12px;">MAXED</button>`;
            } else {
              actionHtml = `
                <button class="baked-btn" style="min-width:102px;font-size:12px;" data-lab-start="${lab.id}" ${canStart ? '' : 'disabled'}>
                  ⚙ ${formatNumber(cost)}<br/>⏱ ${formatDuration(dur)}
                </button>
              `;
            }

            return `
              <div class="baked-card meta-row-card">
                <img class="upg-icon" src="./assets/icons/stat_${lab.iconIndex}.png" alt="" />
                <div class="meta-text">
                  <div class="upg-name">${lab.name} <span style="color:var(--accent-cyan)">Lv ${lv}/${lab.maxLevel}</span></div>
                  <div style="font-size:12px;font-weight:900;color:var(--accent-green);">${lab.effectText(lv)}</div>
                  <p class="meta-desc">${lab.description}</p>
                </div>
                ${actionHtml}
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else if (this.metaSubTab === 'weapons') {
      innerHtml = `
        <div class="subbar-row">
          <span class="subbar-title">Super Weapons & Modules (Zero Gacha — Blueprints)</span>
          <span class="bp-val" style="font-size:11px;font-weight:800;">Blueprints: ${this.save.blueprints}</span>
        </div>
        <div class="upgrade-grid single-col">
          ${SUPER_WEAPONS.map((sw) => {
            const lv = this.save.superWeaponLevels[sw.id] || 0;
            const cost = lv === 0 ? sw.blueprintCost : sw.upgradeBaseBlueprints + lv;
            const canAfford = this.save.blueprints >= cost;
            return `
              <div class="baked-card meta-row-card">
                <img class="upg-icon" src="./assets/icons/icon_blueprint.png" alt="" />
                <div class="meta-text">
                  <div class="upg-name">${sw.name} <span style="color:var(--accent-amber)">${lv > 0 ? `Lv ${lv}` : 'LOCKED'}</span></div>
                  <p class="meta-desc">${sw.description} ${lv === 0 ? `(Auto-unlocks at Wave ${sw.unlockWave} or craft with Blueprints.)` : ''}</p>
                </div>
                <button class="baked-btn baked-btn-accent" style="min-width:98px;font-size:12px;" data-sw-upg="${sw.id}" ${canAfford ? '' : 'disabled'}>
                  ${lv === 0 ? 'UNLOCK' : 'UPGRADE'}<br/>${cost} BP
                </button>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else {
      innerHtml = `
        <div class="subbar-row">
          <span class="subbar-title">Difficulty Tiers & Outpost Biomes</span>
          <span style="font-size:10px;color:var(--text-muted);font-weight:700;">Best Wave: ${this.save.stats.highestWave}</span>
        </div>
        <div class="upgrade-grid single-col">
          ${BIOMES.map((b) => {
            const unlocked = b.tier <= this.save.highestTierUnlocked || this.save.stats.highestWave >= b.unlockWave;
            const active = this.save.selectedTier === b.tier;
            const bestW = this.save.bestWavePerTier[b.tier] || 1;
            return `
              <div class="baked-card meta-row-card">
                <div class="tier-hex" style="width:40px;height:40px;font-size:12px;">T${b.tier}</div>
                <div class="meta-text">
                  <div class="upg-name">${b.name} <span style="color:var(--accent-amber)">${b.coinMultiplier}x Coins</span></div>
                  <p class="meta-desc">${b.subtitle}. ${unlocked ? `Best Wave here: ${bestW}.` : `Reach Wave ${b.unlockWave} to unlock.`}</p>
                </div>
                <button class="baked-btn ${active ? 'baked-btn-accent' : ''}" style="min-width:92px;font-size:12px;" data-tier-sel="${b.tier}" ${!unlocked || active ? 'disabled' : ''}>
                  ${active ? 'ACTIVE' : unlocked ? 'DEPLOY' : `W${b.unlockWave}`}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    this.elConsoleBody.innerHTML = `
      <div class="meta-subtabs">
        ${subTabs
          .map((t) => `<button class="meta-pill-btn ${this.metaSubTab === t.id ? 'active' : ''}" data-msub="${t.id}">${t.label}</button>`)
          .join('')}
      </div>
      ${innerHtml}
    `;

    // Bind subtab buttons
    this.elConsoleBody.querySelectorAll('button[data-msub]').forEach((b) => {
      b.addEventListener('click', () => {
        audioEngine.playUiClick(false);
        this.metaSubTab = (b as HTMLElement).dataset.msub as MetaSubTab;
        this.renderConsoleBody(true);
      });
    });

    // Bind Workshop purchases
    this.elConsoleBody.querySelectorAll('button[data-ws]').forEach((b) => {
      b.addEventListener('click', () => {
        const wsId = (b as HTMLElement).dataset.ws!;
        const def = WORKSHOP_UPGRADES.find((x) => x.id === wsId);
        if (!def) return;
        const lv = this.save.workshopLevels[wsId] || 0;
        const cost = getWorkshopCost(def, lv);
        if (lv >= def.maxLevel || this.save.coins < cost) return;

        this.save.coins -= cost;
        this.save.workshopLevels[wsId] = lv + 1;
        this.save.stats.totalUpgradesBought += 1;
        audioEngine.playUiClick(true);
        nativeService.haptic(true, this.save.settings.haptics);

        if ([10, 25, 50, 100].includes(lv + 1)) {
          this.showToast(`MILESTONE SPIKE! ${def.name} Lv ${lv + 1} gained 2x BONUS!`, 'gold');
        }
        this.engine.recalcFortressVitals(false);
        persistSave(this.save);
        this.renderConsoleBody(true);
      });
    });

    // Bind Lab starts & Rewarded Ad speed-ups
    this.elConsoleBody.querySelectorAll('button[data-lab-start]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = (b as HTMLElement).dataset.labStart!;
        const def = LAB_RESEARCHES.find((l) => l.id === id);
        if (!def) return;
        const lv = this.save.labLevels[id] || 0;
        const cost = getLabCost(def, lv);
        if (this.save.coins < cost || this.save.activeLabJobs.length >= getMaxLabSlots(this.save)) return;
        this.save.coins -= cost;
        this.save.activeLabJobs.push({
          labId: id,
          targetLevel: lv + 1,
          startedAt: Date.now(),
          durationSec: getLabDuration(def, lv),
        });
        audioEngine.playUiClick(true);
        persistSave(this.save);
        this.showToast(`Lab Started: ${def.name} Lv ${lv + 1}`, 'info');
        this.renderConsoleBody(true);
      });
    });

    this.elConsoleBody.querySelectorAll('button[data-lab-speedup]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = (b as HTMLElement).dataset.labSpeedup!;
        const ok = await nativeService.showRewardedAd(this.save.removeAdsOwned);
        if (!ok) {
          this.showToast('Ad did not complete — try again shortly.', 'warn');
          return;
        }
        const job = this.save.activeLabJobs.find((j) => j.labId === id);
        if (job) {
          job.startedAt = Date.now() - job.durationSec * 1000 - 1000;
          const done = processLabTimers(this.save);
          persistSave(this.save);
          this.engine.recalcFortressVitals(false);
          if (done.length > 0) this.showToast(`INSTANT LAB COMPLETE: ${done[0].name} Lv ${done[0].level}!`, 'gold');
          this.renderConsoleBody(true);
          this.updateDots();
        }
      });
    });

    // Bind Super Weapon blueprint unlocks/upgrades
    this.elConsoleBody.querySelectorAll('button[data-sw-upg]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = (b as HTMLElement).dataset.swUpg as SuperWeaponId;
        const def = SUPER_WEAPONS.find((w) => w.id === id);
        if (!def) return;
        const lv = this.save.superWeaponLevels[id] || 0;
        const cost = lv === 0 ? def.blueprintCost : def.upgradeBaseBlueprints + lv;
        if (this.save.blueprints < cost) return;
        this.save.blueprints -= cost;
        this.save.superWeaponLevels[id] = lv + 1;
        audioEngine.playUiClick(true);
        nativeService.haptic(false, this.save.settings.haptics);
        persistSave(this.save);
        this.showToast(`${def.name} is now Lv ${lv + 1}!`, 'gold');
        this.renderConsoleBody(true);
      });
    });

    // Bind Biome Tier switch
    this.elConsoleBody.querySelectorAll('button[data-tier-sel]').forEach((b) => {
      b.addEventListener('click', () => {
        const tier = Number((b as HTMLElement).dataset.tierSel);
        this.save.selectedTier = tier;
        persistSave(this.save);
        audioEngine.playUiClick(true);
        this.engine.startNewRun();
        this.showToast(`Deployed to Tier ${tier}!`, 'gold');
        this.renderConsoleBody(true);
      });
    });
  }

  // ==================== MODALS & F7 DEVELOPER FEATURES ====================

  private openModal(html: string, locked = false): void {
    this.elModalBox.innerHTML = html;
    if (locked) {
      this.elModalBackdrop.dataset.locked = '1';
    } else {
      delete this.elModalBackdrop.dataset.locked;
    }
    this.elModalBackdrop.classList.add('open');
  }

  private closeModal(): void {
    this.elModalBackdrop.classList.remove('open');
    delete this.elModalBackdrop.dataset.locked;
  }

  private handleBountyEvent(kind: BountyState['kind'], amount: number): void {
    const b = this.save.bounty;
    if (!b || b.kind !== kind || b.progress >= b.target) return;
    b.progress = Math.min(b.target, b.progress + amount);
    this.renderBountyStrip();
    if (b.progress >= b.target) {
      audioEngine.playCoin();
      this.showToast(`BOUNTY COMPLETE: ${b.title}! Tap Claim!`, 'gold');
    }
  }

  private renderBountyStrip(): void {
    const b = this.save.bounty;
    if (!b) return;
    const done = b.progress >= b.target;
    const pct = Math.min(100, Math.round((b.progress / Math.max(1, b.target)) * 100));
    this.elBountyStrip.classList.toggle('ready', done);
    this.elBountyProg.style.width = `${pct}%`;
    this.elBountyLabel.textContent = `🎯 ${b.title} (${Math.min(b.progress, b.target)}/${b.target})`;
    const rewardText = b.rewardBlueprints > 0 ? `+${b.rewardCoins}⚙ +${b.rewardBlueprints}BP` : `+${b.rewardCoins}⚙`;
    this.elBountyBtn.disabled = !done;
    this.elBountyBtn.textContent = done ? `CLAIM ${rewardText}` : rewardText;
  }

  private claimBounty(): void {
    const b = this.save.bounty;
    if (!b || b.progress < b.target) return;
    audioEngine.unlock();
    audioEngine.playUpgradeClank();
    nativeService.haptic(false, this.save.settings.haptics);
    this.save.coins += b.rewardCoins;
    this.save.blueprints += b.rewardBlueprints;
    this.save.stats.totalCoinsEarned += b.rewardCoins;
    this.popHudPill('coin');
    if (b.rewardBlueprints > 0) this.popHudPill('blueprint');
    this.showToast(`Claimed +${b.rewardCoins} Coins${b.rewardBlueprints > 0 ? ` & +${b.rewardBlueprints} BP` : ''}!`, 'gold');
    this.save.bounty = createBountyForIndex(b.index + 1);
    persistSave(this.save);
    this.renderBountyStrip();
  }

  private openTacticalPerkModal(options: TacticalPerkDef[], wave: number): void {
    this.openModal(
      `
      <div class="modal-header">
        <h2 class="modal-title">⚡ Tactical Directive • Wave ${wave}</h2>
      </div>
      <div class="modal-scroll">
        <p class="justified-copy">Choose 1 tactical boost for the rest of this run:</p>
        ${options
          .map(
            (p, idx) => `
            <div class="baked-card perk-card" data-perk-idx="${idx}">
              <img class="upg-icon" src="./assets/icons/stat_${p.iconIndex}.png" alt="" />
              <div class="meta-text">
                <div class="upg-name">${p.name}</div>
                <div style="font-size:13px;font-weight:900;color:var(--accent-cyan);">${p.effect}</div>
              </div>
              <button class="baked-btn baked-btn-accent" style="min-width:82px;font-size:12px;">PICK</button>
            </div>
          `
          )
          .join('')}
      </div>
    `,
      true
    );

    this.elModalBox.querySelectorAll('.perk-card[data-perk-idx]').forEach((card) => {
      card.addEventListener('click', () => {
        const idx = Number((card as HTMLElement).dataset.perkIdx);
        const picked = options[idx];
        if (!picked) return;
        this.closeModal();
        this.engine.applyTacticalPerk(picked);
      });
    });
  }

  private openOnboardingModal(step: number): void {
    const steps = [
      {
        title: 'Bastion Core Online',
        body: 'Your fortress fires automatically. Spend Cash below on Offense, Defense, and Utility—tap 🎯 Target to focus Bosses or fast swarms.',
      },
      {
        title: 'Active Combat Hooks',
        body: 'Tap Supply Pods for 30s Overdrive. When the gold ring fills to 100%, tap your Bastion Core for Thermal Overcharge!',
      },
      {
        title: 'Permanent Meta Growth',
        body: 'Upgrade Workshop with Coins for 2x spikes (Lv 10/25/50/100) and queue Offline Lab tech that advances 24/7.',
      },
    ];
    const cur = steps[step];
    this.openModal(
      `
      <div class="modal-header">
        <h2 class="modal-title">${cur.title}</h2>
        <span style="font-size:11px;font-weight:800;color:var(--accent-cyan);">Step ${step + 1}/3</span>
      </div>
      <div class="modal-scroll">
        <p class="justified-copy">${cur.body}</p>
      </div>
      <div class="modal-actions">
        <button class="baked-btn" id="onb-skip">Skip</button>
        <button class="baked-btn baked-btn-accent" id="onb-next">${step < 2 ? 'Next →' : 'Start Defending!'}</button>
      </div>
    `,
      true
    );

    document.getElementById('onb-skip')!.onclick = () => {
      this.save.onboardingDone = true;
      persistSave(this.save);
      this.closeModal();
    };
    document.getElementById('onb-next')!.onclick = () => {
      audioEngine.unlock();
      audioEngine.playUiClick(true);
      if (step < 2) {
        this.openOnboardingModal(step + 1);
      } else {
        this.save.onboardingDone = true;
        persistSave(this.save);
        this.closeModal();
      }
    };
  }

  private openSecondWindModal(): void {
    this.openModal(
      `
      <div class="modal-header">
        <h2 class="modal-title">⚠ Core Critical • Wave ${this.engine.wave}</h2>
      </div>
      <div class="modal-scroll">
        <p class="justified-copy">Activate Second Wind to restore 65% HP, 100% Shield, and blast back all nearby enemies with EMP!</p>
      </div>
      <div class="modal-actions">
        <button class="baked-btn" id="sw-end">End Deployment</button>
        <button class="baked-btn baked-btn-accent" id="sw-revive">
          ${this.save.removeAdsOwned ? '⚡ Second Wind (Free)' : '🎬 Watch Ad: Revive!'}
        </button>
      </div>
    `,
      true
    );

    document.getElementById('sw-end')!.onclick = () => {
      this.closeModal();
      this.engine.triggerEndRun();
    };
    document.getElementById('sw-revive')!.onclick = async () => {
      const ok = await nativeService.showRewardedAd(this.save.removeAdsOwned);
      if (ok) {
        this.closeModal();
        this.engine.reviveSecondWind();
      } else {
        this.showToast('Ad unavailable — ending deployment.', 'warn');
        this.closeModal();
        this.engine.triggerEndRun();
      }
    };
  }

  private openRunSummaryModal(summary: RunSummaryData): void {
    const render = () => {
      this.openModal(
        `
        <div class="modal-header">
          <h2 class="modal-title">${summary.isNewBestWave ? '🏆 New Wave Record!' : 'Deployment Summary'}</h2>
        </div>
        <div class="modal-scroll">
          <div class="tactical-hint-box">💡 ${summary.tacticalHint}</div>
          <div class="stat-grid-2">
            <div class="stat-tile"><span class="k">Wave Reached</span><span class="v">W${summary.waveReached} (T${summary.tier})</span></div>
            <div class="stat-tile"><span class="k">Hostiles Destroyed</span><span class="v">${formatNumber(summary.kills)}</span></div>
            <div class="stat-tile"><span class="k">Permanent Coins</span><span class="v coin-val">+${formatNumber(summary.coinsEarned)}</span></div>
            <div class="stat-tile"><span class="k">Blueprints</span><span class="v bp-val">+${summary.blueprintsEarned}</span></div>
          </div>
        </div>
        <div class="modal-actions">
          ${
            !summary.doubledByAd && summary.coinsEarned > 0
              ? `<button class="baked-btn baked-btn-accent" id="sum-2x">${this.save.removeAdsOwned ? '⚡ Claim 2x Coins' : '🎬 2x Coins (Ad)'}</button>`
              : ''
          }
          <button class="baked-btn" id="sum-ws">Workshop</button>
          <button class="baked-btn baked-btn-accent" id="sum-retry">Deploy Again</button>
        </div>
      `,
        true
      );

      const btn2x = document.getElementById('sum-2x');
      if (btn2x) {
        btn2x.onclick = async () => {
          const ok = await nativeService.showRewardedAd(this.save.removeAdsOwned);
          if (ok) {
            this.save.coins += summary.coinsEarned;
            this.save.stats.totalCoinsEarned += summary.coinsEarned;
            summary.coinsEarned *= 2;
            summary.doubledByAd = true;
            persistSave(this.save);
            audioEngine.playCoin();
            render();
          }
        };
      }

      document.getElementById('sum-ws')!.onclick = async () => {
        await nativeService.showInterstitialAtBreak(this.save.removeAdsOwned);
        this.closeModal();
        this.activeTab = 'meta';
        this.metaSubTab = 'workshop';
        document.querySelectorAll('#console-tabs .baked-tab').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.tab === 'meta'));
        this.engine.startNewRun();
        this.renderConsoleBody(true);
      };

      document.getElementById('sum-retry')!.onclick = async () => {
        await nativeService.showInterstitialAtBreak(this.save.removeAdsOwned);
        this.closeModal();
        this.engine.startNewRun();
        this.renderConsoleBody(true);
      };
    };
    render();
  }

  private openOfflineModal(report: OfflineReportData): void {
    const labsHtml =
      report.completedLabs.length > 0
        ? `<div class="stat-tile"><span class="k">Completed Lab Researches</span><span class="v" style="font-size:12px;">${report.completedLabs
            .map((l) => `${l.name} Lv ${l.level}`)
            .join(', ')}</span></div>`
        : '';

    this.openModal(
      `
      <div class="modal-header">
        <h2 class="modal-title">🛰 Welcome Back, Commander!</h2>
      </div>
      <div class="modal-scroll">
        <p class="justified-copy">While you were away for ${formatDuration(report.elapsedSec)}, your outpost automated refineries and Offline Lab continued running (capped at ${formatDuration(report.cappedSec)}).</p>
        <div class="stat-tile">
          <span class="k">Passive Coins Produced</span>
          <span class="v coin-val">+${formatNumber(report.coinsEarned)} Coins</span>
        </div>
        ${labsHtml}
      </div>
      <div class="modal-actions">
        <button class="baked-btn" id="off-claim">Claim</button>
        ${
          report.coinsEarned > 0
            ? `<button class="baked-btn baked-btn-accent" id="off-2x">${this.save.removeAdsOwned ? '⚡ Claim 2x Coins' : '🎬 Claim 2x (Ad)'}</button>`
            : ''
        }
      </div>
    `,
      true
    );

    const grant = (mult: number) => {
      const amt = report.coinsEarned * mult;
      this.save.coins += amt;
      this.save.stats.totalCoinsEarned += amt;
      persistSave(this.save);
      audioEngine.playCoin();
      this.closeModal();
      this.showToast(`Claimed +${formatNumber(amt)} Offline Coins!`, 'gold');
    };

    document.getElementById('off-claim')!.onclick = () => grant(1);
    const btn2x = document.getElementById('off-2x');
    if (btn2x) {
      btn2x.onclick = async () => {
        const ok = await nativeService.showRewardedAd(this.save.removeAdsOwned);
        grant(ok ? 2 : 1);
      };
    }
  }

  private canClaimDaily(): boolean {
    return this.save.dailyLastClaimDate !== getTodayDateString();
  }

  private openDailyModal(): void {
    const canClaim = this.canClaimDaily();
    const nextDayIdx = this.save.dailyStreak % 7;

    this.openModal(`
      <div class="modal-header">
        <h2 class="modal-title">🎁 7-Day Supply Login</h2>
        <button class="modal-close" id="m-close">✕</button>
      </div>
      <div class="modal-scroll">
        <p class="justified-copy">Check in each day to receive permanent Workshop Coins and Super Weapon Blueprints from Outpost Command.</p>
        <div class="daily-grid">
          ${DAILY_REWARDS.map((d, i) => {
            const isClaimed = i < nextDayIdx || (!canClaim && i === nextDayIdx);
            const isToday = canClaim && i === nextDayIdx;
            return `
              <div class="daily-cell ${i === 6 ? 'day7' : ''} ${isClaimed ? 'claimed' : ''} ${isToday ? 'today' : ''}">
                <div>${d.label}</div>
                <div class="coin-val">⚙ ${d.coins}</div>
                <div class="bp-val">💠 ${d.blueprints} BP</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
      <div class="modal-actions">
        <button class="baked-btn baked-btn-accent" id="daily-claim-btn" ${canClaim ? '' : 'disabled'}>
          ${canClaim ? `Claim ${DAILY_REWARDS[nextDayIdx].label} Reward!` : 'Already Claimed Today'}
        </button>
      </div>
    `);

    document.getElementById('m-close')!.onclick = () => this.closeModal();
    const claimBtn = document.getElementById('daily-claim-btn')!;
    claimBtn.onclick = () => {
      if (!this.canClaimDaily()) return;
      const reward = DAILY_REWARDS[nextDayIdx];
      this.save.coins += reward.coins;
      this.save.blueprints += reward.blueprints;
      this.save.stats.totalCoinsEarned += reward.coins;
      this.save.dailyLastClaimDate = getTodayDateString();
      this.save.dailyStreak = (this.save.dailyStreak % 7) + 1;
      persistSave(this.save);
      audioEngine.playCoin();
      this.updateDots();
      this.showToast(`Daily Reward: +${reward.coins} Coins & +${reward.blueprints} BP!`, 'gold');
      this.openDailyModal();
    };
  }

  private getClaimableAchievementCount(): number {
    return ACHIEVEMENTS.filter(
      (a) => !this.save.claimedAchievements.includes(a.id) && this.save.stats[a.statKey] >= a.target
    ).length;
  }

  private openAchievementsModal(): void {
    this.openModal(`
      <div class="modal-header">
        <h2 class="modal-title">🏆 Command Achievements</h2>
        <button class="modal-close" id="m-close">✕</button>
      </div>
      <div class="modal-scroll">
        <p class="justified-copy">Complete tactical milestones across runs to earn permanent Coin bonuses and Blueprint caches.</p>
        ${ACHIEVEMENTS.map((a) => {
          const cur = this.save.stats[a.statKey];
          const done = cur >= a.target;
          const claimed = this.save.claimedAchievements.includes(a.id);
          return `
            <div class="baked-card meta-row-card">
              <div class="meta-text">
                <div class="upg-name">${a.title}</div>
                <p class="meta-desc">${a.description} (${formatNumber(Math.min(cur, a.target))}/${formatNumber(a.target)})</p>
                <div style="font-size:12px;font-weight:900;margin-top:3px;">
                  <span class="coin-val">⚙ +${a.rewardCoins}</span> • <span class="bp-val">💠 +${a.rewardBlueprints} BP</span>
                </div>
              </div>
              <button class="baked-btn ${done && !claimed ? 'baked-btn-accent' : ''}" style="min-width:86px;font-size:12px;" data-ach-claim="${a.id}" ${!done || claimed ? 'disabled' : ''}>
                ${claimed ? 'DONE' : done ? 'CLAIM' : `${Math.floor((Math.min(cur, a.target) / a.target) * 100)}%`}
              </button>
            </div>
          `;
        }).join('')}
      </div>
    `);

    document.getElementById('m-close')!.onclick = () => this.closeModal();
    this.elModalBox.querySelectorAll('button[data-ach-claim]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = (b as HTMLElement).dataset.achClaim!;
        const a = ACHIEVEMENTS.find((x) => x.id === id);
        if (!a || this.save.claimedAchievements.includes(id)) return;
        this.save.claimedAchievements.push(id);
        this.save.coins += a.rewardCoins;
        this.save.blueprints += a.rewardBlueprints;
        this.save.stats.totalCoinsEarned += a.rewardCoins;
        persistSave(this.save);
        audioEngine.playCoin();
        this.updateDots();
        this.showToast(`Achievement Claimed: +${a.rewardCoins} Coins & +${a.rewardBlueprints} BP!`, 'gold');
        this.openAchievementsModal();
      });
    });
  }

  private openSettingsModal(): void {
    const s = this.save.settings;
    this.openModal(`
      <div class="modal-header">
        <h2 class="modal-title">⚙ Settings & Store</h2>
        <button class="modal-close" id="m-close">✕</button>
      </div>
      <div class="modal-scroll">
        <div class="setting-row">
          <span>Display Theme</span>
          <div class="mult-group">
            <button class="mult-btn ${s.theme === 'light' ? 'active' : ''}" id="set-theme-light">☀ Light</button>
            <button class="mult-btn ${s.theme === 'dark' ? 'active' : ''}" id="set-theme-dark">🌙 Dark</button>
          </div>
        </div>

        <div class="setting-row">
          <span>SFX Volume</span>
          <input type="range" min="0" max="100" value="${Math.round(s.sfxVolume * 100)}" id="set-sfx" />
        </div>

        <div class="setting-row">
          <span>Outpost Ambience</span>
          <input type="range" min="0" max="100" value="${Math.round(s.ambienceVolume * 100)}" id="set-amb" />
        </div>

        <div class="setting-row">
          <span>Mute All Audio</span>
          <button class="mult-btn ${s.muted ? 'active' : ''}" id="set-mute">${s.muted ? 'MUTED' : 'ACTIVE'}</button>
        </div>

        <div class="setting-row">
          <span>Boss Camera Shake</span>
          <button class="mult-btn ${s.screenShake ? 'active' : ''}" id="set-shake">${s.screenShake ? 'ON' : 'OFF'}</button>
        </div>

        <div class="setting-row">
          <span>Damage Numbers</span>
          <button class="mult-btn ${s.damageNumbers ? 'active' : ''}" id="set-dmgnum">${s.damageNumbers ? 'ON' : 'OFF'}</button>
        </div>

        <div class="baked-card" style="padding:6px 8px;">
          <div class="upg-name" style="font-size:14px;">🛡 Remove Ads Pack — USD 4.99</div>
          <p class="justified-copy" style="font-size:12.5px;margin:4px 0 8px;">Removes Banner & Interstitial ads permanently and unlocks instant free 2x Coins, Second Wind & Lab Speed-Ups.</p>
          <div class="modal-actions">
            <button class="baked-btn baked-btn-accent" id="btn-buy-noads" ${this.save.removeAdsOwned ? 'disabled' : ''}>
              ${this.save.removeAdsOwned ? '✓ Remove Ads Owned' : 'Remove Ads ($4.99)'}
            </button>
            <button class="baked-btn" id="btn-restore-iap">Restore Purchase</button>
          </div>
        </div>

        <div class="modal-actions">
          <button class="baked-btn" id="btn-rate">⭐ Rate</button>
          <button class="baked-btn" id="btn-share">📤 Share</button>
          <button class="baked-btn" id="btn-about">ℹ About</button>
        </div>

        <div class="modal-actions">
          <button class="baked-btn baked-btn-accent" id="btn-replay-intro">🎬 Replay Intro (VO)</button>
        </div>

        <div class="modal-actions">
          <button class="baked-btn" id="btn-end-run">End Current Run</button>
          <button class="baked-btn" id="btn-reset-save" style="filter:hue-rotate(150deg);">Reset Save</button>
        </div>
      </div>
    `);

    document.getElementById('m-close')!.onclick = () => this.closeModal();

    document.getElementById('set-theme-light')!.onclick = () => {
      this.save.settings.theme = 'light';
      this.applyTheme('light');
      persistSave(this.save);
      this.openSettingsModal();
    };
    document.getElementById('set-theme-dark')!.onclick = () => {
      this.save.settings.theme = 'dark';
      this.applyTheme('dark');
      persistSave(this.save);
      this.openSettingsModal();
    };

    (document.getElementById('set-sfx') as HTMLInputElement).oninput = (e) => {
      this.save.settings.sfxVolume = Number((e.target as HTMLInputElement).value) / 100;
      audioEngine.applySettings(this.save.settings);
      persistSave(this.save);
    };
    (document.getElementById('set-amb') as HTMLInputElement).oninput = (e) => {
      this.save.settings.ambienceVolume = Number((e.target as HTMLInputElement).value) / 100;
      audioEngine.applySettings(this.save.settings);
      persistSave(this.save);
    };
    document.getElementById('set-mute')!.onclick = () => {
      this.save.settings.muted = !this.save.settings.muted;
      audioEngine.applySettings(this.save.settings);
      persistSave(this.save);
      this.openSettingsModal();
    };
    document.getElementById('set-shake')!.onclick = () => {
      this.save.settings.screenShake = !this.save.settings.screenShake;
      persistSave(this.save);
      this.openSettingsModal();
    };
    document.getElementById('set-dmgnum')!.onclick = () => {
      this.save.settings.damageNumbers = !this.save.settings.damageNumbers;
      persistSave(this.save);
      this.openSettingsModal();
    };

    document.getElementById('btn-buy-noads')!.onclick = async () => {
      const res = await nativeService.purchaseRemoveAds();
      if (res.owned) {
        this.save.removeAdsOwned = true;
        persistSave(this.save);
      }
      this.showToast(res.message, res.owned ? 'gold' : 'info');
      this.openSettingsModal();
    };
    document.getElementById('btn-restore-iap')!.onclick = async () => {
      const res = await nativeService.restorePurchases();
      if (res.owned) {
        this.save.removeAdsOwned = true;
        persistSave(this.save);
      }
      this.showToast(res.message, res.owned ? 'gold' : 'info');
      this.openSettingsModal();
    };

    document.getElementById('btn-rate')!.onclick = () => nativeService.openRatePage();
    document.getElementById('btn-share')!.onclick = () => nativeService.shareGame(this.save.stats.highestWave);
    document.getElementById('btn-about')!.onclick = () => this.openAboutModal();
    document.getElementById('btn-replay-intro')!.onclick = async () => {
      audioEngine.unlock();
      this.closeModal();
      this.engine.paused = true;
      await playCinematicIntro(this.atlas, this.save.settings.muted, this.save.settings.sfxVolume);
      this.engine.paused = false;
    };
    document.getElementById('btn-end-run')!.onclick = () => {
      this.closeModal();
      this.engine.triggerEndRun();
    };
    document.getElementById('btn-reset-save')!.onclick = () => {
      if (window.confirm('Reset all Bastion Core progress, Workshop levels, and Lab timers?')) {
        const fresh = createDefaultSave();
        fresh.removeAdsOwned = this.save.removeAdsOwned;
        Object.assign(this.save, fresh);
        persistSave(this.save);
        this.applyTheme('light');
        this.closeModal();
        this.engine.startNewRun();
        this.renderConsoleBody(true);
        this.showToast('Save reset cleanly.', 'info');
      }
    };
  }

  private openAboutModal(): void {
    this.openModal(`
      <div class="modal-header">
        <h2 class="modal-title">ℹ About Bastion Core</h2>
        <button class="modal-close" id="m-close">✕</button>
      </div>
      <div class="modal-scroll">
        <div style="text-align:center;padding:6px 0;">
          <img src="./assets/brand/app_icon.png" alt="Bastion Core" style="width:72px;height:72px;border-radius:16px;box-shadow:0 4px 12px rgba(0,0,0,0.22);" />
          <div style="font-family:var(--font-display);font-weight:900;font-size:16px;margin-top:6px;">Bastion Core: Idle Defense</div>
          <div style="font-size:11px;color:var(--text-muted);font-weight:700;">Version 1.0.0 • Crafted by F7 Developer</div>
        </div>
        <p class="justified-copy">Tactical idle fortress defense by F7 Developer. Custom Blender-baked 9-slice controls, clean mechanical SFX without instrumental music, and fair milestone progression with zero paid gacha.</p>
      </div>
      <div class="modal-actions">
        <button class="baked-btn baked-btn-accent" id="ab-back">Back to Settings</button>
      </div>
    `);
    document.getElementById('m-close')!.onclick = () => this.closeModal();
    document.getElementById('ab-back')!.onclick = () => this.openSettingsModal();
  }

  private applyTheme(theme: 'light' | 'dark'): void {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0A1019' : '#E8EEF5');
    nativeService.setStatusBarTheme(theme === 'dark');
  }

  private updateDots(): void {
    this.elDailyDot.style.display = this.canClaimDaily() ? 'block' : 'none';
    this.elAchDot.style.display = this.getClaimableAchievementCount() > 0 ? 'block' : 'none';
  }

  private showToast(msg: string, tone: 'info' | 'gold' | 'warn' = 'info'): void {
    const div = document.createElement('div');
    div.className = `toast-msg ${tone}`;
    div.textContent = msg;
    this.elToasts.appendChild(div);
    setTimeout(() => {
      div.style.opacity = '0';
      div.style.transition = 'opacity 0.25s ease';
      setTimeout(() => div.remove(), 260);
    }, 2600);
  }
}
