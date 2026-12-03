import { ACHIEVEMENTS, ARTIFACTS, AXE_TIERS, BIOME_MAPS, EVOLUTIONS, MUTATIONS, SKILL_NODES, TOTEM_BLESSINGS, UNIT_BASE_COST_WOOD, UNIT_COST_GROWTH } from '../data.js';
import { BAL, UNIT_STATS } from '../balance.js';
import { generateMap } from '../mapGen.js';
import { adjacentSlot, findPath, isWalkable } from './path.js';
import { decodeF32, decodeI16, decodeU8, defaultRun, encodeF32, encodeI16, encodeU8 } from '../storage.js';
import type { SoundEngine } from '../audio.js';
import type {
  Beacon,
  BiomeMapDef,
  ForestSpirit,
  MetaProgress,
  Particle,
  PathPoint,
  PermanentUnitType,
  RunSnapshot,
  RunStats,
  SavedUnit,
  SkillNode,
  TreeDef,
  Unit,
  UnitType,
} from '../types.js';

export type ToastKind = 'info' | 'good' | 'bad' | 'gold' | 'epic';

export interface WorldEvents {
  toast: (key: string, kind?: ToastKind, arg?: string) => void;
  achievement: (id: string) => void;
  artifact: (id: string) => void;
  victory: () => void;
  clear100: () => void;
  heartFound: () => void;
  changed: () => void;
  save: () => void;
}

const SKILL_BY_ID: Record<string, SkillNode> = {};
for (const node of SKILL_NODES) SKILL_BY_ID[node.id] = node;

const MAX_PARTICLES = BAL.maxParticles;

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

function hash01(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export class World {
  meta: MetaProgress;
  run: RunStats;
  map: ReturnType<typeof generateMap>;
  def: BiomeMapDef;
  units: Unit[] = [];
  particles: Particle[] = [];
  floaters: import('../types.js').FloatingText[] = [];
  sound: SoundEngine;
  events: WorldEvents;

  time = 0;
  nextId = 1;
  shake = 0;
  heartDiscovered = false;

  private visTimer = 0;
  private autoTimer = 0;
  private autoHireTimer = 0;
  private achTimer = 0;
  private saveTimer = 0;
  private hintTimer = 0;

  constructor(meta: MetaProgress, sound: SoundEngine, events: WorldEvents) {
    this.meta = meta;
    this.sound = sound;
    this.events = events;
    this.def = BIOME_MAPS[0];
    this.run = defaultRun(meta, this.def.id, (Math.random() * 1e9) | 0);
    this.map = generateMap(this.def, this.run.seed);
    this.spawnInitialUnits();
    this.updateVisibility(1);
  }

  // ─────────────────────────────── maps & lifecycle ───────────────────────────────

  startMap(mapId: string, snapshot?: RunSnapshot): void {
    this.units = [];
    this.particles = [];
    this.floaters = [];
    this.time = 0;
    this.nextId = 1;
    this.shake = 0;
    this.heartDiscovered = false;
    this.visTimer = 0;
    this.autoTimer = 0;
    this.autoHireTimer = 0;
    this.saveTimer = 0;

    const def = BIOME_MAPS.find((m) => m.id === mapId) ?? BIOME_MAPS[0];
    if (snapshot) {
      this.restore(snapshot, def);
      return;
    }
    this.def = def;
    const seed = (Math.random() * 1e9) | 0;
    this.run = defaultRun(this.meta, def.id, seed);
    this.map = generateMap(def, seed);
    this.spawnInitialUnits();
    if (this.meta.unlockedBlessings.includes('bless_sonar')) {
      this.revealAt(this.map.heartX + 0.5, this.map.heartY + 0.5, 9);
    }
    this.updateVisibility(1);
    this.events.changed();
    this.events.save();
  }

  newRun(mapId: string): void {
    this.startMap(mapId);
  }

  private spawnInitialUnits(): void {
    const types: PermanentUnitType[] = ['peon', 'grunt', 'wagon', 'shaman', 'shredder'];
    let slot = 0;
    for (const type of types) {
      const count = this.run.unitCounts[type] ?? 0;
      for (let i = 0; i < count; i++) {
        const angle = (slot / 8) * Math.PI * 2;
        const radius = 3.2 + (slot % 3) * 0.7;
        this.spawnUnit(type, this.map.campX + 0.5 + Math.cos(angle) * radius, this.map.campY + 0.5 + Math.sin(angle) * radius);
        slot++;
      }
    }
  }

  spawnUnit(type: UnitType, x: number, y: number, life = -1): Unit {
    const u: Unit = {
      id: this.nextId++,
      type,
      x,
      y,
      vx: 0,
      vy: 0,
      angle: 0,
      state: 'idle',
      carryWood: 0,
      maxCarry: UNIT_STATS[type].carry,
      targetX: x,
      targetY: y,
      targetTileX: -1,
      targetTileY: -1,
      chopTimer: 0.2,
      swingPhase: Math.random() * 10,
      life,
      maxLife: life > 0 ? life : 0,
      buffTimer: 0,
      auraRadius: 0,
      attackCooldown: 0,
      hitCount: 0,
      stepTimer: Math.random() * 10,
      path: [],
      pathIdx: 0,
      stuckTimer: 0,
      pathTimer: 0,
      workTimer: 0,
      idleTimer: Math.random() * 0.8,
    };
    this.units.push(u);
    return u;
  }

  // ─────────────────────────────── economy / upgrades ───────────────────────────────

  get axe() {
    return AXE_TIERS[Math.max(0, Math.min(AXE_TIERS.length - 1, this.run.axeTier))];
  }

  get nextAxe() {
    return AXE_TIERS[this.run.axeTier + 1] ?? null;
  }

  unitCap(): number {
    return BAL.capBase + this.run.hutsLevel * BAL.capPerHut;
  }

  outpostLimit(): number {
    return Math.min(BAL.maxOutposts, 1 + this.skill('unlock_outpost'));
  }

  sapperRadius(): number {
    return BAL.sapperRadius * (this.hasArtifact('powder_keg') ? 1.35 : 1);
  }

  canPlaceOutpostAt(tx: number, ty: number): boolean {
    if (!this.isWalkableTile(tx, ty) || !this.isExplored(tx, ty)) return false;
    if (dist(tx + 0.5, ty + 0.5, this.map.campX, this.map.campY) < 5) return false;
    for (const o of this.map.outposts) {
      if (dist(tx, ty, o.x, o.y) < 4) return false;
    }
    return true;
  }

  outpostCost(): number {
    return BAL.outpostCostBase + this.map.outposts.length * BAL.outpostCostStep;
  }

  hutCost(): number {
    return Math.round(BAL.hutCostBase * Math.pow(BAL.hutCostGrowth, this.run.hutsLevel));
  }

  unitCost(type: PermanentUnitType): number {
    const base = UNIT_BASE_COST_WOOD[type];
    return Math.round(base * Math.pow(UNIT_COST_GROWTH[type], this.run.unitCounts[type] ?? 0));
  }

  isUnlocked(type: PermanentUnitType): boolean {
    if (type === 'peon') return true;
    if (type === 'grunt') return this.skill('unlock_grunt') > 0;
    if (type === 'wagon') return this.skill('unlock_wagon') > 0;
    if (type === 'shaman') return this.skill('unlock_shaman') > 0;
    if (type === 'shredder') return this.skill('unlock_shredder') > 0;
    return false;
  }

  atCap(): boolean {
    const total = this.units.filter((u) => u.life < 0 && u.type !== 'wagon' && u.type !== 'raider' && u.type !== 'sapper').length;
    return total >= this.unitCap();
  }

  totalHorde(): number {
    return this.units.filter((u) => u.life < 0 && u.type !== 'wagon' && u.type !== 'raider' && u.type !== 'sapper').length;
  }

  hireError(type: PermanentUnitType): string | null {
    if (!this.isUnlocked(type)) return 'needSkill';
    if (this.atCap()) return 'capReached';
    if (this.run.wood < this.unitCost(type)) return 'outOfWood';
    return null;
  }

  hire(type: PermanentUnitType, silent = false): boolean {
    const err = this.hireError(type);
    if (err) {
      if (!silent) this.events.toast(err, 'bad');
      return false;
    }
    const cost = this.unitCost(type);
    this.run.wood -= cost;
    this.run.unitCounts[type] = (this.run.unitCounts[type] ?? 0) + 1;
    const angle = Math.random() * Math.PI * 2;
    const spawn = this.findSpawnSpot(this.map.campX + 0.5 + Math.cos(angle) * 4.2, this.map.campY + 0.5 + Math.sin(angle) * 4.2);
    const u = this.spawnUnit(type, spawn.x, spawn.y);
    u.idleTimer = 0;
    this.sound.playDropOff();
    this.floaters.push({
      id: this.nextId++,
      x: spawn.x,
      y: spawn.y - 1,
      vy: -0.5,
      text: `-${Math.round(cost)}🪵`,
      color: '#fca5a5',
      life: 1.4,
      maxLife: 1.4,
      scale: 0.9,
    });
    if (!silent) this.events.toast('hired', 'good', type);
    this.checkAchievements();
    this.events.changed();
    this.events.save();
    return true;
  }

  buildHut(): boolean {
    if (this.run.hutsLevel >= BAL.maxHuts) {
      this.events.toast('maxed', 'bad');
      return false;
    }
    const cost = this.hutCost();
    if (this.run.wood < cost) {
      this.events.toast('outOfWood', 'bad');
      return false;
    }
    this.run.wood -= cost;
    this.run.hutsLevel++;
    this.sound.playDropOff();
    this.events.toast('builtHut', 'good');
    this.events.changed();
    this.events.save();
    return true;
  }

  upgradeAxe(): boolean {
    const next = this.nextAxe;
    if (!next) {
      this.events.toast('axeMaxed', 'info');
      return false;
    }
    const cost = Math.round(next.costWood * (this.meta.mutations.includes('mut_cheap_axe') ? 0.8 : 1));
    if (this.run.wood < cost) {
      this.events.toast('outOfWood', 'bad');
      return false;
    }
    this.run.wood -= cost;
    this.run.axeTier++;
    this.sound.playFanfare();
    this.events.toast('axeUpgraded', 'epic', this.meta.lang === 'ru' ? next.nameRu : next.nameEn);
    this.checkAchievements();
    this.retargetAll();
    this.events.changed();
    this.events.save();
    return true;
  }

  skill(id: string): number {
    return this.run.skillLevels[id] ?? 0;
  }

  skillNode(id: string): SkillNode | undefined {
    return SKILL_BY_ID[id];
  }

  skillRequirementsMet(node: SkillNode): boolean {
    if (!node.requires) return true;
    return node.requires.every((req) => this.skill(req) > 0);
  }

  skillError(id: string): string | null {
    const node = SKILL_BY_ID[id];
    if (!node) return 'locked';
    if (this.skill(id) >= node.maxLevel) return 'maxLevel';
    if (!this.skillRequirementsMet(node)) return 'requiresNode';
    if (this.run.gold < node.costGold) return 'outOfGold';
    return null;
  }

  buySkill(id: string): boolean {
    const err = this.skillError(id);
    if (err) {
      this.events.toast(err, 'bad');
      return false;
    }
    const node = SKILL_BY_ID[id];
    this.run.gold -= node.costGold;
    this.run.skillLevels[id] = this.skill(id) + 1;
    this.sound.playFanfare();
    this.events.toast('skillLearned', 'good', this.meta.lang === 'ru' ? node.nameRu : node.nameEn);
    this.checkAchievements();
    this.retargetAll();
    this.events.changed();
    this.events.save();
    return true;
  }

  evolutionFor(type: PermanentUnitType): 'a' | 'b' | undefined {
    return this.run.evolutions[type];
  }

  evolutionChoices(type: PermanentUnitType): typeof EVOLUTIONS {
    return EVOLUTIONS.filter((e) => e.unit === type);
  }

  chooseEvolution(type: PermanentUnitType, branch: 'a' | 'b'): boolean {
    if (this.run.evolutions[type]) {
      this.events.toast('alreadyChosen', 'bad');
      return false;
    }
    if (!this.isUnlocked(type)) {
      this.events.toast('needSkill', 'bad');
      return false;
    }
    const choice = EVOLUTIONS.find((e) => e.unit === type && e.branch === branch);
    if (!choice) return false;
    if (this.run.gold < choice.costGold) {
      this.events.toast('outOfGold', 'bad');
      return false;
    }
    this.run.gold -= choice.costGold;
    this.run.evolutions[type] = branch;
    this.sound.playFanfare();
    this.events.toast('evoChosen', 'epic', this.meta.lang === 'ru' ? choice.nameRu : choice.nameEn);
    this.unlockAchievement('evo_1');
    this.retargetAll();
    this.events.changed();
    this.events.save();
    return true;
  }

  blessingOwned(id: string): boolean {
    return this.meta.unlockedBlessings.includes(id);
  }

  buyBlessing(id: string): boolean {
    const def = TOTEM_BLESSINGS.find((b) => b.id === id);
    if (!def) return false;
    if (this.blessingOwned(id)) return false;
    if (this.meta.totems < def.costTotems) {
      this.events.toast('outOfTotems', 'bad');
      return false;
    }
    this.meta.totems -= def.costTotems;
    this.meta.unlockedBlessings.push(id);
    if (id === 'bless_starting_hut' && this.run.hutsLevel < 2) this.run.hutsLevel = 2;
    this.sound.playFanfare();
    this.events.toast('blessingBought', 'epic', this.meta.lang === 'ru' ? def.nameRu : def.nameEn);
    this.events.changed();
    this.events.save();
    return true;
  }

  applyMutation(id: string): void {
    if (this.meta.mutations.includes(id)) return;
    this.meta.mutations.push(id);
    const mut = MUTATIONS.find((m) => m.id === id);
    if (mut) this.events.toast('victoryBonus', 'epic', this.meta.lang === 'ru' ? mut.nameRu : mut.nameEn);
    this.sound.playFanfare();
    this.events.changed();
    this.events.save();
  }

  availableMutations(): typeof MUTATIONS {
    return MUTATIONS.filter((m) => !this.meta.mutations.includes(m.id));
  }

  // ─────────────────────────────── abilities / placement ───────────────────────────────

  requestOutpost(): boolean {
    if (this.skill('unlock_outpost') <= 0) {
      this.events.toast('needOutpostSkill', 'bad');
      return false;
    }
    if (this.map.outposts.length >= this.outpostLimit()) {
      this.events.toast('maxOutposts', 'bad');
      return false;
    }
    if (this.run.wood < this.outpostCost()) {
      this.events.toast('outOfWood', 'bad');
      return false;
    }
    this.run.pendingOutpostPlace = true;
    this.run.pendingBeaconPlace = false;
    this.run.pendingSapperLaunch = false;
    this.events.changed();
    return true;
  }

  placeOutpost(tx: number, ty: number): boolean {
    if (!this.run.pendingOutpostPlace) return false;
    if (!this.isWalkableTile(tx, ty) || !this.isExplored(tx, ty)) {
      this.events.toast('placeOnGround', 'bad');
      return false;
    }
    if (dist(tx + 0.5, ty + 0.5, this.map.campX, this.map.campY) < 5) {
      this.events.toast('placeOnGround', 'bad');
      return false;
    }
    for (const o of this.map.outposts) {
      if (dist(tx, ty, o.x, o.y) < 4) {
        this.events.toast('outpostTooClose', 'bad');
        return false;
      }
    }
    const cost = this.outpostCost();
    if (this.run.wood < cost) {
      this.events.toast('outOfWood', 'bad');
      return false;
    }
    this.run.wood -= cost;
    this.map.outposts.push({ id: this.map.outposts.length + 1, x: tx, y: ty, level: 1 });
    this.run.pendingOutpostPlace = false;
    this.revealAt(tx + 0.5, ty + 0.5, 8);
    this.sound.playDropOff();
    this.events.toast('outpostBuilt', 'good');
    this.unlockAchievement('outpost_1');
    this.retargetAll();
    this.events.changed();
    this.events.save();
    return true;
  }

  requestBeacon(): boolean {
    this.run.pendingBeaconPlace = true;
    this.run.pendingOutpostPlace = false;
    this.run.pendingSapperLaunch = false;
    this.events.changed();
    return true;
  }

  placeBeacon(tx: number, ty: number): boolean {
    if (!this.run.pendingBeaconPlace) return false;
    if (!this.isExplored(tx, ty)) {
      this.events.toast('placeOnGround', 'bad');
      return false;
    }
    this.map.beacon = {
      active: true,
      x: tx + 0.5,
      y: ty + 0.5,
      timer: 45,
      maxTimer: 45,
      cooldown: 12,
    };
    this.run.pendingBeaconPlace = false;
    this.run.autoStrategy = 'beacon';
    this.sound.playWarCry();
    this.events.toast('beaconPlaced', 'good');
    this.retargetAll();
    this.events.changed();
    this.events.save();
    return true;
  }

  launchRaider(): boolean {
    if (this.skill('unlock_raider') <= 0) {
      this.events.toast('needSkill', 'bad');
      return false;
    }
    if (this.run.raiderCooldown > 0) {
      this.events.toast('cooldown', 'bad');
      return false;
    }
    const life = BAL.raiderLife * (this.hasArtifact('frostwolf_pelt') ? 1.4 : 1);
    const u = this.spawnUnit('raider', this.map.campX + 0.5, this.map.campY + 0.5, life);
    u.state = 'scouting';
    u.angle = Math.atan2(this.map.heartY - this.map.campY, this.map.heartX - this.map.campX);
    this.run.raiderCooldown = BAL.raiderCooldown * (this.hasArtifact('frostwolf_pelt') ? 0.65 : 1);
    this.sound.playWarCry();
    this.events.toast('raiderLaunched', 'good');
    this.unlockAchievement('raider_1');
    this.events.changed();
    return true;
  }

  requestSapper(): boolean {
    if (this.skill('unlock_sapper') <= 0) {
      this.events.toast('needSkill', 'bad');
      return false;
    }
    if (this.run.sapperCooldown > 0) {
      this.events.toast('cooldown', 'bad');
      return false;
    }
    this.run.pendingSapperLaunch = true;
    this.run.pendingOutpostPlace = false;
    this.run.pendingBeaconPlace = false;
    this.events.changed();
    return true;
  }

  launchSapper(tx: number, ty: number): boolean {
    if (!this.run.pendingSapperLaunch) return false;
    if (!this.isExplored(tx, ty)) {
      this.events.toast('placeOnGround', 'bad');
      return false;
    }
    this.run.pendingSapperLaunch = false;
    const u = this.spawnUnit('sapper', this.map.campX + 1.5, this.map.campY + 0.5, 32);
    u.state = 'to_work';
    u.targetX = tx + 0.5;
    u.targetY = ty + 0.5;
    this.run.sapperCooldown = BAL.sapperCooldown;
    this.sound.playClick();
    this.events.toast('sapperLaunched', 'good');
    this.unlockAchievement('sapper_1');
    this.events.changed();
    return true;
  }

  cancelPlacement(): void {
    this.run.pendingOutpostPlace = false;
    this.run.pendingBeaconPlace = false;
    this.run.pendingSapperLaunch = false;
    this.events.changed();
  }

  warCry(): boolean {
    const level = this.skill('war_cry_skill');
    if (level <= 0) {
      this.events.toast('needSkill', 'bad');
      return false;
    }
    if (this.run.warCryCooldown > 0) {
      this.events.toast('cooldown', 'bad');
      return false;
    }
    this.run.warCryActive = BAL.warCryDuration + (level - 1) * 5;
    this.run.warCryCooldown = BAL.warCryCooldown;
    this.sound.playWarCry();
    this.shake = Math.max(this.shake, 0.3);
    for (const u of this.units) {
      if (u.life > 0) continue;
      this.burst(u.x, u.y, '#f97316', 8, 'spark', 2.2);
    }
    this.events.toast('warcry', 'epic');
    this.events.changed();
    this.events.save();
    return true;
  }

  rally(): void {
    for (const u of this.units) {
      if (u.life > 0) continue;
      if (u.type === 'wagon') {
        if (u.carryWood > 0) this.startWagonReturn(u);
        continue;
      }
      u.targetTileX = -1;
      u.targetTileY = -1;
      u.path = [];
      u.pathIdx = 0;
      if (u.carryWood > 0) {
        this.startReturn(u);
      } else {
        u.state = 'returning';
        u.targetX = this.map.campX + 0.5;
        u.targetY = this.map.campY + 0.5;
        u.workTimer = 2;
      }
    }
    this.map.beacon.active = false;
    this.run.autoStrategy = 'frontier';
    this.sound.playWarCry();
    this.events.toast('rallyToast', 'info');
    this.retargetAll();
    this.events.changed();
  }

  setStrategy(strategy: RunStats['autoStrategy']): void {
    if (strategy === 'beacon' && !this.map.beacon.active) {
      this.requestBeacon();
      return;
    }
    this.run.autoStrategy = strategy;
    this.retargetAll();
    this.events.changed();
  }

  toggleAutoAssign(): void {
    this.run.autoAssign = !this.run.autoAssign;
    this.events.changed();
    this.events.save();
  }

  toggleAutoHire(): void {
    this.run.autoHire = !this.run.autoHire;
    this.events.changed();
    this.events.save();
  }

  setSpiritsEnabled(enabled: boolean): void {
    this.meta.spiritsEnabled = enabled;
    if (!enabled) this.map.spirits = [];
    this.events.changed();
    this.events.save();
  }

  retargetAll(): void {
    for (const u of this.units) {
      if (u.life > 0 || u.type === 'wagon' || u.type === 'shaman' || u.type === 'raider' || u.type === 'sapper') continue;
      if (u.state === 'idle' || u.state === 'wandering' || u.state === 'to_work') {
        u.idleTimer = 0;
        u.path = [];
        u.pathIdx = 0;
        u.pathTimer = 0;
        u.state = 'idle';
      }
    }
  }

  // ─────────────────────────────── frame update ───────────────────────────────

  update(dt: number): void {
    dt = Math.min(dt, 0.08);
    this.time += dt;
    this.run.playTime += dt;
    this.meta.totalPlayTime += dt;
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.hintTimer = Math.max(0, this.hintTimer - dt);

    this.run.raiderCooldown = Math.max(0, this.run.raiderCooldown - dt);
    this.run.sapperCooldown = Math.max(0, this.run.sapperCooldown - dt);
    this.run.warCryCooldown = Math.max(0, this.run.warCryCooldown - dt);
    this.run.warCryActive = Math.max(0, this.run.warCryActive - dt);

    this.visTimer -= dt;
    if (this.visTimer <= 0) {
      this.visTimer = BAL.visibleInterval;
      this.updateVisibility(dt);
    }

    this.updateAuras(dt);

    for (const u of this.units) this.updateUnit(u, dt);
    if (this.units.some((u) => u.life === 0)) {
      const van: Unit[] = [];
      this.units = this.units.filter((u) => {
        if (u.life === 0) {
          van.push(u);
          return false;
        }
        return true;
      });
      for (const u of van) this.burst(u.x, u.y, u.type === 'sapper' ? '#f97316' : '#fcd34d', 12, 'smoke', 1.8);
    }

    this.updateSpirits(dt);
    this.updateBeacon(dt);
    this.updateEffects(dt);

    this.autoTimer -= dt;
    if (this.autoTimer <= 0) {
      this.autoTimer = 0.7;
      if (this.run.autoAssign) {
        for (const u of this.units) {
          if (u.life > 0 || u.type === 'wagon' || u.type === 'shaman' || u.type === 'raider' || u.type === 'sapper') continue;
          if (u.state === 'idle' && u.idleTimer <= 0) this.assignWork(u);
        }
      }
    }

    this.autoHireTimer -= dt;
    if (this.autoHireTimer <= 0) {
      this.autoHireTimer = 2.4;
      this.tryAutoHire();
    }

    this.achTimer -= dt;
    if (this.achTimer <= 0) {
      this.achTimer = 1.5;
      this.checkAchievements();
    }

    this.saveTimer -= dt;
    if (this.saveTimer <= 0) {
      this.saveTimer = BAL.saveInterval;
      this.events.save();
    }
  }

  private updateEffects(dt: number): void {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'chip' || p.kind === 'leaf') {
        p.vy += dt * 2.2;
        p.vx *= 0.99;
      } else if (p.kind === 'smoke' || p.kind === 'ember') {
        p.vy -= dt * 0.4;
        p.vx *= 0.97;
      }
      if (p.kind === 'smoke') p.size += dt * 1.4;
    }
    if (this.particles.length > 0) this.particles = this.particles.filter((p) => p.life > 0);
    for (const f of this.floaters) {
      f.life -= dt;
      f.y += f.vy * dt;
      f.vy *= 0.985;
    }
    if (this.floaters.length > 0) this.floaters = this.floaters.filter((f) => f.life > 0);
  }

  private updateBeacon(dt: number): void {
    const b = this.map.beacon;
    b.cooldown = Math.max(0, b.cooldown - dt);
    if (!b.active) return;
    b.timer -= dt;
    if (b.timer <= 0) {
      b.active = false;
      b.cooldown = 15;
      if (this.run.autoStrategy === 'beacon') this.run.autoStrategy = 'frontier';
      this.retargetAll();
    }
  }

  private tryAutoHire(): void {
    if (!this.run.autoHire) return;
    if (!this.meta.unlockedBlessings.includes('bless_auto_hire')) return;
    if (this.atCap()) return;
    const peonCost = this.unitCost('peon');
    if (this.run.wood > peonCost * 2.2 && this.run.unitCounts.peon < 12) {
      this.hire('peon', true);
      return;
    }
    if (this.isUnlocked('wagon') && this.run.unitCounts.wagon < 4 && this.run.wood > this.unitCost('wagon') * 2.4) {
      this.hire('wagon', true);
    }
  }

  // ─────────────────────────────── visibility ───────────────────────────────

  private updateVisibility(_dt: number): void {
    const map = this.map;
    map.visible.fill(0);
    this.revealAt(map.campX + 0.5, map.campY + 0.5, 10.5);
    for (const o of map.outposts) this.revealAt(o.x + 0.5, o.y + 0.5, 8.5);
    if (map.beacon.active) this.revealAt(map.beacon.x, map.beacon.y, 6.5);
    for (const u of this.units) {
      const stat = UNIT_STATS[u.type];
      this.revealAt(u.x, u.y, stat.reveal + this.revealBonus());
    }
    this.checkHeartSeen();
  }

  revealBonus(): number {
    let bonus = 0;
    if (this.hasArtifact('goblin_compass')) bonus += 2;
    if (this.meta.mutations.includes('mut_vision')) bonus += 3;
    return bonus;
  }

  revealAt(x: number, y: number, radius: number): void {
    const map = this.map;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    const ri = Math.ceil(radius);
    const r2 = radius * radius;
    const x0 = Math.max(0, cx - ri);
    const x1 = Math.min(map.width - 1, cx + ri);
    const y0 = Math.max(0, cy - ri);
    const y1 = Math.min(map.height - 1, cy + ri);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const dx = tx + 0.5 - x;
        const dy = ty + 0.5 - y;
        if (dx * dx + dy * dy > r2) continue;
        const idx = ty * map.width + tx;
        if (!map.explored[idx]) {
          map.explored[idx] = 1;
          if (map.tiles[idx] === 9) map.revealedMonumentTiles++;
        }
        map.visible[idx] = 1;
      }
    }
  }

  private checkHeartSeen(): void {
    if (this.heartDiscovered) return;
    const m = this.map;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = m.heartX + dx;
        const y = m.heartY + dy;
        if (x < 0 || y < 0 || x >= m.width || y >= m.height) continue;
        if (m.explored[y * m.width + x]) {
          this.discoverHeart(false);
          return;
        }
      }
    }
  }

  private discoverHeart(byRaider: boolean): void {
    if (this.heartDiscovered) return;
    this.heartDiscovered = true;
    this.revealAt(this.map.heartX + 0.5, this.map.heartY + 0.5, byRaider ? 12 : 8);
    this.sound.playGold();
    this.events.heartFound();
    this.events.changed();
  }

  // ─────────────────────────────── aura ───────────────────────────────

  private updateAuras(dt: number): void {
    for (const u of this.units) {
      if (u.buffTimer > 0) u.buffTimer = Math.max(0, u.buffTimer - dt);
    }
    for (const shaman of this.units) {
      if (shaman.type !== 'shaman' || shaman.life === 0) continue;
      const radius = BAL.auraRadius * (this.evolutionFor('shaman') === 'b' ? 1.6 : 1);
      for (const u of this.units) {
        if (u.type === 'wagon' || u.type === 'raider' || u.type === 'sapper') continue;
        if (u.type === 'shaman') continue;
        if (dist(u.x, u.y, shaman.x, shaman.y) <= radius) u.buffTimer = 0.5;
      }
    }
    // Kodo caravan drums: wagons with the evolution pump nearby orcs.
    if (this.evolutionFor('wagon') === 'a') {
      for (const w of this.units) {
        if (w.type !== 'wagon') continue;
        for (const u of this.units) {
          if (u.type === 'wagon' || u.type === 'raider' || u.type === 'sapper') continue;
          if (dist(u.x, u.y, w.x, w.y) <= 4.6) u.buffTimer = Math.max(u.buffTimer, 0.4);
        }
      }
    }
  }

  // ─────────────────────────────── unit stats ───────────────────────────────

  hasArtifact(id: string): boolean {
    return this.meta.artifacts.includes(id);
  }

  get achievementPower(): number {
    return this.meta.achievements.length * BAL.achievementBonus;
  }

  get blessingPower(): number {
    return this.meta.blessings * BAL.blessingBonus;
  }

  speedOf(u: Unit): number {
    const st = UNIT_STATS[u.type];
    let mult = 1;
    mult *= 1 + 0.14 * this.skill('war_march');
    if (u.type === 'wagon') mult *= 1 + 0.18 * this.skill('wagon_cargo');
    if (this.hasArtifact('war_drums')) mult *= 1.15;
    if (this.meta.mutations.includes('mut_haste')) mult *= 1.2;
    mult *= 1 + this.achievementPower + this.blessingPower;
    if (u.buffTimer > 0) mult *= 1 + (this.evolutionFor('shaman') === 'b' ? 0.45 : BAL.auraSpeedBonus);
    if (this.run.warCryActive > 0) mult *= 1.5;
    if (u.type === 'peon' && this.evolutionFor('peon') === 'b') mult *= 1.4;
    if (u.type === 'wagon' && this.evolutionFor('wagon') === 'b') mult *= 1.65;
    if (u.type === 'shredder' && this.evolutionFor('shredder') === 'b') mult *= 1.5;
    if (this.evolutionFor('peon') === 'b') {
      const idx = this.tileIndex(Math.floor(u.x), Math.floor(u.y));
      if (this.map.trail[idx] > 0.2) mult *= 1.15;
    }
    if (u.type === 'raider') mult *= 1;
    return st.speed * mult;
  }

  carryOf(u: Unit): number {
    const st = UNIT_STATS[u.type];
    if (st.carry <= 0) return 0;
    let carry = st.carry;
    carry *= 1 + 0.3 * this.skill('log_capacity');
    if (this.hasArtifact('kodo_harness')) carry *= 1.25;
    if (this.meta.mutations.includes('mut_cargo')) carry *= 1.4;
    if (u.type === 'peon' && this.evolutionFor('peon') === 'a') carry += 6;
    if (u.type === 'wagon') {
      carry += 12 * this.skill('wagon_cargo');
      if (this.evolutionFor('wagon') === 'a') carry *= 2;
    }
    if (u.type === 'shredder' && this.evolutionFor('shredder') === 'b') carry = Math.max(carry, 80);
    return Math.round(carry);
  }

  critChance(): number {
    let chance = this.axe.critChance;
    if (this.hasArtifact('troll_charm')) chance += 0.1;
    return Math.min(0.75, chance);
  }

  damageFor(u: Unit, kind: number): number {
    const st = UNIT_STATS[u.type];
    let dmg = st.damage;
    if (u.type === 'peon' && this.evolutionFor('peon') === 'a') dmg *= 2;
    if (u.type === 'shredder' && this.evolutionFor('shredder') === 'a') dmg *= 1.5;
    if (this.hasArtifact('runic_whetstone')) dmg += 3;
    dmg *= 1 + this.axe.damageBonus * 0.085;
    dmg *= 1 + 0.2 * this.skill('horde_strength');
    dmg *= 1 + this.achievementPower + this.blessingPower;
    if (this.meta.mutations.includes('mut_frenzy')) dmg *= 1.25;
    if (u.buffTimer > 0) dmg *= 1 + (this.evolutionFor('shaman') === 'b' ? 0.7 : BAL.auraChopBonus);
    if (this.run.warCryActive > 0) dmg *= 1.8;
    if (u.type === 'grunt' && this.evolutionFor('grunt') === 'b' && (kind === 4 || kind === 5)) dmg *= 2.5;
    if (!this.tierAllows(kind, u)) dmg *= 0.2;
    return dmg;
  }

  chopInterval(u: Unit): number {
    const st = UNIT_STATS[u.type];
    let mult = 1;
    if (u.type === 'peon') mult *= 1 + 0.25 * this.skill('peon_frenzy');
    if (u.buffTimer > 0) mult *= 1 + (this.evolutionFor('shaman') === 'b' ? 0.7 : BAL.auraChopBonus);
    if (this.run.warCryActive > 0) mult *= 1.5;
    if (this.hasArtifact('horn_of_cenarius')) mult *= 1.2;
    if (u.type === 'shredder' && this.evolutionFor('shredder') === 'a') mult *= 2;
    return st.swing / mult;
  }

  tierFor(u: Unit): number {
    let tier = this.run.axeTier + Math.floor(this.axe.armorPen / 2) + UNIT_STATS[u.type].tierBonus;
    if (this.meta.unlockedBlessings.includes('bless_diamond_axe')) tier += 1;
    if (u.type === 'grunt' && this.evolutionFor('grunt') === 'b') tier += 1;
    return tier;
  }

  tierAllows(kind: number, u: Unit): boolean {
    if (kind < 1 || kind > 5) return true;
    const tree: TreeDef | undefined = this.def.treePalette[kind];
    if (!tree) return true;
    return this.tierFor(u) >= tree.minTier;
  }

  canChopKind(kind: number, u: Unit): boolean {
    if (kind === 0 || kind === 9) return false;
    if (kind >= 1 && kind <= 5) return this.tierAllows(kind, u);
    return kind === 6 || kind === 7 || kind === 8 || kind === 10 || kind === 11 || kind === 12;
  }

  // ─────────────────────────────── terrain helpers ───────────────────────────────

  tileIndex(tx: number, ty: number): number {
    return ty * this.map.width + tx;
  }

  tileKind(tx: number, ty: number): number {
    if (tx < 0 || ty < 0 || tx >= this.map.width || ty >= this.map.height) return 9;
    return this.map.tiles[ty * this.map.width + tx];
  }

  isWalkableTile(tx: number, ty: number): boolean {
    return isWalkable(this.map, tx, ty);
  }

  isExplored(tx: number, ty: number): boolean {
    if (tx < 0 || ty < 0 || tx >= this.map.width || ty >= this.map.height) return false;
    return this.map.explored[ty * this.map.width + tx] === 1;
  }

  canStand(x: number, y: number): boolean {
    return isWalkable(this.map, Math.floor(x), Math.floor(y));
  }

  findSpawnSpot(x: number, y: number): { x: number; y: number } {
    if (this.canStand(x, y)) return { x, y };
    for (let r = 1; r <= 6; r++) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const nx = x + Math.cos(a) * r;
        const ny = y + Math.sin(a) * r;
        if (this.canStand(nx, ny)) return { x: nx, y: ny };
      }
    }
    return { x: this.map.campX + 0.5, y: this.map.campY + 0.5 };
  }

  nearestDropoff(x: number, y: number): { x: number; y: number } {
    let best = { x: this.map.campX + 0.5, y: this.map.campY + 0.5, d: dist(x, y, this.map.campX + 0.5, this.map.campY + 0.5) };
    for (const o of this.map.outposts) {
      const ox = o.x + 0.5;
      const oy = o.y + 0.5;
      const d = dist(x, y, ox, oy);
      if (d < best.d) best = { x: ox, y: oy, d };
    }
    return { x: best.x, y: best.y };
  }

  nearestSpirit(x: number, y: number, range: number): ForestSpirit | null {
    let best: ForestSpirit | null = null;
    let bestD = range;
    for (const s of this.map.spirits) {
      const d = dist(x, y, s.x, s.y);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  private cuttingCentroid(): { x: number; y: number } | null {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const u of this.units) {
      if (u.life > 0) continue;
      if (u.type === 'shaman' || u.type === 'wagon' || u.type === 'raider' || u.type === 'sapper') continue;
      if (u.state === 'chopping' || u.carryWood > 1 || u.state === 'to_work') {
        sx += u.x;
        sy += u.y;
        n++;
      }
    }
    if (n === 0) return null;
    return { x: sx / n, y: sy / n };
  }

  // ─────────────────────────────── work assignment ───────────────────────────────

  private workFocus(u: Unit): { x: number; y: number; radius: number } {
    if (this.run.autoStrategy === 'beacon' && this.map.beacon.active) {
      return { x: this.map.beacon.x, y: this.map.beacon.y, radius: 14 };
    }
    if (this.run.autoStrategy === 'camp') {
      return { x: this.map.campX + 0.5, y: this.map.campY + 0.5, radius: 30 };
    }
    return { x: u.x, y: u.y, radius: 26 };
  }

  private findChopTargets(u: Unit, limit: number, radius: number): Array<{ tx: number; ty: number }> {
    const focus = this.workFocus(u);
    const map = this.map;
    const x0 = Math.max(0, Math.floor(focus.x - radius));
    const x1 = Math.min(map.width - 1, Math.floor(focus.x + radius));
    const y0 = Math.max(0, Math.floor(focus.y - radius));
    const y1 = Math.min(map.height - 1, Math.floor(focus.y + radius));
    const targeted = new Set<number>();
    for (const other of this.units) {
      if (other === u || other.targetTileX < 0) continue;
      targeted.add(other.targetTileY * map.width + other.targetTileX);
    }
    const candidates: Array<{ tx: number; ty: number; score: number }> = [];
    const jitterSeed = u.id * 37 + Math.floor(this.time * 0.15);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const idx = ty * map.width + tx;
        const kind = map.tiles[idx];
        if (!this.canChopKind(kind, u)) continue;
        if (kind === 12) continue;
        if (!map.explored[idx] && !this.isFrontierTile(tx, ty)) continue;
        const dFocus = dist(tx + 0.5, ty + 0.5, focus.x, focus.y);
        if (dFocus > radius) continue;
        let score = dist(tx + 0.5, ty + 0.5, u.x, u.y) + dFocus * 0.1;
        if (kind === 6 || kind === 7 || kind === 8) score -= 4;
        if (kind === 10) score -= 8;
        if (u.type === 'grunt' && (kind === 4 || kind === 5)) score -= 3;
        if (targeted.has(idx)) score += 3;
        score += hash01(tx, ty, jitterSeed) * 1.6;
        candidates.push({ tx, ty, score });
      }
    }
    if (candidates.length === 0) return [];
    candidates.sort((a, b) => a.score - b.score);
    const out: Array<{ tx: number; ty: number }> = [];
    const considered = Math.min(candidates.length, 90);
    for (let i = 0; i < considered && out.length < limit; i++) {
      const c = candidates[i];
      if (!adjacentSlot(map, u.x, u.y, c.tx, c.ty)) continue;
      out.push({ tx: c.tx, ty: c.ty });
    }
    return out;
  }

  private isTargetedByOther(u: Unit, tx: number, ty: number): boolean {
    for (const other of this.units) {
      if (other === u || other.life > 0) continue;
      if (other.targetTileX >= 0 && Math.abs(other.targetTileX - tx) <= 1 && Math.abs(other.targetTileY - ty) <= 1) return true;
    }
    return false;
  }

  /** A tile just outside the known map can still be worked: the orcs expand the clearing. */
  private isFrontierTile(tx: number, ty: number): boolean {
    const map = this.map;
    if (tx > 0 && map.explored[ty * map.width + tx - 1]) return true;
    if (tx < map.width - 1 && map.explored[ty * map.width + tx + 1]) return true;
    if (ty > 0 && map.explored[(ty - 1) * map.width + tx]) return true;
    if (ty < map.height - 1 && map.explored[(ty + 1) * map.width + tx]) return true;
    return false;
  }

  private findPileTarget(u: Unit): { tx: number; ty: number } | null {
    const map = this.map;
    const radius = 18;
    const x0 = Math.max(0, Math.floor(u.x - radius));
    const x1 = Math.min(map.width - 1, Math.floor(u.x + radius));
    const y0 = Math.max(0, Math.floor(u.y - radius));
    const y1 = Math.min(map.height - 1, Math.floor(u.y + radius));
    let bestX = -1;
    let bestY = -1;
    let bestD = Infinity;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (map.pileWood[ty * map.width + tx] < 0.6) continue;
        const d = dist(tx + 0.5, ty + 0.5, u.x, u.y);
        if (d < bestD) {
          bestD = d;
          bestX = tx;
          bestY = ty;
        }
      }
    }
    if (bestX < 0) return null;
    return { tx: bestX, ty: bestY };
  }

  assignWork(u: Unit): void {
    if (u.life > 0) return;
    u.maxCarry = this.carryOf(u);
    if (u.carryWood >= u.maxCarry - 0.5 && u.maxCarry > 0) {
      this.startReturn(u);
      return;
    }
    let targets = this.findChopTargets(u, 8, this.run.autoStrategy === 'beacon' ? 16 : 26);
    if (targets.length === 0) targets = this.findChopTargets(u, 8, 70);
    for (const target of targets) {
      if (this.setTreeTarget(u, target.tx, target.ty)) return;
    }
    if (u.maxCarry > 0) {
      const pile = this.findPileTarget(u);
      if (pile && this.setPileTarget(u, pile.tx, pile.ty)) return;
    }
    u.state = 'idle';
    u.targetTileX = -1;
    u.targetTileY = -1;
    u.idleTimer = 1.4;
    u.path = [];
    u.pathIdx = 0;
  }

  private setTreeTarget(u: Unit, tx: number, ty: number): boolean {
    const slot = adjacentSlot(this.map, u.x, u.y, tx, ty);
    if (!slot) return false;
    let path: PathPoint[] | null = [];
    const inReach = Math.abs(u.x - (tx + 0.5)) <= UNIT_STATS[u.type].reach && Math.abs(u.y - (ty + 0.5)) <= UNIT_STATS[u.type].reach;
    if (!inReach) {
      path = findPath(this.map, u.x, u.y, slot.x, slot.y, false);
      if (!path) return false;
    }
    u.targetTileX = tx;
    u.targetTileY = ty;
    u.targetX = tx + 0.5;
    u.targetY = ty + 0.5;
    u.state = 'to_work';
    u.chopTimer = 0.25;
    u.path = path ?? [];
    u.pathIdx = 0;
    u.stuckTimer = 0;
    return true;
  }

  private setPileTarget(u: Unit, tx: number, ty: number): boolean {
    const path = findPath(this.map, u.x, u.y, tx, ty, false);
    if (!path) return false;
    u.targetTileX = tx;
    u.targetTileY = ty;
    u.targetX = tx + 0.5;
    u.targetY = ty + 0.5;
    u.state = 'to_work';
    u.path = path;
    u.pathIdx = 0;
    u.stuckTimer = 0;
    return true;
  }

  private targetKind(u: Unit): number {
    return this.tileKind(u.targetTileX, u.targetTileY);
  }

  private targetIsPile(u: Unit): boolean {
    return this.targetKind(u) === 0 && u.targetTileX >= 0 && this.map.pileWood[this.tileIndex(u.targetTileX, u.targetTileY)] > 0.3;
  }

  private targetStillValid(u: Unit): boolean {
    const tx = u.targetTileX;
    const ty = u.targetTileY;
    if (tx < 0 || ty < 0) return false;
    const kind = this.tileKind(tx, ty);
    if (kind === 0) return this.map.pileWood[this.tileIndex(tx, ty)] > 0.3;
    if (kind === 9) return false;
    if (!this.canChopKind(kind, u)) return false;
    return true;
  }

  private inReachOfTarget(u: Unit, reach: number): boolean {
    return Math.abs(u.x - u.targetX) <= reach && Math.abs(u.y - u.targetY) <= reach;
  }

  private stepToTarget(u: Unit, dt: number): void {
    this.stepToward(u, u.targetX, u.targetY, dt, true);
  }

  /** Moves along the current A* path, then straight to the goal if the path ran out. */
  stepToward(u: Unit, tx: number, ty: number, dt: number, usePath: boolean): boolean {
    u.stuckTimer = Math.max(0, u.stuckTimer - dt * 0.5);
    const speed = this.speedOf(u);
    let remain = speed * dt;
    let guard = 0;
    while (remain > 0 && guard++ < 8) {
      let gx = tx;
      let gy = ty;
      if (usePath && u.pathIdx < u.path.length) {
        gx = u.path[u.pathIdx].x;
        gy = u.path[u.pathIdx].y;
      }
      const dx = gx - u.x;
      const dy = gy - u.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.1) {
        if (usePath && u.pathIdx < u.path.length) {
          u.pathIdx++;
          if (u.pathIdx < u.path.length) continue;
        }
        gx = tx;
        gy = ty;
        if (Math.hypot(gx - u.x, gy - u.y) < 0.1) return true;
        continue;
      }
      const travel = Math.min(d, remain);
      const nx = u.x + (dx / d) * travel;
      const ny = u.y + (dy / d) * travel;
      let moved = false;
      if (this.canStand(nx, ny)) {
        u.x = nx;
        u.y = ny;
        moved = true;
      } else if (this.canStand(nx, u.y)) {
        u.x = nx;
        moved = true;
      } else if (this.canStand(u.x, ny)) {
        u.y = ny;
        moved = true;
      }
      if (!moved) {
        u.stuckTimer += dt;
        if (u.stuckTimer > 0.8) {
          u.stuckTimer = 0;
          u.path = [];
          u.pathIdx = 0;
        }
        break;
      }
      u.angle = Math.atan2(dy, dx);
      u.stepTimer += travel * 1.4;
      if (u.type === 'peon' && this.evolutionFor('peon') === 'b') {
        const idx = this.tileIndex(Math.floor(u.x), Math.floor(u.y));
        if (idx >= 0 && idx < this.map.trail.length) this.map.trail[idx] = Math.max(this.map.trail[idx], 0.24);
      }
      remain -= travel;
      if (travel >= d) {
        if (usePath && u.pathIdx < u.path.length) {
          u.pathIdx++;
          if (u.pathIdx < u.path.length) continue;
        }
        break;
      }
    }
    return Math.hypot(tx - u.x, ty - u.y) < 0.3;
  }

  // ─────────────────────────────── chopping / felling ───────────────────────────────

  private updateChopping(u: Unit, dt: number): void {
    if (!this.targetStillValid(u)) {
      this.finishChopping(u);
      return;
    }
    const st = UNIT_STATS[u.type];
    if (!this.inReachOfTarget(u, st.reach + 0.15)) {
      u.state = 'to_work';
      return;
    }
    u.angle = Math.atan2(u.targetY - u.y, u.targetX - u.x);
    u.chopTimer -= dt;
    if (u.chopTimer > 0) return;
    u.chopTimer = this.chopInterval(u);
    u.swingPhase += 1;
    this.swingAt(u);
    if (u.carryWood >= this.carryOf(u) - 0.4 && this.carryOf(u) > 0) this.startReturn(u);
  }

  private finishChopping(u: Unit): void {
    if (u.carryWood > 0.5) this.startReturn(u);
    else this.assignWork(u);
  }

  private swingAt(u: Unit): void {
    const tx = u.targetTileX;
    const ty = u.targetTileY;
    const kind = this.tileKind(tx, ty);
    if (kind === 0) return;
    const crit = Math.random() < this.critChance();
    let dmg = this.damageFor(u, kind);
    if (crit) dmg *= 2.2;
    this.damageTile(tx, ty, dmg, u);
    this.sound.playChop(crit);
    if (this.particles.length < MAX_PARTICLES) {
      this.burst(tx + 0.5, ty + 0.6, crit ? '#fbbf24' : '#d6b17a', crit ? 6 : 3, 'chip', 1.4);
    }

    const st = UNIT_STATS[u.type];
    let splash = st.splash + (u.type === 'grunt' ? 0.25 * this.skill('grunt_cleave') : 0);
    if (u.type === 'grunt' && this.evolutionFor('grunt') === 'a') {
      u.hitCount++;
      if (u.hitCount % 3 === 0) splash = Math.max(splash, 0.6);
    }
    if (splash > 0) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = tx + dx;
          const ny = ty + dy;
          const nk = this.tileKind(nx, ny);
          if (nk >= 1 && nk <= 5 && this.tierAllows(nk, u)) {
            this.damageTile(nx, ny, dmg * splash, u);
          }
        }
      }
    }
    if (u.type === 'shredder' && this.evolutionFor('shredder') === 'a') {
      const other = this.findAdjacentTree(u, tx, ty);
      if (other) this.damageTile(other.tx, other.ty, dmg, u);
    }
  }

  private findAdjacentTree(u: Unit, tx: number, ty: number): { tx: number; ty: number } | null {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = tx + dx;
        const ny = ty + dy;
        const k = this.tileKind(nx, ny);
        if (k >= 1 && k <= 5 && this.tierAllows(k, u)) return { tx: nx, ty: ny };
      }
    }
    return null;
  }

  damageTile(tx: number, ty: number, dmg: number, source: Unit | null): void {
    if (tx < 0 || ty < 0 || tx >= this.map.width || ty >= this.map.height) return;
    const idx = ty * this.map.width + tx;
    const kind = this.map.tiles[idx];
    if (kind === 0 || kind === 9) return;
    if (source && !this.tierAllows(kind, source) && kind >= 1 && kind <= 5) {
      if (this.hintTimer <= 0) {
        this.hintTimer = 26;
        this.events.toast('needAxeTier', 'bad');
      }
    }
    this.map.hp[idx] -= Math.max(1, Math.round(dmg));
    if (this.map.hp[idx] <= 0) this.fellTile(tx, ty, source);
  }

  fellTile(tx: number, ty: number, source: Unit | null): void {
    const idx = ty * this.map.width + tx;
    const kind = this.map.tiles[idx];
    if (kind === 0 || kind === 9) return;
    const px = tx + 0.5;
    const py = ty + 0.5;
    const map = this.map;

    if (kind >= 1 && kind <= 5) {
      const tree: TreeDef | undefined = this.def.treePalette[kind];
      const wood = tree?.wood ?? 3;
      map.tiles[idx] = 0;
      map.hp[idx] = 0;
      map.maxHp[idx] = 0;
      map.clearedTreeTiles = Math.min(map.totalTreeTiles, map.clearedTreeTiles + 1);
      this.run.treesFelled++;
      this.meta.totalTreesAllTime++;
      if (source) this.awardWood(source, wood, px, py, idx);
      else this.addWood(wood, px, py);
      this.sound.playTreeFall();
      this.burst(px, py, tree?.hi ?? '#4ade80', 10, 'leaf', 2.4);
      this.floaters.push({
        id: this.nextId++,
        x: px,
        y: py - 0.4,
        vy: -0.7,
        text: `+${Math.round(wood)}`,
        color: '#e8c78a',
        life: 0.9,
        maxLife: 0.9,
        scale: 0.8,
      });
      if (this.meta.unlockedBlessings.includes('bless_chain_chop') && Math.random() < 0.15) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nk = this.tileKind(tx + dx, ty + dy);
            if (nk >= 1 && nk <= 5 && (!source || this.tierAllows(nk, source))) {
              this.damageTile(tx + dx, ty + dy, 9 + this.run.axeTier * 4, source);
              dy = 2;
              break;
            }
          }
        }
      }
      this.checkClear100();
      return;
    }

    if (kind === 11) {
      map.tiles[idx] = 0;
      map.hp[idx] = 0;
      map.maxHp[idx] = 0;
      map.clearedTreeTiles = Math.min(map.totalTreeTiles, map.clearedTreeTiles + 1);
      this.run.treesFelled++;
      this.meta.totalTreesAllTime++;
      if (source) this.awardWood(source, 2, px, py, idx);
      else this.addWood(2, px, py);
      this.burst(px, py, '#86efac', 8, 'leaf', 1.8);
      this.checkClear100();
      return;
    }

    if (kind === 6 || kind === 7 || kind === 8) {
      map.tiles[idx] = 0;
      map.hp[idx] = 0;
      map.maxHp[idx] = 0;
      if (kind === 6) {
        this.addGold(this.goldValue(BAL.goldVeinGold + this.def.index * 6), px, py);
        this.burst(px, py, '#fbbf24', 12, 'spark', 2.2);
      } else if (kind === 7) {
        this.addGold(this.goldValue(BAL.runeGold + this.def.index * 8), px, py);
        this.revealAt(px, py, 8);
        this.burst(px, py, '#c084fc', 14, 'spark', 2.4);
      } else {
        this.openCrate(px, py);
      }
      this.sound.playGold();
      return;
    }

    if (kind === 12) {
      map.tiles[idx] = 0;
      map.hp[idx] = 0;
      map.maxHp[idx] = 0;
      this.explode(px, py, 2.1, false);
      return;
    }

    if (kind === 10) {
      map.tiles[idx] = 0;
      map.hp[idx] = 0;
      map.maxHp[idx] = 0;
      this.burst(px, py, '#86efac', 18, 'leaf', 3);
      this.sound.playExplosion();
      this.shake = Math.max(this.shake, 0.4);
      let remaining = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (this.tileKind(this.map.heartX + dx, this.map.heartY + dy) === 10) remaining++;
        }
      }
      if (remaining === 0) this.heartVictory();
    }
  }

  private awardWood(u: Unit, amount: number, px: number, py: number, tileIdx: number): void {
    const max = this.carryOf(u);
    const room = Math.max(0, max - u.carryWood);
    const take = Math.min(room, amount);
    if (take > 0.01) u.carryWood += take;
    const rest = amount - take;
    if (rest > 0.01) this.map.pileWood[tileIdx] += rest;
    if (rest > 0.01) {
      this.floaters.push({
        id: this.nextId++,
        x: px,
        y: py,
        vy: -0.4,
        text: `${Math.round(rest)}`,
        color: '#b08b57',
        life: 1.1,
        maxLife: 1.1,
        scale: 0.7,
      });
    }
  }

  private goldValue(base: number): number {
    let mult = 1;
    mult *= 1 + 0.25 * this.skill('gold_sense');
    if (this.hasArtifact('golden_pick')) mult *= 1.35;
    if (this.meta.mutations.includes('mut_gold')) mult *= 1.4;
    if (this.meta.unlockedBlessings.includes('bless_magnet')) mult *= 1.3;
    return Math.round(base * mult);
  }

  addGold(amount: number, x: number, y: number): void {
    if (amount <= 0) return;
    this.run.gold += amount;
    this.meta.totalGoldAllTime += amount;
    this.floaters.push({
      id: this.nextId++,
      x,
      y: y - 0.6,
      vy: -0.7,
      text: `+${Math.round(amount)}🪙`,
      color: '#fcd34d',
      life: 1.3,
      maxLife: 1.3,
      scale: 0.95,
    });
    this.events.changed();
  }

  addWood(amount: number, x: number, y: number): void {
    if (amount <= 0) return;
    this.run.wood += amount;
    this.meta.totalWoodAllTime += amount;
    this.floaters.push({
      id: this.nextId++,
      x,
      y: y - 0.8,
      vy: -0.7,
      text: `+${Math.round(amount)}🪵`,
      color: '#f5d98b',
      life: 1.2,
      maxLife: 1.2,
      scale: 0.95,
    });
    this.events.changed();
  }

  private openCrate(px: number, py: number): void {
    const remaining = ARTIFACTS.filter((a) => !this.meta.artifacts.includes(a.id));
    if (remaining.length > 0) {
      const art = remaining[Math.floor(Math.random() * remaining.length)];
      this.meta.artifacts.push(art.id);
      this.meta.totalArtifactsFound++;
      this.run.artifactsFound++;
      this.sound.playFanfare();
      this.events.artifact(art.id);
      this.checkAchievements();
      this.events.changed();
      this.events.save();
      this.burst(px, py, '#fbbf24', 22, 'spark', 3);
    } else {
      this.addGold(this.goldValue(BAL.crateGold * 2), px, py);
    }
  }

  private explode(cx: number, cy: number, radius: number, fromSapper: boolean): void {
    let wood = 0;
    let gold = 0;
    const r = Math.ceil(radius);
    const ix = Math.floor(cx);
    const iy = Math.floor(cy);
    for (let ty = iy - r; ty <= iy + r; ty++) {
      for (let tx = ix - r; tx <= ix + r; tx++) {
        if (dist(tx + 0.5, ty + 0.5, cx, cy) > radius) continue;
        const kind = this.tileKind(tx, ty);
        const idx = this.tileIndex(Math.max(0, Math.min(this.map.width - 1, tx)), Math.max(0, Math.min(this.map.height - 1, ty)));
        if (kind >= 1 && kind <= 5) {
          const tree = this.def.treePalette[kind];
          wood += tree?.wood ?? 3;
          this.map.tiles[idx] = 0;
          this.map.hp[idx] = 0;
          this.map.clearedTreeTiles = Math.min(this.map.totalTreeTiles, this.map.clearedTreeTiles + 1);
          this.run.treesFelled++;
          this.meta.totalTreesAllTime++;
        } else if (kind === 11) {
          wood += 2;
          this.map.tiles[idx] = 0;
          this.map.hp[idx] = 0;
          this.map.clearedTreeTiles = Math.min(this.map.totalTreeTiles, this.map.clearedTreeTiles + 1);
          this.run.treesFelled++;
          this.meta.totalTreesAllTime++;
        } else if (kind === 6 || kind === 7) {
          gold += this.goldValue(kind === 6 ? BAL.goldVeinGold : BAL.runeGold);
          this.map.tiles[idx] = 0;
          this.map.hp[idx] = 0;
        } else if (kind === 8) {
          this.map.tiles[idx] = 0;
          this.map.hp[idx] = 0;
          this.openCrate(tx + 0.5, ty + 0.5);
        } else if (kind === 10) {
          this.damageTile(tx, ty, 40, null);
        }
      }
    }
    if (fromSapper && wood > 0) wood = wood * BAL.sapperWoodBonus;
    if (wood > 0) this.addWood(wood, cx, cy);
    if (gold > 0) this.addGold(gold, cx, cy);
    for (const s of this.map.spirits) {
      if (dist(s.x, s.y, cx, cy) <= radius + 1) this.damageSpirit(s, 60);
    }
    this.revealAt(cx, cy, radius + 4);
    this.sound.playExplosion();
    this.shake = Math.max(this.shake, 0.7);
    this.burst(cx, cy, '#f97316', 30, 'spark', 5);
    this.burst(cx, cy, '#78716c', 16, 'smoke', 3);
    this.checkClear100();
    this.events.changed();
  }

  // ─────────────────────────────── spirit combat ───────────────────────────────

  private damageSpirit(sp: ForestSpirit, dmg: number): void {
    sp.hp -= dmg;
    sp.fearTimer = 2;
    this.burst(sp.x, sp.y, '#a7f3d0', 8, 'spark', 2);
    if (sp.hp <= 0) this.banishSpirit(sp);
  }

  private banishSpirit(sp: ForestSpirit): void {
    const idx = this.map.spirits.indexOf(sp);
    if (idx < 0) return;
    this.map.spirits.splice(idx, 1);
    this.meta.totalSpiritsBanished++;
    this.run.spiritsBanished++;
    this.addGold(this.goldValue(BAL.spiritBanishGold), sp.x, sp.y);
    this.sound.playExplosion();
    this.burst(sp.x, sp.y, '#6ee7b7', 20, 'smoke', 3);
    this.events.toast('spiritBanished', 'good');
    this.checkAchievements();
    this.events.changed();
  }

  private updateSpirits(dt: number): void {
    if (!this.meta.spiritsEnabled) return;
    for (const sp of this.map.spirits) {
      sp.fearTimer = Math.max(0, sp.fearTimer - dt);
      sp.wanderTimer -= dt;

      if (sp.fearTimer > 0 || this.units.some((u) => u.type === 'grunt' && u.life < 0 && dist(u.x, u.y, sp.x, sp.y) < 5)) {
        const grunt = this.units.find((u) => u.type === 'grunt' && u.life < 0 && dist(u.x, u.y, sp.x, sp.y) < 6);
        if (grunt) {
          const ang = Math.atan2(sp.y - grunt.y, sp.x - grunt.x);
          sp.x += Math.cos(ang) * 2.1 * dt;
          sp.y += Math.sin(ang) * 2.1 * dt;
        }
      } else {
        let target: Unit | null = null;
        let td = 9;
        for (const u of this.units) {
          if (u.type !== 'peon' || u.life > 0) continue;
          const d = dist(u.x, u.y, sp.x, sp.y);
          if (d < td) {
            td = d;
            target = u;
          }
        }
        if (target) {
          const ang = Math.atan2(target.y - sp.y, target.x - sp.x);
          sp.x += Math.cos(ang) * 1.35 * dt;
          sp.y += Math.sin(ang) * 1.35 * dt;
        } else {
          if (sp.wanderTimer <= 0) {
            sp.wanderTimer = 4 + Math.random() * 3;
            sp.targetX = sp.x + (Math.random() - 0.5) * 14;
            sp.targetY = sp.y + (Math.random() - 0.5) * 14;
          }
          const ang = Math.atan2(sp.targetY - sp.y, sp.targetX - sp.x);
          if (dist(sp.x, sp.y, sp.targetX, sp.targetY) > 0.5) {
            sp.x += Math.cos(ang) * 0.8 * dt;
            sp.y += Math.sin(ang) * 0.8 * dt;
          }
        }
      }
      sp.x = Math.max(1, Math.min(this.map.width - 2, sp.x));
      sp.y = Math.max(1, Math.min(this.map.height - 2, sp.y));

      if (this.map.heartBroken || this.map.monumentRevealed) continue;
      sp.regrowTimer -= dt;
      if (sp.regrowTimer <= 0) {
        sp.regrowTimer = BAL.spiritRegrowInterval * (this.meta.mutations.includes('mut_spirit_bane') ? 2 : 1) + Math.random() * 2;
        this.tryRegrow(sp);
      }
    }
  }

  private tryRegrow(sp: ForestSpirit): void {
    const map = this.map;
    for (let attempt = 0; attempt < 26; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const r = 2 + Math.random() * BAL.spiritRegrowRadius;
      const tx = Math.floor(sp.x + Math.cos(ang) * r);
      const ty = Math.floor(sp.y + Math.sin(ang) * r);
      if (tx < 2 || ty < 2 || tx >= map.width - 2 || ty >= map.height - 2) continue;
      const idx = ty * map.width + tx;
      if (map.tiles[idx] !== 0) continue;
      if (Math.hypot(tx - map.campX, ty - map.campY) < 13) continue;
      if (this.units.some((u) => dist(u.x, u.y, tx + 0.5, ty + 0.5) < 1.4)) continue;
      if (map.outposts.some((o) => dist(o.x, o.y, tx, ty) < 3)) continue;
      map.tiles[idx] = 11;
      map.hp[idx] = 3;
      map.maxHp[idx] = 3;
      map.clearedTreeTiles = Math.max(0, map.clearedTreeTiles - 1);
      this.burst(tx + 0.5, ty + 0.5, '#34d399', 10, 'leaf', 2);
      this.floaters.push({
        id: this.nextId++,
        x: tx + 0.5,
        y: ty,
        vy: -0.5,
        text: '🌱',
        color: '#34d399',
        life: 1.6,
        maxLife: 1.6,
        scale: 1.1,
      });
      return;
    }
  }

  // ─────────────────────────────── unit updates ───────────────────────────────

  private updateUnit(u: Unit, dt: number): void {
    if (u.life > 0) {
      if (u.type === 'raider') {
        this.updateRaider(u, dt);
        return;
      }
      if (u.type === 'sapper') {
        this.updateSapper(u, dt);
        return;
      }
    }
    if (u.type === 'wagon') {
      this.updateWagon(u, dt);
      return;
    }
    if (u.type === 'shaman') {
      this.updateShaman(u, dt);
      return;
    }
    this.updateChopper(u, dt);
  }

  private updateRaider(u: Unit, dt: number): void {
    u.life -= dt;
    this.revealAt(u.x, u.y, UNIT_STATS.raider.reveal + this.revealBonus());
    const idx = this.tileIndex(Math.floor(u.x), Math.floor(u.y));
    if (idx >= 0 && idx < this.map.trail.length) this.map.trail[idx] = 1;
    if (this.particles.length < MAX_PARTICLES && Math.random() < 0.6) {
      this.burst(u.x, u.y + 0.2, '#fcd34d', 1, 'ember', 1.6);
    }
    const hx = this.map.heartX + 0.5;
    const hy = this.map.heartY + 0.5;
    if (!this.heartDiscovered) {
      const ang = Math.atan2(hy - u.y, hx - u.x);
      u.angle = ang;
      u.x += Math.cos(ang) * 9.5 * dt;
      u.y += Math.sin(ang) * 9.5 * dt;
      u.stepTimer += dt * 18;
      if (dist(u.x, u.y, hx, hy) < 2.4) this.discoverHeart(true);
    } else {
      u.angle += dt * 2.2;
      u.x = hx + Math.cos(u.angle) * 2.4;
      u.y = hy + Math.sin(u.angle) * 2.4;
      u.stepTimer += dt * 10;
    }
    if (u.life <= 0) {
      u.life = 0;
      this.burst(u.x, u.y, '#fcd34d', 10, 'smoke', 1.8);
    }
  }

  private updateSapper(u: Unit, dt: number): void {
    u.life -= dt;
    this.revealAt(u.x, u.y, 4.5);
    const ang = Math.atan2(u.targetY - u.y, u.targetX - u.x);
    u.angle = ang;
    const d = dist(u.x, u.y, u.targetX, u.targetY);
    if (d > 0.5) {
      const step = Math.min(d, 6.8 * dt);
      u.x += Math.cos(ang) * step;
      u.y += Math.sin(ang) * step;
      u.stepTimer += step * 2;
    }
    if (d < 0.8 || u.life <= 0) {
      const radius = BAL.sapperRadius * (this.hasArtifact('powder_keg') ? 1.35 : 1);
      this.explode(u.x, u.y, radius, true);
      u.life = 0;
    }
  }

  private updateChopper(u: Unit, dt: number): void {
    u.maxCarry = this.carryOf(u);
    if (u.type === 'peon' && this.meta.spiritsEnabled) {
      const sp = this.nearestSpirit(u.x, u.y, BAL.spiritFearRadius);
      if (sp && u.state !== 'fleeing' && u.state !== 'returning') {
        u.state = 'fleeing';
        u.workTimer = 2.4 + Math.random();
        u.targetTileX = -1;
        u.targetTileY = -1;
        if (this.floaters.length < 30) {
          this.floaters.push({
            id: this.nextId++,
            x: u.x,
            y: u.y - 0.9,
            vy: -0.6,
            text: '!',
            color: '#fca5a5',
            life: 0.9,
            maxLife: 0.9,
            scale: 1.2,
          });
        }
      }
    }
    if (u.state === 'fleeing') {
      const sp = this.nearestSpirit(u.x, u.y, 16);
      if (sp) {
        const ang = Math.atan2(u.y - sp.y, u.x - sp.x);
        const steps = Math.min(2.2, this.speedOf(u) * 1.2 * dt);
        const nx = u.x + Math.cos(ang) * steps;
        const ny = u.y + Math.sin(ang) * steps;
        if (this.canStand(nx, ny)) {
          u.x = nx;
          u.y = ny;
        }
        u.angle = ang;
        u.stepTimer += steps * 2;
      }
      u.workTimer -= dt;
      if (u.workTimer <= 0) {
        u.state = 'idle';
        u.idleTimer = 0.2;
      }
      return;
    }

    if (u.type === 'grunt' && this.meta.spiritsEnabled && this.tryChaseSpirit(u, dt)) return;

    switch (u.state) {
      case 'idle':
      case 'wandering': {
        u.idleTimer -= dt;
        if (this.run.autoAssign && u.idleTimer <= 0) {
          u.idleTimer = 0.9;
          this.assignWork(u);
        }
        break;
      }
      case 'to_work': {
        if (!this.targetStillValid(u)) {
          this.assignWork(u);
          break;
        }
        if (this.targetIsPile(u)) {
          if (this.inReachOfTarget(u, 1.3)) this.collectTargetPile(u);
          else this.stepToTarget(u, dt);
          break;
        }
        if (this.inReachOfTarget(u, UNIT_STATS[u.type].reach)) {
          u.state = 'chopping';
          u.chopTimer = Math.min(u.chopTimer, 0.2);
          break;
        }
        this.stepToTarget(u, dt);
        if (u.pathIdx >= u.path.length && !this.inReachOfTarget(u, UNIT_STATS[u.type].reach + 0.4)) {
          u.pathTimer += dt;
          if (u.pathTimer > 1.5) {
            u.pathTimer = 0;
            this.assignWork(u);
          }
        }
        break;
      }
      case 'chopping': {
        this.updateChopping(u, dt);
        break;
      }
      case 'returning': {
        this.updateReturning(u, dt);
        break;
      }
      default:
        u.state = 'idle';
    }
  }

  private collectTargetPile(u: Unit): void {
    const idx = this.tileIndex(u.targetTileX, u.targetTileY);
    const pile = this.map.pileWood[idx];
    if (pile <= 0.2) {
      this.assignWork(u);
      return;
    }
    const room = Math.max(0, this.carryOf(u) - u.carryWood);
    const take = Math.min(room, pile);
    if (take > 0.01) {
      u.carryWood += take;
      this.map.pileWood[idx] -= take;
      this.burst(u.targetX, u.targetY, '#c9a26b', 3, 'chip', 1.2);
    }
    if (this.carryOf(u) - u.carryWood < 0.3 || this.map.pileWood[idx] <= 0.2) this.startReturn(u);
  }

  private tryChaseSpirit(u: Unit, dt: number): boolean {
    if (u.carryWood > 0 && u.state === 'returning') return false;
    const sp = this.nearestSpirit(u.x, u.y, 5.2);
    if (!sp) return false;
    const d = dist(u.x, u.y, sp.x, sp.y);
    if (d > 1.75) {
      const ang = Math.atan2(sp.y - u.y, sp.x - u.x);
      const step = this.speedOf(u) * 1.15 * dt;
      u.x += Math.cos(ang) * step;
      u.y += Math.sin(ang) * step;
      u.angle = ang;
      u.stepTimer += step * 1.5;
    } else {
      u.attackCooldown -= dt;
      if (u.attackCooldown <= 0) {
        u.attackCooldown = 0.75;
        let dmg = 14 + this.run.axeTier * 5 + this.axe.damageBonus;
        if (u.type === 'grunt' && this.evolutionFor('grunt') === 'b') dmg *= 3;
        if (this.meta.mutations.includes('mut_spirit_bane')) dmg *= 2;
        this.damageSpirit(sp, dmg);
        this.sound.playChop(true);
        this.burst(sp.x, sp.y, '#fef3c7', 6, 'spark', 2);
      }
    }
    return true;
  }

  private startReturn(u: Unit): void {
    if (u.carryWood <= 0) {
      this.assignWork(u);
      return;
    }
    u.state = 'returning';
    u.workTimer = 0;
    u.path = [];
    u.pathIdx = 0;
    this.chooseDeposit(u);
  }

  private chooseDeposit(u: Unit): void {
    const drop = this.nearestDropoff(u.x, u.y);
    let tx = drop.x;
    let ty = drop.y;
    const wagon = this.nearestWagonWithRoom(u, 12);
    if (wagon) {
      const dw = dist(u.x, u.y, wagon.x, wagon.y);
      const dd = dist(u.x, u.y, drop.x, drop.y);
      if (dw < dd + 3) {
        tx = wagon.x;
        ty = wagon.y;
      }
    }
    u.targetX = tx;
    u.targetY = ty;
    u.path = [];
    u.pathIdx = 0;
  }

  private nearestWagonWithRoom(u: Unit, range: number): Unit | null {
    let best: Unit | null = null;
    let bestD = range;
    for (const w of this.units) {
      if (w.type !== 'wagon') continue;
      if (this.carryOf(w) - w.carryWood < 1) continue;
      const d = dist(u.x, u.y, w.x, w.y);
      if (d < bestD) {
        bestD = d;
        best = w;
      }
    }
    return best;
  }

  private updateReturning(u: Unit, dt: number): void {
    u.workTimer -= dt;
    if (u.workTimer <= 0) {
      u.workTimer = 1.2;
      this.chooseDeposit(u);
    }
    const wagon = this.nearestWagonWithRoom(u, 2.5);
    if (wagon) {
      const room = this.carryOf(wagon) - wagon.carryWood;
      const amount = Math.min(room, u.carryWood);
      u.carryWood -= amount;
      wagon.carryWood += amount;
      this.burst(wagon.x, wagon.y, '#d6b17a', 4, 'chip', 1.2);
      if (u.carryWood <= 0.1) {
        u.carryWood = 0;
        u.state = 'idle';
        u.idleTimer = 0.1;
        u.targetTileX = -1;
        u.targetTileY = -1;
      }
      return;
    }
    const drop = this.nearestDropoff(u.x, u.y);
    if (dist(u.x, u.y, drop.x, drop.y) <= BAL.dropoffRadius) {
      const amount = u.carryWood * (this.hasArtifact('heartwood_crown') ? 1.25 : 1);
      this.addWood(amount, drop.x, drop.y);
      u.carryWood = 0;
      this.sound.playDropOff();
      this.burst(drop.x, drop.y, '#f5d98b', 5, 'chip', 1.4);
      u.state = 'idle';
      u.idleTimer = 0.1;
      u.targetTileX = -1;
      u.targetTileY = -1;
      return;
    }
    this.stepToTarget(u, dt);
    if (u.stuckTimer > 1.6) {
      u.stuckTimer = 0;
      this.chooseDeposit(u);
    }
  }

  // ─────────────────────────────── wagon logistics ───────────────────────────────

  private updateWagon(u: Unit, dt: number): void {
    u.maxCarry = this.carryOf(u);
    this.wagonCollectFromWorkers(u);
    this.wagonLoadPile(u, dt);

    if (u.state === 'returning') {
      const drop = this.nearestDropoff(u.x, u.y);
      if (dist(u.x, u.y, drop.x, drop.y) <= BAL.dropoffRadius + 0.6) {
        const amount = u.carryWood * (this.hasArtifact('heartwood_crown') ? 1.25 : 1);
        this.addWood(amount, drop.x, drop.y);
        u.carryWood = 0;
        this.sound.playDropOff();
        this.burst(drop.x, drop.y, '#f5d98b', 10, 'chip', 2);
        u.state = 'idle';
        u.idleTimer = 0.3;
        u.targetTileX = -1;
        u.targetTileY = -1;
      } else {
        this.stepToward(u, drop.x, drop.y, dt, true);
      }
      return;
    }

    if (u.carryWood >= u.maxCarry - 0.4) {
      this.startWagonReturn(u);
      return;
    }

    if (u.state === 'to_work') {
      if (u.targetTileX >= 0) {
        const idx = this.tileIndex(u.targetTileX, u.targetTileY);
        if (this.map.pileWood[idx] <= 0.2) {
          u.state = 'idle';
          u.idleTimer = 0;
          return;
        }
      }
      if (dist(u.x, u.y, u.targetX, u.targetY) <= 2.1) {
        u.state = 'loading';
        u.workTimer = 0;
        return;
      }
      u.pathTimer -= dt;
      if (u.pathTimer <= 0) {
        u.pathTimer = 1.4;
        const path = findPath(this.map, u.x, u.y, Math.floor(u.targetX), Math.floor(u.targetY), false);
        if (path) {
          u.path = path;
          u.pathIdx = 0;
        }
      }
      this.stepToward(u, u.targetX, u.targetY, dt, true);
      if (u.stuckTimer > 1.5) {
        u.stuckTimer = 0;
        u.state = 'idle';
        u.idleTimer = 0;
      }
      return;
    }

    if (u.state === 'loading') {
      u.workTimer += dt;
      const gotPile = this.wagonLoadPile(u, dt);
      const gotWorker = this.wagonCollectFromWorkers(u);
      if (u.carryWood >= u.maxCarry - 0.4) {
        this.startWagonReturn(u);
        return;
      }
      if (gotPile || gotWorker) {
        u.workTimer = 0;
        return;
      }
      if (u.workTimer > 3.2) {
        if (u.carryWood > 0) this.startWagonReturn(u);
        else {
          u.state = 'idle';
          u.idleTimer = 0;
        }
      }
      return;
    }

    u.idleTimer -= dt;
    if (u.idleTimer > 0) return;
    u.idleTimer = 1.4;
    const pickup = this.findWagonPickup(u);
    if (pickup) {
      u.targetX = pickup.x;
      u.targetY = pickup.y;
      u.targetTileX = pickup.tx;
      u.targetTileY = pickup.ty;
      u.state = 'to_work';
      u.path = [];
      u.pathIdx = 0;
      u.pathTimer = 0;
    } else if (u.carryWood > 0) {
      this.startWagonReturn(u);
    } else {
      const camp = this.nearestDropoff(u.x, u.y);
      if (dist(u.x, u.y, camp.x, camp.y) > 5) {
        u.targetX = camp.x;
        u.targetY = camp.y;
        u.state = 'to_work';
        u.targetTileX = -1;
        u.targetTileY = -1;
        u.path = [];
        u.pathIdx = 0;
      }
    }
  }

  private startWagonReturn(u: Unit): void {
    u.state = 'returning';
    u.path = [];
    u.pathIdx = 0;
    u.targetTileX = -1;
    u.targetTileY = -1;
  }

  private findWagonPickup(u: Unit): { x: number; y: number; tx: number; ty: number } | null {
    const map = this.map;
    const radius = 26;
    const x0 = Math.max(0, Math.floor(u.x - radius));
    const x1 = Math.min(map.width - 1, Math.floor(u.x + radius));
    const y0 = Math.max(0, Math.floor(u.y - radius));
    const y1 = Math.min(map.height - 1, Math.floor(u.y + radius));
    let bx = -1;
    let by = -1;
    let bd = Infinity;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (map.pileWood[ty * map.width + tx] < 0.5) continue;
        const d = dist(tx + 0.5, ty + 0.5, u.x, u.y);
        if (d < bd) {
          bd = d;
          bx = tx;
          by = ty;
        }
      }
    }
    if (bx >= 0) return { x: bx + 0.5, y: by + 0.5, tx: bx, ty: by };

    const center = this.cuttingCentroid();
    if (center) {
      const spot = this.findSpawnSpot(center.x, center.y);
      return { x: spot.x, y: spot.y, tx: -1, ty: -1 };
    }
    return null;
  }

  private wagonCollectFromWorkers(u: Unit): boolean {
    let free = this.carryOf(u) - u.carryWood;
    if (free < 1) return false;
    let moved = false;
    for (const other of this.units) {
      if (other === u) continue;
      if (other.type === 'wagon' || other.type === 'shaman' || other.type === 'raider' || other.type === 'sapper') continue;
      if (other.carryWood < 0.5) continue;
      if (dist(u.x, u.y, other.x, other.y) > 2.4) continue;
      const amount = Math.min(free, other.carryWood);
      other.carryWood -= amount;
      u.carryWood += amount;
      free -= amount;
      moved = true;
      if (other.carryWood < 0.2) {
        other.carryWood = 0;
        other.state = 'idle';
        other.idleTimer = 0.1;
      }
      if (free < 1) break;
    }
    return moved;
  }

  private wagonLoadPile(u: Unit, dt: number): boolean {
    const map = this.map;
    const tx = Math.floor(u.x);
    const ty = Math.floor(u.y);
    const free = this.carryOf(u) - u.carryWood;
    if (free < 1) return false;
    let loaded = false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
        const idx = ny * map.width + nx;
        const pile = map.pileWood[idx];
        if (pile < 0.2) continue;
        const amount = Math.min(pile, free, 55 * dt + 0.4);
        if (amount <= 0) continue;
        map.pileWood[idx] -= amount;
        u.carryWood += amount;
        loaded = true;
      }
    }
    if (loaded) this.burst(u.x, u.y, '#d6b17a', 2, 'chip', 1);
    return loaded;
  }

  // ─────────────────────────────── shaman ───────────────────────────────

  private updateShaman(u: Unit, dt: number): void {
    if (this.evolutionFor('shaman') === 'a') {
      u.attackCooldown -= dt;
      if (u.attackCooldown <= 0) {
        u.attackCooldown = 2.5;
        this.chainLightning(u);
      }
    }
    const center = this.cuttingCentroid();
    if (!center) return;
    if (dist(u.x, u.y, center.x, center.y) > 4.2) {
      u.pathTimer -= dt;
      if (u.pathTimer <= 0) {
        u.pathTimer = 1.6;
        const spot = this.findSpawnSpot(center.x, center.y);
        const path = findPath(this.map, u.x, u.y, Math.floor(spot.x), Math.floor(spot.y), false);
        if (path) {
          u.path = path;
          u.pathIdx = 0;
        }
      }
      this.stepToward(u, center.x, center.y, dt, true);
      if (u.stuckTimer > 1.4) {
        u.stuckTimer = 0;
        u.path = [];
        u.pathIdx = 0;
      }
    } else {
      u.angle += dt * 0.6;
    }
  }

  private chainLightning(u: Unit): void {
    const targets: Array<{ tx: number; ty: number; d: number }> = [];
    const r = 6;
    for (let ty = Math.floor(u.y) - r; ty <= Math.floor(u.y) + r; ty++) {
      for (let tx = Math.floor(u.x) - r; tx <= Math.floor(u.x) + r; tx++) {
        const k = this.tileKind(tx, ty);
        if (k === 0 || k === 9) continue;
        const d = dist(tx + 0.5, ty + 0.5, u.x, u.y);
        if (d <= r) targets.push({ tx, ty, d });
      }
    }
    targets.sort((a, b) => a.d - b.d);
    let hits = 0;
    for (const t of targets) {
      if (hits >= 4) break;
      const dmg = this.damageFor(u, this.tileKind(t.tx, t.ty)) * 3;
      this.damageTile(t.tx, t.ty, dmg, u);
      this.burst(t.tx + 0.5, t.ty + 0.5, '#93c5fd', 5, 'spark', 2);
      hits++;
    }
    if (hits > 0) this.sound.playChop(true);
    for (const s of this.map.spirits) {
      if (dist(s.x, s.y, u.x, u.y) <= r) {
        this.damageSpirit(s, 12 * (this.meta.mutations.includes('mut_spirit_bane') ? 2 : 1));
      }
    }
  }

  // ─────────────────────────────── milestones ───────────────────────────────

  private checkHeartVictory(): void {
    if (this.map.heartBroken) return;
    let remaining = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (this.tileKind(this.map.heartX + dx, this.map.heartY + dy) === 10) remaining++;
      }
    }
    if (remaining > 0) return;
    this.heartVictory();
  }

  private heartVictory(): void {
    if (this.map.heartBroken) return;
    this.map.heartBroken = true;
    this.heartDiscovered = true;
    this.revealAt(this.map.heartX + 0.5, this.map.heartY + 0.5, 12);
    if (!this.run.totemClaimed) {
      this.run.totemClaimed = true;
      const firstClear = !this.meta.clearedHearts.includes(this.map.mapId);
      if (firstClear) {
        this.meta.totems += BAL.heartVictoryTotems;
        this.meta.clearedHearts.push(this.map.mapId);
      }
      const next = BIOME_MAPS.find((m) => m.index === this.def.index + 1);
      if (next && !this.meta.unlockedMaps.includes(next.id)) this.meta.unlockedMaps.push(next.id);
      this.sound.playFanfare();
      this.events.victory();
      this.events.save();
    }
    this.checkAchievements();
  }

  private checkClear100(): void {
    const m = this.map;
    if (this.run.blessingClaimed) return;
    if (m.totalTreeTiles <= 0) return;
    if (m.clearedTreeTiles < m.totalTreeTiles) return;
    this.run.blessingClaimed = true;
    m.monumentRevealed = true;
    for (let i = 0; i < m.tiles.length; i++) {
      if (m.tiles[i] === 9) {
        m.explored[i] = 1;
        m.visible[i] = 1;
      }
    }
    m.revealedMonumentTiles = m.totalMonumentTiles;
    const firstClear = !this.meta.completed100Maps.includes(m.mapId);
    if (firstClear) {
      this.meta.blessings++;
      this.meta.totems += BAL.clear100Totems;
      this.meta.completed100Maps.push(m.mapId);
    }
    this.sound.playFanfare();
    this.events.clear100();
    this.checkAchievements();
    this.events.save();
  }

  monumentCenter(): { x: number; y: number } | null {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let ty = 0; ty < this.map.height; ty++) {
      for (let tx = 0; tx < this.map.width; tx++) {
        if (this.map.tiles[ty * this.map.width + tx] === 9) {
          sx += tx;
          sy += ty;
          n++;
        }
      }
    }
    if (n === 0) return null;
    return { x: sx / n + 0.5, y: sy / n + 0.5 };
  }

  // ─────────────────────────────── achievements ───────────────────────────────

  private unlockAchievement(id: string): void {
    if (this.meta.achievements.includes(id)) return;
    this.meta.achievements.push(id);
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (def) this.sound.playGold();
    this.events.achievement(id);
    this.events.save();
  }

  checkAchievements(): void {
    const has = (id: string) => this.meta.achievements.includes(id);
    const maybe = (id: string, cond: boolean) => {
      if (cond && !has(id)) this.unlockAchievement(id);
    };
    maybe('wood_100', this.meta.totalWoodAllTime >= 100);
    maybe('wood_1000', this.meta.totalWoodAllTime >= 1000);
    maybe('wood_10000', this.meta.totalWoodAllTime >= 10000);
    maybe('wood_50000', this.meta.totalWoodAllTime >= 50000);
    maybe('trees_50', this.meta.totalTreesAllTime >= 50);
    maybe('trees_500', this.meta.totalTreesAllTime >= 500);
    maybe('trees_3000', this.meta.totalTreesAllTime >= 3000);
    maybe('trees_10000', this.meta.totalTreesAllTime >= 10000);
    maybe('axe_1', this.run.axeTier >= 1);
    maybe('axe_3', this.run.axeTier >= 3);
    maybe('axe_5', this.run.axeTier >= 5);
    maybe('unit_grunt', (this.run.unitCounts.grunt ?? 0) > 0);
    maybe('unit_wagon', (this.run.unitCounts.wagon ?? 0) > 0);
    maybe('unit_shaman', (this.run.unitCounts.shaman ?? 0) > 0);
    maybe('unit_shredder', (this.run.unitCounts.shredder ?? 0) > 0);
    maybe('outpost_1', this.map.outposts.length > 0);
    maybe('art_1', this.meta.artifacts.length >= 1);
    maybe('art_5', this.meta.artifacts.length >= 5);
    maybe('art_10', this.meta.artifacts.length >= 10);
    maybe('heart_1', this.meta.clearedHearts.length >= 1);
    maybe('heart_4', this.meta.clearedHearts.length >= 4);
    maybe('clear100_1', this.meta.completed100Maps.length >= 1);
    maybe('spirit_5', this.meta.totalSpiritsBanished >= 5);
  }

  // ─────────────────────────────── particles ───────────────────────────────

  burst(x: number, y: number, color: string, count: number, kind: Particle['kind'], spread: number): void {
    if (this.particles.length >= MAX_PARTICLES) return;
    const n = Math.min(count, MAX_PARTICLES - this.particles.length);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = Math.random() * spread;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - (kind === 'smoke' ? 0.6 : 0.4),
        size: kind === 'smoke' ? 1.6 + Math.random() * 2 : 0.8 + Math.random() * 1.4,
        color,
        life: 0.4 + Math.random() * 0.7,
        maxLife: 0.4 + Math.random() * 0.7,
        kind,
      });
    }
  }

  // ─────────────────────────────── save / restore ───────────────────────────────

  snapshot(cam: { x: number; y: number; zoom: number } | null): RunSnapshot {
    const m = this.map;
    return {
      version: 1,
      savedAt: Date.now(),
      mapId: m.mapId,
      run: this.run,
      map: {
        seed: m.seed,
        tile: encodeU8(m.tiles),
        hp: encodeI16(m.hp),
        pile: encodeF32(m.pileWood),
        explored: encodeU8(m.explored),
        cleared: m.clearedTreeTiles,
        totalTrees: m.totalTreeTiles,
        heartBroken: m.heartBroken,
        heartX: m.heartX,
        heartY: m.heartY,
        monumentRevealed: m.monumentRevealed,
        outposts: m.outposts,
        spirits: m.spirits,
        beacon: m.beacon,
      },
      units: this.units.map<SavedUnit>((u) => ({ t: u.type, x: Math.round(u.x * 100) / 100, y: Math.round(u.y * 100) / 100, c: Math.round(u.carryWood), s: u.state, l: u.life })),
      cam,
    };
  }

  private restore(snap: RunSnapshot, def: BiomeMapDef): void {
    this.def = def;
    const base = defaultRun(this.meta, def.id, snap.map.seed);
    this.run = {
      ...base,
      ...snap.run,
      unitCounts: { ...base.unitCounts, ...(snap.run.unitCounts ?? {}) },
      skillLevels: { ...(snap.run.skillLevels ?? {}) },
      evolutions: { ...(snap.run.evolutions ?? {}) },
    };
    const m = generateMap(def, snap.map.seed);
    const size = m.width * m.height;
    const tiles = decodeU8(snap.map.tile, size);
    for (let i = 0; i < size; i++) m.tiles[i] = tiles[i];
    const hp = decodeI16(snap.map.hp, size);
    for (let i = 0; i < size; i++) {
      m.hp[i] = hp[i];
      m.maxHp[i] = Math.max(1, hp[i]);
    }
    const pile = decodeF32(snap.map.pile, size);
    for (let i = 0; i < size; i++) m.pileWood[i] = pile[i];
    const explored = decodeU8(snap.map.explored, size);
    for (let i = 0; i < size; i++) m.explored[i] = explored[i];
    m.visible.fill(0);
    m.clearedTreeTiles = snap.map.cleared;
    m.totalTreeTiles = snap.map.totalTrees;
    m.heartBroken = snap.map.heartBroken;
    m.heartX = snap.map.heartX;
    m.heartY = snap.map.heartY;
    m.monumentRevealed = snap.map.monumentRevealed;
    m.outposts = snap.map.outposts ?? [];
    m.spirits = (snap.map.spirits ?? []).filter((s) => this.meta.spiritsEnabled);
    m.beacon = snap.map.beacon ?? m.beacon;
    m.revealedMonumentTiles = 0;
    for (let i = 0; i < size; i++) {
      if (m.tiles[i] === 9 && m.explored[i]) m.revealedMonumentTiles++;
    }
    this.map = m;
    this.units = [];
    this.particles = [];
    this.floaters = [];
    for (const s of snap.units) {
      const u = this.spawnUnit(s.t, s.x, s.y, s.l);
      u.carryWood = Math.min(s.c ?? 0, this.carryOf(u));
      u.state = 'idle';
      u.idleTimer = Math.random() * 0.5;
    }
    if (this.units.length === 0) this.spawnInitialUnits();
    this.updateVisibility(1);
    this.heartDiscovered = false;
    this.checkHeartSeen();
    this.events.changed();
  }

  /** Applies cosmetic "blessing done" without recursion in old saves. */
  currentHeartHp(): { hp: number; max: number } {
    let hp = 0;
    let max = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = this.map.heartX + dx;
        const ty = this.map.heartY + dy;
        if (this.tileKind(tx, ty) !== 10) continue;
        const idx = this.tileIndex(tx, ty);
        hp += Math.max(0, this.map.hp[idx]);
        max += Math.max(1, this.map.maxHp[idx]);
      }
    }
    return { hp, max };
  }

  clearProgress(): number {
    if (this.map.totalTreeTiles <= 0) return 1;
    return Math.min(1, this.map.clearedTreeTiles / this.map.totalTreeTiles);
  }

  actionPoint(): { x: number; y: number } | null {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const u of this.units) {
      if (u.life > 0) continue;
      if (u.state === 'chopping' || u.state === 'to_work' || u.state === 'returning') {
        sx += u.x;
        sy += u.y;
        n++;
      }
    }
    if (n === 0) return null;
    return { x: sx / n + 0.5, y: sy / n + 0.5 };
  }

  nextMapId(): string | null {
    const next = BIOME_MAPS.find((m) => m.index === this.def.index + 1);
    return next ? next.id : null;
  }
}
