export type Lang = 'ru' | 'en';

export type UnitType =
  | 'peon'
  | 'grunt'
  | 'wagon'
  | 'shaman'
  | 'shredder'
  | 'raider'
  | 'sapper';

export type PermanentUnitType = 'peon' | 'grunt' | 'wagon' | 'shaman' | 'shredder';

export type TileKind =
  | 0 // Empty cleared ground
  | 1 // Soft Pine / Birch
  | 2 // Dense Oak
  | 3 // Ancient Redwood
  | 4 // Ironwood
  | 5 // Fel-Wood (corruption)
  | 6 // Gold Vein
  | 7 // Rune Stone
  | 8 // Supply Crate / Chest
  | 9 // Ancient Monument (indestructible relief)
  | 10 // Heart of the Forest (Map Objective)
  | 11 // Sapling / Thorn regrowth (from forest spirit)
  | 12; // Explosive Powder Keg / Barrel

export type UnitState =
  | 'idle'
  | 'to_work'
  | 'chopping'
  | 'returning'
  | 'wandering'
  | 'scouting'
  | 'patrolling'
  | 'fleeing'
  | 'chasing_spirit'
  | 'loading'
  | 'unloading';

export type AutoStrategy = 'frontier' | 'beacon' | 'camp';

export interface EvolutionChoice {
  id: string;
  unit: PermanentUnitType;
  branch: 'a' | 'b';
  nameRu: string;
  nameEn: string;
  descRu: string;
  descEn: string;
  costGold: number;
  icon: string;
}

export interface AxeTier {
  tier: number;
  nameRu: string;
  nameEn: string;
  descRu: string;
  descEn: string;
  costWood: number;
  damageBonus: number;
  critChance: number; // 0..1
  armorPen: number; // reduces hard wood resistance
  bladeColor: string;
  glowColor: string;
  handleColor: string;
}

export interface SkillNode {
  id: string;
  category: 'general' | PermanentUnitType | 'active';
  nameRu: string;
  nameEn: string;
  descRu: string;
  descEn: string;
  costGold: number;
  maxLevel: number;
  requires?: string[];
  x: number; // skill tree graph 0..1000
  y: number;
  icon: string;
  effectPerLevel: string;
}

export interface ArtifactDef {
  id: string;
  nameRu: string;
  nameEn: string;
  descRu: string;
  descEn: string;
  icon: string;
  rarity: 'common' | 'rare' | 'epic';
}

export interface MutationDef {
  id: string;
  nameRu: string;
  nameEn: string;
  descRu: string;
  descEn: string;
  icon: string;
}

export interface TotemBlessingDef {
  id: string;
  nameRu: string;
  nameEn: string;
  descRu: string;
  descEn: string;
  costTotems: number;
  icon: string;
}

export interface AchievementDef {
  id: string;
  nameRu: string;
  nameEn: string;
  descRu: string;
  descEn: string;
  icon: string;
}

export interface TreeDef {
  base: string;
  hi: string;
  dark: string;
  hp: number;
  wood: number;
  minTier: number;
}

export interface BiomeMapDef {
  id: string;
  index: number;
  nameRu: string;
  nameEn: string;
  subtitleRu: string;
  subtitleEn: string;
  monumentNameRu: string;
  monumentNameEn: string;
  width: number;
  height: number;
  groundColor: string;
  groundAltColor: string;
  fogColor: string;
  edgeGlowColor: string;
  treePalette: Record<number, TreeDef>;
  hasSpirits: boolean;
  monumentShape: 'horde_crest' | 'wolf_totem' | 'doomhammer' | 'dark_portal';
}

export interface PathPoint {
  x: number;
  y: number;
}

export interface Unit {
  id: number;
  type: UnitType;
  x: number; // tile coords float
  y: number;
  vx: number;
  vy: number;
  angle: number;
  state: UnitState;
  carryWood: number;
  maxCarry: number;
  targetX: number;
  targetY: number;
  targetTileX: number;
  targetTileY: number;
  chopTimer: number;
  swingPhase: number;
  life: number; // -1 for permanent, >0 for timed active specials
  maxLife: number;
  buffTimer: number; // bloodlust aura
  auraRadius: number;
  attackCooldown: number;
  hitCount: number;
  stepTimer: number;
  path: PathPoint[];
  pathIdx: number;
  stuckTimer: number;
  pathTimer: number;
  workTimer: number;
  idleTimer: number;
}

export interface ForestSpirit {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  regrowTimer: number;
  fearTimer: number;
  state: 'wander' | 'regrow' | 'flee';
  targetX: number;
  targetY: number;
  wanderTimer: number;
  banshee: boolean;
}

export interface Outpost {
  id: number;
  x: number;
  y: number;
  level: number;
}

export interface FloatingText {
  id: number;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  kind: 'chip' | 'spark' | 'smoke' | 'ember' | 'leaf';
}

export interface Beacon {
  active: boolean;
  x: number;
  y: number;
  timer: number;
  maxTimer: number;
  cooldown: number;
}

export interface MapRuntimeState {
  mapId: string;
  seed: number;
  width: number;
  height: number;
  campX: number;
  campY: number;
  heartX: number;
  heartY: number;
  heartBroken: boolean;
  tiles: Uint8Array;
  hp: Int16Array;
  maxHp: Int16Array;
  explored: Uint8Array; // 0 = fog, 1 = seen
  visible: Uint8Array; // 0/1 currently in sight (recomputed)
  pileWood: Float32Array; // uncollected logs left on cleared tiles
  trail: Float32Array; // gold scent trail from raider + trampled path
  totalTreeTiles: number;
  clearedTreeTiles: number;
  totalMonumentTiles: number;
  revealedMonumentTiles: number;
  monumentRevealed: boolean;
  outposts: Outpost[];
  spirits: ForestSpirit[];
  beacon: Beacon;
}

export interface MetaProgress {
  totems: number; // currency earned from finding Heart of Forest
  blessings: number; // earned from 100% map clear
  unlockedMaps: string[];
  clearedHearts: string[];
  completed100Maps: string[];
  artifacts: string[];
  mutations: string[];
  unlockedBlessings: string[];
  achievements: string[];
  totalWoodAllTime: number;
  totalGoldAllTime: number;
  totalTreesAllTime: number;
  totalSpiritsBanished: number;
  totalArtifactsFound: number;
  totalPlayTime: number;
  lang: Lang;
  soundEnabled: boolean;
  sfxVolume: number;
  musicVolume: number;
  spiritsEnabled: boolean;
  uiScale: number;
}

export interface RunStats {
  mapId: string;
  seed: number;
  wood: number;
  gold: number;
  hutsLevel: number; // increases unit cap
  axeTier: number; // 0..5
  unitCounts: Record<PermanentUnitType, number>;
  skillLevels: Record<string, number>;
  evolutions: Partial<Record<PermanentUnitType, 'a' | 'b'>>;
  raiderCooldown: number;
  sapperCooldown: number;
  warCryCooldown: number;
  warCryActive: number;
  autoAssign: boolean;
  autoStrategy: AutoStrategy;
  autoHire: boolean;
  pendingOutpostPlace: boolean;
  pendingBeaconPlace: boolean;
  pendingSapperLaunch: boolean;
  totemClaimed: boolean;
  blessingClaimed: boolean;
  treesFelled: number;
  spiritsBanished: number;
  artifactsFound: number;
  playTime: number;
}

export interface SavedUnit {
  t: UnitType;
  x: number;
  y: number;
  c: number;
  s: UnitState;
  l: number;
}

export interface RunSnapshot {
  version: 1;
  savedAt: number;
  mapId: string;
  run: RunStats;
  map: {
    seed: number;
    tile: string;
    hp: string;
    pile: string;
    explored: string;
    cleared: number;
    totalTrees: number;
    heartBroken: boolean;
    heartX: number;
    heartY: number;
    monumentRevealed: boolean;
    outposts: Outpost[];
    spirits: ForestSpirit[];
    beacon: Beacon;
  };
  units: SavedUnit[];
  cam: { x: number; y: number; zoom: number } | null;
}
