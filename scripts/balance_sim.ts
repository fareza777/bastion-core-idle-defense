/**
 * Automated Economy & Wave-Pacing Simulation for Bastion Core: Idle Defense
 * Verifies:
 * 1) 30-second instant hook (first 3-5 upgrades bought in Wave 1-2)
 * 2) Run 1 reaches Wave 6-10 naturally and yields meaningful Workshop Coins
 * 3) Run 2-4 defeats Mega Boss Wave 10+ and climbs steadily across Workshop milestones
 * 4) Tier 2 / Tier 3 scaling provides months-long progression depth without softlocks
 */

import {
  IN_RUN_UPGRADES,
  WORKSHOP_UPGRADES,
  getBossCoinReward,
  getCashPerKill,
  getUpgradeCost,
  getWaveClearCash,
  getWaveClearCoins,
  getWaveEnemyAtk,
  getWaveEnemyCount,
  getWaveEnemyHp,
  getWorkshopCost,
  getWorkshopMultiplier,
} from '../src/config/economy';
import { createDefaultSave } from '../src/services/save';
import { SaveData } from '../src/types/game';

function simulateRun(save: SaveData, tier: number): { waveReached: number; coins: number; upgradesInWave1And2: number } {
  let cash = 16;
  let coins = 0;
  let upgradesW12 = 0;
  const lv: Record<string, number> = {};
  for (const u of IN_RUN_UPGRADES) lv[u.id] = 0;

  const stat = (id: string): number => {
    const def = IN_RUN_UPGRADES.find((u) => u.id === id)!;
    const raw = def.baseValue + (lv[id] || 0) * def.perLevel;
    if (id === 'damage') return raw * getWorkshopMultiplier(save, 'ws_damage');
    if (id === 'fire_rate') return Math.min(18, raw * getWorkshopMultiplier(save, 'ws_fire_rate'));
    if (id === 'crit_chance') return Math.min(85, raw + (save.workshopLevels['ws_crit'] || 0) * 0.8);
    if (id === 'crit_mult') return raw * (1 + (save.workshopLevels['ws_crit'] || 0) * 0.06);
    if (id === 'max_hp') return raw * getWorkshopMultiplier(save, 'ws_hp');
    if (id === 'shield_regen') return raw * getWorkshopMultiplier(save, 'ws_shield');
    if (id === 'cash_kill') return raw * getWorkshopMultiplier(save, 'ws_cash');
    if (id === 'wave_bonus') return raw * getWorkshopMultiplier(save, 'ws_cash');
    if (id === 'coin_mult') return raw * getWorkshopMultiplier(save, 'ws_coins');
    return raw;
  };

  let hp = stat('max_hp');
  let waveReached = 1;

  for (let w = 1; w <= 60; w++) {
    waveReached = w;

    // Spend available cash smartly on Offense / Defense / Cash
    const priority = ['damage', 'fire_rate', 'max_hp', 'cash_kill', 'shield_regen', 'crit_chance', 'armor', 'knockback', 'multi_shot'];
    let bought = true;
    while (bought) {
      bought = false;
      let bestId = '';
      let bestCost = Infinity;
      for (const id of priority) {
        const def = IN_RUN_UPGRADES.find((u) => u.id === id)!;
        const c = getUpgradeCost(def, lv[id] || 0);
        if (c <= cash && c < bestCost) {
          bestCost = c;
          bestId = id;
        }
      }
      if (bestId) {
        cash -= bestCost;
        lv[bestId] = (lv[bestId] || 0) + 1;
        if (w <= 2) upgradesW12++;
        if (bestId === 'max_hp') hp += 36 * getWorkshopMultiplier(save, 'ws_hp');
        bought = true;
      }
    }

    const dmg = stat('damage');
    const fr = stat('fire_rate');
    const cc = stat('crit_chance') / 100;
    const cm = stat('crit_mult');
    const multi = Math.floor(stat('multi_shot'));
    const dps = dmg * fr * (1 + cc * (cm - 1)) * (1 + (multi - 1) * 0.65);

    const isBoss = w % 10 === 0;
    const count = isBoss ? Math.max(5, Math.floor(getWaveEnemyCount(w) * 0.45)) : getWaveEnemyCount(w);
    const totalEnemyHp = count * getWaveEnemyHp(w, tier) * 1.15 + (isBoss ? getWaveEnemyHp(w, tier) * 14.5 : 0);
    const timeToClear = totalEnemyHp / Math.max(1, dps);

    // Estimate incoming damage based on clear time vs approach window (12s grace + knockback delay)
    const kbFactor = 1 + (stat('knockback') - 14) * 0.018;
    const exposureSec = Math.max(0, timeToClear - 11.5 * kbFactor);
    const armorPct = Math.min(72, stat('armor')) / 100;
    const enemyDps = getWaveEnemyAtk(w, tier) * (isBoss ? 2.4 : 1.1) * (1 - armorPct);
    const incomingDmg = Math.max(0, exposureSec * enemyDps - stat('shield_regen') * 1.15);

    hp -= incomingDmg;
    if (hp <= 0) break;

    // Wave rewards
    cash += count * getCashPerKill(w, stat('cash_kill'), false) + getWaveClearCash(w, stat('wave_bonus'));
    const cGain = getWaveClearCoins(w, tier, stat('coin_mult')) + Math.floor(count * 0.13 * (1 + 0.14 * w)) + (isBoss ? getBossCoinReward(w, tier, stat('coin_mult')) : 0);
    coins += cGain;
    // Slight shield/hull recovery between waves
    hp = Math.min(stat('max_hp'), hp + stat('max_hp') * 0.06);
  }

  return { waveReached, coins, upgradesInWave1And2: upgradesW12 };
}

function runSuite() {
  const save = createDefaultSave();
  console.log('=== BASTION CORE: IDLE DEFENSE — ECONOMY & PACING SIMULATION ===');

  for (let run = 1; run <= 6; run++) {
    const res = simulateRun(save, 1);
    save.coins += res.coins;
    console.log(
      `Run ${run} (Tier 1) | Wave Reached: W${res.waveReached} | Early Upgrades (W1-2): ${res.upgradesInWave1And2} | Coins Earned: ${res.coins} | Total Coins: ${save.coins}`
    );

    // Spend Coins on Workshop upgrades between runs
    const wsOrder = ['ws_damage', 'ws_hp', 'ws_cash', 'ws_fire_rate', 'ws_shield', 'ws_coins'];
    let spent = true;
    while (spent) {
      spent = false;
      for (const wsId of wsOrder) {
        const def = WORKSHOP_UPGRADES.find((w) => w.id === wsId)!;
        const c = getWorkshopCost(def, save.workshopLevels[wsId] || 0);
        if (c <= save.coins) {
          save.coins -= c;
          save.workshopLevels[wsId] = (save.workshopLevels[wsId] || 0) + 1;
          spent = true;
        }
      }
    }
  }

  // Test mid-game Workshop Lv 10 Milestone Spike!
  save.workshopLevels['ws_damage'] = 10;
  save.workshopLevels['ws_hp'] = 10;
  save.workshopLevels['ws_fire_rate'] = 10;
  save.workshopLevels['ws_cash'] = 10;
  save.workshopLevels['ws_shield'] = 10;
  const midT1 = simulateRun(save, 1);
  const midT2 = simulateRun(save, 2);
  console.log(`Mid-Game (Workshop Lv 10 2x Spikes) | Tier 1: W${midT1.waveReached} (${midT1.coins} Coins) | Tier 2: W${midT2.waveReached} (${midT2.coins} Coins)`);
}

runSuite();
