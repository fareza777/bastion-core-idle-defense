import { LAB_RESEARCHES, createBountyForIndex } from '../config/economy';
import { OfflineReportData, SaveData } from '../types/game';

const SAVE_KEY = 'bastion_core_save_v1';
const BACKUP_KEY = 'bastion_core_save_v1_bak';
const IDB_NAME = 'BastionCoreDB';
const IDB_STORE = 'saves';

export function createDefaultSave(): SaveData {
  const now = Date.now();
  return {
    version: 1,
    createdAt: now,
    lastSavedAt: now,
    coins: 0,
    blueprints: 0,
    selectedTier: 1,
    highestTierUnlocked: 1,
    bestWavePerTier: { 1: 1 },
    bestCoinsPerHour: 36,
    workshopLevels: {},
    labLevels: {},
    activeLabJobs: [],
    superWeaponLevels: {
      orbital_laser: 0,
      missile_barrage: 0,
      emp_shockwave: 0,
      defense_drones: 0,
    },
    claimedAchievements: [],
    dailyLastClaimDate: '',
    dailyStreak: 0,
    bounty: createBountyForIndex(0),
    introSeen: false,
    onboardingDone: false,
    removeAdsOwned: false,
    selectedSpeed: 1,
    settings: {
      theme: 'light', // F7 Developer Standard: Light Mode default
      sfxVolume: 0.75,
      ambienceVolume: 0.35,
      muted: false,
      haptics: true,
      screenShake: true,
      damageNumbers: true,
    },
    stats: {
      totalKills: 0,
      bossesDefeated: 0,
      highestWave: 1,
      totalRuns: 0,
      totalCoinsEarned: 0,
      totalUpgradesBought: 0,
      supplyPodsCollected: 0,
      labsCompleted: 0,
    },
  };
}

function simpleChecksum(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

interface WrappedSave {
  checksum: string;
  payload: SaveData;
}

function parseWrapped(raw: string | null): SaveData | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as WrappedSave | SaveData;
    if ('payload' in parsed && 'checksum' in parsed) {
      const expected = simpleChecksum(JSON.stringify(parsed.payload));
      if (expected !== parsed.checksum) return null;
      return mergeDefaults(parsed.payload);
    }
    if ('version' in parsed) {
      return mergeDefaults(parsed);
    }
    return null;
  } catch {
    return null;
  }
}

function mergeDefaults(loaded: Partial<SaveData>): SaveData {
  const def = createDefaultSave();
  return {
    ...def,
    ...loaded,
    bestWavePerTier: { ...def.bestWavePerTier, ...(loaded.bestWavePerTier || {}) },
    workshopLevels: { ...def.workshopLevels, ...(loaded.workshopLevels || {}) },
    labLevels: { ...def.labLevels, ...(loaded.labLevels || {}) },
    activeLabJobs: Array.isArray(loaded.activeLabJobs) ? loaded.activeLabJobs : [],
    superWeaponLevels: { ...def.superWeaponLevels, ...(loaded.superWeaponLevels || {}) },
    claimedAchievements: Array.isArray(loaded.claimedAchievements) ? loaded.claimedAchievements : [],
    bounty: loaded.bounty && typeof loaded.bounty.target === 'number' ? { ...def.bounty, ...loaded.bounty } : def.bounty,
    settings: { ...def.settings, ...(loaded.settings || {}) },
    stats: { ...def.stats, ...(loaded.stats || {}) },
  };
}

function writeIdbBackup(serialized: string): void {
  if (typeof indexedDB === 'undefined') return;
  try {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(serialized, SAVE_KEY);
      } catch {
        // Ignore IDB quota failures gracefully
      }
    };
  } catch {
    // Ignore restricted contexts
  }
}

export function loadSave(): SaveData {
  const primary = parseWrapped(localStorage.getItem(SAVE_KEY));
  if (primary) return primary;
  const backup = parseWrapped(localStorage.getItem(BACKUP_KEY));
  if (backup) return backup;
  return createDefaultSave();
}

export function persistSave(save: SaveData): void {
  save.lastSavedAt = Date.now();
  const payloadStr = JSON.stringify(save);
  const wrapped: WrappedSave = {
    checksum: simpleChecksum(payloadStr),
    payload: save,
  };
  const serialized = JSON.stringify(wrapped);
  try {
    const prev = localStorage.getItem(SAVE_KEY);
    if (prev) localStorage.setItem(BACKUP_KEY, prev);
    localStorage.setItem(SAVE_KEY, serialized);
  } catch {
    // Storage full fallback
  }
  writeIdbBackup(serialized);
}

export function processLabTimers(save: SaveData, now = Date.now()): Array<{ name: string; level: number }> {
  const completed: Array<{ name: string; level: number }> = [];
  const remaining = [];
  for (const job of save.activeLabJobs) {
    const elapsedSec = (now - job.startedAt) / 1000;
    if (elapsedSec >= job.durationSec) {
      save.labLevels[job.labId] = Math.max(save.labLevels[job.labId] || 0, job.targetLevel);
      save.stats.labsCompleted += 1;
      const def = LAB_RESEARCHES.find((l) => l.id === job.labId);
      completed.push({ name: def ? def.name : job.labId, level: job.targetLevel });
    } else {
      remaining.push(job);
    }
  }
  save.activeLabJobs = remaining;
  return completed;
}

export function calculateOfflineProgression(save: SaveData): OfflineReportData | null {
  const now = Date.now();
  const elapsedSec = Math.max(0, (now - save.lastSavedAt) / 1000);
  const completedLabs = processLabTimers(save, now);

  // Only show offline popup if away >= 5 minutes (300s) OR a lab completed offline
  if (elapsedSec < 300 && completedLabs.length === 0) {
    return null;
  }

  const capLab = save.labLevels['offline_capacitor'] || 0;
  const capHours = 8 + capLab; // 8h base up to 12h
  const cappedSec = Math.min(elapsedSec, capHours * 3600);
  const yieldMult = 1 + capLab * 0.15;
  const coinsPerHour = Math.max(24, save.bestCoinsPerHour * 0.45) * yieldMult;
  const coinsEarned = Math.max(0, Math.floor((cappedSec / 3600) * coinsPerHour));

  if (coinsEarned <= 0 && completedLabs.length === 0) {
    return null;
  }

  return {
    elapsedSec,
    cappedSec,
    coinsEarned,
    completedLabs,
  };
}

export function getTodayDateString(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
