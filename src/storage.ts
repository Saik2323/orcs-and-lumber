import type { MetaProgress, RunSnapshot, RunStats } from './types.js';

const META_KEY = 'orcs_lumber_meta_v2';
const RUN_KEY = 'orcs_lumber_snapshot_v2';

export function defaultMeta(): MetaProgress {
  return {
    totems: 0,
    blessings: 0,
    unlockedMaps: ['ashenvale'],
    clearedHearts: [],
    completed100Maps: [],
    artifacts: [],
    mutations: [],
    unlockedBlessings: [],
    achievements: [],
    totalWoodAllTime: 0,
    totalGoldAllTime: 0,
    totalTreesAllTime: 0,
    totalSpiritsBanished: 0,
    totalArtifactsFound: 0,
    totalPlayTime: 0,
    lang: 'ru',
    soundEnabled: true,
    sfxVolume: 0.55,
    musicVolume: 0.25,
    spiritsEnabled: true,
    uiScale: 1.0,
  };
}

function startWood(meta: MetaProgress): number {
  return meta.mutations.includes('mut_start_res') ? 150 : 40;
}

function startGold(meta: MetaProgress): number {
  return meta.mutations.includes('mut_start_res') ? 35 : 8;
}

export function defaultRun(meta: MetaProgress, mapId = 'ashenvale', seed = (Math.random() * 1e9) | 0): RunStats {
  return {
    mapId,
    seed,
    wood: startWood(meta),
    gold: startGold(meta),
    hutsLevel: meta.unlockedBlessings.includes('bless_starting_hut') ? 2 : 0,
    axeTier: 0,
    unitCounts: { peon: 2, grunt: 0, wagon: 0, shaman: 0, shredder: 0 },
    skillLevels: {},
    evolutions: {},
    raiderCooldown: 0,
    sapperCooldown: 0,
    warCryCooldown: 0,
    warCryActive: 0,
    autoAssign: true,
    autoStrategy: 'frontier',
    autoHire: false,
    pendingOutpostPlace: false,
    pendingBeaconPlace: false,
    pendingSapperLaunch: false,
    totemClaimed: false,
    blessingClaimed: false,
    treesFelled: 0,
    spiritsBanished: 0,
    artifactsFound: 0,
    playTime: 0,
  };
}

function safeParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function loadMeta(): MetaProgress {
  const parsed = safeParse<Partial<MetaProgress>>(localStorage.getItem(META_KEY));
  if (!parsed) {
    // Migrate an older save if it exists.
    const legacy = safeParse<Partial<MetaProgress>>(localStorage.getItem('orcs_lumber_meta_v1'));
    return legacy ? { ...defaultMeta(), ...legacy } : defaultMeta();
  }
  const meta = { ...defaultMeta(), ...parsed };
  if (!Array.isArray(meta.unlockedMaps) || meta.unlockedMaps.length === 0) meta.unlockedMaps = ['ashenvale'];
  return meta;
}

export function saveMeta(meta: MetaProgress): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
    localStorage.removeItem('orcs_lumber_meta_v1');
  } catch {
    /* storage may be full or disabled */
  }
}

export function encodeU8(arr: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    s += String.fromCharCode.apply(null, Array.from(arr.subarray(i, i + chunk)) as number[]);
  }
  return btoa(s);
}

export function decodeU8(b64: string, length: number): Uint8Array {
  const out = new Uint8Array(length);
  if (!b64) return out;
  const s = atob(b64);
  const n = Math.min(length, s.length);
  for (let i = 0; i < n; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

export function encodeI16(arr: Int16Array): string {
  const bytes = new Uint8Array(arr.length * 2);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i] & 0xffff;
    bytes[i * 2] = v & 0xff;
    bytes[i * 2 + 1] = v >> 8;
  }
  return encodeU8(bytes);
}

export function decodeI16(b64: string, length: number): Int16Array {
  const out = new Int16Array(length);
  if (!b64) return out;
  const bytes = decodeU8(b64, length * 2);
  for (let i = 0; i < length; i++) {
    let v = bytes[i * 2] | (bytes[i * 2 + 1] << 8);
    if (v >= 0x8000) v -= 0x10000;
    out[i] = v;
  }
  return out;
}

export function encodeF32(arr: Float32Array): string {
  return encodeU8(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
}

export function decodeF32(b64: string, length: number): Float32Array {
  const out = new Float32Array(length);
  if (!b64) return out;
  const bytes = decodeU8(b64, length * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < length; i++) out[i] = view.getFloat32(i * 4, true);
  return out;
}

export function saveSnapshot(snap: RunSnapshot): void {
  try {
    localStorage.setItem(RUN_KEY, JSON.stringify(snap));
    localStorage.removeItem('orcs_lumber_run_v1');
  } catch {
    /* ignore */
  }
}

export function loadSnapshot(): RunSnapshot | null {
  const snap = safeParse<RunSnapshot>(localStorage.getItem(RUN_KEY));
  if (!snap || snap.version !== 1 || !snap.run || !snap.map) return null;
  return snap;
}

export function clearSnapshot(): void {
  try {
    localStorage.removeItem(RUN_KEY);
  } catch {
    /* ignore */
  }
}

export function clearAllSaves(): void {
  try {
    localStorage.removeItem(META_KEY);
    localStorage.removeItem(RUN_KEY);
    localStorage.removeItem('orcs_lumber_meta_v1');
    localStorage.removeItem('orcs_lumber_run_v1');
  } catch {
    /* ignore */
  }
}

export function exportSaveCode(meta: MetaProgress): string {
  const json = JSON.stringify(meta);
  return 'ORCS1-' + btoa(unescape(encodeURIComponent(json)));
}

export function importSaveCode(code: string): MetaProgress | null {
  try {
    if (!code.startsWith('ORCS1-')) return null;
    const b64 = code.slice(6).trim();
    const json = decodeURIComponent(escape(atob(b64)));
    return { ...defaultMeta(), ...(JSON.parse(json) as Partial<MetaProgress>) };
  } catch {
    return null;
  }
}
