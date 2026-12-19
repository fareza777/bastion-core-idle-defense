import {
  BIOMES,
  IN_RUN_UPGRADES,
  SUPER_WEAPONS,
  formatNumber,
  getBossCoinReward,
  getCashPerKill,
  getWaveClearCash,
  getWaveClearCoins,
  getWaveEnemyAtk,
  getWaveEnemyCount,
  getWaveEnemyHp,
  getWorkshopMultiplier,
} from '../config/economy';
import { audioEngine } from '../services/audio';
import { nativeService } from '../services/native';
import { EnemyType, RunSummaryData, SaveData, SuperWeaponId } from '../types/game';
import { SpriteAtlas } from './assets';

interface EnemyEntity {
  active: boolean;
  id: number;
  type: EnemyType;
  isBoss: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  speed: number;
  atk: number;
  animTime: number;
  hitFlash: number;
  stunTimer: number;
  attackCd: number;
  specialCd: number;
  cashValue: number;
}

interface ProjectileEntity {
  active: boolean;
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  damage: number;
  isCrit: boolean;
  knockback: number;
  bouncesLeft: number;
  hitIds: number[];
  kind: 'bullet' | 'drone' | 'missile' | 'enemy_shell';
  targetId: number;
  life: number;
  splashRadius: number;
}

interface ParticleEntity {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  kind: 'spark' | 'smoke' | 'debris' | 'explosion' | 'ring';
  angle: number;
  spin: number;
}

interface FloatingText {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

interface ArcPickup {
  active: boolean;
  sx: number;
  sy: number;
  cx: number;
  cy: number;
  tx: number;
  ty: number;
  t: number;
  duration: number;
  kind: 'cash' | 'coin' | 'blueprint';
}

interface SupplyPod {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  bobPhase: number;
  rewardKind: 'overdrive' | 'cash';
}

interface LaserBeamFx {
  active: boolean;
  angle: number;
  sweepRate: number;
  life: number;
  maxLife: number;
  tickCd: number;
  damagePerTick: number;
}

export interface BattleSnapshot {
  wave: number;
  waveProgress: number; // 0..1
  bossInWaves: number;
  bossActive: boolean;
  bossName: string;
  bossHpRatio: number;
  cash: number;
  runCoins: number;
  runBlueprints: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  dps: number;
  overdriveLeft: number;
  weaponCooldowns: Record<SuperWeaponId, number>;
  weaponMaxCooldowns: Record<SuperWeaponId, number>;
  upgradeLevels: Record<string, number>;
  paused: boolean;
}

export interface BattleCallbacks {
  onHudTick: (snap: BattleSnapshot) => void;
  onWaveCleared: (wave: number, freeUpgradeName: string | null) => void;
  onOfferSecondWind: () => void;
  onRunEnded: (summary: RunSummaryData) => void;
  onToast: (msg: string, tone?: 'info' | 'gold' | 'warn') => void;
  onSaveRequested: () => void;
}

export class BattleEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private atlas: SpriteAtlas;
  private save: SaveData;
  private cb: BattleCallbacks;

  private width = 360;
  private height = 420;
  private dpr = 1;
  private cx = 180;
  private cy = 220;
  private arenaScale = 1;

  // Run state
  public wave = 1;
  public cash = 16; // Immediate first upgrade reachable within 5 seconds!
  public runCoins = 0;
  public runBlueprints = 0;
  public runKills = 0;
  public runBosses = 0;
  public runElapsedSec = 0;
  public upgradeLevels: Record<string, number> = {};
  public paused = false;
  public gameOver = false;
  public reviveUsed = false;

  // Fortress state
  private hp = 120;
  private maxHp = 120;
  private shield = 28;
  private maxShield = 28;
  private shieldHitCooldown = 0;
  private shieldPulse = 0;
  private turretAngle = -Math.PI / 2;
  private turretRecoil = 0;
  private fireTimer = 0;
  private shockwaveTimer = 3.5;
  private muzzleFlash = 0;
  private droneOrbitAngle = 0;
  private droneFireTimers = [0.2, 0.55, 0.9];
  private autoUpgradeTimer = 6;

  // Wave spawner state
  private waveTotalToSpawn = 8;
  private waveSpawned = 0;
  private waveKilled = 0;
  private spawnTimer = 0.4;
  private waveBannerTimer = 0;
  private bossWarningTimer = 0;
  private activeBossId = -1;
  private activeBossName = '';

  // Overdrive & Super Weapons
  private overdriveTimer = 0;
  private supplyPodTimer = 18;
  private supplyPod: SupplyPod = { active: false, x: 0, y: 0, vx: 0, vy: 0, bobPhase: 0, rewardKind: 'overdrive' };
  private weaponCds: Record<SuperWeaponId, number> = {
    orbital_laser: 0,
    missile_barrage: 0,
    emp_shockwave: 0,
    defense_drones: 0,
  };
  private laserFx: LaserBeamFx = { active: false, angle: 0, sweepRate: 0, life: 0, maxLife: 1, tickCd: 0, damagePerTick: 0 };

  // Camera shake & atmospheric dust
  private shakeMag = 0;
  private cloudOffset = 0;
  private nextEntityId = 1;
  private hudSyncTimer = 0;

  // Pre-allocated Object Pools (locked 60 FPS with minimal GC!)
  private enemies: EnemyEntity[] = [];
  private projectiles: ProjectileEntity[] = [];
  private particles: ParticleEntity[] = [];
  private floatTexts: FloatingText[] = [];
  private pickups: ArcPickup[] = [];
  private dustMotes: Array<{ x: number; y: number; r: number; s: number; a: number }> = [];

  private rafId = 0;
  private lastTs = 0;

  constructor(canvas: HTMLCanvasElement, atlas: SpriteAtlas, save: SaveData, cb: BattleCallbacks) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('2D context unavailable');
    this.ctx = context;
    this.atlas = atlas;
    this.save = save;
    this.cb = cb;

    this.initPools();
    this.handleResize();
    this.bindInput();
    this.startNewRun();
  }

  private initPools(): void {
    for (let i = 0; i < 85; i++) {
      this.enemies.push({
        active: false, id: 0, type: 'scout_drone', isBoss: false,
        x: 0, y: 0, vx: 0, vy: 0, angle: 0, radius: 14,
        hp: 10, maxHp: 10, shield: 0, maxShield: 0, speed: 40, atk: 4,
        animTime: 0, hitFlash: 0, stunTimer: 0, attackCd: 0, specialCd: 0, cashValue: 4,
      });
    }
    for (let i = 0; i < 160; i++) {
      this.projectiles.push({
        active: false, x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0,
        damage: 10, isCrit: false, knockback: 0, bouncesLeft: 0, hitIds: [],
        kind: 'bullet', targetId: -1, life: 0, splashRadius: 0,
      });
    }
    for (let i = 0; i < 200; i++) {
      this.particles.push({
        active: false, x: 0, y: 0, vx: 0, vy: 0, size: 4,
        life: 0, maxLife: 0.4, color: '#fff', kind: 'spark', angle: 0, spin: 0,
      });
    }
    for (let i = 0; i < 48; i++) {
      this.floatTexts.push({
        active: false, x: 0, y: 0, vy: -32, text: '', color: '#fff', scale: 1, life: 0, maxLife: 0.7,
      });
    }
    for (let i = 0; i < 42; i++) {
      this.pickups.push({
        active: false, sx: 0, sy: 0, cx: 0, cy: 0, tx: 0, ty: 0, t: 0, duration: 0.65, kind: 'cash',
      });
    }
    for (let i = 0; i < 18; i++) {
      this.dustMotes.push({
        x: Math.random(),
        y: Math.random(),
        r: 1.5 + Math.random() * 2.8,
        s: 0.015 + Math.random() * 0.028,
        a: 0.16 + Math.random() * 0.25,
      });
    }
  }

  public updateAtlas(atlas: SpriteAtlas): void {
    this.atlas = atlas;
  }

  public handleResize(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * this.dpr);
    this.canvas.height = Math.round(rect.height * this.dpr);
    this.cx = this.width * 0.5;
    this.cy = this.height * 0.53;
    this.arenaScale = Math.min(this.width, this.height) / 360;
  }

  private bindInput(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      audioEngine.unlock();
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      // Check Supply Air-Drop Pod tap!
      if (this.supplyPod.active) {
        const dx = px - this.supplyPod.x;
        const dy = py - this.supplyPod.y;
        if (dx * dx + dy * dy <= (34 * this.arenaScale) ** 2) {
          this.collectSupplyPod();
          return;
        }
      }

      // Bonus interactive feedback: tapping an enemy marks priority target & deals micro-pulse!
      for (const en of this.enemies) {
        if (!en.active) continue;
        const dx = px - en.x;
        const dy = py - en.y;
        if (dx * dx + dy * dy <= (en.radius + 16) ** 2) {
          this.spawnRing(en.x, en.y, '#0EA5E9', en.radius + 10);
          break;
        }
      }
    });
  }

  public start(): void {
    if (this.rafId) return;
    this.lastTs = performance.now();
    const loop = (ts: number) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      if (!this.paused && !this.gameOver) {
        const speed = this.save.selectedSpeed || 1;
        this.step(rawDt * speed, rawDt);
      }
      this.render();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public stop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  public startNewRun(): void {
    this.wave = 1;
    this.cash = 16;
    this.runCoins = 0;
    this.runBlueprints = 0;
    this.runKills = 0;
    this.runBosses = 0;
    this.runElapsedSec = 0;
    this.upgradeLevels = {};
    for (const u of IN_RUN_UPGRADES) {
      this.upgradeLevels[u.id] = 0;
    }
    this.gameOver = false;
    this.paused = false;
    this.reviveUsed = false;
    this.overdriveTimer = 0;
    this.supplyPod.active = false;
    this.supplyPodTimer = 16;
    this.laserFx.active = false;
    this.activeBossId = -1;
    this.activeBossName = '';
    this.bossWarningTimer = 0;

    for (const e of this.enemies) e.active = false;
    for (const p of this.projectiles) p.active = false;
    for (const pt of this.particles) pt.active = false;
    for (const ft of this.floatTexts) ft.active = false;
    for (const pk of this.pickups) pk.active = false;

    for (const sw of SUPER_WEAPONS) {
      this.weaponCds[sw.id] = 0;
    }

    this.recalcFortressVitals(true);
    this.beginWave(1);
    this.emitHud();
  }

  public getStatValue(id: string): number {
    const def = IN_RUN_UPGRADES.find((u) => u.id === id);
    if (!def) return 0;
    const lv = this.upgradeLevels[id] || 0;
    const raw = def.baseValue + lv * def.perLevel;

    switch (id) {
      case 'damage':
        return raw * getWorkshopMultiplier(this.save, 'ws_damage');
      case 'fire_rate':
        return Math.min(18, raw * getWorkshopMultiplier(this.save, 'ws_fire_rate'));
      case 'crit_chance':
        return Math.min(85, raw + (this.save.workshopLevels['ws_crit'] || 0) * 0.8);
      case 'crit_mult': {
        const labCrit = 1 + (this.save.labLevels['crit_mastery'] || 0) * 0.18;
        return raw * (1 + (this.save.workshopLevels['ws_crit'] || 0) * 0.06) * labCrit;
      }
      case 'max_hp': {
        const labHp = 1 + (this.save.labLevels['fortress_plating'] || 0) * 0.18;
        return raw * getWorkshopMultiplier(this.save, 'ws_hp') * labHp;
      }
      case 'shield_regen': {
        const labSh = 1 + (this.save.labLevels['fortress_plating'] || 0) * 0.18;
        return raw * getWorkshopMultiplier(this.save, 'ws_shield') * labSh;
      }
      case 'knockback':
        return raw * getWorkshopMultiplier(this.save, 'ws_knockback');
      case 'cash_kill':
        return raw * getWorkshopMultiplier(this.save, 'ws_cash');
      case 'wave_bonus':
        return raw * getWorkshopMultiplier(this.save, 'ws_cash');
      case 'coin_mult': {
        const labCoin = 1 + (this.save.labLevels['coin_foundry'] || 0) * 0.12;
        return raw * getWorkshopMultiplier(this.save, 'ws_coins') * labCoin;
      }
      case 'armor':
        return Math.min(72, raw);
      case 'free_upgrade':
        return Math.min(85, raw);
      case 'bounce_shot':
        return Math.min(90, raw);
      default:
        return raw;
    }
  }

  public getRangePx(): number {
    const pct = this.getStatValue('range') / 100;
    const baseR = Math.min(this.width, this.height) * 0.37;
    return Math.min(Math.max(this.width, this.height) * 0.56, baseR * pct);
  }

  public getFortressVisualTier(): number {
    const wsHp = this.save.workshopLevels['ws_hp'] || 0;
    const wsDmg = this.save.workshopLevels['ws_damage'] || 0;
    const score = wsHp + wsDmg + Math.floor(this.wave / 6);
    if (score >= 16) return 2; // Tier 3 Citadel
    if (score >= 6) return 1; // Tier 2 Reinforced
    return 0; // Tier 1 Outpost Bunker
  }

  public getActiveDroneCount(): number {
    const labDrones = this.save.labLevels['drone_bay'] || 0;
    const swUnlocked = (this.save.superWeaponLevels.defense_drones || 0) > 0 ? 1 : 0;
    return Math.min(3, Math.max(labDrones, swUnlocked));
  }

  public recalcFortressVitals(refill = false): void {
    const prevMaxHp = this.maxHp;
    const prevMaxSh = this.maxShield;
    this.maxHp = this.getStatValue('max_hp');
    this.maxShield = this.getStatValue('shield_regen');
    if (refill) {
      this.hp = this.maxHp;
      this.shield = this.maxShield;
    } else {
      if (this.maxHp > prevMaxHp) this.hp = Math.min(this.maxHp, this.hp + (this.maxHp - prevMaxHp));
      if (this.maxShield > prevMaxSh) this.shield = Math.min(this.maxShield, this.shield + (this.maxShield - prevMaxSh));
    }
  }

  public onUpgradePurchased(id: string): void {
    if (id === 'max_hp' || id === 'shield_regen') {
      this.recalcFortressVitals(false);
    }
    this.spawnRing(this.cx, this.cy, '#0EA5E9', 48 * this.arenaScale);
    this.emitHud();
  }

  public reviveSecondWind(): void {
    this.reviveUsed = true;
    this.paused = false;
    this.gameOver = false;
    this.hp = this.maxHp * 0.65;
    this.shield = this.maxShield;
    // Clear/push back nearby threats with massive shockwave
    this.triggerShockwaveBurst(240 * this.arenaScale, this.getStatValue('damage') * 6, true);
    audioEngine.playEmpShockwave();
    this.cb.onToast('SECOND WIND ACTIVATED! Core Restored!', 'gold');
    this.emitHud();
  }

  public triggerEndRun(): void {
    if (this.gameOver) return;
    this.gameOver = true;
    this.paused = true;

    const tier = this.save.selectedTier;
    const prevBest = this.save.bestWavePerTier[tier] || 1;
    const isNewBestWave = this.wave > prevBest;
    if (isNewBestWave) {
      this.save.bestWavePerTier[tier] = this.wave;
    }
    if (this.wave > this.save.stats.highestWave) {
      this.save.stats.highestWave = this.wave;
    }
    this.save.stats.totalRuns += 1;

    // Update bestCoinsPerHour for offline progression scaling
    const hours = Math.max(0.03, this.runElapsedSec / 3600);
    const cph = this.runCoins / hours;
    if (cph > this.save.bestCoinsPerHour) {
      this.save.bestCoinsPerHour = Math.round(cph);
    }

    // Check tier unlocks
    for (const b of BIOMES) {
      if (this.save.stats.highestWave >= b.unlockWave && b.tier > this.save.highestTierUnlocked) {
        this.save.highestTierUnlocked = b.tier;
      }
    }

    this.cb.onSaveRequested();
    this.cb.onRunEnded({
      tier,
      waveReached: this.wave,
      kills: this.runKills,
      bossesKilled: this.runBosses,
      coinsEarned: this.runCoins,
      blueprintsEarned: this.runBlueprints,
      durationSec: this.runElapsedSec,
      isNewBestWave,
      doubledByAd: false,
    });
  }

  public triggerSuperWeapon(id: SuperWeaponId): boolean {
    const lv = this.save.superWeaponLevels[id] || 0;
    const def = SUPER_WEAPONS.find((w) => w.id === id);
    if (!def || def.passive || lv <= 0) return false;
    if (this.weaponCds[id] > 0 || this.paused || this.gameOver) return false;

    const dmg = this.getStatValue('damage');
    const powerScale = 1 + (lv - 1) * 0.45;
    this.weaponCds[id] = Math.max(10, def.cooldownSec - (lv - 1) * 1.2);

    if (id === 'orbital_laser') {
      const target = this.findNearestEnemy(9999);
      const startAngle = target ? Math.atan2(target.y - this.cy, target.x - this.cx) - 0.55 : -Math.PI * 0.75;
      this.laserFx = {
        active: true,
        angle: startAngle,
        sweepRate: 1.45,
        life: 1.55,
        maxLife: 1.55,
        tickCd: 0,
        damagePerTick: dmg * 2.2 * powerScale,
      };
      audioEngine.playLaser();
      this.addShake(5);
      nativeService.haptic(false, this.save.settings.haptics);
      this.cb.onToast('ORBITAL RAILGUN FIRING!', 'info');
    } else if (id === 'missile_barrage') {
      const count = Math.min(14, 6 + lv * 2);
      const targets = this.enemies.filter((e) => e.active);
      for (let i = 0; i < count; i++) {
        const p = this.allocProjectile();
        if (!p) break;
        const spread = (i / Math.max(1, count - 1) - 0.5) * Math.PI * 1.4;
        const tgt = targets.length > 0 ? targets[i % targets.length] : null;
        p.active = true;
        p.kind = 'missile';
        p.x = this.cx;
        p.y = this.cy;
        p.px = this.cx;
        p.py = this.cy;
        p.vx = Math.cos(spread) * 165;
        p.vy = Math.sin(spread) * 165;
        p.damage = dmg * 4.2 * powerScale;
        p.isCrit = false;
        p.knockback = 28;
        p.bouncesLeft = 0;
        p.hitIds = [];
        p.targetId = tgt ? tgt.id : -1;
        p.life = 3.2;
        p.splashRadius = 46 * this.arenaScale;
      }
      audioEngine.playMissile();
      this.addShake(4);
      nativeService.haptic(false, this.save.settings.haptics);
      this.cb.onToast(`MISSILE BARRAGE (${count}x)!`, 'gold');
    } else if (id === 'emp_shockwave') {
      this.triggerShockwaveBurst(Math.max(this.width, this.height) * 0.75, dmg * 5.2 * powerScale, true);
      audioEngine.playEmpShockwave();
      this.addShake(7);
      nativeService.haptic(false, this.save.settings.haptics);
      this.cb.onToast('EMP SHOCKWAVE DETONATED!', 'info');
    }

    this.emitHud();
    return true;
  }

  private beginWave(w: number): void {
    this.wave = w;
    this.waveKilled = 0;
    this.waveSpawned = 0;
    const isBossWave = w % 10 === 0;
    this.waveTotalToSpawn = isBossWave ? Math.max(5, Math.floor(getWaveEnemyCount(w) * 0.45)) + 1 : getWaveEnemyCount(w);
    this.spawnTimer = 0.35;
    this.waveBannerTimer = 2.0;

    if (isBossWave) {
      this.bossWarningTimer = 2.6;
      audioEngine.playBossWarning();
      this.addShake(6);
      const bossCycle = ((Math.floor(w / 10) - 1) % 3);
      const names = ['GOLIATH DREADNOUGHT', 'VALKYRIE CARRIER', 'AEGIS BEHEMOTH'];
      this.activeBossName = names[bossCycle];
      this.cb.onToast(`WARNING: ${this.activeBossName} APPROACHING!`, 'warn');
    }
  }

  private step(dt: number, realDt: number): void {
    this.runElapsedSec += dt;
    this.cloudOffset += dt * 11;
    if (this.shakeMag > 0) this.shakeMag = Math.max(0, this.shakeMag - realDt * 24);
    if (this.waveBannerTimer > 0) this.waveBannerTimer = Math.max(0, this.waveBannerTimer - realDt);
    if (this.bossWarningTimer > 0) this.bossWarningTimer = Math.max(0, this.bossWarningTimer - realDt);
    if (this.overdriveTimer > 0) this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
    if (this.muzzleFlash > 0) this.muzzleFlash = Math.max(0, this.muzzleFlash - dt * 14);
    if (this.turretRecoil > 0) this.turretRecoil = Math.max(0, this.turretRecoil - dt * 26);
    if (this.shieldPulse > 0) this.shieldPulse = Math.max(0, this.shieldPulse - dt * 4);
    if (this.shieldHitCooldown > 0) this.shieldHitCooldown = Math.max(0, this.shieldHitCooldown - dt);

    // Shield regen
    if (this.shieldHitCooldown <= 0 && this.shield < this.maxShield) {
      this.shield = Math.min(this.maxShield, this.shield + this.maxShield * 0.14 * dt);
    }

    // Super weapon cooldowns
    for (const sw of SUPER_WEAPONS) {
      if (this.weaponCds[sw.id] > 0) {
        this.weaponCds[sw.id] = Math.max(0, this.weaponCds[sw.id] - dt);
      }
    }

    // Auto-Upgrade Lab Bot
    const autoLv = this.save.labLevels['auto_upgrade'] || 0;
    if (autoLv > 0) {
      this.autoUpgradeTimer -= dt;
      if (this.autoUpgradeTimer <= 0) {
        this.autoUpgradeTimer = Math.max(3, 13 - autoLv * 2);
        this.tryAutoBuyCheapest();
      }
    }

    // Supply Air-Drop Pod spawner
    if (!this.supplyPod.active) {
      this.supplyPodTimer -= dt;
      if (this.supplyPodTimer <= 0) {
        this.spawnSupplyPod();
        this.supplyPodTimer = 26 + Math.random() * 14;
      }
    } else {
      this.supplyPod.x += this.supplyPod.vx * dt;
      this.supplyPod.y += this.supplyPod.vy * dt;
      this.supplyPod.bobPhase += dt * 3.5;
      if (this.supplyPod.x < -45 || this.supplyPod.x > this.width + 45 || this.supplyPod.y > this.height + 45) {
        this.supplyPod.active = false;
      }
    }

    // Wave enemy spawning
    if (this.waveSpawned < this.waveTotalToSpawn) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const isBossNow = this.wave % 10 === 0 && this.waveSpawned === 0;
        this.spawnEnemy(isBossNow);
        this.waveSpawned++;
        const pace = Math.max(0.28, 1.15 - this.wave * 0.014);
        this.spawnTimer = isBossNow ? 1.3 : pace * (0.75 + Math.random() * 0.5);
      }
    }

    // Primary Fortress Turret firing
    const fireRate = this.getStatValue('fire_rate') * (this.overdriveTimer > 0 ? 1.85 : 1);
    this.fireTimer -= dt;
    const range = this.getRangePx();
    const primaryTarget = this.findNearestEnemy(range);
    if (primaryTarget) {
      const desiredAngle = Math.atan2(primaryTarget.y - this.cy, primaryTarget.x - this.cx);
      let diff = desiredAngle - this.turretAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.turretAngle += diff * Math.min(1, dt * 16);

      if (this.fireTimer <= 0) {
        this.fireTimer = 1 / Math.max(0.5, fireRate);
        this.firePrimarySalvo(range);
      }
    }

    // Passive Shockwave Pulse Emitter
    const pulseLv = this.upgradeLevels['shockwave'] || 0;
    if (pulseLv > 0) {
      this.shockwaveTimer -= dt;
      if (this.shockwaveTimer <= 0) {
        const near = this.findNearestEnemy(125 * this.arenaScale);
        if (near) {
          this.shockwaveTimer = Math.max(3.0, 7.2 - pulseLv * 0.16);
          const dmg = this.getStatValue('damage') * (1.2 + pulseLv * 0.28);
          this.triggerShockwaveBurst(135 * this.arenaScale, dmg, false);
          audioEngine.playEmpShockwave();
        } else {
          this.shockwaveTimer = 0.5;
        }
      }
    }

    // Orbiting Defense Drones
    const droneCount = this.getActiveDroneCount();
    if (droneCount > 0) {
      this.droneOrbitAngle += dt * 1.35;
      const droneLv = Math.max(1, this.save.superWeaponLevels.defense_drones || 1);
      const orbitR = 54 * this.arenaScale;
      for (let i = 0; i < droneCount; i++) {
        this.droneFireTimers[i] -= dt;
        if (this.droneFireTimers[i] <= 0) {
          const ang = this.droneOrbitAngle + (i * Math.PI * 2) / droneCount;
          const dx = this.cx + Math.cos(ang) * orbitR;
          const dy = this.cy + Math.sin(ang) * orbitR;
          const tgt = this.findNearestEnemy(range * 1.05);
          if (tgt) {
            this.droneFireTimers[i] = Math.max(0.32, 0.85 - droneLv * 0.08);
            this.spawnProjectile(dx, dy, tgt, this.getStatValue('damage') * (0.48 + droneLv * 0.14), false, 6, 0, 'drone');
          } else {
            this.droneFireTimers[i] = 0.25;
          }
        }
      }
    }

    // Active Orbital Laser beam sweep
    if (this.laserFx.active) {
      this.laserFx.life -= dt;
      this.laserFx.angle += this.laserFx.sweepRate * dt;
      this.laserFx.tickCd -= dt;
      if (this.laserFx.tickCd <= 0) {
        this.laserFx.tickCd = 0.08;
        const lx = Math.cos(this.laserFx.angle);
        const ly = Math.sin(this.laserFx.angle);
        for (const en of this.enemies) {
          if (!en.active) continue;
          const ex = en.x - this.cx;
          const ey = en.y - this.cy;
          const proj = ex * lx + ey * ly;
          if (proj > 0) {
            const perp = Math.abs(ex * ly - ey * lx);
            if (perp <= en.radius + 16 * this.arenaScale) {
              this.damageEnemy(en, this.laserFx.damagePerTick, true, 12);
            }
          }
        }
      }
      if (this.laserFx.life <= 0) this.laserFx.active = false;
    }

    // Update Enemies
    let activeEnemyCount = 0;
    let foundBoss = false;
    const coreRadius = 32 * this.arenaScale;

    for (const en of this.enemies) {
      if (!en.active) continue;
      activeEnemyCount++;
      if (en.isBoss) foundBoss = true;

      en.animTime += dt * (en.isBoss ? 3.5 : 8.5);
      if (en.hitFlash > 0) en.hitFlash = Math.max(0, en.hitFlash - dt * 8);
      if (en.stunTimer > 0) {
        en.stunTimer = Math.max(0, en.stunTimer - dt);
        continue;
      }

      const dx = this.cx - en.x;
      const dy = this.cy - en.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;
      en.angle = Math.atan2(ny, nx);

      // Boss special abilities
      if (en.isBoss) {
        en.specialCd -= dt;
        if (en.specialCd <= 0) {
          if (en.type === 'boss_valkyrie') {
            en.specialCd = 5.5;
            this.spawnMiniDroneFromBoss(en.x, en.y);
          } else if (en.type === 'boss_aegis') {
            en.specialCd = 6.5;
            en.shield = Math.min(en.maxShield, en.shield + en.maxShield * 0.35);
            this.spawnRing(en.x, en.y, '#06B6D4', en.radius + 16);
          } else if (en.type === 'boss_goliath') {
            en.specialCd = 3.8;
            this.fireEnemyShell(en);
          }
        }
      }

      // Siege artillery stops at 70% range to shell fortress
      const stopDist = en.type === 'siege_artillery' ? range * 0.72 : coreRadius + en.radius;

      if (dist > stopDist) {
        en.x += (nx * en.speed + en.vx) * dt;
        en.y += (ny * en.speed + en.vy) * dt;
      } else {
        en.x += en.vx * dt;
        en.y += en.vy * dt;
        en.attackCd -= dt;
        if (en.attackCd <= 0) {
          if (en.type === 'siege_artillery') {
            en.attackCd = 2.4;
            this.fireEnemyShell(en);
          } else {
            en.attackCd = en.isBoss ? 1.15 : 0.95;
            this.damageFortress(en.atk, en.isBoss, en);
          }
        }
      }

      // Knockback velocity damping
      en.vx *= Math.pow(0.04, dt);
      en.vy *= Math.pow(0.04, dt);
    }

    if (!foundBoss) this.activeBossId = -1;

    // Update Projectiles
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.px = p.x;
      p.py = p.y;

      if (p.kind === 'missile') {
        const tgt = this.findEnemyById(p.targetId) || this.findNearestEnemy(9999);
        if (tgt) {
          p.targetId = tgt.id;
          const desired = Math.atan2(tgt.y - p.y, tgt.x - p.x);
          const cur = Math.atan2(p.vy, p.vx);
          let diff = desired - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const nextAng = cur + diff * Math.min(1, dt * 8.5);
          const spd = 250 * this.arenaScale;
          p.vx = Math.cos(nextAng) * spd;
          p.vy = Math.sin(nextAng) * spd;
        }
        if (Math.random() < 0.45) {
          this.spawnParticle(p.x, p.y, 0, 0, 3.5, 0.25, 'rgba(203,213,225,0.65)', 'smoke');
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.kind === 'enemy_shell') {
        const dCore = Math.hypot(p.x - this.cx, p.y - this.cy);
        if (dCore <= coreRadius + 6) {
          p.active = false;
          this.spawnExplosion(p.x, p.y, false);
          this.damageFortress(p.damage, false, null);
        }
        continue;
      }

      // Friendly projectile hit test
      let hit = false;
      for (const en of this.enemies) {
        if (!en.active || p.hitIds.includes(en.id)) continue;
        const d = Math.hypot(en.x - p.x, en.y - p.y);
        if (d <= en.radius + 7) {
          hit = true;
          p.hitIds.push(en.id);
          if (p.kind === 'missile') {
            this.spawnExplosion(p.x, p.y, false);
            audioEngine.playExplosion(false);
            for (const other of this.enemies) {
              if (!other.active) continue;
              if (Math.hypot(other.x - p.x, other.y - p.y) <= p.splashRadius + other.radius) {
                this.damageEnemy(other, p.damage, p.isCrit, p.knockback);
              }
            }
            p.active = false;
          } else {
            this.damageEnemy(en, p.damage, p.isCrit, p.knockback);
            if (p.bouncesLeft > 0) {
              const next = this.findNearestEnemy(135 * this.arenaScale, en.x, en.y, p.hitIds);
              if (next) {
                p.bouncesLeft--;
                const ang = Math.atan2(next.y - p.y, next.x - p.x);
                const spd = 430 * this.arenaScale;
                p.vx = Math.cos(ang) * spd;
                p.vy = Math.sin(ang) * spd;
                p.damage *= 0.8;
              } else {
                p.active = false;
              }
            } else {
              p.active = false;
            }
          }
          break;
        }
      }
      if (!hit && (p.x < -60 || p.x > this.width + 60 || p.y < -60 || p.y > this.height + 60)) {
        p.active = false;
      }
    }

    // Update Particles, Floating Text & Arcing HUD Pickups
    for (const pt of this.particles) {
      if (!pt.active) continue;
      pt.life -= dt;
      if (pt.life <= 0) {
        pt.active = false;
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.angle += pt.spin * dt;
    }

    for (const ft of this.floatTexts) {
      if (!ft.active) continue;
      ft.life -= realDt;
      if (ft.life <= 0) {
        ft.active = false;
        continue;
      }
      ft.y += ft.vy * realDt;
    }

    for (const pk of this.pickups) {
      if (!pk.active) continue;
      pk.t += realDt / pk.duration;
      if (pk.t >= 1) {
        pk.active = false;
      }
    }

    // Wave completion check
    if (this.waveSpawned >= this.waveTotalToSpawn && activeEnemyCount === 0) {
      this.completeWave();
    }

    // Throttle HUD DOM updates to ~10 Hz for locked 60 FPS
    this.hudSyncTimer -= realDt;
    if (this.hudSyncTimer <= 0) {
      this.hudSyncTimer = 0.1;
      this.emitHud();
    }
  }

  private completeWave(): void {
    const waveCash = getWaveClearCash(this.wave, this.getStatValue('wave_bonus'));
    const waveCoins = getWaveClearCoins(this.wave, this.save.selectedTier, this.getStatValue('coin_mult'));
    this.cash += waveCash;
    this.runCoins += waveCoins;
    this.save.coins += waveCoins;
    this.save.stats.totalCoinsEarned += waveCoins;

    if (this.wave > (this.save.bestWavePerTier[this.save.selectedTier] || 1)) {
      this.save.bestWavePerTier[this.save.selectedTier] = this.wave;
    }
    if (this.wave > this.save.stats.highestWave) {
      this.save.stats.highestWave = this.wave;
    }

    // Check tier unlocks immediately
    for (const b of BIOMES) {
      if (this.save.stats.highestWave >= b.unlockWave && b.tier > this.save.highestTierUnlocked) {
        this.save.highestTierUnlocked = b.tier;
        this.cb.onToast(`NEW BIOME UNLOCKED: ${b.name}!`, 'gold');
      }
    }

    // Free Upgrade Auto-Fabricator roll
    let freeUpgName: string | null = null;
    if (Math.random() * 100 < this.getStatValue('free_upgrade')) {
      const eligible = IN_RUN_UPGRADES.filter((u) => (this.upgradeLevels[u.id] || 0) < u.maxLevel);
      if (eligible.length > 0) {
        const pick = eligible[Math.floor(Math.random() * eligible.length)];
        this.upgradeLevels[pick.id] = (this.upgradeLevels[pick.id] || 0) + 1;
        this.onUpgradePurchased(pick.id);
        freeUpgName = pick.name;
      }
    }

    this.spawnFloatingText(this.cx, this.cy - 44 * this.arenaScale, `WAVE ${this.wave} CLEAR! +$${formatNumber(waveCash)}`, '#059669', 1.15);
    this.spawnArcPickup(this.cx, this.cy - 20, 'coin');
    audioEngine.playCoin();

    const clearedWave = this.wave;
    this.cb.onWaveCleared(clearedWave, freeUpgName);
    this.cb.onSaveRequested();
    this.beginWave(clearedWave + 1);
    this.emitHud();
  }

  private tryAutoBuyCheapest(): void {
    let bestId = '';
    let bestCost = Infinity;
    for (const def of IN_RUN_UPGRADES) {
      const lv = this.upgradeLevels[def.id] || 0;
      if (lv >= def.maxLevel) continue;
      const cost = Math.floor(def.baseCost * Math.pow(def.costGrowth, lv));
      if (cost <= this.cash && cost < bestCost) {
        bestCost = cost;
        bestId = def.id;
      }
    }
    if (bestId) {
      this.cash -= bestCost;
      this.upgradeLevels[bestId] = (this.upgradeLevels[bestId] || 0) + 1;
      this.save.stats.totalUpgradesBought += 1;
      this.onUpgradePurchased(bestId);
    }
  }

  private firePrimarySalvo(range: number): void {
    const multiCount = Math.floor(this.getStatValue('multi_shot'));
    const candidates = this.enemies
      .filter((e) => e.active && Math.hypot(e.x - this.cx, e.y - this.cy) <= range + e.radius)
      .sort((a, b) => Math.hypot(a.x - this.cx, a.y - this.cy) - Math.hypot(b.x - this.cx, b.y - this.cy));

    if (candidates.length === 0) return;

    const baseDmg = this.getStatValue('damage');
    const critChance = this.getStatValue('crit_chance');
    const critMult = this.getStatValue('crit_mult');
    const kb = this.getStatValue('knockback');
    const bounceChance = this.getStatValue('bounce_shot');

    const count = Math.min(multiCount, candidates.length);
    let anyCrit = false;

    for (let i = 0; i < count; i++) {
      const target = candidates[i];
      const isCrit = Math.random() * 100 < critChance;
      if (isCrit) anyCrit = true;
      const dmg = isCrit ? baseDmg * critMult : baseDmg;
      const bounces = Math.random() * 100 < bounceChance ? 2 : 0;

      // Twin barrel muzzle offset for primary shot
      const barrelSide = i % 2 === 0 ? -5.5 : 5.5;
      const ang = Math.atan2(target.y - this.cy, target.x - this.cx);
      const perpX = -Math.sin(ang) * barrelSide * this.arenaScale;
      const perpY = Math.cos(ang) * barrelSide * this.arenaScale;
      const muzzleX = this.cx + Math.cos(ang) * 24 * this.arenaScale + perpX;
      const muzzleY = this.cy + Math.sin(ang) * 24 * this.arenaScale + perpY;

      this.spawnProjectile(muzzleX, muzzleY, target, dmg, isCrit, kb, bounces, 'bullet');
    }

    this.muzzleFlash = 1.0;
    this.turretRecoil = 5.5 * this.arenaScale;
    audioEngine.playAutocannon(anyCrit);
  }

  private spawnProjectile(
    x: number,
    y: number,
    target: EnemyEntity,
    damage: number,
    isCrit: boolean,
    knockback: number,
    bounces: number,
    kind: 'bullet' | 'drone'
  ): void {
    const p = this.allocProjectile();
    if (!p) return;
    const ang = Math.atan2(target.y - y, target.x - x);
    const spd = (kind === 'bullet' ? 470 : 390) * this.arenaScale;
    p.active = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.px = x;
    p.py = y;
    p.vx = Math.cos(ang) * spd;
    p.vy = Math.sin(ang) * spd;
    p.damage = damage;
    p.isCrit = isCrit;
    p.knockback = knockback;
    p.bouncesLeft = bounces;
    p.hitIds = [];
    p.targetId = target.id;
    p.life = 1.6;
    p.splashRadius = 0;
  }

  private fireEnemyShell(en: EnemyEntity): void {
    const p = this.allocProjectile();
    if (!p) return;
    const ang = Math.atan2(this.cy - en.y, this.cx - en.x);
    const spd = 145 * this.arenaScale;
    p.active = true;
    p.kind = 'enemy_shell';
    p.x = en.x;
    p.y = en.y;
    p.px = en.x;
    p.py = en.y;
    p.vx = Math.cos(ang) * spd;
    p.vy = Math.sin(ang) * spd;
    p.damage = en.atk * 1.15;
    p.isCrit = false;
    p.knockback = 0;
    p.bouncesLeft = 0;
    p.hitIds = [];
    p.targetId = -1;
    p.life = 3.5;
    p.splashRadius = 0;
  }

  private spawnEnemy(isBoss: boolean): void {
    const en = this.enemies.find((e) => !e.active);
    if (!en) return;

    const tier = this.save.selectedTier;
    const baseHp = getWaveEnemyHp(this.wave, tier);
    const baseAtk = getWaveEnemyAtk(this.wave, tier);
    const baseCash = getCashPerKill(this.wave, this.getStatValue('cash_kill'), this.overdriveTimer > 0);

    // Spawn around top & upper sides so enemies approach smoothly into the portrait arena
    const side = isBoss ? 0 : Math.random();
    let sx = this.cx;
    let sy = -28;
    if (isBoss) {
      sx = this.cx + (Math.random() - 0.5) * this.width * 0.25;
      sy = -38;
    } else if (side < 0.48) {
      sx = Math.random() * this.width;
      sy = -22;
    } else if (side < 0.72) {
      sx = -22;
      sy = Math.random() * this.height * 0.85;
    } else if (side < 0.96) {
      sx = this.width + 22;
      sy = Math.random() * this.height * 0.85;
    } else {
      sx = Math.random() * this.width;
      sy = this.height + 22;
    }

    let type: EnemyType = 'scout_drone';
    let hpMult = 0.85;
    let spdMult = 1.12;
    let shieldRatio = 0;
    let cashMult = 1.0;
    let radius = 14 * this.arenaScale;

    if (isBoss) {
      const idx = (Math.floor(this.wave / 10) - 1) % 3;
      if (idx === 0) {
        type = 'boss_goliath';
        hpMult = 13.5;
        spdMult = 0.42;
        shieldRatio = 0.15;
      } else if (idx === 1) {
        type = 'boss_valkyrie';
        hpMult = 16.5;
        spdMult = 0.48;
        shieldRatio = 0.20;
      } else {
        type = 'boss_aegis';
        hpMult = 19.5;
        spdMult = 0.38;
        shieldRatio = 0.45;
      }
      cashMult = 12.0;
      radius = 34 * this.arenaScale;
    } else {
      const r = Math.random();
      if (this.wave >= 12 && r < 0.16) {
        type = 'siege_artillery';
        hpMult = 1.7;
        spdMult = 0.56;
        cashMult = 2.3;
        radius = 18 * this.arenaScale;
      } else if (this.wave >= 7 && r < 0.34) {
        type = 'shielded_tank';
        hpMult = 2.25;
        spdMult = 0.64;
        shieldRatio = 0.42;
        cashMult = 2.0;
        radius = 18 * this.arenaScale;
      } else if (this.wave >= 4 && r < 0.58) {
        type = 'fast_striker';
        hpMult = 0.68;
        spdMult = 1.58;
        cashMult = 1.25;
        radius = 13 * this.arenaScale;
      } else if (this.wave >= 2 && r < 0.78) {
        type = 'armored_crawler';
        hpMult = 1.75;
        spdMult = 0.74;
        cashMult = 1.45;
        radius = 17 * this.arenaScale;
      }
    }

    en.active = true;
    en.id = this.nextEntityId++;
    en.type = type;
    en.isBoss = isBoss;
    en.x = sx;
    en.y = sy;
    en.vx = 0;
    en.vy = 0;
    en.angle = Math.atan2(this.cy - sy, this.cx - sx);
    en.radius = radius;
    en.maxHp = baseHp * hpMult;
    en.hp = en.maxHp;
    en.maxShield = en.maxHp * shieldRatio;
    en.shield = en.maxShield;
    en.speed = 42 * spdMult * this.arenaScale;
    en.atk = baseAtk * (isBoss ? 2.8 : 1);
    en.animTime = Math.random() * 4;
    en.hitFlash = 0;
    en.stunTimer = 0;
    en.attackCd = 0.5;
    en.specialCd = 3.2;
    en.cashValue = Math.max(1, Math.round(baseCash * cashMult));

    if (isBoss) {
      this.activeBossId = en.id;
    }
  }

  private spawnMiniDroneFromBoss(bx: number, by: number): void {
    const en = this.enemies.find((e) => !e.active);
    if (!en) return;
    const baseHp = getWaveEnemyHp(this.wave, this.save.selectedTier);
    en.active = true;
    en.id = this.nextEntityId++;
    en.type = 'scout_drone';
    en.isBoss = false;
    en.x = bx + (Math.random() - 0.5) * 40;
    en.y = by + 20;
    en.vx = 0;
    en.vy = 0;
    en.angle = Math.atan2(this.cy - en.y, this.cx - en.x);
    en.radius = 12 * this.arenaScale;
    en.maxHp = baseHp * 0.55;
    en.hp = en.maxHp;
    en.maxShield = 0;
    en.shield = 0;
    en.speed = 54 * this.arenaScale;
    en.atk = getWaveEnemyAtk(this.wave, this.save.selectedTier) * 0.7;
    en.animTime = 0;
    en.hitFlash = 0;
    en.stunTimer = 0;
    en.attackCd = 0.5;
    en.specialCd = 99;
    en.cashValue = Math.max(1, Math.round(getCashPerKill(this.wave, this.getStatValue('cash_kill'), false) * 0.6));
    this.spawnRing(en.x, en.y, '#F59E0B', 18);
  }

  private damageEnemy(en: EnemyEntity, rawDmg: number, isCrit: boolean, knockback: number): void {
    let dmg = rawDmg;
    if (en.isBoss) {
      const bossLab = 1 + (this.save.labLevels['boss_hunter'] || 0) * 0.22;
      dmg *= bossLab;
    }

    let hitShield = false;
    if (en.shield > 0) {
      hitShield = true;
      const absorbed = Math.min(en.shield, dmg);
      en.shield -= absorbed;
      dmg -= absorbed;
    }

    if (dmg > 0) {
      en.hp -= dmg;
    }
    en.hitFlash = 1.0;

    // Knockback away from fortress (reduced on Mega Bosses so they feel heavy!)
    if (knockback > 0) {
      const dx = en.x - this.cx;
      const dy = en.y - this.cy;
      const d = Math.hypot(dx, dy) || 1;
      const resist = en.isBoss ? 0.14 : en.type === 'shielded_tank' ? 0.45 : 1.0;
      en.vx += (dx / d) * knockback * 3.2 * resist * this.arenaScale;
      en.vy += (dy / d) * knockback * 3.2 * resist * this.arenaScale;
    }

    if (this.save.settings.damageNumbers) {
      const col = hitShield ? '#06B6D4' : isCrit ? '#F59E0B' : '#FFFFFF';
      const label = isCrit ? `${formatNumber(rawDmg)}!` : formatNumber(rawDmg);
      this.spawnFloatingText(en.x + (Math.random() - 0.5) * 14, en.y - en.radius, label, col, isCrit ? 1.18 : 0.88);
    }

    // Impact sparks
    for (let i = 0; i < (isCrit ? 4 : 2); i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 45 + Math.random() * 85;
      this.spawnParticle(en.x, en.y, Math.cos(a) * s, Math.sin(a) * s, 2.5, 0.22, hitShield ? '#38BDF8' : isCrit ? '#FBBF24' : '#FB923C', 'spark');
    }

    audioEngine.playHit(hitShield);

    if (en.hp <= 0) {
      this.killEnemy(en);
    }
  }

  private killEnemy(en: EnemyEntity): void {
    en.active = false;
    this.waveKilled++;
    this.runKills++;
    this.save.stats.totalKills += 1;

    this.cash += en.cashValue;
    this.spawnExplosion(en.x, en.y, en.isBoss);
    audioEngine.playExplosion(en.isBoss);
    this.spawnArcPickup(en.x, en.y, 'cash');

    // Coin drops (12% normal, 100% Boss)
    if (en.isBoss) {
      this.runBosses++;
      this.save.stats.bossesDefeated += 1;
      const bossCoins = getBossCoinReward(this.wave, this.save.selectedTier, this.getStatValue('coin_mult'));
      this.runCoins += bossCoins;
      this.save.coins += bossCoins;
      this.save.stats.totalCoinsEarned += bossCoins;

      // Guaranteed Blueprint Drop on every Mega Boss kill!
      const bpGain = 1 + (Math.random() < (this.save.labLevels['boss_hunter'] || 0) * 0.08 ? 1 : 0);
      this.runBlueprints += bpGain;
      this.save.blueprints += bpGain;

      for (let i = 0; i < 4; i++) this.spawnArcPickup(en.x, en.y, 'coin');
      this.spawnArcPickup(en.x, en.y, 'blueprint');
      this.addShake(10);
      nativeService.haptic(false, this.save.settings.haptics);
      this.cb.onToast(`MEGA BOSS DESTROYED! +${formatNumber(bossCoins)} Coins & +${bpGain} Blueprint!`, 'gold');
    } else if (Math.random() < 0.13) {
      const biome = BIOMES.find((b) => b.tier === this.save.selectedTier) || BIOMES[0];
      const drop = Math.max(1, Math.ceil((1 + 0.14 * this.wave) * biome.coinMultiplier * this.getStatValue('coin_mult')));
      this.runCoins += drop;
      this.save.coins += drop;
      this.save.stats.totalCoinsEarned += drop;
      this.spawnArcPickup(en.x, en.y, 'coin');
    }
  }

  private damageFortress(rawAtk: number, fromBoss: boolean, attacker: EnemyEntity | null): void {
    const armorPct = this.getStatValue('armor') / 100;
    let dmg = Math.max(1, rawAtk * (1 - armorPct));
    this.shieldHitCooldown = 2.6;

    // Thorns reflection
    const thornsPct = this.getStatValue('thorns') / 100;
    if (attacker && attacker.active && thornsPct > 0) {
      this.damageEnemy(attacker, rawAtk * thornsPct * 2.5, false, 16);
    }

    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, dmg);
      this.shield -= absorbed;
      dmg -= absorbed;
      this.shieldPulse = 1.0;
    }

    if (dmg > 0) {
      this.hp = Math.max(0, this.hp - dmg);
      this.addShake(fromBoss ? 8 : 3.2);
      if (this.save.settings.damageNumbers) {
        this.spawnFloatingText(this.cx, this.cy - 22, `-${formatNumber(dmg)}`, '#EF4444', 0.95);
      }
    }

    if (this.hp <= 0 && !this.gameOver) {
      if (!this.reviveUsed) {
        this.paused = true;
        this.emitHud();
        this.cb.onOfferSecondWind();
      } else {
        this.triggerEndRun();
      }
    }
  }

  private triggerShockwaveBurst(radius: number, dmg: number, stun: boolean): void {
    this.spawnRing(this.cx, this.cy, stun ? '#06B6D4' : '#38BDF8', radius);
    for (const en of this.enemies) {
      if (!en.active) continue;
      if (Math.hypot(en.x - this.cx, en.y - this.cy) <= radius + en.radius) {
        if (stun) {
          en.stunTimer = en.isBoss ? 1.1 : 2.5;
          en.shield = 0;
        }
        this.damageEnemy(en, dmg, false, stun ? 55 : 38);
      }
    }
  }

  private spawnSupplyPod(): void {
    const fromLeft = Math.random() < 0.5;
    this.supplyPod = {
      active: true,
      x: fromLeft ? -24 : this.width + 24,
      y: this.height * (0.18 + Math.random() * 0.24),
      vx: (fromLeft ? 1 : -1) * (36 + Math.random() * 14) * this.arenaScale,
      vy: 8 * this.arenaScale,
      bobPhase: 0,
      rewardKind: Math.random() < 0.55 ? 'overdrive' : 'cash',
    };
  }

  private collectSupplyPod(): void {
    const pod = this.supplyPod;
    pod.active = false;
    this.save.stats.supplyPodsCollected += 1;
    audioEngine.playCoin();
    nativeService.haptic(false, this.save.settings.haptics);
    this.spawnRing(pod.x, pod.y, '#10B981', 42 * this.arenaScale);

    if (pod.rewardKind === 'overdrive') {
      this.overdriveTimer = 30;
      this.spawnFloatingText(pod.x, pod.y, 'OVERDRIVE 30s!', '#F59E0B', 1.2);
      this.cb.onToast('SUPPLY POD: 30s OVERDRIVE FRENZY (+85% Fire Rate & +50% Cash)!', 'gold');
    } else {
      const burst = Math.round(getWaveClearCash(this.wave, this.getStatValue('wave_bonus')) * 1.6);
      this.cash += burst;
      this.spawnFloatingText(pod.x, pod.y, `+$${formatNumber(burst)}`, '#10B981', 1.2);
      this.cb.onToast(`SUPPLY POD: +$${formatNumber(burst)} Tactical Cash!`, 'info');
    }
    this.emitHud();
  }

  private spawnExplosion(x: number, y: number, isBoss: boolean): void {
    const p = this.allocParticle();
    if (p) {
      p.active = true;
      p.kind = 'explosion';
      p.x = x;
      p.y = y;
      p.vx = 0;
      p.vy = 0;
      p.size = (isBoss ? 86 : 38) * this.arenaScale;
      p.life = isBoss ? 0.52 : 0.32;
      p.maxLife = p.life;
      p.color = '#F97316';
      p.angle = Math.random() * Math.PI * 2;
      p.spin = 0;
    }
    const debrisCount = isBoss ? 18 : 6;
    for (let i = 0; i < debrisCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (40 + Math.random() * (isBoss ? 150 : 85)) * this.arenaScale;
      this.spawnParticle(x, y, Math.cos(a) * spd, Math.sin(a) * spd, isBoss ? 4.5 : 2.8, 0.38 + Math.random() * 0.25, i % 2 === 0 ? '#F97316' : '#334155', 'debris');
    }
  }

  private spawnRing(x: number, y: number, color: string, maxRadius: number): void {
    const p = this.allocParticle();
    if (!p) return;
    p.active = true;
    p.kind = 'ring';
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = 0;
    p.size = maxRadius;
    p.life = 0.34;
    p.maxLife = 0.34;
    p.color = color;
    p.angle = 0;
    p.spin = 0;
  }

  private spawnParticle(x: number, y: number, vx: number, vy: number, size: number, life: number, color: string, kind: ParticleEntity['kind']): void {
    const p = this.allocParticle();
    if (!p) return;
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.size = size;
    p.life = life;
    p.maxLife = life;
    p.color = color;
    p.kind = kind;
    p.angle = Math.random() * Math.PI * 2;
    p.spin = (Math.random() - 0.5) * 10;
  }

  private spawnFloatingText(x: number, y: number, text: string, color: string, scale: number): void {
    const ft = this.floatTexts.find((f) => !f.active);
    if (!ft) return;
    ft.active = true;
    ft.x = x;
    ft.y = y;
    ft.vy = -34;
    ft.text = text;
    ft.color = color;
    ft.scale = scale;
    ft.life = 0.72;
    ft.maxLife = 0.72;
  }

  private spawnArcPickup(x: number, y: number, kind: ArcPickup['kind']): void {
    const pk = this.pickups.find((p) => !p.active);
    if (!pk) return;
    pk.active = true;
    pk.sx = x;
    pk.sy = y;
    pk.tx = kind === 'cash' ? this.width * 0.36 : this.width * 0.62;
    pk.ty = 26;
    pk.cx = (x + pk.tx) * 0.5 + (Math.random() - 0.5) * 90;
    pk.cy = Math.min(y, pk.ty) - 45;
    pk.t = 0;
    pk.duration = 0.58 + Math.random() * 0.16;
    pk.kind = kind;
  }

  private allocProjectile(): ProjectileEntity | undefined {
    return this.projectiles.find((p) => !p.active);
  }

  private allocParticle(): ParticleEntity | undefined {
    return this.particles.find((p) => !p.active);
  }

  private findEnemyById(id: number): EnemyEntity | null {
    if (id < 0) return null;
    for (const e of this.enemies) {
      if (e.active && e.id === id) return e;
    }
    return null;
  }

  private findNearestEnemy(maxDist: number, ox = this.cx, oy = this.cy, excludeIds: number[] = []): EnemyEntity | null {
    let best: EnemyEntity | null = null;
    let bestD = maxDist;
    for (const e of this.enemies) {
      if (!e.active || excludeIds.includes(e.id)) continue;
      const d = Math.hypot(e.x - ox, e.y - oy) - e.radius;
      if (d <= bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private addShake(mag: number): void {
    if (!this.save.settings.screenShake) return;
    this.shakeMag = Math.min(12, Math.max(this.shakeMag, mag));
  }

  public getSnapshot(): BattleSnapshot {
    const boss = this.findEnemyById(this.activeBossId);
    const dmg = this.getStatValue('damage');
    const fr = this.getStatValue('fire_rate') * (this.overdriveTimer > 0 ? 1.85 : 1);
    const cc = this.getStatValue('crit_chance') / 100;
    const cm = this.getStatValue('crit_mult');
    const multi = Math.floor(this.getStatValue('multi_shot'));
    const dps = dmg * fr * (1 + cc * (cm - 1)) * (1 + (multi - 1) * 0.65);

    const maxCds: Record<SuperWeaponId, number> = {
      orbital_laser: 24,
      missile_barrage: 20,
      emp_shockwave: 28,
      defense_drones: 0,
    };
    for (const sw of SUPER_WEAPONS) {
      const lv = Math.max(1, this.save.superWeaponLevels[sw.id] || 1);
      maxCds[sw.id] = sw.passive ? 0 : Math.max(10, sw.cooldownSec - (lv - 1) * 1.2);
    }

    return {
      wave: this.wave,
      waveProgress: Math.min(1, this.waveKilled / Math.max(1, this.waveTotalToSpawn)),
      bossInWaves: this.wave % 10 === 0 ? 0 : 10 - (this.wave % 10),
      bossActive: Boolean(boss),
      bossName: boss ? this.activeBossName : '',
      bossHpRatio: boss ? Math.max(0, (boss.hp + boss.shield) / Math.max(1, boss.maxHp + boss.maxShield)) : 0,
      cash: this.cash,
      runCoins: this.runCoins,
      runBlueprints: this.runBlueprints,
      hp: this.hp,
      maxHp: this.maxHp,
      shield: this.shield,
      maxShield: this.maxShield,
      dps,
      overdriveLeft: this.overdriveTimer,
      weaponCooldowns: { ...this.weaponCds },
      weaponMaxCooldowns: maxCds,
      upgradeLevels: { ...this.upgradeLevels },
      paused: this.paused,
    };
  }

  private emitHud(): void {
    this.cb.onHudTick(this.getSnapshot());
  }

  // ==================== RENDERING (60 FPS LAYERED SPRITE PIPELINE) ====================

  private render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Subtle camera shake on Boss hits / explosions
    if (this.shakeMag > 0.2) {
      ctx.translate((Math.random() - 0.5) * this.shakeMag, (Math.random() - 0.5) * this.shakeMag);
    }

    const biome = BIOMES.find((b) => b.tier === this.save.selectedTier) || BIOMES[0];
    const isDark = this.save.settings.theme === 'dark';

    // 1. Layered Outpost Arena Background (cover crop centered on landing pad!)
    const bgImg = biome.bgAsset === 'dusk' ? this.atlas.bgDusk : this.atlas.bgDaylight;
    if (bgImg) {
      const scale = Math.max(this.width / bgImg.width, this.height / bgImg.height);
      const dw = bgImg.width * scale;
      const dh = bgImg.height * scale;
      ctx.drawImage(bgImg, (this.width - dw) * 0.5, (this.height - dh) * 0.5 + this.height * 0.03, dw, dh);
      if (biome.tintOverlay !== 'rgba(255, 250, 235, 0.0)') {
        ctx.fillStyle = biome.tintOverlay;
        ctx.fillRect(0, 0, this.width, this.height);
      }
      if (isDark) {
        ctx.fillStyle = 'rgba(11, 18, 30, 0.34)';
        ctx.fillRect(0, 0, this.width, this.height);
      }
    } else {
      ctx.fillStyle = isDark ? '#141D2B' : '#E7DEC8';
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // 2. Ambient atmospheric drifting dust / cloud wisps
    ctx.save();
    for (const d of this.dustMotes) {
      const x = ((d.x * this.width + this.cloudOffset * d.s * 30) % (this.width + 40)) - 20;
      const y = ((d.y * this.height + this.cloudOffset * d.s * 12) % (this.height + 40)) - 20;
      ctx.fillStyle = isDark ? `rgba(148, 184, 220, ${d.a * 0.45})` : `rgba(255, 255, 255, ${d.a})`;
      ctx.beginPath();
      ctx.arc(x, y, d.r * this.arenaScale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 3. Tactical Engagement Range Ring
    const range = this.getRangePx();
    ctx.save();
    ctx.strokeStyle = this.overdriveTimer > 0 ? 'rgba(245, 158, 11, 0.58)' : 'rgba(14, 165, 233, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(this.cx, this.cy, range, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = this.overdriveTimer > 0 ? 'rgba(245, 158, 11, 0.05)' : 'rgba(14, 165, 233, 0.045)';
    ctx.fill();
    ctx.restore();

    // 4. Bastion Core Fortress + Modular Attachments
    this.renderFortress(ctx);

    // 5. Enemies & Mega Bosses
    this.renderEnemies(ctx);

    // 6. Orbital Railgun Laser Sweep
    if (this.laserFx.active) {
      this.renderOrbitalLaser(ctx);
    }

    // 7. Projectiles & Trails
    this.renderProjectiles(ctx);

    // 8. Particles, Shockwave Rings & 4-Frame Explosions
    this.renderParticles(ctx);

    // 9. Supply Air-Drop Pod (Tappable!)
    if (this.supplyPod.active) {
      this.renderSupplyPod(ctx);
    }

    // 10. Arcing Coins / Cash / Blueprints flying to HUD
    this.renderArcPickups(ctx);

    // 11. Floating Damage / Crit / Wave Numbers
    this.renderFloatingTexts(ctx);

    // 12. Boss Warning Strobe Overlay
    if (this.bossWarningTimer > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(this.bossWarningTimer * 18);
      ctx.fillStyle = `rgba(220, 38, 38, ${0.14 * pulse})`;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(0, this.height * 0.24 - 22, this.width, 44);
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, this.height * 0.24 - 22);
      ctx.lineTo(this.width, this.height * 0.24 - 22);
      ctx.moveTo(0, this.height * 0.24 + 22);
      ctx.lineTo(this.width, this.height * 0.24 + 22);
      ctx.stroke();
      ctx.fillStyle = '#FCA5A5';
      ctx.font = `800 ${Math.round(13 * this.arenaScale)}px "Space Grotesk", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`⚠ MEGA BOSS INBOUND: ${this.activeBossName}`, this.cx, this.height * 0.24);
      ctx.restore();
    }

    ctx.restore();
  }

  private renderFortress(ctx: CanvasRenderingContext2D): void {
    const s = this.arenaScale;
    const baseSize = 72 * s;

    // Ground contact shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.beginPath();
    ctx.ellipse(this.cx, this.cy + 5 * s, baseSize * 0.48, baseSize * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Shockwave Ring Emitter attachment (under chassis when Pulse Lv>=1 or EMP unlocked)
    if ((this.upgradeLevels['shockwave'] || 0) > 0 || (this.save.superWeaponLevels.emp_shockwave || 0) > 0) {
      if (this.atlas.turrets) {
        const emSize = 84 * s;
        ctx.save();
        ctx.translate(this.cx, this.cy);
        ctx.rotate(this.runElapsedSec * 0.35);
        // Row 2 Cell 3 = (2*192, 192)
        ctx.drawImage(this.atlas.turrets, 384, 192, 192, 192, -emSize * 0.5, -emSize * 0.5, emSize, emSize);
        ctx.restore();
      }
    }

    // Core Fortress Chassis (Evolves Tier 1 -> 2 -> 3!)
    const tierIdx = this.getFortressVisualTier();
    if (this.atlas.fortressTiers) {
      ctx.drawImage(
        this.atlas.fortressTiers,
        tierIdx * 256, 0, 256, 256,
        this.cx - baseSize * 0.5, this.cy - baseSize * 0.5, baseSize, baseSize
      );
    } else {
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, 28 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // Side-mounted Homing Missile Pod (visibly attaches when unlocked!)
    if ((this.save.superWeaponLevels.missile_barrage || 0) > 0 && this.atlas.turrets) {
      const mSize = 30 * s;
      ctx.save();
      ctx.translate(this.cx - 26 * s, this.cy + 6 * s);
      ctx.drawImage(this.atlas.turrets, 384, 0, 192, 192, -mSize * 0.5, -mSize * 0.5, mSize, mSize);
      ctx.restore();
    }

    // Side-mounted Railgun Laser Module (visibly attaches when unlocked!)
    if ((this.save.superWeaponLevels.orbital_laser || 0) > 0 && this.atlas.turrets) {
      const rSize = 32 * s;
      ctx.save();
      ctx.translate(this.cx + 26 * s, this.cy + 6 * s);
      ctx.drawImage(this.atlas.turrets, 192, 0, 192, 192, -rSize * 0.5, -rSize * 0.5, rSize, rSize);
      ctx.restore();
    }

    // Primary Rotating Twin Autocannon Turret (sprite faces UP -> rotate by turretAngle + PI/2)
    ctx.save();
    ctx.translate(this.cx, this.cy);
    ctx.rotate(this.turretAngle + Math.PI / 2);
    const tSize = 54 * s;
    const recoilY = this.turretRecoil;
    if (this.atlas.turrets) {
      ctx.drawImage(this.atlas.turrets, 0, 0, 192, 192, -tSize * 0.5, -tSize * 0.54 + recoilY, tSize, tSize);
    } else {
      ctx.fillStyle = '#0EA5E9';
      ctx.fillRect(-8 * s, -22 * s + recoilY, 16 * s, 32 * s);
    }

    // Twin Muzzle Flashes
    if (this.muzzleFlash > 0.05) {
      ctx.globalAlpha = this.muzzleFlash;
      ctx.fillStyle = this.overdriveTimer > 0 ? '#FBBF24' : '#38BDF8';
      for (const ox of [-6 * s, 6 * s]) {
        ctx.beginPath();
        ctx.arc(ox, -25 * s + recoilY, 6.5 * s * this.muzzleFlash, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ox, -25 * s + recoilY, 3 * s * this.muzzleFlash, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = this.overdriveTimer > 0 ? '#FBBF24' : '#38BDF8';
      }
    }
    ctx.restore();

    // Energy Shield Dome around Core
    if (this.shield > 0.5) {
      const ratio = Math.min(1, this.shield / Math.max(1, this.maxShield));
      const shR = 44 * s;
      ctx.save();
      ctx.strokeStyle = `rgba(14, 165, 233, ${0.35 + ratio * 0.35 + this.shieldPulse * 0.3})`;
      ctx.lineWidth = 2.2 + this.shieldPulse * 2;
      ctx.fillStyle = `rgba(56, 189, 248, ${0.08 + this.shieldPulse * 0.16})`;
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, shR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Orbiting Defense Drones (1-3 physical drones!)
    const droneCount = this.getActiveDroneCount();
    if (droneCount > 0) {
      const orbitR = 54 * s;
      const dSize = 26 * s;
      for (let i = 0; i < droneCount; i++) {
        const ang = this.droneOrbitAngle + (i * Math.PI * 2) / droneCount;
        const dx = this.cx + Math.cos(ang) * orbitR;
        const dy = this.cy + Math.sin(ang) * orbitR;
        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(ang + Math.PI / 2);
        if (this.atlas.turrets) {
          ctx.drawImage(this.atlas.turrets, 0, 192, 192, 192, -dSize * 0.5, -dSize * 0.5, dSize, dSize);
        } else {
          ctx.fillStyle = '#0EA5E9';
          ctx.beginPath();
          ctx.arc(0, 0, 7 * s, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  private renderEnemies(ctx: CanvasRenderingContext2D): void {
    for (const en of this.enemies) {
      if (!en.active) continue;

      // Ground shadow
      ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
      ctx.beginPath();
      ctx.ellipse(en.x, en.y + en.radius * 0.35, en.radius * 0.85, en.radius * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();

      const sheet = this.atlas.enemies[en.type];
      const drawSize = en.radius * (en.isBoss ? 2.5 : 2.35);

      ctx.save();
      ctx.translate(en.x, en.y);
      // Regular enemies face RIGHT (+X) in sprite sheet -> rotate by en.angle
      // Bosses face DOWN (+Y) in sprite sheet -> rotate by en.angle - PI/2
      ctx.rotate(en.isBoss ? en.angle - Math.PI / 2 : en.angle);

      if (sheet) {
        const frames = en.isBoss ? 2 : 4;
        const cell = en.isBoss ? 256 : 128;
        const fIdx = Math.floor(en.animTime) % frames;
        ctx.drawImage(sheet, fIdx * cell, 0, cell, cell, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      } else {
        ctx.fillStyle = en.isBoss ? '#DC2626' : '#EF4444';
        ctx.beginPath();
        ctx.arc(0, 0, en.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp hit-flash overlay
      if (en.hitFlash > 0.05) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(255, 255, 255, ${en.hitFlash * 0.6})`;
        ctx.beginPath();
        ctx.arc(0, 0, en.radius * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }

      // EMP Stun electric ring
      if (en.stunTimer > 0) {
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, en.radius + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      // Compact HP & Shield micro-bar for damaged enemies / bosses
      if (en.hp < en.maxHp || en.shield > 0 || en.isBoss) {
        const bw = en.isBoss ? 64 * this.arenaScale : 26 * this.arenaScale;
        const bh = en.isBoss ? 6 : 3.5;
        const bx = en.x - bw * 0.5;
        const by = en.y - en.radius - (en.isBoss ? 12 : 8);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = en.isBoss ? '#EF4444' : '#F43F5E';
        ctx.fillRect(bx, by, bw * Math.max(0, en.hp / Math.max(1, en.maxHp)), bh);
        if (en.maxShield > 0 && en.shield > 0) {
          ctx.fillStyle = '#38BDF8';
          ctx.fillRect(bx, by - 3, bw * Math.max(0, en.shield / en.maxShield), 2.5);
        }
      }
    }
  }

  private renderOrbitalLaser(ctx: CanvasRenderingContext2D): void {
    const len = Math.max(this.width, this.height);
    const alpha = Math.min(1, this.laserFx.life / 0.35);
    ctx.save();
    ctx.translate(this.cx, this.cy);
    ctx.rotate(this.laserFx.angle);
    ctx.globalAlpha = alpha;
    // Outer cyan glow
    ctx.fillStyle = 'rgba(14, 165, 233, 0.42)';
    ctx.fillRect(16, -15 * this.arenaScale, len, 30 * this.arenaScale);
    // Mid bright plasma
    ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.fillRect(16, -7 * this.arenaScale, len, 14 * this.arenaScale);
    // White-hot core
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(16, -2.5 * this.arenaScale, len, 5 * this.arenaScale);
    ctx.restore();
  }

  private renderProjectiles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      ctx.save();
      if (p.kind === 'enemy_shell') {
        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.5 * this.arenaScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FCA5A5';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (p.kind === 'missile') {
        const ang = Math.atan2(p.vy, p.vx);
        ctx.translate(p.x, p.y);
        ctx.rotate(ang);
        ctx.fillStyle = '#F59E0B';
        ctx.fillRect(-7 * this.arenaScale, -2.6 * this.arenaScale, 12 * this.arenaScale, 5.2 * this.arenaScale);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(2 * this.arenaScale, -1.6 * this.arenaScale, 4 * this.arenaScale, 3.2 * this.arenaScale);
      } else {
        // Bright tracer trail + luminous bolt
        ctx.strokeStyle = p.isCrit ? '#F59E0B' : p.kind === 'drone' ? '#22D3EE' : '#0EA5E9';
        ctx.lineWidth = (p.isCrit ? 3.8 : 2.6) * this.arenaScale;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.px, p.py);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(p.x, p.y, (p.isCrit ? 3.2 : 2.1) * this.arenaScale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private renderParticles(ctx: CanvasRenderingContext2D): void {
    for (const pt of this.particles) {
      if (!pt.active) continue;
      const t = 1 - pt.life / pt.maxLife;
      ctx.save();
      if (pt.kind === 'explosion') {
        if (this.atlas.vfx) {
          const frame = Math.min(3, Math.floor(t * 4));
          ctx.translate(pt.x, pt.y);
          ctx.rotate(pt.angle);
          ctx.globalAlpha = Math.max(0, 1 - t * 0.45);
          ctx.drawImage(this.atlas.vfx, frame * 128, 0, 128, 128, -pt.size * 0.5, -pt.size * 0.5, pt.size, pt.size);
        } else {
          ctx.globalAlpha = 1 - t;
          ctx.fillStyle = '#F97316';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.size * 0.4 * (0.4 + t), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (pt.kind === 'ring') {
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = Math.max(1.5, 4.5 * (1 - t));
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * (0.15 + 0.85 * t), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.fillStyle = pt.color;
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle);
        ctx.fillRect(-pt.size * 0.5, -pt.size * 0.5, pt.size, pt.size);
      }
      ctx.restore();
    }
  }

  private renderSupplyPod(ctx: CanvasRenderingContext2D): void {
    const pod = this.supplyPod;
    const bob = Math.sin(pod.bobPhase) * 4 * this.arenaScale;
    const sz = 44 * this.arenaScale;
    const py = pod.y + bob;

    ctx.save();
    // Pulsing green/gold callout beacon ring so player immediately spots it!
    const pulse = 0.5 + 0.5 * Math.sin(pod.bobPhase * 2);
    ctx.strokeStyle = pod.rewardKind === 'overdrive' ? `rgba(245, 158, 11, ${0.45 + pulse * 0.5})` : `rgba(16, 185, 129, ${0.45 + pulse * 0.5})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(pod.x, py, 24 * this.arenaScale + pulse * 5, 0, Math.PI * 2);
    ctx.stroke();

    if (this.atlas.turrets) {
      // Row 2 Cell 2 = (192, 192)
      ctx.drawImage(this.atlas.turrets, 192, 192, 192, 192, pod.x - sz * 0.5, py - sz * 0.5, sz, sz);
    }
    ctx.fillStyle = '#0F172A';
    ctx.font = `800 ${Math.round(9 * this.arenaScale)}px "Space Grotesk", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('TAP!', pod.x, py + sz * 0.62);
    ctx.restore();
  }

  private renderArcPickups(ctx: CanvasRenderingContext2D): void {
    for (const pk of this.pickups) {
      if (!pk.active) continue;
      const u = 1 - pk.t;
      const x = u * u * pk.sx + 2 * u * pk.t * pk.cx + pk.t * pk.t * pk.tx;
      const y = u * u * pk.sy + 2 * u * pk.t * pk.cy + pk.t * pk.t * pk.ty;
      ctx.save();
      if (pk.kind === 'coin' && this.atlas.vfx) {
        const sz = 18 * this.arenaScale;
        ctx.drawImage(this.atlas.vfx, 256, 128, 128, 128, x - sz * 0.5, y - sz * 0.5, sz, sz);
      } else if (pk.kind === 'blueprint' && this.atlas.vfx) {
        const sz = 22 * this.arenaScale;
        ctx.drawImage(this.atlas.vfx, 384, 128, 128, 128, x - sz * 0.5, y - sz * 0.5, sz, sz);
      } else {
        ctx.fillStyle = '#10B981';
        ctx.beginPath();
        ctx.arc(x, y, 4.2 * this.arenaScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ECFDF5';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private renderFloatingTexts(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ft of this.floatTexts) {
      if (!ft.active) continue;
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.6);
      ctx.globalAlpha = alpha;
      const px = Math.round(12 * ft.scale * this.arenaScale);
      ctx.font = `800 ${px}px "Space Grotesk", system-ui, sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }
}
