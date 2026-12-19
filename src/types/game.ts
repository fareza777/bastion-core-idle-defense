export type ThemeMode = 'light' | 'dark';
export type UpgradeCategory = 'offense' | 'defense' | 'utility';
export type BuyMultiplier = 1 | 5 | 10 | 'max';
export type ConsoleTab = 'offense' | 'defense' | 'utility' | 'meta';
export type MetaSubTab = 'workshop' | 'lab' | 'weapons' | 'tiers';

export type EnemyType =
  | 'scout_drone'
  | 'armored_crawler'
  | 'fast_striker'
  | 'shielded_tank'
  | 'siege_artillery'
  | 'boss_goliath'
  | 'boss_valkyrie'
  | 'boss_aegis';

export type SuperWeaponId = 'orbital_laser' | 'missile_barrage' | 'emp_shockwave' | 'defense_drones';

export interface UpgradeDef {
  id: string;
  name: string;
  shortDesc: string;
  category: UpgradeCategory;
  iconIndex: number; // index into 16-icon stat sheet (0..15)
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
  baseValue: number;
  perLevel: number;
  unit: string;
  format?: (val: number) => string;
}

export interface WorkshopDef {
  id: string;
  linkedStat: string;
  name: string;
  shortDesc: string;
  iconIndex: number;
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
  bonusPerLevel: number;
  unit: string;
}

export interface LabDef {
  id: string;
  name: string;
  description: string;
  iconIndex: number;
  maxLevel: number;
  baseCoinCost: number;
  costGrowth: number;
  baseDurationSec: number;
  durationGrowth: number;
  effectText: (level: number) => string;
}

export interface ActiveLabJob {
  labId: string;
  targetLevel: number;
  startedAt: number;
  durationSec: number;
}

export interface SuperWeaponDef {
  id: SuperWeaponId;
  name: string;
  description: string;
  unlockWave: number;
  blueprintCost: number;
  upgradeBaseBlueprints: number;
  cooldownSec: number;
  passive?: boolean;
}

export interface BiomeDef {
  tier: number;
  name: string;
  subtitle: string;
  unlockWave: number;
  coinMultiplier: number;
  bgAsset: 'daylight' | 'dusk';
  tintOverlay: string;
  accentColor: string;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  target: number;
  rewardCoins: number;
  rewardBlueprints: number;
  statKey: keyof LifetimeStats;
}

export interface DailyRewardDef {
  day: number;
  label: string;
  coins: number;
  blueprints: number;
}

export interface LifetimeStats {
  totalKills: number;
  bossesDefeated: number;
  highestWave: number;
  totalRuns: number;
  totalCoinsEarned: number;
  totalUpgradesBought: number;
  supplyPodsCollected: number;
  labsCompleted: number;
}

export interface SettingsState {
  theme: ThemeMode;
  sfxVolume: number; // 0..1
  ambienceVolume: number; // 0..1
  muted: boolean;
  haptics: boolean;
  screenShake: boolean;
  damageNumbers: boolean;
}

export interface SaveData {
  version: number;
  createdAt: number;
  lastSavedAt: number;
  coins: number;
  blueprints: number;
  selectedTier: number;
  highestTierUnlocked: number;
  bestWavePerTier: Record<number, number>;
  bestCoinsPerHour: number;
  workshopLevels: Record<string, number>;
  labLevels: Record<string, number>;
  activeLabJobs: ActiveLabJob[];
  superWeaponLevels: Record<SuperWeaponId, number>; // 0 = locked, 1+ = unlocked & upgraded
  claimedAchievements: string[];
  dailyLastClaimDate: string; // YYYY-MM-DD
  dailyStreak: number; // 0..7
  introSeen: boolean;
  onboardingDone: boolean;
  removeAdsOwned: boolean;
  selectedSpeed: number;
  settings: SettingsState;
  stats: LifetimeStats;
}

export interface RunSummaryData {
  tier: number;
  waveReached: number;
  kills: number;
  bossesKilled: number;
  coinsEarned: number;
  blueprintsEarned: number;
  durationSec: number;
  isNewBestWave: boolean;
  doubledByAd: boolean;
}

export interface OfflineReportData {
  elapsedSec: number;
  cappedSec: number;
  coinsEarned: number;
  completedLabs: Array<{ name: string; level: number }>;
}
