import type { BiomeMapDef, MapRuntimeState, TileKind } from './types.js';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number, scale: number, seed: number): number {
  const sx = x / scale;
  const sy = y / scale;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(x0, y0, seed);
  const b = hash2d(x0 + 1, y0, seed);
  const c = hash2d(x0, y0 + 1, seed);
  const d = hash2d(x0 + 1, y0 + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Tile-level silhouette of the hidden relief. The whole shape is composed of
 *  indestructible stone tiles, so it reads as pixel-art once fully uncovered. */
export function isMonumentPixel(shape: BiomeMapDef['monumentShape'], nx: number, ny: number): boolean {
  const ax = Math.abs(nx);
  if (shape === 'horde_crest') {
    const ring = Math.hypot(nx * 1.05, ny * 0.92);
    const outer = ring < 0.85 && ring > 0.62 && ny > -0.65;
    const horns = ax > 0.45 && ax < 0.88 && ny < -0.1 && ny > -0.82 && Math.abs(ny + 0.45 - (ax - 0.65) * 0.8) < 0.14;
    const spike = ax < 0.13 && ny > -0.78 && ny < 0.82;
    const crossbar = Math.abs(ny - 0.08) < 0.11 && ax < 0.56;
    const innerDiamond = ax + Math.abs(ny - 0.08) < 0.34 && ax + Math.abs(ny - 0.08) > 0.18;
    return outer || horns || spike || crossbar || innerDiamond;
  }
  if (shape === 'wolf_totem') {
    const ears = ax > 0.25 && ax < 0.58 && ny < -0.25 && ny > -0.88 && ny > -1.2 + ax * 1.4;
    const head = Math.hypot(nx * 1.2, (ny + 0.05) * 1.1) < 0.52;
    const snout = ax < 0.22 && ny > 0.05 && ny < 0.72;
    const eye = ax > 0.14 && ax < 0.28 && Math.abs(ny + 0.12) < 0.08;
    const collar = Math.abs(ny - 0.68) < 0.11 && ax < 0.62;
    return (ears || head || snout || collar) && !eye;
  }
  if (shape === 'doomhammer') {
    const hammerHead = ax < 0.68 && ny > -0.78 && ny < -0.18;
    const bevelCut = ax > 0.52 && (ny < -0.68 || ny > -0.28);
    const shaft = ax < 0.12 && ny >= -0.18 && ny < 0.85;
    const pommel = ax < 0.24 && ny >= 0.72 && ny < 0.9;
    const rune = ax < 0.22 && Math.abs(ny + 0.48) < 0.12;
    return ((hammerHead && !bevelCut) || shaft || pommel) && !rune;
  }
  const archDist = Math.hypot(nx * 1.0, (ny + 0.05) * 0.85);
  const archOuter = archDist < 0.86 && archDist > 0.56 && ny < 0.7;
  const pillars = ax > 0.46 && ax < 0.82 && ny >= 0.0 && ny < 0.88;
  const base = Math.abs(ny - 0.82) < 0.12 && ax < 0.92;
  const keystone = ax < 0.16 && ny < -0.52 && ny > -0.92;
  return archOuter || pillars || base || keystone;
}

export function generateMap(def: BiomeMapDef, seedInput = 1337): MapRuntimeState {
  const { width, height } = def;
  const total = width * height;
  const tiles = new Uint8Array(total);
  const hp = new Int16Array(total);
  const maxHp = new Int16Array(total);
  const explored = new Uint8Array(total);
  const visible = new Uint8Array(total);
  const trail = new Float32Array(total);
  const pileWood = new Float32Array(total);

  const campX = Math.floor(width / 2);
  const campY = Math.floor(height / 2);
  const rng = mulberry32(seedInput ^ Math.imul(def.index + 1, 0x9e3779b1));
  const seed = (seedInput + def.index * 7919) >>> 0;

  // Heart of the Forest far from camp, in a random direction.
  const heartAngle = rng() * Math.PI * 2;
  const heartDist = Math.min(width, height) * (0.36 + rng() * 0.06);
  const heartX = Math.max(8, Math.min(width - 9, Math.round(campX + Math.cos(heartAngle) * heartDist)));
  const heartY = Math.max(8, Math.min(height - 9, Math.round(campY + Math.sin(heartAngle) * heartDist)));

  // Hidden monument roughly opposite the Heart, deep in the forest.
  const monAngle = heartAngle + Math.PI + (rng() - 0.5) * 0.7;
  const monDist = Math.min(width, height) * (0.29 + rng() * 0.05);
  const monCenterX = Math.round(campX + Math.cos(monAngle) * monDist);
  const monCenterY = Math.round(campY + Math.sin(monAngle) * monDist);
  const monRadius = Math.max(7, Math.floor(Math.min(width, height) * 0.115));

  let totalTreeTiles = 0;
  let totalMonumentTiles = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const distCamp = Math.hypot(x - campX, y - campY);

      // Central clearing around the Lumber Mill.
      if (distCamp <= 4.6) {
        tiles[idx] = 0;
        explored[idx] = 1;
        continue;
      }

      // Hidden monument (indestructible stone relief).
      const mnx = (x - monCenterX) / monRadius;
      const mny = (y - monCenterY) / monRadius;
      if (Math.abs(mnx) <= 1 && Math.abs(mny) <= 1 && isMonumentPixel(def.monumentShape, mnx, mny)) {
        tiles[idx] = 9;
        hp[idx] = 9999;
        maxHp[idx] = 9999;
        totalMonumentTiles++;
        continue;
      }

      if (distCamp <= 10.5) explored[idx] = 1;

      // Procedural forest density + tree tier based on distance & noise.
      const n1 = valueNoise(x, y, 11, seed);
      const n2 = valueNoise(x, y, 4.5, seed + 101);
      const r = hash2d(x, y, seed + 555);
      const normDist = distCamp / (Math.min(width, height) * 0.5);

      // Natural glades keep the map readable and walkable.
      if (distCamp > 14 && n1 < 0.38 && n2 < 0.66) {
        tiles[idx] = 0;
        continue;
      }

      let kind: TileKind = 1;
      const hardnessScore = normDist * 0.62 + n1 * 0.42 + n2 * 0.18 + def.index * 0.11;

      if (hardnessScore < 0.43) kind = 1;
      else if (hardnessScore < 0.7) kind = 2;
      else if (hardnessScore < 0.96) kind = 3;
      else if (hardnessScore < 1.22) kind = 4;
      else kind = 5;

      if (distCamp > 8) {
        if (r < 0.014) kind = 6; // Gold Vein
        else if (r < 0.019) kind = 7; // Rune Stone
        else if (r < 0.0235 && distCamp > 14) kind = 8; // Supply Crate / Artifact chance
        else if (r < 0.0285 && distCamp > 12) kind = 12; // Powder Keg
      }

      tiles[idx] = kind;
      if (kind >= 1 && kind <= 5) {
        const tdef = def.treePalette[kind];
        hp[idx] = tdef.hp;
        maxHp[idx] = tdef.hp;
        totalTreeTiles++;
      } else if (kind === 6) {
        hp[idx] = 16 + def.index * 7;
        maxHp[idx] = hp[idx];
      } else if (kind === 7) {
        hp[idx] = 24 + def.index * 9;
        maxHp[idx] = hp[idx];
      } else if (kind === 8) {
        hp[idx] = 12 + def.index * 5;
        maxHp[idx] = hp[idx];
      } else if (kind === 12) {
        hp[idx] = 6;
        maxHp[idx] = 6;
      }
    }
  }

  // Open a small glade around the Heart so woodcutters can actually reach it.
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      if (Math.hypot(dx, dy) > 3.4) continue;
      const hx = heartX + dx;
      const hy = heartY + dy;
      if (hx < 1 || hy < 1 || hx >= width - 1 || hy >= height - 1) continue;
      const idx = hy * width + hx;
      const kind = tiles[idx];
      if (kind === 9 || kind === 10) continue;
      if (kind >= 1 && kind <= 5) totalTreeTiles--;
      tiles[idx] = 0;
      hp[idx] = 0;
      maxHp[idx] = 0;
    }
  }

  // Winding logging trails out of camp: faster travel and a readable map.
  for (let p = 0; p < 3; p++) {
    let ang = heartAngle + p * 2.1 + (rng() - 0.5) * 0.9;
    let wx = campX;
    let wy = campY;
    const steps = Math.floor(Math.min(width, height) * 0.6);
    for (let s = 0; s < steps; s++) {
      ang += (rng() - 0.5) * 0.4;
      wx += Math.cos(ang) * 0.9;
      wy += Math.sin(ang) * 0.9;
      if (s < 7) continue;
      const cx = Math.round(wx);
      const cy = Math.round(wy);
      const points: Array<[number, number]> = [[cx, cy]];
      if (rng() > 0.45) points.push([cx + 1, cy]);
      if (rng() > 0.45) points.push([cx, cy + 1]);
      if (rng() > 0.8) points.push([cx + 1, cy + 1]);
      for (const [tx, ty] of points) {
        if (tx < 1 || ty < 1 || tx >= width - 1 || ty >= height - 1) continue;
        const idx = ty * width + tx;
        const kind = tiles[idx];
        if (kind === 9) continue;
        if (kind >= 1 && kind <= 5) totalTreeTiles--;
        tiles[idx] = 0;
        hp[idx] = 0;
        maxHp[idx] = 0;
        trail[idx] = Math.max(trail[idx], 0.28);
      }
    }
  }

  // Place the 3x3 Heart of the Forest.
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const hx = heartX + dx;
      const hy = heartY + dy;
      const idx = hy * width + hx;
      if (tiles[idx] >= 1 && tiles[idx] <= 5) totalTreeTiles--;
      if (tiles[idx] === 9) totalMonumentTiles--;
      tiles[idx] = 10;
      const heartHp = 80 + def.index * 55;
      hp[idx] = heartHp;
      maxHp[idx] = heartHp;
      explored[idx] = 0;
    }
  }

  // Place initial Forest Spirits if the biome has them.
  const spirits: MapRuntimeState['spirits'] = [];
  if (def.hasSpirits) {
    const spiritCount = 2 + def.index;
    for (let i = 0; i < spiritCount; i++) {
      const ang = (i / spiritCount) * Math.PI * 2 + rng();
      const d = 24 + rng() * 18;
      spirits.push({
        id: i + 1,
        x: Math.max(6, Math.min(width - 7, campX + Math.cos(ang) * d)),
        y: Math.max(6, Math.min(height - 7, campY + Math.sin(ang) * d)),
        vx: 0,
        vy: 0,
        hp: 34 + def.index * 16,
        maxHp: 34 + def.index * 16,
        regrowTimer: 4 + rng() * 3,
        fearTimer: 0,
        state: 'wander',
        targetX: campX,
        targetY: campY,
        wanderTimer: 0,
        banshee: rng() > 0.55,
      });
    }
  }

  // Camp is visible.
  for (let y = Math.max(0, campY - 11); y <= Math.min(height - 1, campY + 11); y++) {
    for (let x = Math.max(0, campX - 11); x <= Math.min(width - 1, campX + 11); x++) {
      explored[y * width + x] = 1;
      visible[y * width + x] = 1;
    }
  }

  return {
    mapId: def.id,
    seed,
    width,
    height,
    campX,
    campY,
    heartX,
    heartY,
    heartBroken: false,
    tiles,
    hp,
    maxHp,
    explored,
    visible,
    pileWood,
    trail,
    totalTreeTiles,
    clearedTreeTiles: 0,
    totalMonumentTiles,
    revealedMonumentTiles: 0,
    monumentRevealed: false,
    outposts: [],
    spirits,
    beacon: {
      active: false,
      x: campX + 7,
      y: campY,
      timer: 0,
      maxTimer: 45,
      cooldown: 0,
    },
  };
}

export function isTreeKind(kind: number): boolean {
  return kind >= 1 && kind <= 5;
}

export function isChoppableKind(kind: number): boolean {
  return (kind >= 1 && kind <= 5) || kind === 6 || kind === 7 || kind === 8 || kind === 10 || kind === 11 || kind === 12;
}
