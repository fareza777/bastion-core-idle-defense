import {
  AchievementDef,
  BiomeDef,
  BountyState,
  DailyRewardDef,
  KillerCategory,
  LabDef,
  SaveData,
  SuperWeaponDef,
  TacticalPerkDef,
  UpgradeDef,
  WorkshopDef,
} from '../types/game';

export const MILESTONE_LEVELS = [10, 25, 50, 100] as const;

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  if (abs < 1000) return Math.floor(n).toString();
  const units = ['K', 'M', 'B', 'T', 'Qa', 'Qi'];
  let idx = -1;
  let val = n;
  while (Math.abs(val) >= 1000 && idx < units.length - 1) {
    val /= 1000;
    idx++;
  }
  const decimals = Math.abs(val) >= 100 ? 0 : Math.abs(val) >= 10 ? 1 : 2;
  return `${val.toFixed(decimals).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1')}${units[idx]}`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

export function getMilestoneMultiplier(level: number): number {
  let mult = 1;
  for (const m of MILESTONE_LEVELS) {
    if (level >= m) mult *= 2;
  }
  return mult;
}

export function getNextMilestone(level: number): number | null {
  for (const m of MILESTONE_LEVELS) {
    if (level < m) return m;
  }
  return null;
}

export const IN_RUN_UPGRADES: UpgradeDef[] = [
  // OFFENSE (7)
  {
    id: 'damage',
    name: 'Cannon Power',
    shortDesc: 'Base turret projectile damage',
    category: 'offense',
    iconIndex: 0,
    baseCost: 8,
    costGrowth: 1.24,
    maxLevel: 250,
    baseValue: 9,
    perLevel: 2.6,
    unit: '',
    format: (v) => formatNumber(v),
  },
  {
    id: 'fire_rate',
    name: 'Fire Rate',
    shortDesc: 'Shots fired per second',
    category: 'offense',
    iconIndex: 1,
    baseCost: 11,
    costGrowth: 1.28,
    maxLevel: 60,
    baseValue: 1.75,
    perLevel: 0.13,
    unit: '/s',
    format: (v) => `${v.toFixed(2)}/s`,
  },
  {
    id: 'crit_chance',
    name: 'Crit Chance',
    shortDesc: 'Chance for critical strike',
    category: 'offense',
    iconIndex: 2,
    baseCost: 16,
    costGrowth: 1.28,
    maxLevel: 40,
    baseValue: 5,
    perLevel: 1.6,
    unit: '%',
    format: (v) => `${Math.min(85, v).toFixed(1)}%`,
  },
  {
    id: 'crit_mult',
    name: 'Crit Factor',
    shortDesc: 'Critical hit damage multiplier',
    category: 'offense',
    iconIndex: 2,
    baseCost: 20,
    costGrowth: 1.27,
    maxLevel: 80,
    baseValue: 1.65,
    perLevel: 0.18,
    unit: 'x',
    format: (v) => `${v.toFixed(2)}x`,
  },
  {
    id: 'multi_shot',
    name: 'Multi-Shot',
    shortDesc: 'Additional simultaneous targets',
    category: 'offense',
    iconIndex: 3,
    baseCost: 95,
    costGrowth: 1.85,
    maxLevel: 10,
    baseValue: 1,
    perLevel: 1,
    unit: '',
    format: (v) => `${Math.floor(v)}x`,
  },
  {
    id: 'bounce_shot',
    name: 'Bounce Shot',
    shortDesc: 'Ricochet chance to nearby foe',
    category: 'offense',
    iconIndex: 4,
    baseCost: 75,
    costGrowth: 1.56,
    maxLevel: 18,
    baseValue: 0,
    perLevel: 5,
    unit: '%',
    format: (v) => `${Math.min(90, Math.floor(v))}%`,
  },
  {
    id: 'range',
    name: 'Radar Range',
    shortDesc: 'Fortress engagement radius',
    category: 'offense',
    iconIndex: 5,
    baseCost: 12,
    costGrowth: 1.26,
    maxLevel: 30,
    baseValue: 100,
    perLevel: 3.5,
    unit: '%',
    format: (v) => `${Math.round(v)}%`,
  },

  // DEFENSE (6)
  {
    id: 'max_hp',
    name: 'Hull Integrity',
    shortDesc: 'Maximum fortress health',
    category: 'defense',
    iconIndex: 6,
    baseCost: 8,
    costGrowth: 1.18,
    maxLevel: 250,
    baseValue: 120,
    perLevel: 36,
    unit: '',
    format: (v) => formatNumber(v),
  },
  {
    id: 'armor',
    name: 'Reactive Armor',
    shortDesc: 'Flat & % damage reduction',
    category: 'defense',
    iconIndex: 7,
    baseCost: 14,
    costGrowth: 1.22,
    maxLevel: 80,
    baseValue: 2,
    perLevel: 1.5,
    unit: '%',
    format: (v) => `${Math.min(72, v).toFixed(1)}%`,
  },
  {
    id: 'shield_regen',
    name: 'Shield Matrix',
    shortDesc: 'Regenerating energy dome',
    category: 'defense',
    iconIndex: 8,
    baseCost: 12,
    costGrowth: 1.21,
    maxLevel: 120,
    baseValue: 28,
    perLevel: 12,
    unit: '',
    format: (v) => formatNumber(v),
  },
  {
    id: 'knockback',
    name: 'Kinetic Impact',
    shortDesc: 'Pushes enemies backward on hit',
    category: 'defense',
    iconIndex: 9,
    baseCost: 16,
    costGrowth: 1.24,
    maxLevel: 35,
    baseValue: 14,
    perLevel: 4.5,
    unit: '',
    format: (v) => `${Math.round(v)}N`,
  },
  {
    id: 'shockwave',
    name: 'Pulse Emitter',
    shortDesc: 'Auto radial knockback wave',
    category: 'defense',
    iconIndex: 10,
    baseCost: 34,
    costGrowth: 1.32,
    maxLevel: 25,
    baseValue: 0,
    perLevel: 1,
    unit: 'Lv',
    format: (v) => (v <= 0 ? 'OFF' : `Lv ${Math.floor(v)}`),
  },
  {
    id: 'thorns',
    name: 'Hull Thorns',
    shortDesc: 'Reflects contact damage back',
    category: 'defense',
    iconIndex: 11,
    baseCost: 15,
    costGrowth: 1.23,
    maxLevel: 40,
    baseValue: 0,
    perLevel: 8,
    unit: '%',
    format: (v) => `${Math.round(v)}%`,
  },

  // UTILITY (4)
  {
    id: 'cash_kill',
    name: 'Salvage Bounty',
    shortDesc: 'Extra tactical Cash per kill',
    category: 'utility',
    iconIndex: 12,
    baseCost: 10,
    costGrowth: 1.22,
    maxLevel: 120,
    baseValue: 1.0,
    perLevel: 0.14,
    unit: 'x',
    format: (v) => `${v.toFixed(2)}x`,
  },
  {
    id: 'wave_bonus',
    name: 'Wave Stipend',
    shortDesc: 'Bonus Cash on wave clear',
    category: 'utility',
    iconIndex: 13,
    baseCost: 14,
    costGrowth: 1.24,
    maxLevel: 100,
    baseValue: 1.0,
    perLevel: 0.18,
    unit: 'x',
    format: (v) => `${v.toFixed(2)}x`,
  },
  {
    id: 'free_upgrade',
    name: 'Auto-Fabricator',
    shortDesc: 'Chance for free upgrade each wave',
    category: 'utility',
    iconIndex: 15,
    baseCost: 26,
    costGrowth: 1.30,
    maxLevel: 40,
    baseValue: 2,
    perLevel: 2.2,
    unit: '%',
    format: (v) => `${Math.min(85, v).toFixed(1)}%`,
  },
  {
    id: 'coin_mult',
    name: 'Core Refinery',
    shortDesc: 'Boosts Permanent Coins earned',
    category: 'utility',
    iconIndex: 14,
    baseCost: 30,
    costGrowth: 1.34,
    maxLevel: 60,
    baseValue: 1.0,
    perLevel: 0.12,
    unit: 'x',
    format: (v) => `${v.toFixed(2)}x`,
  },
];

export const WORKSHOP_UPGRADES: WorkshopDef[] = [
  {
    id: 'ws_damage',
    linkedStat: 'damage',
    name: 'Core Firepower',
    shortDesc: 'Permanent global Cannon Damage boost (2x at Lv 10/25/50/100)',
    iconIndex: 0,
    baseCost: 18,
    costGrowth: 1.21,
    maxLevel: 120,
    bonusPerLevel: 0.14,
    unit: '%',
  },
  {
    id: 'ws_fire_rate',
    linkedStat: 'fire_rate',
    name: 'Servo Accelerators',
    shortDesc: 'Permanent Fire Rate boost & faster turret tracking',
    iconIndex: 1,
    baseCost: 24,
    costGrowth: 1.23,
    maxLevel: 100,
    bonusPerLevel: 0.06,
    unit: '%',
  },
  {
    id: 'ws_crit',
    linkedStat: 'crit',
    name: 'Targeting Optics',
    shortDesc: 'Permanent Crit Chance + Crit Multiplier boost',
    iconIndex: 2,
    baseCost: 30,
    costGrowth: 1.22,
    maxLevel: 100,
    bonusPerLevel: 0.10,
    unit: '%',
  },
  {
    id: 'ws_hp',
    linkedStat: 'max_hp',
    name: 'Titanium Bastion',
    shortDesc: 'Permanent Max HP + evolves Bastion Chassis visuals (Lv 5 & Lv 15)',
    iconIndex: 6,
    baseCost: 16,
    costGrowth: 1.20,
    maxLevel: 120,
    bonusPerLevel: 0.16,
    unit: '%',
  },
  {
    id: 'ws_shield',
    linkedStat: 'shield_regen',
    name: 'Aegis Capacitors',
    shortDesc: 'Permanent Energy Shield capacity & recharge rate',
    iconIndex: 8,
    baseCost: 22,
    costGrowth: 1.22,
    maxLevel: 100,
    bonusPerLevel: 0.15,
    unit: '%',
  },
  {
    id: 'ws_knockback',
    linkedStat: 'knockback',
    name: 'Repulsor Coils',
    shortDesc: 'Permanent Knockback Force & Pulse Wave power',
    iconIndex: 9,
    baseCost: 26,
    costGrowth: 1.22,
    maxLevel: 100,
    bonusPerLevel: 0.10,
    unit: '%',
  },
  {
    id: 'ws_cash',
    linkedStat: 'cash_kill',
    name: 'Logistics Uplink',
    shortDesc: 'Permanent Cash/Kill & Wave Bonus multiplier',
    iconIndex: 12,
    baseCost: 20,
    costGrowth: 1.22,
    maxLevel: 100,
    bonusPerLevel: 0.14,
    unit: '%',
  },
  {
    id: 'ws_coins',
    linkedStat: 'coin_mult',
    name: 'Coin Foundry',
    shortDesc: 'Permanent Coin yield multiplier across all tiers',
    iconIndex: 14,
    baseCost: 32,
    costGrowth: 1.24,
    maxLevel: 100,
    bonusPerLevel: 0.12,
    unit: '%',
  },
];

export const TACTICAL_PERKS: TacticalPerkDef[] = [
  { id: 'perk_dmg', name: 'Overpressure Shells', effect: '+28% Cannon Damage', iconIndex: 0, stat: 'damage', bonus: 0.28 },
  { id: 'perk_fr', name: 'Autoloader Surge', effect: '+22% Fire Rate', iconIndex: 1, stat: 'fire_rate', bonus: 0.22 },
  { id: 'perk_crit', name: 'Precision Optics', effect: '+40% Crit Damage', iconIndex: 2, stat: 'crit_dmg', bonus: 0.40 },
  { id: 'perk_kb', name: 'Kinetic Wall', effect: '+45% Knockback Force', iconIndex: 9, stat: 'knockback', bonus: 0.45 },
  { id: 'perk_sh', name: 'Aegis Surge', effect: '+55% Shield Capacity', iconIndex: 8, stat: 'shield_regen', bonus: 0.55 },
  { id: 'perk_cash', name: 'Salvage Surge', effect: '+35% Cash per Kill', iconIndex: 12, stat: 'cash_kill', bonus: 0.35 },
  { id: 'perk_bounce', name: 'Arc Ricochet', effect: '+20% Bounce Chance', iconIndex: 4, stat: 'bounce', bonus: 20 },
  { id: 'perk_boss', name: 'Titan Breaker', effect: '+45% Boss Damage', iconIndex: 3, stat: 'boss_dmg', bonus: 0.45 },
];

export function createBountyForIndex(index: number): BountyState {
  const tierScale = 1 + Math.floor(index / 5) * 0.45;
  const templates: Array<{ kind: BountyState['kind']; title: (t: number) => string; baseTarget: number; baseCoins: number; bp: number }> = [
    { kind: 'kills', title: (t) => `Destroy ${t} Hostiles`, baseTarget: 25, baseCoins: 35, bp: 0 },
    { kind: 'crits', title: (t) => `Land ${t} Critical Hits`, baseTarget: 18, baseCoins: 45, bp: 0 },
    { kind: 'upgrades', title: (t) => `Buy ${t} Upgrades`, baseTarget: 8, baseCoins: 40, bp: 0 },
    { kind: 'waves', title: (t) => `Clear ${t} Waves`, baseTarget: 4, baseCoins: 60, bp: 1 },
    { kind: 'pods', title: (t) => `Tap ${t} Supply Pod${t > 1 ? 's' : ''}`, baseTarget: 1, baseCoins: 55, bp: 1 },
  ];
  const tpl = templates[index % templates.length];
  const target = tpl.kind === 'pods' ? Math.min(3, 1 + Math.floor(index / 10)) : Math.round(tpl.baseTarget * tierScale);
  return {
    index,
    kind: tpl.kind,
    title: tpl.title(target),
    progress: 0,
    target,
    rewardCoins: Math.round(tpl.baseCoins * tierScale),
    rewardBlueprints: tpl.bp,
  };
}

export function getPostMortemHint(cat: KillerCategory): string {
  switch (cat) {
    case 'swarm':
      return 'Fast swarm overwhelmed core → Upgrade Kinetic Impact or Multi-Shot.';
    case 'boss':
      return 'Heavy Mega Boss burst → Boost Shield Matrix, Armor & time Super Weapons on Exposed phase.';
    case 'artillery':
      return 'Long-range Siege shells → Expand Radar Range & Shield Matrix.';
    default:
      return 'Heavy armored push → Raise Cannon Power & Crit Factor in Workshop.';
  }
}

export const LAB_RESEARCHES: LabDef[] = [
  {
    id: 'game_speed',
    name: 'Chrono Accelerator',
    description: 'Unlocks faster combat speed (up to 3.0x).',
    iconIndex: 1,
    maxLevel: 4,
    baseCoinCost: 45,
    costGrowth: 2.3,
    baseDurationSec: 180,
    durationGrowth: 3.0,
    effectText: (lv) => `Max Speed: ${(1 + lv * 0.5).toFixed(1)}x`,
  },
  {
    id: 'drone_bay',
    name: 'Orbital Drone Bay',
    description: 'Deploys orbiting defense drones around core.',
    iconIndex: 3,
    maxLevel: 3,
    baseCoinCost: 75,
    costGrowth: 2.8,
    baseDurationSec: 300,
    durationGrowth: 3.2,
    effectText: (lv) => `${lv} Orbiting Drone${lv === 1 ? '' : 's'}`,
  },
  {
    id: 'forward_deploy',
    name: 'Forward Deployment',
    description: 'Start runs at higher waves with bonus Cash.',
    iconIndex: 13,
    maxLevel: 4,
    baseCoinCost: 90,
    costGrowth: 2.2,
    baseDurationSec: 260,
    durationGrowth: 2.5,
    effectText: (lv) => (lv === 0 ? 'Start Wave 1' : `Start Wave ${[1, 3, 5, 8, 10][lv]}`),
  },
  {
    id: 'auto_upgrade',
    name: 'Auto-Upgrade Bots',
    description: 'Auto-buys cheapest in-run upgrade periodically.',
    iconIndex: 15,
    maxLevel: 5,
    baseCoinCost: 60,
    costGrowth: 2.1,
    baseDurationSec: 240,
    durationGrowth: 2.4,
    effectText: (lv) => (lv === 0 ? 'Inactive' : `Every ${Math.max(3, 13 - lv * 2)}s`),
  },
  {
    id: 'crit_mastery',
    name: 'Crit Optics Lab',
    description: 'Boosts global critical strike damage.',
    iconIndex: 2,
    maxLevel: 12,
    baseCoinCost: 50,
    costGrowth: 1.65,
    baseDurationSec: 210,
    durationGrowth: 1.75,
    effectText: (lv) => `+${lv * 18}% Crit Damage`,
  },
  {
    id: 'coin_foundry',
    name: 'Alloy Extraction',
    description: 'Increases permanent Coin yield across runs.',
    iconIndex: 14,
    maxLevel: 15,
    baseCoinCost: 55,
    costGrowth: 1.62,
    baseDurationSec: 240,
    durationGrowth: 1.72,
    effectText: (lv) => `+${lv * 12}% Coins`,
  },
  {
    id: 'offline_capacitor',
    name: 'Offline Capacitor',
    description: 'Extends offline cap to 12h & boosts yield.',
    iconIndex: 13,
    maxLevel: 4,
    baseCoinCost: 65,
    costGrowth: 2.0,
    baseDurationSec: 300,
    durationGrowth: 2.2,
    effectText: (lv) => `Cap ${8 + lv}h (+${lv * 15}%)`,
  },
  {
    id: 'fortress_plating',
    name: 'Composite Hull Lab',
    description: 'Reinforces base Hull HP and Shield capacity.',
    iconIndex: 7,
    maxLevel: 12,
    baseCoinCost: 48,
    costGrowth: 1.62,
    baseDurationSec: 200,
    durationGrowth: 1.72,
    effectText: (lv) => `+${lv * 18}% HP & Shield`,
  },
  {
    id: 'boss_hunter',
    name: 'Dreadnought Protocol',
    description: 'Higher Boss damage & bonus Blueprint chance.',
    iconIndex: 0,
    maxLevel: 10,
    baseCoinCost: 80,
    costGrowth: 1.75,
    baseDurationSec: 360,
    durationGrowth: 1.85,
    effectText: (lv) => `+${lv * 22}% Boss DMG`,
  },
];

export const SUPER_WEAPONS: SuperWeaponDef[] = [
  {
    id: 'orbital_laser',
    name: 'Orbital Railgun Laser',
    description: 'Sweeping piercing beam that melts Boss armor.',
    unlockWave: 10,
    blueprintCost: 2,
    upgradeBaseBlueprints: 2,
    cooldownSec: 24,
  },
  {
    id: 'missile_barrage',
    name: 'Homing Missile Barrage',
    description: 'Smart salvo rockets with heavy splash blasts.',
    unlockWave: 20,
    blueprintCost: 4,
    upgradeBaseBlueprints: 3,
    cooldownSec: 20,
  },
  {
    id: 'emp_shockwave',
    name: 'EMP Shockwave Dome',
    description: 'Full-arena stun, shield strip & knockback.',
    unlockWave: 30,
    blueprintCost: 6,
    upgradeBaseBlueprints: 3,
    cooldownSec: 28,
  },
  {
    id: 'defense_drones',
    name: 'Defense Drone Squadron',
    description: 'Boosts orbiting drone fire rate & plasma damage.',
    unlockWave: 15,
    blueprintCost: 3,
    upgradeBaseBlueprints: 2,
    cooldownSec: 0,
    passive: true,
  },
];

export const BIOMES: BiomeDef[] = [
  {
    tier: 1,
    name: 'Sunlit Ridge Outpost',
    subtitle: 'Daylight limestone plateau — Standard threat',
    unlockWave: 1,
    coinMultiplier: 1.0,
    bgAsset: 'daylight',
    tintOverlay: 'rgba(255, 250, 235, 0.0)',
    accentColor: '#0EA5E9',
  },
  {
    tier: 2,
    name: 'Highland Bastion',
    subtitle: 'Alpine steel relay — 2.2x Coin Yield',
    unlockWave: 15,
    coinMultiplier: 2.2,
    bgAsset: 'daylight',
    tintOverlay: 'rgba(186, 224, 255, 0.16)',
    accentColor: '#0284C7',
  },
  {
    tier: 3,
    name: 'Canyon Foundry',
    subtitle: 'Amber dusk industrial sector — 4.8x Coin Yield',
    unlockWave: 30,
    coinMultiplier: 4.8,
    bgAsset: 'dusk',
    tintOverlay: 'rgba(245, 158, 11, 0.05)',
    accentColor: '#D97706',
  },
  {
    tier: 4,
    name: 'Glacier Relay',
    subtitle: 'High-altitude frost frontier — 10.5x Coin Yield',
    unlockWave: 50,
    coinMultiplier: 10.5,
    bgAsset: 'daylight',
    tintOverlay: 'rgba(125, 211, 252, 0.24)',
    accentColor: '#06B6D4',
  },
  {
    tier: 5,
    name: 'Solar Citadel',
    subtitle: 'Orbital golden-hour fortress — 24.0x Coin Yield',
    unlockWave: 80,
    coinMultiplier: 24.0,
    bgAsset: 'dusk',
    tintOverlay: 'rgba(251, 146, 60, 0.14)',
    accentColor: '#EA580C',
  },
];

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'kill_50', title: 'First Perimeter', description: 'Destroy 50 rogue mechanical units.', target: 50, rewardCoins: 45, rewardBlueprints: 1, statKey: 'totalKills' },
  { id: 'kill_500', title: 'Steel Wall', description: 'Destroy 500 rogue mechanical units.', target: 500, rewardCoins: 180, rewardBlueprints: 2, statKey: 'totalKills' },
  { id: 'kill_2500', title: 'Iron Vanguard', description: 'Destroy 2,500 rogue mechanical units.', target: 2500, rewardCoins: 650, rewardBlueprints: 4, statKey: 'totalKills' },
  { id: 'wave_10', title: 'Hold The Line', description: 'Reach Wave 10 in any tier.', target: 10, rewardCoins: 90, rewardBlueprints: 2, statKey: 'highestWave' },
  { id: 'wave_25', title: 'Fortress Commander', description: 'Reach Wave 25 in any tier.', target: 25, rewardCoins: 280, rewardBlueprints: 3, statKey: 'highestWave' },
  { id: 'wave_50', title: 'Unbreakable Bastion', description: 'Reach Wave 50 in any tier.', target: 50, rewardCoins: 900, rewardBlueprints: 5, statKey: 'highestWave' },
  { id: 'boss_1', title: 'Goliath Breaker', description: 'Defeat your first Mega Boss.', target: 1, rewardCoins: 120, rewardBlueprints: 2, statKey: 'bossesDefeated' },
  { id: 'boss_10', title: 'Titan Hunter', description: 'Defeat 10 Mega Bosses.', target: 10, rewardCoins: 550, rewardBlueprints: 4, statKey: 'bossesDefeated' },
  { id: 'pods_5', title: 'Supply Intercept', description: 'Tap 5 airborne Supply Pods.', target: 5, rewardCoins: 80, rewardBlueprints: 1, statKey: 'supplyPodsCollected' },
  { id: 'labs_3', title: 'Chief Engineer', description: 'Complete 3 Lab Research projects.', target: 3, rewardCoins: 160, rewardBlueprints: 2, statKey: 'labsCompleted' },
  { id: 'upg_100', title: 'Tactical Tactician', description: 'Purchase 100 total upgrades.', target: 100, rewardCoins: 150, rewardBlueprints: 2, statKey: 'totalUpgradesBought' },
  { id: 'runs_5', title: 'Veteran Tactician', description: 'Complete 5 defense deployments.', target: 5, rewardCoins: 140, rewardBlueprints: 1, statKey: 'totalRuns' },
];

export const DAILY_REWARDS: DailyRewardDef[] = [
  { day: 1, label: 'Day 1', coins: 80, blueprints: 1 },
  { day: 2, label: 'Day 2', coins: 140, blueprints: 1 },
  { day: 3, label: 'Day 3', coins: 220, blueprints: 2 },
  { day: 4, label: 'Day 4', coins: 340, blueprints: 2 },
  { day: 5, label: 'Day 5', coins: 500, blueprints: 3 },
  { day: 6, label: 'Day 6', coins: 750, blueprints: 4 },
  { day: 7, label: 'Day 7', coins: 1200, blueprints: 6 },
];

export function getUpgradeCost(def: UpgradeDef, currentLevel: number): number {
  return Math.floor(def.baseCost * Math.pow(def.costGrowth, currentLevel));
}

export function getBulkUpgradeCost(
  def: UpgradeDef,
  currentLevel: number,
  amount: 1 | 5 | 10 | 'max',
  cash: number
): { count: number; totalCost: number } {
  const remaining = Math.max(0, def.maxLevel - currentLevel);
  if (remaining === 0) return { count: 0, totalCost: 0 };

  if (amount === 'max') {
    let total = 0;
    let count = 0;
    while (count < remaining) {
      const next = getUpgradeCost(def, currentLevel + count);
      if (total + next > cash) break;
      total += next;
      count++;
    }
    if (count === 0) {
      return { count: 1, totalCost: getUpgradeCost(def, currentLevel) };
    }
    return { count, totalCost: total };
  }

  const target = Math.min(amount, remaining);
  let total = 0;
  for (let i = 0; i < target; i++) {
    total += getUpgradeCost(def, currentLevel + i);
  }
  return { count: target, totalCost: total };
}

export function getWorkshopCost(def: WorkshopDef, level: number): number {
  return Math.floor(def.baseCost * Math.pow(def.costGrowth, level));
}

export function getWorkshopMultiplier(save: SaveData, wsId: string): number {
  const def = WORKSHOP_UPGRADES.find((w) => w.id === wsId);
  if (!def) return 1;
  const lv = save.workshopLevels[wsId] || 0;
  const milestone = getMilestoneMultiplier(lv);
  return (1 + lv * def.bonusPerLevel) * milestone;
}

export function getLabCost(def: LabDef, currentLevel: number): number {
  return Math.floor(def.baseCoinCost * Math.pow(def.costGrowth, currentLevel));
}

export function getLabDuration(def: LabDef, currentLevel: number): number {
  return Math.floor(def.baseDurationSec * Math.pow(def.durationGrowth, currentLevel));
}

export function getMaxLabSlots(save: SaveData): number {
  return save.stats.highestWave >= 25 ? 3 : 2;
}

export function getMaxUnlockedSpeed(save: SaveData): number {
  const lv = save.labLevels['game_speed'] || 0;
  return Math.min(3, 1 + lv * 0.5);
}

export function getWaveEnemyHp(wave: number, tier: number): number {
  const tierScale = Math.pow(3.8, tier - 1);
  // Healthy, always-challenging curve: snappy early waves, genuine pressure by W8-10, sustained scaling to W100+
  return 21 * tierScale * (1 + 0.24 * (wave - 1)) * Math.pow(1.148, wave - 1);
}

export function getWaveEnemyAtk(wave: number, tier: number): number {
  const tierScale = Math.pow(2.5, tier - 1);
  return 6.2 * tierScale * (1 + 0.20 * (wave - 1)) * Math.pow(1.108, wave - 1);
}

export function getWaveEnemyCount(wave: number): number {
  return Math.min(72, Math.floor(7 + 1.45 * wave + 0.015 * wave * wave));
}

export function getCashPerKill(wave: number, cashKillMult: number, overdrive: boolean): number {
  return Math.max(1, Math.round((4 + 0.85 * wave) * cashKillMult * (overdrive ? 1.5 : 1)));
}

export function getWaveClearCash(wave: number, waveBonusMult: number): number {
  return Math.round((18 + 6.5 * wave) * waveBonusMult);
}

export function getWaveClearCoins(wave: number, tier: number, coinMult: number): number {
  const biome = BIOMES.find((b) => b.tier === tier) || BIOMES[0];
  return Math.max(1, Math.ceil((3 + 0.75 * wave) * biome.coinMultiplier * coinMult));
}

export function getBossCoinReward(wave: number, tier: number, coinMult: number): number {
  const biome = BIOMES.find((b) => b.tier === tier) || BIOMES[0];
  return Math.max(5, Math.ceil(8 * biome.coinMultiplier * (1 + 0.35 * Math.floor(wave / 10)) * coinMult));
}
