import {
  BIOMES,
  IN_RUN_UPGRADES,
  SUPER_WEAPONS,
  TACTICAL_PERKS,
  formatNumber,
  getBossCoinReward,
  getCashPerKill,
  getPostMortemHint,
  getWaveClearCash,
  getWaveClearCoins,
  getWaveEnemyAtk,
  getWaveEnemyCount,
  getWaveEnemyHp,
  getWorkshopMultiplier,
} from '../config/economy';
import { audioEngine } from '../services/audio';
import { nativeService } from '../services/native';
import {
  BountyState,
  EnemyType,
  KillerCategory,
  RunSummaryData,
  SaveData,
  SuperWeaponId,
  TacticalPerkDef,
  TargetPriority,
} from '../types/game';
import { SpriteAtlas } from './assets';
import { Ease, SpringValue, clamp01 } from './tween';

interface EnemyEntity {
  active: boolean;
  id: number;
  type: EnemyType;
  isBoss: boolean;
  isElite: boolean;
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
  spawnAge: number;
  hitFlash: number;
  stunTimer: number;
  attackCd: number;
  specialCd: number;
  telegraphTimer: number;
  exposedTimer: number;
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
  evoTier: number; // 0 = cyan, 1 = amber plasma, 2 = hyper-rail electric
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
  kind: 'spark' | 'smoke' | 'debris' | 'explosion' | 'ring' | 'casing' | 'scorch' | 'trail';
  angle: number;
  spin: number;
}

interface BounceArcFx {
  active: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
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
  spawnAge: number;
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

interface ShieldRipple {
  active: boolean;
  angle: number;
  life: number;
  maxLife: number;
}

export interface BattleSnapshot {
  wave: number;
  waveProgress: number;
  bossInWaves: number;
  bossActive: boolean;
  bossName: string;
  bossHpRatio: number;
  bossExposed: boolean;
  cash: number;
  runCoins: number;
  runBlueprints: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  dps: number;
  overdriveLeft: number;
  overchargePct: number; // 0..100
  thermalActiveLeft: number;
  killStreak: number;
  targetPriority: TargetPriority;
  activePerksCount: number;
  weaponCooldowns: Record<SuperWeaponId, number>;
  weaponMaxCooldowns: Record<SuperWeaponId, number>;
  upgradeLevels: Record<string, number>;
  paused: boolean;
}

export interface BattleCallbacks {
  onHudTick: (snap: BattleSnapshot) => void;
  onPickupArrived?: (kind: 'cash' | 'coin' | 'blueprint') => void;
  onBountyEvent?: (kind: BountyState['kind'], amount: number) => void;
  onOfferTacticalPerks?: (options: TacticalPerkDef[], wave: number) => void;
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
  public cash = 16;
  public runCoins = 0;
  public runBlueprints = 0;
  public runKills = 0;
  public runBosses = 0;
  public runElapsedSec = 0;
  public upgradeLevels: Record<string, number> = {};
  public targetPriority: TargetPriority = 'nearest';
  public paused = false;
  public gameOver = false;
  public reviveUsed = false;
  private lastKillerCategory: KillerCategory = 'heavy';

  // In-Run Tactical Perks (stacking bonuses chosen every 5 waves)
  private perkBonuses: Record<TacticalPerkDef['stat'], number> = {
    damage: 0,
    crit_dmg: 0,
    knockback: 0,
    shield_regen: 0,
    cash_kill: 0,
    bounce: 0,
    boss_dmg: 0,
    fire_rate: 0,
  };
  private activePerksCount = 0;

  // Fortress state & Spring Tweens
  private hp = 120;
  private maxHp = 120;
  private shield = 28;
  private maxShield = 28;
  private shieldHitCooldown = 0;
  private shieldPulse = 0;
  private repairFlash = 0;
  private turretAngle = -Math.PI / 2;
  private recoilSpring = new SpringValue(0, 420, 22);
  private coreScaleSpring = new SpringValue(1, 320, 16);
  private lastVisualTier = 0;
  private fireTimer = 0;
  private shockwaveTimer = 3.5;
  private muzzleFlash = 0;
  private droneOrbitAngle = 0;
  private droneFireTimers = [0.2, 0.55, 0.9];
  private autoUpgradeTimer = 6;
  private hitStopTimer = 0;
  private radarAngle = 0;

  // Active Skill Hooks: Core Overcharge + Kill-Streak Overclock
  private overcharge = 0; // 0..100
  private thermalTimer = 0; // 8s Thermal Overcharge when player taps full Core!
  private killStreak = 0;
  private streakTimer = 0;

  // Wave spawner state
  private waveTotalToSpawn = 8;
  private waveSpawned = 0;
  private waveKilled = 0;
  private spawnTimer = 0.4;
  private waveClearBannerTimer = 0;
  private waveClearBannerText = '';
  private bossWarningTimer = 0;
  private activeBossId = -1;
  private activeBossName = '';

  // Overdrive & Super Weapons
  private overdriveTimer = 0;
  private supplyPodTimer = 16;
  private supplyPod: SupplyPod = { active: false, x: 0, y: 0, vx: 0, vy: 0, bobPhase: 0, spawnAge: 0, rewardKind: 'overdrive' };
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

  // Pre-allocated Object Pools
  private enemies: EnemyEntity[] = [];
  private projectiles: ProjectileEntity[] = [];
  private particles: ParticleEntity[] = [];
  private bounceArcs: BounceArcFx[] = [];
  private floatTexts: FloatingText[] = [];
  private pickups: ArcPickup[] = [];
  private shieldRipples: ShieldRipple[] = [];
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
        active: false, id: 0, type: 'scout_drone', isBoss: false, isElite: false,
        x: 0, y: 0, vx: 0, vy: 0, angle: 0, radius: 14,
        hp: 10, maxHp: 10, shield: 0, maxShield: 0, speed: 40, atk: 4,
        animTime: 0, spawnAge: 0, hitFlash: 0, stunTimer: 0, attackCd: 0, specialCd: 0,
        telegraphTimer: 0, exposedTimer: 0, cashValue: 4,
      });
    }
    for (let i = 0; i < 160; i++) {
      this.projectiles.push({
        active: false, x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0,
        damage: 10, isCrit: false, knockback: 0, bouncesLeft: 0, hitIds: [],
        kind: 'bullet', evoTier: 0, targetId: -1, life: 0, splashRadius: 0,
      });
    }
    for (let i = 0; i < 280; i++) {
      this.particles.push({
        active: false, x: 0, y: 0, vx: 0, vy: 0, size: 4,
        life: 0, maxLife: 0.4, color: '#fff', kind: 'spark', angle: 0, spin: 0,
      });
    }
    for (let i = 0; i < 24; i++) {
      this.bounceArcs.push({ active: false, x1: 0, y1: 0, x2: 0, y2: 0, life: 0, maxLife: 0.18 });
    }
    for (let i = 0; i < 54; i++) {
      this.floatTexts.push({
        active: false, x: 0, y: 0, vy: -36, text: '', color: '#fff', scale: 1, life: 0, maxLife: 0.72,
      });
    }
    for (let i = 0; i < 48; i++) {
      this.pickups.push({
        active: false, sx: 0, sy: 0, cx: 0, cy: 0, tx: 0, ty: 0, t: 0, duration: 0.6, kind: 'cash',
      });
    }
    for (let i = 0; i < 10; i++) {
      this.shieldRipples.push({ active: false, angle: 0, life: 0, maxLife: 0.35 });
    }
    for (let i = 0; i < 20; i++) {
      this.dustMotes.push({
        x: Math.random(),
        y: Math.random(),
        r: 1.5 + Math.random() * 2.8,
        s: 0.015 + Math.random() * 0.028,
        a: 0.16 + Math.random() * 0.25,
      });
    }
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
    this.cy = this.height * 0.54;
    this.arenaScale = Math.min(this.width, this.height) / 360;
  }

  private bindInput(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      audioEngine.unlock();
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      // 1. Tap airborne Supply Pod!
      if (this.supplyPod.active) {
        const dx = px - this.supplyPod.x;
        const dy = py - this.supplyPod.y;
        if (dx * dx + dy * dy <= (40 * this.arenaScale) ** 2) {
          this.collectSupplyPod();
          return;
        }
      }

      // 2. Tap Bastion Core directly to trigger Thermal Overcharge when 100% charged!
      const cdx = px - this.cx;
      const cdy = py - this.cy;
      if (cdx * cdx + cdy * cdy <= (48 * this.arenaScale) ** 2) {
        if (this.overcharge >= 100 && this.thermalTimer <= 0 && !this.paused && !this.gameOver) {
          this.activateThermalOvercharge();
          return;
        }
      }

      // 3. Tap enemy pulse feedback
      for (const en of this.enemies) {
        if (!en.active) continue;
        const dx = px - en.x;
        const dy = py - en.y;
        if (dx * dx + dy * dy <= (en.radius + 18) ** 2) {
          this.spawnRing(en.x, en.y, '#0EA5E9', en.radius + 14);
          break;
        }
      }
    });
  }

  public activateThermalOvercharge(): void {
    this.overcharge = 0;
    this.thermalTimer = 8.0;
    this.coreScaleSpring.impulse(3.6);
    this.spawnRing(this.cx, this.cy, '#F59E0B', 145 * this.arenaScale);
    this.spawnRing(this.cx, this.cy, '#FFFFFF', 95 * this.arenaScale);
    this.addShake(5);
    audioEngine.playShieldOnline();
    audioEngine.playUpgradeClank();
    nativeService.haptic(false, this.save.settings.haptics);
    this.cb.onToast('🔥 CORE OVERCHARGE! +65% Fire Rate & +40% Crit (8s)', 'gold');
    this.emitHud();
  }

  public cycleTargetPriority(): TargetPriority {
    const order: TargetPriority[] = ['nearest', 'boss', 'fast', 'strong'];
    const idx = order.indexOf(this.targetPriority);
    this.targetPriority = order[(idx + 1) % order.length];
    this.emitHud();
    return this.targetPriority;
  }

  public applyTacticalPerk(perk: TacticalPerkDef): void {
    this.perkBonuses[perk.stat] += perk.bonus;
    this.activePerksCount += 1;
    if (perk.stat === 'shield_regen') {
      this.recalcFortressVitals(false);
    }
    this.coreScaleSpring.impulse(2.8);
    this.spawnRing(this.cx, this.cy, '#F59E0B', 84 * this.arenaScale);
    audioEngine.playUpgradeClank();
    this.cb.onToast(`PERK ACTIVE: ${perk.name} (${perk.effect})`, 'gold');
    this.paused = false;
    this.emitHud();
  }

  public start(): void {
    if (this.rafId) return;
    this.lastTs = performance.now();
    const loop = (ts: number) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      if (!this.paused && !this.gameOver) {
        if (this.hitStopTimer > 0) {
          this.hitStopTimer -= rawDt;
        } else {
          const speed = this.save.selectedSpeed || 1;
          this.step(rawDt * speed, rawDt);
        }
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
    // Forward Deployment Lab Wave-Skip!
    const fdLv = Math.min(4, this.save.labLevels['forward_deploy'] || 0);
    const startWaves = [1, 3, 5, 8, 10];
    const startCash = [16, 65, 145, 290, 460];
    const startWave = this.save.stats.highestWave >= 15 ? startWaves[fdLv] : 1;

    this.wave = startWave;
    this.cash = startWave > 1 ? startCash[fdLv] : 16;
    this.runCoins = 0;
    this.runBlueprints = 0;
    this.runKills = 0;
    this.runBosses = 0;
    this.runElapsedSec = 0;
    this.upgradeLevels = {};
    for (const u of IN_RUN_UPGRADES) {
      this.upgradeLevels[u.id] = 0;
    }
    this.perkBonuses = {
      damage: 0, crit_dmg: 0, knockback: 0, shield_regen: 0,
      cash_kill: 0, bounce: 0, boss_dmg: 0, fire_rate: 0,
    };
    this.activePerksCount = 0;
    this.gameOver = false;
    this.paused = false;
    this.reviveUsed = false;
    this.lastKillerCategory = 'heavy';
    this.overdriveTimer = 0;
    this.overcharge = 0;
    this.thermalTimer = 0;
    this.killStreak = 0;
    this.streakTimer = 0;
    this.supplyPod.active = false;
    this.supplyPodTimer = 15;
    this.laserFx.active = false;
    this.activeBossId = -1;
    this.activeBossName = '';
    this.bossWarningTimer = 0;
    this.hitStopTimer = 0;
    this.repairFlash = 0;
    this.recoilSpring.snap(0);
    this.coreScaleSpring.snap(1);
    this.lastVisualTier = this.getFortressVisualTier();

    for (const e of this.enemies) e.active = false;
    for (const p of this.projectiles) p.active = false;
    for (const pt of this.particles) pt.active = false;
    for (const ba of this.bounceArcs) ba.active = false;
    for (const ft of this.floatTexts) ft.active = false;
    for (const pk of this.pickups) pk.active = false;
    for (const sr of this.shieldRipples) sr.active = false;

    for (const sw of SUPER_WEAPONS) {
      this.weaponCds[sw.id] = 0;
    }

    this.recalcFortressVitals(true);
    this.beginWave(startWave);
    if (startWave > 1) {
      this.cb.onToast(`FORWARD DEPLOYMENT: Wave ${startWave} (+$${formatNumber(this.cash)} Cash)!`, 'gold');
    }
    this.emitHud();
  }

  public getStatValue(id: string): number {
    const def = IN_RUN_UPGRADES.find((u) => u.id === id);
    if (!def) return 0;
    const lv = this.upgradeLevels[id] || 0;
    const raw = def.baseValue + lv * def.perLevel;

    switch (id) {
      case 'damage':
        return raw * getWorkshopMultiplier(this.save, 'ws_damage') * (1 + this.perkBonuses.damage);
      case 'fire_rate':
        return Math.min(20, raw * getWorkshopMultiplier(this.save, 'ws_fire_rate') * (1 + this.perkBonuses.fire_rate));
      case 'crit_chance':
        return Math.min(95, raw + (this.save.workshopLevels['ws_crit'] || 0) * 0.8 + (this.thermalTimer > 0 ? 40 : 0));
      case 'crit_mult': {
        const labCrit = 1 + (this.save.labLevels['crit_mastery'] || 0) * 0.18;
        return raw * (1 + (this.save.workshopLevels['ws_crit'] || 0) * 0.06) * labCrit * (1 + this.perkBonuses.crit_dmg);
      }
      case 'max_hp': {
        const labHp = 1 + (this.save.labLevels['fortress_plating'] || 0) * 0.18;
        return raw * getWorkshopMultiplier(this.save, 'ws_hp') * labHp;
      }
      case 'shield_regen': {
        const labSh = 1 + (this.save.labLevels['fortress_plating'] || 0) * 0.18;
        return raw * getWorkshopMultiplier(this.save, 'ws_shield') * labSh * (1 + this.perkBonuses.shield_regen);
      }
      case 'knockback':
        return raw * getWorkshopMultiplier(this.save, 'ws_knockback') * (1 + this.perkBonuses.knockback);
      case 'cash_kill': {
        const streakBonus = this.killStreak >= 50 ? 1.15 : this.killStreak >= 25 ? 1.10 : this.killStreak >= 10 ? 1.05 : 1.0;
        return raw * getWorkshopMultiplier(this.save, 'ws_cash') * (1 + this.perkBonuses.cash_kill) * streakBonus;
      }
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
        return Math.min(92, raw + this.perkBonuses.bounce);
      default:
        return raw;
    }
  }

  public getRangePx(): number {
    const pct = this.getStatValue('range') / 100;
    const baseR = Math.min(this.width, this.height) * 0.38;
    return Math.min(Math.max(this.width, this.height) * 0.56, baseR * pct);
  }

  public getFortressVisualTier(): number {
    const wsHp = this.save.workshopLevels['ws_hp'] || 0;
    const wsDmg = this.save.workshopLevels['ws_damage'] || 0;
    const score = wsHp + wsDmg + Math.floor(this.wave / 6);
    if (score >= 16) return 2;
    if (score >= 6) return 1;
    return 0;
  }

  public getProjectileEvoTier(): number {
    const lv = (this.upgradeLevels['damage'] || 0) + (this.save.workshopLevels['ws_damage'] || 0);
    if (lv >= 25) return 2;
    if (lv >= 10) return 1;
    return 0;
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
      if (this.maxHp > prevMaxHp) {
        this.hp = Math.min(this.maxHp, this.hp + (this.maxHp - prevMaxHp));
        this.repairFlash = 1.0;
      }
      if (this.maxShield > prevMaxSh) {
        this.shield = Math.min(this.maxShield, this.shield + (this.maxShield - prevMaxSh));
        this.repairFlash = 1.0;
      }
    }

    const curTier = this.getFortressVisualTier();
    if (!refill && curTier > this.lastVisualTier) {
      this.lastVisualTier = curTier;
      this.coreScaleSpring.impulse(3.2);
      this.spawnRing(this.cx, this.cy, '#F59E0B', 92 * this.arenaScale);
      audioEngine.playUpgradeClank();
      this.cb.onToast(`BASTION EVOLVED: TIER ${curTier + 1} CITADEL!`, 'gold');
    }
  }

  public onUpgradePurchased(id: string): void {
    if (id === 'max_hp' || id === 'shield_regen') {
      this.recalcFortressVitals(false);
    }
    this.coreScaleSpring.impulse(2.1);
    this.spawnRing(this.cx, this.cy, '#38BDF8', 54 * this.arenaScale);
    this.cb.onBountyEvent?.('upgrades', 1);
    this.emitHud();
  }

  public reviveSecondWind(): void {
    this.reviveUsed = true;
    this.paused = false;
    this.gameOver = false;
    this.hp = this.maxHp * 0.65;
    this.shield = this.maxShield;
    this.repairFlash = 1.0;
    this.coreScaleSpring.impulse(3.5);
    this.triggerShockwaveBurst(245 * this.arenaScale, this.getStatValue('damage') * 6, true);
    audioEngine.playShieldOnline();
    audioEngine.playEmpShockwave();
    this.cb.onToast('SECOND WIND! Core Restored + EMP Blast!', 'gold');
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

    const hours = Math.max(0.03, this.runElapsedSec / 3600);
    const cph = this.runCoins / hours;
    if (cph > this.save.bestCoinsPerHour) {
      this.save.bestCoinsPerHour = Math.round(cph);
    }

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
      killerCategory: this.lastKillerCategory,
      tacticalHint: getPostMortemHint(this.lastKillerCategory),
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
      const target = this.findPriorityEnemy(9999);
      const startAngle = target ? Math.atan2(target.y - this.cy, target.x - this.cx) - 0.55 : -Math.PI * 0.75;
      this.laserFx = {
        active: true,
        angle: startAngle,
        sweepRate: 1.45,
        life: 1.6,
        maxLife: 1.6,
        tickCd: 0,
        damagePerTick: dmg * 2.3 * powerScale,
      };
      audioEngine.playLaser();
      this.addShake(5.5);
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
        p.evoTier = 0;
        p.x = this.cx;
        p.y = this.cy;
        p.px = this.cx;
        p.py = this.cy;
        p.vx = Math.cos(spread) * 170;
        p.vy = Math.sin(spread) * 170;
        p.damage = dmg * 4.4 * powerScale;
        p.isCrit = false;
        p.knockback = 30;
        p.bouncesLeft = 0;
        p.hitIds = [];
        p.targetId = tgt ? tgt.id : -1;
        p.life = 3.2;
        p.splashRadius = 48 * this.arenaScale;
      }
      audioEngine.playMissile();
      this.addShake(4.5);
      nativeService.haptic(false, this.save.settings.haptics);
      this.cb.onToast(`MISSILE BARRAGE (${count}x)!`, 'gold');
    } else if (id === 'emp_shockwave') {
      this.triggerShockwaveBurst(Math.max(this.width, this.height) * 0.78, dmg * 5.4 * powerScale, true);
      audioEngine.playEmpShockwave();
      this.addShake(7.5);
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
    const isEliteWave = !isBossWave && w % 5 === 0;
    this.waveTotalToSpawn = isBossWave ? Math.max(5, Math.floor(getWaveEnemyCount(w) * 0.48)) + 1 : getWaveEnemyCount(w);
    this.spawnTimer = 0.35;

    if (isBossWave) {
      this.bossWarningTimer = 2.6;
      audioEngine.playBossWarning();
      this.addShake(6.5);
      const bossCycle = (Math.floor(w / 10) - 1) % 3;
      const names = ['GOLIATH DREADNOUGHT', 'VALKYRIE CARRIER', 'AEGIS BEHEMOTH'];
      this.activeBossName = names[bossCycle];
      this.cb.onToast(`⚠ MEGA BOSS: ${this.activeBossName}!`, 'warn');
    } else if (isEliteWave) {
      this.cb.onToast(`⚡ ELITE SQUADRON — WAVE ${w}!`, 'gold');
      audioEngine.playIntroRadarPing();
    }
  }

  private step(dt: number, realDt: number): void {
    this.runElapsedSec += dt;
    this.cloudOffset += dt * 11;
    this.radarAngle = (this.radarAngle + dt * 0.85) % (Math.PI * 2);

    this.recoilSpring.update(realDt);
    this.coreScaleSpring.update(realDt);

    if (this.shakeMag > 0) this.shakeMag = Math.max(0, this.shakeMag - realDt * 24);
    if (this.bossWarningTimer > 0) this.bossWarningTimer = Math.max(0, this.bossWarningTimer - realDt);
    if (this.waveClearBannerTimer > 0) this.waveClearBannerTimer = Math.max(0, this.waveClearBannerTimer - realDt);
    if (this.overdriveTimer > 0) this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
    if (this.thermalTimer > 0) this.thermalTimer = Math.max(0, this.thermalTimer - dt);
    if (this.muzzleFlash > 0) this.muzzleFlash = Math.max(0, this.muzzleFlash - dt * 14);
    if (this.shieldPulse > 0) this.shieldPulse = Math.max(0, this.shieldPulse - dt * 4);
    if (this.repairFlash > 0) this.repairFlash = Math.max(0, this.repairFlash - realDt * 2.5);
    if (this.shieldHitCooldown > 0) this.shieldHitCooldown = Math.max(0, this.shieldHitCooldown - dt);

    if (this.streakTimer > 0) {
      this.streakTimer -= dt;
      if (this.streakTimer <= 0) this.killStreak = 0;
    }

    // Low-HP Bastion Core warning sparks (<35% HP)
    if (this.hp < this.maxHp * 0.35 && Math.random() < 0.16) {
      const a = Math.random() * Math.PI * 2;
      this.spawnParticle(
        this.cx + Math.cos(a) * 18 * this.arenaScale,
        this.cy + Math.sin(a) * 18 * this.arenaScale,
        Math.cos(a) * 45,
        Math.sin(a) * 45,
        2.5,
        0.26,
        '#F59E0B',
        'spark'
      );
    }

    for (const sr of this.shieldRipples) {
      if (!sr.active) continue;
      sr.life -= realDt;
      if (sr.life <= 0) sr.active = false;
    }

    for (const ba of this.bounceArcs) {
      if (!ba.active) continue;
      ba.life -= realDt;
      if (ba.life <= 0) ba.active = false;
    }

    if (this.shieldHitCooldown <= 0 && this.shield < this.maxShield) {
      this.shield = Math.min(this.maxShield, this.shield + this.maxShield * 0.14 * dt);
    }

    for (const sw of SUPER_WEAPONS) {
      if (this.weaponCds[sw.id] > 0) {
        this.weaponCds[sw.id] = Math.max(0, this.weaponCds[sw.id] - dt);
      }
    }

    const autoLv = this.save.labLevels['auto_upgrade'] || 0;
    if (autoLv > 0) {
      this.autoUpgradeTimer -= dt;
      if (this.autoUpgradeTimer <= 0) {
        this.autoUpgradeTimer = Math.max(3, 13 - autoLv * 2);
        this.tryAutoBuyCheapest();
      }
    }

    if (!this.supplyPod.active) {
      this.supplyPodTimer -= dt;
      if (this.supplyPodTimer <= 0) {
        this.spawnSupplyPod();
        this.supplyPodTimer = 25 + Math.random() * 14;
      }
    } else {
      this.supplyPod.x += this.supplyPod.vx * dt;
      this.supplyPod.y += this.supplyPod.vy * dt;
      this.supplyPod.bobPhase += dt * 3.8;
      this.supplyPod.spawnAge += realDt;
      if (this.supplyPod.x < -45 || this.supplyPod.x > this.width + 45 || this.supplyPod.y > this.height + 45) {
        this.supplyPod.active = false;
      }
    }

    if (this.waveSpawned < this.waveTotalToSpawn) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const isBossNow = this.wave % 10 === 0 && this.waveSpawned === 0;
        const isEliteNow = !isBossNow && this.wave % 5 === 0 && this.waveSpawned === Math.floor(this.waveTotalToSpawn * 0.35);
        this.spawnEnemy(isBossNow, isEliteNow);
        this.waveSpawned++;
        const pace = Math.max(0.26, 1.12 - this.wave * 0.015);
        this.spawnTimer = isBossNow ? 1.25 : pace * (0.72 + Math.random() * 0.5);
      }
    }

    const fireBoost = (this.overdriveTimer > 0 ? 1.85 : 1) * (this.thermalTimer > 0 ? 1.65 : 1);
    const fireRate = this.getStatValue('fire_rate') * fireBoost;
    this.fireTimer -= dt;
    const range = this.getRangePx();
    const primaryTarget = this.findPriorityEnemy(range);
    if (primaryTarget) {
      const desiredAngle = Math.atan2(primaryTarget.y - this.cy, primaryTarget.x - this.cx);
      let diff = desiredAngle - this.turretAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.turretAngle += diff * Math.min(1, dt * 18);

      if (this.fireTimer <= 0) {
        this.fireTimer = 1 / Math.max(0.5, fireRate);
        this.firePrimarySalvo(range);
      }
    }

    const pulseLv = this.upgradeLevels['shockwave'] || 0;
    if (pulseLv > 0) {
      this.shockwaveTimer -= dt;
      if (this.shockwaveTimer <= 0) {
        const near = this.findNearestEnemy(128 * this.arenaScale);
        if (near) {
          this.shockwaveTimer = Math.max(3.0, 7.0 - pulseLv * 0.16);
          const dmg = this.getStatValue('damage') * (1.25 + pulseLv * 0.28);
          this.triggerShockwaveBurst(140 * this.arenaScale, dmg, false);
          audioEngine.playEmpShockwave();
        } else {
          this.shockwaveTimer = 0.45;
        }
      }
    }

    const droneCount = this.getActiveDroneCount();
    if (droneCount > 0) {
      this.droneOrbitAngle += dt * 1.45;
      const droneLv = Math.max(1, this.save.superWeaponLevels.defense_drones || 1);
      const orbitR = 56 * this.arenaScale;
      for (let i = 0; i < droneCount; i++) {
        this.droneFireTimers[i] -= dt;
        if (this.droneFireTimers[i] <= 0) {
          const ang = this.droneOrbitAngle + (i * Math.PI * 2) / droneCount;
          const dx = this.cx + Math.cos(ang) * orbitR;
          const dy = this.cy + Math.sin(ang) * orbitR;
          const tgt = this.findPriorityEnemy(range * 1.05);
          if (tgt) {
            this.droneFireTimers[i] = Math.max(0.30, 0.84 - droneLv * 0.08);
            this.spawnProjectile(dx, dy, tgt, this.getStatValue('damage') * (0.48 + droneLv * 0.14), false, 6, 0, 'drone');
          } else {
            this.droneFireTimers[i] = 0.22;
          }
        }
      }
    }

    if (this.laserFx.active) {
      this.laserFx.life -= dt;
      this.laserFx.angle += this.laserFx.sweepRate * dt;
      this.laserFx.tickCd -= dt;
      if (this.laserFx.tickCd <= 0) {
        this.laserFx.tickCd = 0.075;
        const lx = Math.cos(this.laserFx.angle);
        const ly = Math.sin(this.laserFx.angle);
        for (const en of this.enemies) {
          if (!en.active) continue;
          const ex = en.x - this.cx;
          const ey = en.y - this.cy;
          const proj = ex * lx + ey * ly;
          if (proj > 0) {
            const perp = Math.abs(ex * ly - ey * lx);
            if (perp <= en.radius + 18 * this.arenaScale) {
              this.damageEnemy(en, this.laserFx.damagePerTick, true, 14);
            }
          }
        }
      }
      if (this.laserFx.life <= 0) this.laserFx.active = false;
    }

    // Update Enemies (including Attack Telegraph & Boss Exposed Weak-Point!)
    let activeEnemyCount = 0;
    let foundBoss = false;
    const coreRadius = 32 * this.arenaScale;

    for (const en of this.enemies) {
      if (!en.active) continue;
      activeEnemyCount++;
      if (en.isBoss) foundBoss = true;

      en.spawnAge += realDt;
      en.animTime += dt * (en.isBoss ? 3.8 : 9.2);
      if (en.hitFlash > 0) en.hitFlash = Math.max(0, en.hitFlash - dt * 8);
      if (en.exposedTimer > 0) en.exposedTimer = Math.max(0, en.exposedTimer - dt);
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

      if ((en.type === 'fast_striker' || en.type === 'scout_drone') && Math.random() < 0.35) {
        this.spawnParticle(
          en.x - Math.cos(en.angle) * en.radius * 0.85,
          en.y - Math.sin(en.angle) * en.radius * 0.85,
          0,
          0,
          en.type === 'fast_striker' ? 3.5 : 2.3,
          0.18,
          en.isElite ? 'rgba(251, 191, 36, 0.72)' : 'rgba(249, 115, 22, 0.58)',
          'trail'
        );
      }

      // Boss special attack + 0.65s Telegraph + 3.5s Weak-Point Exposed Window!
      if (en.isBoss) {
        if (en.telegraphTimer > 0) {
          en.telegraphTimer -= dt;
          if (en.telegraphTimer <= 0) {
            if (en.type === 'boss_goliath') {
              this.fireEnemyShell(en, -0.18);
              this.fireEnemyShell(en, 0);
              this.fireEnemyShell(en, 0.18);
            } else if (en.type === 'boss_valkyrie') {
              this.spawnMiniDroneFromBoss(en.x - 16, en.y);
              this.spawnMiniDroneFromBoss(en.x + 16, en.y);
            } else if (en.type === 'boss_aegis') {
              en.shield = Math.min(en.maxShield, en.shield + en.maxShield * 0.34);
              this.spawnRing(en.x, en.y, '#06B6D4', en.radius + 20);
              audioEngine.playShieldOnline();
            }
            // Reactor opens after special attack: 3.5s EXPOSED (+50% Damage Taken!)
            en.exposedTimer = 3.5;
            this.spawnFloatingText(en.x, en.y - en.radius - 14, 'CORE EXPOSED +50%!', '#FBBF24', 1.15);
          }
        } else {
          en.specialCd -= dt;
          if (en.specialCd <= 0) {
            en.specialCd = en.type === 'boss_goliath' ? 4.2 : en.type === 'boss_valkyrie' ? 5.4 : 6.2;
            en.telegraphTimer = 0.65;
          }
        }
      }

      const stopDist = en.type === 'siege_artillery' ? range * 0.72 : coreRadius + en.radius;
      if (dist > stopDist) {
        en.x += (nx * en.speed + en.vx) * dt;
        en.y += (ny * en.speed + en.vy) * dt;
      } else {
        en.x += en.vx * dt;
        en.y += en.vy * dt;
        if (en.type === 'siege_artillery') {
          if (en.telegraphTimer > 0) {
            en.telegraphTimer -= dt;
            if (en.telegraphTimer <= 0) {
              this.fireEnemyShell(en, 0);
              en.attackCd = 2.4;
            }
          } else {
            en.attackCd -= dt;
            if (en.attackCd <= 0) {
              en.telegraphTimer = 0.60;
            }
          }
        } else {
          en.attackCd -= dt;
          if (en.attackCd <= 0) {
            en.attackCd = en.isBoss ? 1.1 : 0.92;
            this.damageFortress(en.atk, en.isBoss, en, Math.atan2(en.y - this.cy, en.x - this.cx));
          }
        }
      }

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
        const tgt = this.findEnemyById(p.targetId) || this.findPriorityEnemy(9999);
        if (tgt) {
          p.targetId = tgt.id;
          const desired = Math.atan2(tgt.y - p.y, tgt.x - p.x);
          const cur = Math.atan2(p.vy, p.vx);
          let diff = desired - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const nextAng = cur + diff * Math.min(1, dt * 9.0);
          const spd = 260 * this.arenaScale;
          p.vx = Math.cos(nextAng) * spd;
          p.vy = Math.sin(nextAng) * spd;
        }
        if (Math.random() < 0.55) {
          this.spawnParticle(p.x, p.y, 0, 0, 4.2, 0.28, 'rgba(226, 232, 240, 0.65)', 'smoke');
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.kind === 'enemy_shell') {
        const dCore = Math.hypot(p.x - this.cx, p.y - this.cy);
        if (dCore <= coreRadius + 8) {
          p.active = false;
          this.spawnExplosion(p.x, p.y, false);
          this.damageFortress(p.damage, false, null, Math.atan2(p.y - this.cy, p.x - this.cx), 'artillery');
        }
        continue;
      }

      let hit = false;
      for (const en of this.enemies) {
        if (!en.active || p.hitIds.includes(en.id)) continue;
        const d = Math.hypot(en.x - p.x, en.y - p.y);
        if (d <= en.radius + 7) {
          hit = true;
          p.hitIds.push(en.id);
          if (p.kind === 'missile') {
            this.spawnExplosion(p.x, p.y, false);
            this.spawnScorch(p.x, p.y, 26 * this.arenaScale);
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
              const next = this.findNearestEnemy(145 * this.arenaScale, en.x, en.y, p.hitIds);
              if (next) {
                p.bouncesLeft--;
                this.spawnBounceArc(en.x, en.y, next.x, next.y);
                const ang = Math.atan2(next.y - p.y, next.x - p.x);
                const spd = 440 * this.arenaScale;
                p.vx = Math.cos(ang) * spd;
                p.vy = Math.sin(ang) * spd;
                p.damage *= 0.82;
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

    for (const pt of this.particles) {
      if (!pt.active) continue;
      pt.life -= pt.kind === 'scorch' ? realDt : dt;
      if (pt.life <= 0) {
        pt.active = false;
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.kind === 'casing') {
        pt.vx *= Math.pow(0.08, dt);
        pt.vy *= Math.pow(0.08, dt);
      }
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
        this.cb.onPickupArrived?.(pk.kind);
      }
    }

    if (this.waveSpawned >= this.waveTotalToSpawn && activeEnemyCount === 0) {
      this.completeWave();
    }

    this.hudSyncTimer -= realDt;
    if (this.hudSyncTimer <= 0) {
      this.hudSyncTimer = 0.09;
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
    this.cb.onBountyEvent?.('waves', 1);

    if (this.wave > (this.save.bestWavePerTier[this.save.selectedTier] || 1)) {
      this.save.bestWavePerTier[this.save.selectedTier] = this.wave;
    }
    if (this.wave > this.save.stats.highestWave) {
      this.save.stats.highestWave = this.wave;
    }

    for (const b of BIOMES) {
      if (this.save.stats.highestWave >= b.unlockWave && b.tier > this.save.highestTierUnlocked) {
        this.save.highestTierUnlocked = b.tier;
        this.cb.onToast(`NEW BIOME UNLOCKED: ${b.name}!`, 'gold');
      }
    }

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

    this.spawnFloatingText(this.cx, this.cy - 48 * this.arenaScale, `WAVE ${this.wave} CLEAR! +$${formatNumber(waveCash)}`, '#10B981', 1.25);
    this.waveClearBannerTimer = 1.65;
    this.waveClearBannerText = `WAVE ${this.wave} CLEARED  •  +$${formatNumber(waveCash)}`;
    this.spawnArcPickup(this.cx, this.cy - 20, 'coin');
    this.spawnRing(this.cx, this.cy, '#10B981', 105 * this.arenaScale);
    audioEngine.playCoin();

    const clearedWave = this.wave;
    this.cb.onWaveCleared(clearedWave, freeUpgName);
    this.cb.onSaveRequested();
    this.beginWave(clearedWave + 1);

    // Every 5th wave (W5, W15, W25, ...): Offer Tactical Perk 1-of-3 choice!
    if (clearedWave % 5 === 0 && clearedWave % 10 !== 0 && this.cb.onOfferTacticalPerks) {
      const pool = [...TACTICAL_PERKS].sort(() => Math.random() - 0.5).slice(0, 3);
      this.paused = true;
      this.cb.onOfferTacticalPerks(pool, clearedWave);
    }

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

  private sortByPriority(list: EnemyEntity[]): EnemyEntity[] {
    const p = this.targetPriority;
    return list.sort((a, b) => {
      if (p === 'boss') {
        if (a.isBoss !== b.isBoss) return a.isBoss ? -1 : 1;
        if (a.isElite !== b.isElite) return a.isElite ? -1 : 1;
        return b.hp - a.hp;
      }
      if (p === 'fast') {
        return b.speed - a.speed;
      }
      if (p === 'strong') {
        return b.hp + b.shield - (a.hp + a.shield);
      }
      return Math.hypot(a.x - this.cx, a.y - this.cy) - Math.hypot(b.x - this.cx, b.y - this.cy);
    });
  }

  private findPriorityEnemy(maxDist: number): EnemyEntity | null {
    const candidates = this.enemies.filter(
      (e) => e.active && Math.hypot(e.x - this.cx, e.y - this.cy) - e.radius <= maxDist
    );
    if (candidates.length === 0) return null;
    this.sortByPriority(candidates);
    return candidates[0];
  }

  private firePrimarySalvo(range: number): void {
    const multiCount = Math.floor(this.getStatValue('multi_shot'));
    const candidates = this.sortByPriority(
      this.enemies.filter((e) => e.active && Math.hypot(e.x - this.cx, e.y - this.cy) <= range + e.radius)
    );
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

      const barrelSide = i % 2 === 0 ? -5.5 : 5.5;
      const ang = Math.atan2(target.y - this.cy, target.x - this.cx);
      const perpX = -Math.sin(ang) * barrelSide * this.arenaScale;
      const perpY = Math.cos(ang) * barrelSide * this.arenaScale;
      const muzzleX = this.cx + Math.cos(ang) * 25 * this.arenaScale + perpX;
      const muzzleY = this.cy + Math.sin(ang) * 25 * this.arenaScale + perpY;

      this.spawnProjectile(muzzleX, muzzleY, target, dmg, isCrit, kb, bounces, 'bullet');
    }

    const sideAng = this.turretAngle + Math.PI * 0.5 + (Math.random() - 0.5) * 0.4;
    const ejectSpd = (55 + Math.random() * 35) * this.arenaScale;
    this.spawnParticle(
      this.cx + Math.cos(sideAng) * 10 * this.arenaScale,
      this.cy + Math.sin(sideAng) * 10 * this.arenaScale,
      Math.cos(sideAng) * ejectSpd,
      Math.sin(sideAng) * ejectSpd,
      3.4 * this.arenaScale,
      0.42,
      '#FBBF24',
      'casing'
    );

    this.muzzleFlash = 1.0;
    this.recoilSpring.impulse(115 * this.arenaScale);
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
    const spd = (kind === 'bullet' ? 490 : 410) * this.arenaScale;
    p.active = true;
    p.kind = kind;
    p.evoTier = kind === 'bullet' ? this.getProjectileEvoTier() : 0;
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

  private fireEnemyShell(en: EnemyEntity, angleOffset = 0): void {
    const p = this.allocProjectile();
    if (!p) return;
    const ang = Math.atan2(this.cy - en.y, this.cx - en.x) + angleOffset;
    const spd = 152 * this.arenaScale;
    p.active = true;
    p.kind = 'enemy_shell';
    p.evoTier = 0;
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

  private spawnEnemy(isBoss: boolean, isElite: boolean): void {
    const en = this.enemies.find((e) => !e.active);
    if (!en) return;

    const tier = this.save.selectedTier;
    const baseHp = getWaveEnemyHp(this.wave, tier);
    const baseAtk = getWaveEnemyAtk(this.wave, tier);
    const baseCash = getCashPerKill(this.wave, this.getStatValue('cash_kill'), this.overdriveTimer > 0);

    const side = isBoss ? 0 : Math.random();
    let sx = this.cx;
    let sy = -28;
    if (isBoss) {
      sx = this.cx + (Math.random() - 0.5) * this.width * 0.25;
      sy = -40;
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
    let hpMult = 0.88;
    let spdMult = 1.14;
    let shieldRatio = 0;
    let cashMult = 1.0;
    let radius = 14 * this.arenaScale;

    if (isBoss) {
      const idx = (Math.floor(this.wave / 10) - 1) % 3;
      if (idx === 0) {
        type = 'boss_goliath';
        hpMult = 14.5;
        spdMult = 0.42;
        shieldRatio = 0.18;
      } else if (idx === 1) {
        type = 'boss_valkyrie';
        hpMult = 17.5;
        spdMult = 0.48;
        shieldRatio = 0.24;
      } else {
        type = 'boss_aegis';
        hpMult = 21.0;
        spdMult = 0.39;
        shieldRatio = 0.48;
      }
      cashMult = 12.5;
      radius = 35 * this.arenaScale;
    } else {
      const r = Math.random();
      if (this.wave >= 10 && r < 0.16) {
        type = 'siege_artillery';
        hpMult = 1.75;
        spdMult = 0.56;
        cashMult = 2.3;
        radius = 18 * this.arenaScale;
      } else if (this.wave >= 6 && r < 0.35) {
        type = 'shielded_tank';
        hpMult = 2.35;
        spdMult = 0.65;
        shieldRatio = 0.44;
        cashMult = 2.1;
        radius = 18 * this.arenaScale;
      } else if (this.wave >= 3 && r < 0.60) {
        type = 'fast_striker';
        hpMult = 0.72;
        spdMult = 1.62;
        cashMult = 1.25;
        radius = 13.5 * this.arenaScale;
      } else if (this.wave >= 2 && r < 0.80) {
        type = 'armored_crawler';
        hpMult = 1.85;
        spdMult = 0.74;
        cashMult = 1.45;
        radius = 17 * this.arenaScale;
      }

      if (isElite) {
        hpMult *= 3.4;
        shieldRatio = Math.max(0.35, shieldRatio + 0.25);
        cashMult *= 4.0;
        radius *= 1.28;
      }
    }

    en.active = true;
    en.id = this.nextEntityId++;
    en.type = type;
    en.isBoss = isBoss;
    en.isElite = isElite;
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
    en.speed = 43 * spdMult * this.arenaScale;
    en.atk = baseAtk * (isBoss ? 2.9 : isElite ? 1.6 : 1);
    en.animTime = Math.random() * 4;
    en.spawnAge = 0;
    en.hitFlash = 0;
    en.stunTimer = 0;
    en.attackCd = 0.5;
    en.specialCd = 2.8;
    en.telegraphTimer = 0;
    en.exposedTimer = 0;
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
    en.type = 'fast_striker';
    en.isBoss = false;
    en.isElite = false;
    en.x = bx;
    en.y = by + 18;
    en.vx = 0;
    en.vy = 0;
    en.angle = Math.atan2(this.cy - en.y, this.cx - en.x);
    en.radius = 12 * this.arenaScale;
    en.maxHp = baseHp * 0.55;
    en.hp = en.maxHp;
    en.maxShield = 0;
    en.shield = 0;
    en.speed = 62 * this.arenaScale;
    en.atk = getWaveEnemyAtk(this.wave, this.save.selectedTier) * 0.72;
    en.animTime = 0;
    en.spawnAge = 0;
    en.hitFlash = 0;
    en.stunTimer = 0;
    en.attackCd = 0.5;
    en.specialCd = 99;
    en.telegraphTimer = 0;
    en.exposedTimer = 0;
    en.cashValue = Math.max(1, Math.round(getCashPerKill(this.wave, this.getStatValue('cash_kill'), false) * 0.6));
    this.spawnRing(en.x, en.y, '#F59E0B', 20);
  }

  private damageEnemy(en: EnemyEntity, rawDmg: number, isCrit: boolean, knockback: number): void {
    let dmg = rawDmg;
    if (en.isBoss) {
      const bossLab = 1 + (this.save.labLevels['boss_hunter'] || 0) * 0.22;
      dmg *= bossLab * (1 + this.perkBonuses.boss_dmg);
      if (en.exposedTimer > 0) {
        dmg *= 1.5; // +50% Weak-Point Exposed bonus!
      }
    }

    if (isCrit) {
      this.cb.onBountyEvent?.('crits', 1);
      if (this.thermalTimer <= 0) {
        this.overcharge = Math.min(100, this.overcharge + 2.2);
      }
    }

    let hitShield = false;
    const hadShield = en.shield > 0;
    if (en.shield > 0) {
      hitShield = true;
      const absorbed = Math.min(en.shield, dmg);
      en.shield -= absorbed;
      dmg -= absorbed;
      if (hadShield && en.shield <= 0) {
        this.spawnRing(en.x, en.y, '#38BDF8', en.radius * 1.9);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          this.spawnParticle(en.x, en.y, Math.cos(a) * 95, Math.sin(a) * 95, 3.5, 0.28, '#38BDF8', 'spark');
        }
      }
    }

    if (dmg > 0) en.hp -= dmg;
    en.hitFlash = 1.0;

    if (knockback > 0) {
      const dx = en.x - this.cx;
      const dy = en.y - this.cy;
      const d = Math.hypot(dx, dy) || 1;
      const resist = en.isBoss ? 0.14 : en.isElite ? 0.35 : en.type === 'shielded_tank' ? 0.45 : 1.0;
      en.vx += (dx / d) * knockback * 3.2 * resist * this.arenaScale;
      en.vy += (dy / d) * knockback * 3.2 * resist * this.arenaScale;
    }

    if (this.save.settings.damageNumbers) {
      const col = hitShield ? '#38BDF8' : en.exposedTimer > 0 ? '#FDE047' : isCrit ? '#FBBF24' : '#FFFFFF';
      const label = isCrit || en.exposedTimer > 0 ? `${formatNumber(rawDmg)}!` : formatNumber(rawDmg);
      this.spawnFloatingText(en.x + (Math.random() - 0.5) * 14, en.y - en.radius, label, col, isCrit ? 1.24 : 0.96);
    }

    for (let i = 0; i < (isCrit ? 5 : 2); i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 48 + Math.random() * 95;
      this.spawnParticle(
        en.x,
        en.y,
        Math.cos(a) * s,
        Math.sin(a) * s,
        isCrit ? 3.2 : 2.4,
        0.24,
        hitShield ? '#38BDF8' : isCrit ? '#FBBF24' : '#FB923C',
        'spark'
      );
    }

    audioEngine.playHit(hitShield, isCrit);

    if (en.hp <= 0) {
      this.killEnemy(en);
    }
  }

  private killEnemy(en: EnemyEntity): void {
    en.active = false;
    this.waveKilled++;
    this.runKills++;
    this.save.stats.totalKills += 1;
    this.cb.onBountyEvent?.('kills', 1);

    // Update Kill-Streak & Core Overcharge!
    this.killStreak += 1;
    this.streakTimer = 3.2;
    if (this.thermalTimer <= 0) {
      const prev = this.overcharge;
      this.overcharge = Math.min(100, this.overcharge + (en.isBoss ? 40 : en.isElite ? 16 : 4.5));
      if (prev < 100 && this.overcharge >= 100) {
        audioEngine.playShieldOnline();
        this.cb.onToast('⚡ CORE OVERCHARGE READY! Tap Bastion Core!', 'gold');
      }
    }

    this.cash += en.cashValue;
    this.spawnExplosion(en.x, en.y, en.isBoss);
    if (en.isBoss || en.isElite || en.type === 'shielded_tank' || en.type === 'siege_artillery') {
      this.spawnScorch(en.x, en.y, (en.isBoss ? 52 : 24) * this.arenaScale);
    }
    audioEngine.playExplosion(en.isBoss);
    this.spawnArcPickup(en.x, en.y, 'cash');

    if (en.isBoss) {
      this.runBosses++;
      this.save.stats.bossesDefeated += 1;
      this.hitStopTimer = 0.038;
      for (let i = 0; i < 3; i++) {
        this.spawnExplosion(en.x + (Math.random() - 0.5) * 44, en.y + (Math.random() - 0.5) * 44, false);
      }
      this.spawnRing(en.x, en.y, '#F59E0B', 110 * this.arenaScale);

      const bossCoins = getBossCoinReward(this.wave, this.save.selectedTier, this.getStatValue('coin_mult'));
      this.runCoins += bossCoins;
      this.save.coins += bossCoins;
      this.save.stats.totalCoinsEarned += bossCoins;

      const bpGain = 1 + (Math.random() < (this.save.labLevels['boss_hunter'] || 0) * 0.08 ? 1 : 0);
      this.runBlueprints += bpGain;
      this.save.blueprints += bpGain;

      for (let i = 0; i < 5; i++) this.spawnArcPickup(en.x, en.y, 'coin');
      this.spawnArcPickup(en.x, en.y, 'blueprint');
      this.addShake(11);
      nativeService.haptic(false, this.save.settings.haptics);
      this.cb.onToast(`MEGA BOSS DESTROYED! +${formatNumber(bossCoins)} Coins & +${bpGain} BP!`, 'gold');
    } else if (en.isElite || Math.random() < 0.13) {
      const biome = BIOMES.find((b) => b.tier === this.save.selectedTier) || BIOMES[0];
      const eliteMul = en.isElite ? 3 : 1;
      const drop = Math.max(1, Math.ceil((1 + 0.14 * this.wave) * biome.coinMultiplier * this.getStatValue('coin_mult') * eliteMul));
      this.runCoins += drop;
      this.save.coins += drop;
      this.save.stats.totalCoinsEarned += drop;
      this.spawnArcPickup(en.x, en.y, 'coin');
      if (en.isElite) {
        this.spawnFloatingText(en.x, en.y - 16, `ELITE +${drop} COINS!`, '#FBBF24', 1.15);
      }
    }
  }

  private damageFortress(
    rawAtk: number,
    fromBoss: boolean,
    attacker: EnemyEntity | null,
    hitAngle: number,
    forcedCat?: KillerCategory
  ): void {
    const armorPct = this.getStatValue('armor') / 100;
    let dmg = Math.max(1, rawAtk * (1 - armorPct));
    this.shieldHitCooldown = 2.6;

    if (forcedCat) {
      this.lastKillerCategory = forcedCat;
    } else if (fromBoss) {
      this.lastKillerCategory = 'boss';
    } else if (attacker) {
      this.lastKillerCategory =
        attacker.type === 'fast_striker' || attacker.type === 'scout_drone'
          ? 'swarm'
          : attacker.type === 'siege_artillery'
            ? 'artillery'
            : 'heavy';
    }

    const thornsPct = this.getStatValue('thorns') / 100;
    if (attacker && attacker.active && thornsPct > 0) {
      this.damageEnemy(attacker, rawAtk * thornsPct * 2.5, false, 16);
    }

    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, dmg);
      this.shield -= absorbed;
      dmg -= absorbed;
      this.shieldPulse = 1.0;
      this.spawnShieldRipple(hitAngle);
      audioEngine.playShieldDeflect();
    }

    if (dmg > 0) {
      this.hp = Math.max(0, this.hp - dmg);
      this.addShake(fromBoss ? 8.5 : 3.5);
      if (this.save.settings.damageNumbers) {
        this.spawnFloatingText(this.cx, this.cy - 24, `-${formatNumber(dmg)}`, '#EF4444', 1.05);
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

  private spawnShieldRipple(angle: number): void {
    const sr = this.shieldRipples.find((r) => !r.active);
    if (!sr) return;
    sr.active = true;
    sr.angle = angle;
    sr.life = 0.34;
    sr.maxLife = 0.34;
  }

  private spawnBounceArc(x1: number, y1: number, x2: number, y2: number): void {
    const ba = this.bounceArcs.find((a) => !a.active);
    if (!ba) return;
    ba.active = true;
    ba.x1 = x1;
    ba.y1 = y1;
    ba.x2 = x2;
    ba.y2 = y2;
    ba.life = 0.18;
    ba.maxLife = 0.18;
  }

  private triggerShockwaveBurst(radius: number, dmg: number, stun: boolean): void {
    this.spawnRing(this.cx, this.cy, stun ? '#06B6D4' : '#38BDF8', radius);
    this.spawnRing(this.cx, this.cy, '#FFFFFF', radius * 0.65);
    for (const en of this.enemies) {
      if (!en.active) continue;
      if (Math.hypot(en.x - this.cx, en.y - this.cy) <= radius + en.radius) {
        if (stun) {
          en.stunTimer = en.isBoss ? 1.15 : 2.5;
          en.shield = 0;
        }
        this.damageEnemy(en, dmg, false, stun ? 56 : 40);
      }
    }
  }

  private spawnSupplyPod(): void {
    const fromLeft = Math.random() < 0.5;
    this.supplyPod = {
      active: true,
      x: fromLeft ? -24 : this.width + 24,
      y: this.height * (0.20 + Math.random() * 0.22),
      vx: (fromLeft ? 1 : -1) * (36 + Math.random() * 14) * this.arenaScale,
      vy: 8 * this.arenaScale,
      bobPhase: 0,
      spawnAge: 0,
      rewardKind: Math.random() < 0.55 ? 'overdrive' : 'cash',
    };
  }

  private collectSupplyPod(): void {
    const pod = this.supplyPod;
    pod.active = false;
    this.save.stats.supplyPodsCollected += 1;
    this.cb.onBountyEvent?.('pods', 1);
    audioEngine.playUpgradeClank();
    nativeService.haptic(false, this.save.settings.haptics);
    this.spawnRing(pod.x, pod.y, '#10B981', 48 * this.arenaScale);
    this.coreScaleSpring.impulse(2.4);

    if (pod.rewardKind === 'overdrive') {
      this.overdriveTimer = 30;
      this.spawnFloatingText(pod.x, pod.y, 'OVERDRIVE 30s!', '#FBBF24', 1.3);
      this.cb.onToast('SUPPLY POD: 30s OVERDRIVE (+85% Fire Rate & +50% Cash)!', 'gold');
    } else {
      const burst = Math.round(getWaveClearCash(this.wave, this.getStatValue('wave_bonus')) * 1.65);
      this.cash += burst;
      this.spawnFloatingText(pod.x, pod.y, `+$${formatNumber(burst)}`, '#10B981', 1.3);
      this.cb.onToast(`SUPPLY POD: +$${formatNumber(burst)} Cash!`, 'info');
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
      p.size = (isBoss ? 94 : 42) * this.arenaScale;
      p.life = isBoss ? 0.54 : 0.34;
      p.maxLife = p.life;
      p.color = '#F97316';
      p.angle = Math.random() * Math.PI * 2;
      p.spin = 0;
    }
    const debrisCount = isBoss ? 22 : 7;
    for (let i = 0; i < debrisCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (45 + Math.random() * (isBoss ? 165 : 95)) * this.arenaScale;
      this.spawnParticle(
        x, y, Math.cos(a) * spd, Math.sin(a) * spd,
        isBoss ? 4.8 : 3.0, 0.40 + Math.random() * 0.28,
        i % 2 === 0 ? '#F97316' : '#334155', 'debris'
      );
    }
  }

  private spawnScorch(x: number, y: number, radius: number): void {
    const p = this.allocParticle();
    if (!p) return;
    p.active = true;
    p.kind = 'scorch';
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = 0;
    p.size = radius;
    p.life = 4.5;
    p.maxLife = 4.5;
    p.color = '#0F172A';
    p.angle = Math.random() * Math.PI * 2;
    p.spin = 0;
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
    p.life = 0.36;
    p.maxLife = 0.36;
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
    p.spin = (Math.random() - 0.5) * 14;
  }

  private spawnFloatingText(x: number, y: number, text: string, color: string, scale: number): void {
    const ft = this.floatTexts.find((f) => !f.active);
    if (!ft) return;
    ft.active = true;
    ft.x = x;
    ft.y = y;
    ft.vy = -38;
    ft.text = text;
    ft.color = color;
    ft.scale = scale;
    ft.life = 0.78;
    ft.maxLife = 0.78;
  }

  private spawnArcPickup(x: number, y: number, kind: ArcPickup['kind']): void {
    const pk = this.pickups.find((p) => !p.active);
    if (!pk) return;
    pk.active = true;
    pk.sx = x;
    pk.sy = y;
    pk.tx = kind === 'cash' ? this.width * 0.16 : kind === 'coin' ? this.width * 0.36 : this.width * 0.52;
    pk.ty = 26;
    pk.cx = (x + pk.tx) * 0.5 + (Math.random() - 0.5) * 95;
    pk.cy = Math.min(y, pk.ty) - 48;
    pk.t = 0;
    pk.duration = 0.54 + Math.random() * 0.15;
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
    this.shakeMag = Math.min(13, Math.max(this.shakeMag, mag));
  }

  public getSnapshot(): BattleSnapshot {
    const boss = this.findEnemyById(this.activeBossId);
    const dmg = this.getStatValue('damage');
    const fireBoost = (this.overdriveTimer > 0 ? 1.85 : 1) * (this.thermalTimer > 0 ? 1.65 : 1);
    const fr = this.getStatValue('fire_rate') * fireBoost;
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
      bossExposed: Boolean(boss && boss.exposedTimer > 0),
      cash: this.cash,
      runCoins: this.runCoins,
      runBlueprints: this.runBlueprints,
      hp: this.hp,
      maxHp: this.maxHp,
      shield: this.shield,
      maxShield: this.maxShield,
      dps,
      overdriveLeft: this.overdriveTimer,
      overchargePct: Math.round(this.overcharge),
      thermalActiveLeft: this.thermalTimer,
      killStreak: this.killStreak,
      targetPriority: this.targetPriority,
      activePerksCount: this.activePerksCount,
      weaponCooldowns: { ...this.weaponCds },
      weaponMaxCooldowns: maxCds,
      upgradeLevels: { ...this.upgradeLevels },
      paused: this.paused,
    };
  }

  public emitHud(): void {
    this.cb.onHudTick(this.getSnapshot());
  }

  /** Demo/Store Capture Helper (ONLY invoked via ?demo=1 query param for marketing renders) */
  public stageDemoScene(mode: 'action' | 'boss' | 'laser' | 'dusk'): void {
    this.paused = false;
    this.gameOver = false;
    this.bossWarningTimer = 0;
    this.waveClearBannerTimer = 0;
    for (const e of this.enemies) e.active = false;
    for (const p of this.projectiles) p.active = false;
    for (const pt of this.particles) pt.active = false;
    for (const ft of this.floatTexts) ft.active = false;
    for (const pk of this.pickups) pk.active = false;

    this.save.selectedTier = mode === 'dusk' ? 3 : 1;
    this.save.workshopLevels['ws_damage'] = mode === 'action' ? 6 : 14;
    this.save.workshopLevels['ws_hp'] = mode === 'action' ? 6 : 14;
    this.save.workshopLevels['ws_shield'] = 9;
    this.save.workshopLevels['ws_fire_rate'] = 10;
    this.save.labLevels['drone_bay'] = 3;
    this.save.superWeaponLevels = {
      orbital_laser: 3,
      missile_barrage: 2,
      emp_shockwave: 2,
      defense_drones: 2,
    };
    this.upgradeLevels['damage'] = mode === 'action' ? 12 : 26;
    this.upgradeLevels['fire_rate'] = 14;
    this.upgradeLevels['multi_shot'] = 4;
    this.upgradeLevels['bounce_shot'] = 10;
    this.upgradeLevels['shockwave'] = 5;
    this.upgradeLevels['shield_regen'] = 12;
    this.cash = mode === 'action' ? 1850 : 9420;
    this.wave = mode === 'boss' ? 10 : mode === 'laser' ? 24 : mode === 'dusk' ? 32 : 14;
    this.killStreak = mode === 'action' ? 28 : 42;
    this.streakTimer = 99;
    this.overcharge = mode === 'dusk' ? 100 : 78;
    this.overdriveTimer = mode === 'action' ? 24 : 0;
    this.recalcFortressVitals(true);

    // Populate lively combat entities around fortress
    const ringPts: Array<{ type: EnemyType; dx: number; dy: number; isBoss?: boolean; isElite?: boolean }> =
      mode === 'boss'
        ? [
            { type: 'boss_goliath', dx: 0, dy: -115, isBoss: true },
            { type: 'fast_striker', dx: -95, dy: -62 },
            { type: 'fast_striker', dx: 98, dy: -54 },
            { type: 'shielded_tank', dx: -85, dy: 55 },
            { type: 'armored_crawler', dx: 88, dy: 64 },
          ]
        : [
            { type: 'shielded_tank', dx: -92, dy: -75, isElite: true },
            { type: 'fast_striker', dx: 84, dy: -88 },
            { type: 'armored_crawler', dx: -102, dy: 34 },
            { type: 'siege_artillery', dx: 105, dy: -22 },
            { type: 'scout_drone', dx: -32, dy: -110 },
            { type: 'scout_drone', dx: 52, dy: 82 },
            { type: 'fast_striker', dx: -55, dy: 90 },
          ];

    ringPts.forEach((pt, idx) => {
      const en = this.enemies[idx];
      en.active = true;
      en.id = 500 + idx;
      en.type = pt.type;
      en.isBoss = Boolean(pt.isBoss);
      en.isElite = Boolean(pt.isElite);
      en.x = this.cx + pt.dx * this.arenaScale;
      en.y = this.cy + pt.dy * this.arenaScale;
      en.vx = 0;
      en.vy = 0;
      en.angle = Math.atan2(this.cy - en.y, this.cx - en.x);
      en.radius = (pt.isBoss ? 36 : pt.isElite ? 22 : 16) * this.arenaScale;
      en.maxHp = pt.isBoss ? 12000 : 1200;
      en.hp = en.maxHp * (pt.isBoss ? 0.62 : 0.58);
      en.maxShield = pt.isBoss || pt.type === 'shielded_tank' ? en.maxHp * 0.35 : 0;
      en.shield = en.maxShield * 0.6;
      en.spawnAge = 2;
      en.animTime = idx;
      en.hitFlash = idx === 0 ? 0.5 : 0;
      en.exposedTimer = pt.isBoss ? 3.0 : 0;
      en.telegraphTimer = pt.type === 'siege_artillery' ? 0.45 : 0;
      if (pt.isBoss) {
        this.activeBossId = en.id;
        this.activeBossName = 'GOLIATH DREADNOUGHT';
      }
    });

    // Dramatic visual FX: explosions, floating crits, supply pod, missiles, bounce arc & laser!
    this.spawnExplosion(this.cx + 76 * this.arenaScale, this.cy - 82 * this.arenaScale, false);
    this.spawnExplosion(this.cx - 88 * this.arenaScale, this.cy - 68 * this.arenaScale, mode === 'boss');
    this.spawnBounceArc(this.cx - 32 * this.arenaScale, this.cy - 110 * this.arenaScale, this.cx + 84 * this.arenaScale, this.cy - 88 * this.arenaScale);
    this.spawnFloatingText(this.cx - 24 * this.arenaScale, this.cy - 98 * this.arenaScale, '4.8K!', '#FBBF24', 1.3);
    this.spawnFloatingText(this.cx + 72 * this.arenaScale, this.cy - 78 * this.arenaScale, '2.1K', '#FFFFFF', 1.0);
    if (mode === 'boss') {
      this.spawnFloatingText(this.cx, this.cy - 148 * this.arenaScale, 'CORE EXPOSED +50%!', '#FDE047', 1.2);
      this.triggerSuperWeapon('missile_barrage');
      this.weaponCds.missile_barrage = 0;
    }
    if (mode === 'laser') {
      this.laserFx = { active: true, angle: -Math.PI * 0.66, sweepRate: 0.4, life: 1.4, maxLife: 1.6, tickCd: 1, damagePerTick: 100 };
    }
    if (mode === 'action' || mode === 'dusk') {
      this.supplyPod = {
        active: true,
        x: this.cx + 92 * this.arenaScale,
        y: this.cy - 108 * this.arenaScale,
        vx: 0,
        vy: 0,
        bobPhase: 1,
        spawnAge: 2,
        rewardKind: 'overdrive',
      };
    }

    // Active tracers in flight
    this.firePrimarySalvo(this.getRangePx());
    this.step(0.08, 0.016);
    this.render();
    this.emitHud();
  }

  // ==================== RENDERING (AAA 60 FPS LAYERED VFX PIPELINE) ====================

  private render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    if (this.shakeMag > 0.2) {
      ctx.translate((Math.random() - 0.5) * this.shakeMag, (Math.random() - 0.5) * this.shakeMag);
    }

    const biome = BIOMES.find((b) => b.tier === this.save.selectedTier) || BIOMES[0];
    const isDark = this.save.settings.theme === 'dark';

    // 1. Outpost Arena Background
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
        ctx.fillStyle = 'rgba(10, 17, 30, 0.36)';
        ctx.fillRect(0, 0, this.width, this.height);
      }
    } else {
      ctx.fillStyle = isDark ? '#141D2B' : '#E7DEC8';
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // 2. Ground Scorch Craters
    for (const pt of this.particles) {
      if (!pt.active || pt.kind !== 'scorch') continue;
      const alpha = clamp01(pt.life / pt.maxLife) * 0.42;
      ctx.fillStyle = `rgba(15, 23, 42, ${alpha})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Atmospheric Drifting Dust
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

    // 4. Tactical Engagement Range Ring + Kill-Streak Overclock Glow + Radar Sweep
    const range = this.getRangePx();
    const hotMode = this.overdriveTimer > 0 || this.thermalTimer > 0 || this.killStreak >= 25;
    ctx.save();
    ctx.strokeStyle = hotMode ? 'rgba(245, 158, 11, 0.72)' : 'rgba(14, 165, 233, 0.48)';
    ctx.lineWidth = hotMode ? 2.4 : 1.8;
    ctx.setLineDash([9, 6]);
    ctx.beginPath();
    ctx.arc(this.cx, this.cy, range, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = hotMode ? 'rgba(245, 158, 11, 0.065)' : 'rgba(14, 165, 233, 0.045)';
    ctx.fill();

    const rGrad = ctx.createRadialGradient(this.cx, this.cy, 20, this.cx, this.cy, range);
    rGrad.addColorStop(0, 'rgba(56, 189, 248, 0.0)');
    rGrad.addColorStop(1, hotMode ? 'rgba(245, 158, 11, 0.16)' : 'rgba(56, 189, 248, 0.12)');
    ctx.fillStyle = rGrad;
    ctx.beginPath();
    ctx.moveTo(this.cx, this.cy);
    ctx.arc(this.cx, this.cy, range, this.radarAngle - 0.42, this.radarAngle);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 5. Bastion Core Fortress + Overcharge Arc + Attachments
    this.renderFortress(ctx);

    // 6. Enemies, Telegraphs & Mega Bosses
    this.renderEnemies(ctx);

    // 7. Electric Bounce Shot Lightning Arcs
    this.renderBounceArcs(ctx);

    // 8. Orbital Railgun Laser Sweep
    if (this.laserFx.active) {
      this.renderOrbitalLaser(ctx);
    }

    // 9. Evolved Projectiles & Trails
    this.renderProjectiles(ctx);

    // 10. Particles, Shell Casings, Rings & Explosions
    this.renderParticles(ctx);

    // 11. Supply Air-Drop Pod
    if (this.supplyPod.active) {
      this.renderSupplyPod(ctx);
    }

    // 12. Arcing Coins / Cash / Blueprints
    this.renderArcPickups(ctx);

    // 13. Floating Damage / Crit Numbers
    this.renderFloatingTexts(ctx);

    // 14. Overdrive / Thermal Overcharge Corner Energy Speedlines
    if (this.overdriveTimer > 0 || this.thermalTimer > 0) {
      const pulse = 0.55 + 0.45 * Math.sin(this.runElapsedSec * 14);
      ctx.save();
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.26 * pulse})`;
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + this.runElapsedSec * 0.4;
        const r1 = Math.max(this.width, this.height) * 0.46;
        const r2 = Math.max(this.width, this.height) * 0.62;
        ctx.beginPath();
        ctx.moveTo(this.cx + Math.cos(ang) * r1, this.cy + Math.sin(ang) * r1);
        ctx.lineTo(this.cx + Math.cos(ang) * r2, this.cy + Math.sin(ang) * r2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 15. Wave Cleared Kinetic Ribbon
    if (this.waveClearBannerTimer > 0 && this.bossWarningTimer <= 0) {
      const t = 1 - this.waveClearBannerTimer / 1.65;
      const enter = Ease.outExpo(clamp01(t * 4));
      const exit = t > 0.72 ? clamp01((1 - t) / 0.28) : 1;
      ctx.save();
      ctx.globalAlpha = exit;
      const y = this.height * 0.21 + (1 - enter) * -18;
      const bw = Math.min(this.width * 0.76, 260 * this.arenaScale);
      const bh = 28 * this.arenaScale;
      ctx.fillStyle = 'rgba(6, 78, 59, 0.90)';
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(this.cx - bw * 0.5, y - bh * 0.5, bw, bh, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ECFDF5';
      ctx.font = `900 ${Math.round(12.5 * this.arenaScale)}px "Bahnschrift", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.waveClearBannerText, this.cx, y + 1);
      ctx.restore();
    }

    // 16. Boss Warning Strobe
    if (this.bossWarningTimer > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(this.bossWarningTimer * 18);
      ctx.fillStyle = `rgba(220, 38, 38, ${0.16 * pulse})`;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.save();
      ctx.fillStyle = 'rgba(11, 18, 32, 0.92)';
      ctx.fillRect(0, this.height * 0.25 - 26, this.width, 52);
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, this.height * 0.25 - 26);
      ctx.lineTo(this.width, this.height * 0.25 - 26);
      ctx.moveTo(0, this.height * 0.25 + 26);
      ctx.lineTo(this.width, this.height * 0.25 + 26);
      ctx.stroke();
      ctx.fillStyle = '#FEE2E2';
      ctx.font = `900 ${Math.round(14.5 * this.arenaScale)}px "Bahnschrift", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`⚠ MEGA BOSS: ${this.activeBossName}`, this.cx, this.height * 0.25);
      ctx.restore();
    }

    ctx.restore();
  }

  private renderFortress(ctx: CanvasRenderingContext2D): void {
    const s = this.arenaScale;
    const breath = 1 + Math.sin(this.runElapsedSec * 3.2) * 0.015;
    const corePop = Math.max(0.85, Math.min(1.22, this.coreScaleSpring.value)) * breath;
    const baseSize = 74 * s * corePop;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
    ctx.beginPath();
    ctx.ellipse(this.cx, this.cy + 5 * s, baseSize * 0.48, baseSize * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Core Overcharge Radial Arc (Fills 0..100% around fortress; glows gold when ready to TAP!)
    const ocR = 52 * s;
    const ocRatio = this.thermalTimer > 0 ? this.thermalTimer / 8.0 : this.overcharge / 100;
    if (ocRatio > 0.02) {
      ctx.save();
      const ready = this.overcharge >= 100 || this.thermalTimer > 0;
      const pulse = ready ? 0.65 + 0.35 * Math.sin(this.runElapsedSec * 12) : 0.72;
      ctx.strokeStyle = ready ? `rgba(251, 191, 36, ${pulse})` : 'rgba(245, 158, 11, 0.55)';
      ctx.lineWidth = ready ? 4.2 : 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, ocR, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * ocRatio);
      ctx.stroke();
      ctx.restore();
    }

    // Shockwave Ring Emitter attachment
    if ((this.upgradeLevels['shockwave'] || 0) > 0 || (this.save.superWeaponLevels.emp_shockwave || 0) > 0) {
      if (this.atlas.turrets) {
        const emSize = 86 * s * corePop;
        ctx.save();
        ctx.translate(this.cx, this.cy);
        ctx.rotate(this.runElapsedSec * 0.42);
        ctx.drawImage(this.atlas.turrets, 384, 192, 192, 192, -emSize * 0.5, -emSize * 0.5, emSize, emSize);
        ctx.restore();
      }
    }

    // Core Fortress Chassis
    const tierIdx = this.getFortressVisualTier();
    if (this.atlas.fortressTiers) {
      ctx.drawImage(
        this.atlas.fortressTiers,
        tierIdx * 256, 0, 256, 256,
        this.cx - baseSize * 0.5, this.cy - baseSize * 0.5, baseSize, baseSize
      );
    }

    // Low-HP crimson warning pulse ring on Core
    if (this.hp < this.maxHp * 0.35) {
      const warn = 0.45 + 0.55 * Math.sin(this.runElapsedSec * 10);
      ctx.strokeStyle = `rgba(239, 68, 68, ${warn * 0.85})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, 38 * s, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Repair shimmer glow
    if (this.repairFlash > 0.05) {
      ctx.fillStyle = `rgba(52, 211, 153, ${this.repairFlash * 0.25})`;
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, 44 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    if ((this.save.superWeaponLevels.missile_barrage || 0) > 0 && this.atlas.turrets) {
      const mSize = 32 * s * corePop;
      ctx.save();
      ctx.translate(this.cx - 27 * s, this.cy + 6 * s);
      ctx.drawImage(this.atlas.turrets, 384, 0, 192, 192, -mSize * 0.5, -mSize * 0.5, mSize, mSize);
      ctx.restore();
    }

    if ((this.save.superWeaponLevels.orbital_laser || 0) > 0 && this.atlas.turrets) {
      const rSize = 34 * s * corePop;
      ctx.save();
      ctx.translate(this.cx + 27 * s, this.cy + 6 * s);
      ctx.drawImage(this.atlas.turrets, 192, 0, 192, 192, -rSize * 0.5, -rSize * 0.5, rSize, rSize);
      ctx.restore();
    }

    // Primary Rotating Twin Autocannon
    ctx.save();
    ctx.translate(this.cx, this.cy);
    ctx.rotate(this.turretAngle + Math.PI / 2);
    const tSize = 56 * s;
    const recoilY = Math.max(-2, Math.min(9 * s, this.recoilSpring.value));
    if (this.atlas.turrets) {
      ctx.drawImage(this.atlas.turrets, 0, 0, 192, 192, -tSize * 0.5, -tSize * 0.54 + recoilY, tSize, tSize);
    }

    if (this.muzzleFlash > 0.05) {
      ctx.globalAlpha = this.muzzleFlash;
      const evo = this.getProjectileEvoTier();
      const mfCol = this.thermalTimer > 0 || this.overdriveTimer > 0 || evo === 1 ? '#FBBF24' : evo === 2 ? '#E0F2FE' : '#38BDF8';
      for (const ox of [-6.2 * s, 6.2 * s]) {
        const cone = ctx.createRadialGradient(ox, -28 * s + recoilY, 2, ox, -36 * s + recoilY, 18 * s);
        cone.addColorStop(0, '#FFFFFF');
        cone.addColorStop(0.4, mfCol);
        cone.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = cone;
        ctx.beginPath();
        ctx.arc(ox, -28 * s + recoilY, 15 * s * this.muzzleFlash, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Energy Shield Dome + Directional Ripples
    if (this.shield > 0.5) {
      const ratio = Math.min(1, this.shield / Math.max(1, this.maxShield));
      const shR = 46 * s;
      ctx.save();
      ctx.strokeStyle = `rgba(14, 165, 233, ${0.38 + ratio * 0.35 + this.shieldPulse * 0.3})`;
      ctx.lineWidth = 2.4 + this.shieldPulse * 2.2;
      ctx.fillStyle = `rgba(56, 189, 248, ${0.08 + this.shieldPulse * 0.16})`;
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, shR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      for (const sr of this.shieldRipples) {
        if (!sr.active) continue;
        const a = sr.life / sr.maxLife;
        ctx.strokeStyle = `rgba(186, 230, 253, ${a})`;
        ctx.lineWidth = 4.5 * a;
        ctx.beginPath();
        ctx.arc(this.cx, this.cy, shR + (1 - a) * 5, sr.angle - 0.55, sr.angle + 0.55);
        ctx.stroke();
      }
      ctx.restore();
    }

    // "TAP CORE!" floating callout when Overcharge == 100%!
    if (this.overcharge >= 100 && this.thermalTimer <= 0) {
      const bob = Math.sin(this.runElapsedSec * 8) * 3;
      const bw = 82 * s;
      const bh = 19 * s;
      const by = this.cy + 44 * s + bob;
      ctx.save();
      ctx.fillStyle = 'rgba(180, 83, 9, 0.95)';
      ctx.strokeStyle = '#FDE68A';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(this.cx - bw * 0.5, by, bw, bh, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${Math.round(11 * s)}px "Bahnschrift", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚡ TAP CORE!', this.cx, by + bh * 0.52);
      ctx.restore();
    }

    // Orbiting Defense Drones
    const droneCount = this.getActiveDroneCount();
    if (droneCount > 0) {
      const orbitR = 58 * s;
      const dSize = 27 * s;
      for (let i = 0; i < droneCount; i++) {
        const ang = this.droneOrbitAngle + (i * Math.PI * 2) / droneCount;
        const dx = this.cx + Math.cos(ang) * orbitR;
        const dy = this.cy + Math.sin(ang) * orbitR;
        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(ang + Math.PI / 2);
        if (this.atlas.turrets) {
          ctx.drawImage(this.atlas.turrets, 0, 192, 192, 192, -dSize * 0.5, -dSize * 0.5, dSize, dSize);
        }
        ctx.restore();
      }
    }
  }

  private renderEnemies(ctx: CanvasRenderingContext2D): void {
    for (const en of this.enemies) {
      if (!en.active) continue;

      const pop = Ease.outBack(clamp01(en.spawnAge * 3.8));
      const drawSize = en.radius * (en.isBoss ? 2.55 : 2.4) * pop;

      // Attack Telegraph Laser Line (Siege Artillery & Mega Bosses!)
      if (en.telegraphTimer > 0) {
        const pulse = 0.45 + 0.55 * Math.sin(en.telegraphTimer * 35);
        ctx.save();
        ctx.strokeStyle = `rgba(239, 68, 68, ${0.85 * pulse})`;
        ctx.lineWidth = en.isBoss ? 3.2 : 2.0;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(en.x, en.y);
        ctx.lineTo(this.cx, this.cy);
        ctx.stroke();
        ctx.setLineDash([]);
        // Ground target ring at Core
        ctx.beginPath();
        ctx.arc(this.cx, this.cy, (26 + en.telegraphTimer * 24) * this.arenaScale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Ground shadow
      ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.beginPath();
      ctx.ellipse(en.x, en.y + en.radius * 0.35, en.radius * 0.85 * pop, en.radius * 0.52 * pop, 0, 0, Math.PI * 2);
      ctx.fill();

      // Mega Boss Exposed Weak-Point Target Ring!
      if (en.exposedTimer > 0) {
        const ep = 0.55 + 0.45 * Math.sin(this.runElapsedSec * 18);
        ctx.save();
        ctx.strokeStyle = `rgba(250, 204, 21, ${ep})`;
        ctx.lineWidth = 3.5;
        ctx.setLineDash([8, 4]);
        ctx.beginPath();
        ctx.arc(en.x, en.y, en.radius + 9, this.runElapsedSec * 3, this.runElapsedSec * 3 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      } else if (en.isElite) {
        const ep = 0.6 + 0.4 * Math.sin(this.runElapsedSec * 8);
        ctx.strokeStyle = `rgba(251, 191, 36, ${0.7 * ep})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(en.x, en.y, en.radius + 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      const sheet = this.atlas.enemies[en.type];
      ctx.save();
      ctx.translate(en.x, en.y);
      ctx.rotate(en.isBoss ? en.angle - Math.PI / 2 : en.angle);

      if (sheet) {
        const frames = en.isBoss ? 2 : 4;
        const cell = en.isBoss ? 256 : 128;
        const fIdx = Math.floor(en.animTime) % frames;
        ctx.drawImage(sheet, fIdx * cell, 0, cell, cell, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      }

      if (en.hitFlash > 0.05) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(255, 255, 255, ${en.hitFlash * 0.65})`;
        ctx.beginPath();
        ctx.arc(0, 0, en.radius * 0.92, 0, Math.PI * 2);
        ctx.fill();
      }

      if (en.stunTimer > 0) {
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, en.radius + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      if (en.hp < en.maxHp || en.shield > 0 || en.isBoss || en.isElite) {
        const bw = (en.isBoss ? 68 : en.isElite ? 38 : 28) * this.arenaScale;
        const bh = en.isBoss ? 7 : 4;
        const bx = en.x - bw * 0.5;
        const by = en.y - en.radius - (en.isBoss ? 14 : 9);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = en.isBoss ? '#EF4444' : en.isElite ? '#F59E0B' : '#F43F5E';
        ctx.fillRect(bx, by, bw * Math.max(0, en.hp / Math.max(1, en.maxHp)), bh);
        if (en.maxShield > 0 && en.shield > 0) {
          ctx.fillStyle = '#38BDF8';
          ctx.fillRect(bx, by - 3.5, bw * Math.max(0, en.shield / en.maxShield), 3);
        }
      }
    }
  }

  private renderBounceArcs(ctx: CanvasRenderingContext2D): void {
    for (const ba of this.bounceArcs) {
      if (!ba.active) continue;
      const a = ba.life / ba.maxLife;
      const mx = (ba.x1 + ba.x2) * 0.5 + (Math.random() - 0.5) * 14;
      const my = (ba.y1 + ba.y2) * 0.5 + (Math.random() - 0.5) * 14;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(ba.x1, ba.y1);
      ctx.lineTo(mx, my);
      ctx.lineTo(ba.x2, ba.y2);
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }
  }

  private renderOrbitalLaser(ctx: CanvasRenderingContext2D): void {
    const len = Math.max(this.width, this.height);
    const alpha = Math.min(1, this.laserFx.life / 0.35);
    ctx.save();
    ctx.translate(this.cx, this.cy);
    ctx.rotate(this.laserFx.angle);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(14, 165, 233, 0.44)';
    ctx.fillRect(16, -17 * this.arenaScale, len, 34 * this.arenaScale);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.88)';
    ctx.fillRect(16, -8 * this.arenaScale, len, 16 * this.arenaScale);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(16, -3 * this.arenaScale, len, 6 * this.arenaScale);
    ctx.restore();
  }

  private renderProjectiles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      ctx.save();
      if (p.kind === 'enemy_shell') {
        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5 * this.arenaScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FECACA';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (p.kind === 'missile') {
        const ang = Math.atan2(p.vy, p.vx);
        ctx.translate(p.x, p.y);
        ctx.rotate(ang);
        ctx.fillStyle = '#F59E0B';
        ctx.fillRect(-8 * this.arenaScale, -3 * this.arenaScale, 13 * this.arenaScale, 6 * this.arenaScale);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(2 * this.arenaScale, -1.8 * this.arenaScale, 4.5 * this.arenaScale, 3.6 * this.arenaScale);
      } else {
        // Projectile Visual Evolution (Lv 0-9 Cyan -> Lv 10-24 Amber Plasma -> Lv 25+ Hyper-Rail Electric!)
        const trailCol = p.isCrit
          ? '#F59E0B'
          : p.kind === 'drone'
            ? '#22D3EE'
            : p.evoTier === 2
              ? '#E0F2FE'
              : p.evoTier === 1
                ? '#FB923C'
                : '#0EA5E9';
        const wMul = p.evoTier === 2 ? 1.35 : p.evoTier === 1 ? 1.18 : 1.0;

        ctx.strokeStyle = trailCol;
        ctx.lineWidth = (p.isCrit ? 4.2 : 2.8) * wMul * this.arenaScale;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.px, p.py);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(p.x, p.y, (p.isCrit ? 3.5 : 2.3) * wMul * this.arenaScale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private renderParticles(ctx: CanvasRenderingContext2D): void {
    for (const pt of this.particles) {
      if (!pt.active || pt.kind === 'scorch') continue;
      const t = 1 - pt.life / pt.maxLife;
      ctx.save();
      if (pt.kind === 'explosion') {
        if (this.atlas.vfx) {
          const frame = Math.min(3, Math.floor(t * 4));
          ctx.translate(pt.x, pt.y);
          ctx.rotate(pt.angle);
          ctx.globalAlpha = Math.max(0, 1 - t * 0.45);
          ctx.drawImage(this.atlas.vfx, frame * 128, 0, 128, 128, -pt.size * 0.5, -pt.size * 0.5, pt.size, pt.size);
        }
      } else if (pt.kind === 'ring') {
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = Math.max(1.8, 5.2 * (1 - t));
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * Ease.outCubic(0.15 + 0.85 * t), 0, Math.PI * 2);
        ctx.stroke();
      } else if (pt.kind === 'casing') {
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.fillStyle = pt.color;
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle);
        ctx.fillRect(-pt.size * 0.7, -pt.size * 0.3, pt.size * 1.4, pt.size * 0.6);
      } else if (pt.kind === 'trail' || pt.kind === 'smoke') {
        ctx.globalAlpha = Math.max(0, (1 - t) * 0.75);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * (1 + t * 0.6), 0, Math.PI * 2);
        ctx.fill();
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
    const pop = Ease.outBack(clamp01(pod.spawnAge * 3));
    const bob = Math.sin(pod.bobPhase) * 4.5 * this.arenaScale;
    const sz = 48 * this.arenaScale * pop;
    const py = pod.y + bob;

    ctx.save();
    const pulse = 0.5 + 0.5 * Math.sin(pod.bobPhase * 2);
    ctx.strokeStyle =
      pod.rewardKind === 'overdrive'
        ? `rgba(245, 158, 11, ${0.55 + pulse * 0.45})`
        : `rgba(16, 185, 129, ${0.55 + pulse * 0.45})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(pod.x, py, 27 * this.arenaScale + pulse * 6, 0, Math.PI * 2);
    ctx.stroke();

    if (this.atlas.turrets) {
      ctx.drawImage(this.atlas.turrets, 192, 192, 192, 192, pod.x - sz * 0.5, py - sz * 0.5, sz, sz);
    }
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(pod.x - 24 * this.arenaScale, py + sz * 0.46, 48 * this.arenaScale, 16 * this.arenaScale);
    ctx.fillStyle = '#FDE68A';
    ctx.font = `900 ${Math.round(11 * this.arenaScale)}px "Bahnschrift", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TAP!', pod.x, py + sz * 0.46 + 8 * this.arenaScale);
    ctx.restore();
  }

  private renderArcPickups(ctx: CanvasRenderingContext2D): void {
    for (const pk of this.pickups) {
      if (!pk.active) continue;
      const t = Ease.inOutCubic(pk.t);
      const u = 1 - t;
      const x = u * u * pk.sx + 2 * u * t * pk.cx + t * t * pk.tx;
      const y = u * u * pk.sy + 2 * u * t * pk.cy + t * t * pk.ty;
      ctx.save();
      if (pk.kind === 'coin' && this.atlas.vfx) {
        const sz = 20 * this.arenaScale;
        ctx.drawImage(this.atlas.vfx, 256, 128, 128, 128, x - sz * 0.5, y - sz * 0.5, sz, sz);
      } else if (pk.kind === 'blueprint' && this.atlas.vfx) {
        const sz = 24 * this.arenaScale;
        ctx.drawImage(this.atlas.vfx, 384, 128, 128, 128, x - sz * 0.5, y - sz * 0.5, sz, sz);
      } else {
        ctx.fillStyle = '#10B981';
        ctx.beginPath();
        ctx.arc(x, y, 4.8 * this.arenaScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ECFDF5';
        ctx.lineWidth = 1.4;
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
      const age = 1 - ft.life / ft.maxLife;
      const pop = age < 0.18 ? Ease.outBack(age / 0.18) : 1;
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.65);
      ctx.globalAlpha = alpha;
      const px = Math.round(14 * ft.scale * pop * this.arenaScale);
      ctx.font = `900 ${px}px "Bahnschrift", system-ui, sans-serif`;
      ctx.lineWidth = 3.6;
      ctx.strokeStyle = 'rgba(11, 18, 32, 0.92)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }
}
