import type { PermanentUnitType, UnitType } from './types.js';

/** Base statistics for every living unit. Damage is per chop swing. */
export interface UnitStat {
  speed: number;
  damage: number; // 0 = cannot chop
  swing: number; // seconds between swings
  carry: number;
  reach: number;
  tierBonus: number; // extra wood hardness this unit can bite through
  splash: number; // share of damage that hits adjacent trees (0..1)
  reveal: number;
  radius: number;
}

export const UNIT_STATS: Record<UnitType, UnitStat> = {
  peon: { speed: 3.25, damage: 1.55, swing: 0.5, carry: 12, reach: 1.5, tierBonus: 0, splash: 0, reveal: 5, radius: 0.28 },
  grunt: { speed: 2.9, damage: 4.4, swing: 0.72, carry: 24, reach: 1.6, tierBonus: 1, splash: 0.25, reveal: 5.5, radius: 0.34 },
  wagon: { speed: 2.75, damage: 0, swing: 1, carry: 60, reach: 0, tierBonus: 0, splash: 0, reveal: 6, radius: 0.4 },
  shaman: { speed: 3.15, damage: 1.2, swing: 1.6, carry: 0, reach: 3.4, tierBonus: 2, splash: 0.15, reveal: 6.5, radius: 0.3 },
  shredder: { speed: 3.05, damage: 8.6, swing: 0.38, carry: 60, reach: 1.75, tierBonus: 99, splash: 0.3, reveal: 6, radius: 0.42 },
  raider: { speed: 9.5, damage: 0, swing: 1, carry: 0, reach: 0, tierBonus: 0, splash: 0, reveal: 6.5, radius: 0.3 },
  sapper: { speed: 6.8, damage: 0, swing: 1, carry: 0, reach: 0, tierBonus: 0, splash: 0, reveal: 5, radius: 0.26 },
};

export const BAL = {
  capBase: 6,
  capPerHut: 2,
  maxHuts: 9,
  hutCostBase: 55,
  hutCostGrowth: 1.52,
  outpostCostBase: 190,
  outpostCostStep: 130,
  maxOutposts: 3,
  peonBaseCost: 22,
  axeCostScale: 1,
  raiderCooldown: 55,
  raiderLife: 20,
  sapperCooldown: 70,
  warCryCooldown: 100,
  warCryDuration: 12,
  auraRadius: 6.2,
  auraChopBonus: 0.35,
  auraSpeedBonus: 0.25,
  wagonPickupRadius: 2.2,
  wagonIdleBeforeReturn: 5,
  dropoffRadius: 2,
  spiritFearRadius: 2.8,
  spiritRegrowRadius: 7,
  spiritRegrowInterval: 5.5,
  spiritBanishGold: 22,
  heartVictoryTotems: 1,
  clear100Totems: 1,
  achievementBonus: 0.01,
  blessingBonus: 0.05,
  maxParticles: 420,
  visibleInterval: 0.14,
  saveInterval: 12,
  goldVeinGold: 18,
  runeGold: 24,
  crateGold: 26,
  sapperRadius: 2.7,
  sapperWoodBonus: 1.25,
};

export const UNIT_HOTKEYS: Record<PermanentUnitType, string> = {
  peon: '1',
  grunt: '2',
  wagon: '3',
  shaman: '4',
  shredder: '5',
};

export const MAX_LEVEL_HINT = 999;
