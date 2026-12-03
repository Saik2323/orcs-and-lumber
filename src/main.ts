import { SoundEngine } from './audio.js';
import { loadMeta, loadSnapshot, saveMeta, saveSnapshot } from './storage.js';
import { World } from './sim/world.js';
import { Renderer } from './render/renderer.js';
import { Ui } from './ui/ui.js';
import type { RunSnapshot } from './types.js';

const app = document.getElementById('app') as HTMLElement;
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

const meta = loadMeta();
const sound = new SoundEngine();
sound.enabled = meta.soundEnabled;
sound.sfxVolume = meta.sfxVolume;
sound.musicVolume = meta.musicVolume;

let started = false;
let saveExists = false;
let currentSnapshot: RunSnapshot | null = loadSnapshot();
if (currentSnapshot) saveExists = true;

const world = new World(meta, sound, {
  toast: () => {},
  achievement: () => {},
  artifact: () => {},
  victory: () => {},
  clear100: () => {},
  heartFound: () => {},
  changed: () => {},
  save: () => {},
});

const renderer = new Renderer(canvas, world);

const ui = new Ui({
  world,
  renderer,
  meta,
  sound,
  hasSave: () => saveExists,
  onContinue: () => {
    const snap = loadSnapshot();
    if (!snap) return;
    started = true;
    world.startMap(snap.mapId, snap);
    ui.hideMenu();
    if (snap.cam && snap.cam.zoom) {
      renderer.cam.x = snap.cam.x;
      renderer.cam.y = snap.cam.y;
      renderer.cam.zoom = snap.cam.zoom;
      renderer.clampCamera();
    } else {
      renderer.centerOnCamp();
    }
    ui.update(0.1);
    saveGame();
  },
  onNewMap: (mapId) => {
    started = true;
    world.startMap(mapId);
    ui.hideMenu();
    ui.closeModal();
    renderer.centerOnCamp();
    ui.update(0.1);
    saveGame();
  },
  onSave: () => saveGame(),
  onMetaChange: () => saveMeta(meta),
});

function saveGame(): void {
  if (!started) return;
  saveMeta(meta);
  const snap = world.snapshot({ x: renderer.cam.x, y: renderer.cam.y, zoom: renderer.cam.zoom });
  saveSnapshot(snap);
  saveExists = true;
}

// wire world events now that the UI exists
world.events = {
  toast: (key, kind, arg) => ui.toast(key, kind, arg),
  achievement: (id) => {
    ui.onAchievement(id);
    saveGame();
  },
  artifact: (id) => {
    ui.onArtifact(id);
    saveGame();
  },
  victory: () => {
    saveGame();
    ui.openModal('victory');
  },
  clear100: () => {
    saveGame();
    ui.openModal('clear100');
  },
  heartFound: () => {
    ui.toast('heartFound', 'good');
    sound.playGold();
  },
  changed: () => {},
  save: () => saveGame(),
};

meta.uiScale = Math.max(0.8, Math.min(1.2, meta.uiScale || 1));
ui.applyUiScale();
renderer.centerOnCamp();
ui.update(0.1);

// ─────────────────────────────── input ───────────────────────────────

const keys = new Set<string>();
let pointerDown = false;
let dragMoved = false;
let downX = 0;
let downY = 0;
let lastX = 0;
let lastY = 0;
let pointerButton = 0;

function unlockAudio(): void {
  sound.unlock();
}

window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown', unlockAudio, { once: true });

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  pointerDown = true;
  dragMoved = false;
  pointerButton = e.button;
  downX = e.clientX;
  downY = e.clientY;
  lastX = e.clientX;
  lastY = e.clientY;
});

canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const hx = e.clientX - rect.left;
  const hy = e.clientY - rect.top;
  renderer.hover = renderer.tileAt(hx, hy);
  if (!pointerDown) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  if (!dragMoved && Math.hypot(e.clientX - downX, e.clientY - downY) > 6) dragMoved = true;
  if (dragMoved) renderer.panBy(-dx / renderer.cam.zoom, -dy / renderer.cam.zoom);
});

canvas.addEventListener('pointerup', (e) => {
  if (!pointerDown) return;
  pointerDown = false;
  const wasDrag = dragMoved;
  dragMoved = false;
  if (wasDrag || e.button !== 0) return;
  if (ui.isPaused()) return;
  const rect = canvas.getBoundingClientRect();
  const tile = renderer.tileAt(e.clientX - rect.left, e.clientY - rect.top);
  handleWorldClick(tile.x, tile.y);
});

canvas.addEventListener('pointerleave', () => {
  renderer.hover = null;
  pointerDown = false;
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    renderer.zoomAt(e.deltaY, e.clientX - rect.left, e.clientY - rect.top);
  },
  { passive: false },
);

app.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  if (target && target.classList.contains('minimap')) {
    ui.clickMinimap(e.clientX, e.clientY);
  }
});

function handleWorldClick(tx: number, ty: number): void {
  const run = world.run;
  if (run.pendingOutpostPlace) {
    world.placeOutpost(tx, ty);
    return;
  }
  if (run.pendingBeaconPlace) {
    world.placeBeacon(tx, ty);
    return;
  }
  if (run.pendingSapperLaunch) {
    world.launchSapper(tx, ty);
    return;
  }
  const kind = world.tileKind(tx, ty);
  if (kind === 9) {
    ui.pushToast(world.map.monumentRevealed ? '🗿' : '🌿', 'info');
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  const node = target as HTMLElement | null;
  if (!node) return false;
  const tag = node.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || node.isContentEditable;
}

window.addEventListener('keydown', (e) => {
  if (isTypingTarget(e.target)) return;
  const key = e.key.toLowerCase();
  if (key === 'escape') {
    if (ui.modal) ui.closeModal();
    else if (ui.menuOpen) {
      if (started) ui.hideMenu();
    } else {
      ui.showMenu();
    }
    return;
  }
  if (ui.isPaused()) return;
  if (key === 'w' || key === 'a' || key === 's' || key === 'd' || key.startsWith('arrow') || key === 'shift') {
    keys.add(key);
    if (key.startsWith('arrow')) e.preventDefault();
    return;
  }
  if (e.repeat) return;
  if (key >= '1' && key <= '5') {
    const order = ['peon', 'grunt', 'wagon', 'shaman', 'shredder'] as const;
    world.hire(order[Number(key) - 1]);
  } else if (key === '6') world.launchRaider();
  else if (key === '7') world.requestSapper();
  else if (key === 'b') world.requestBeacon();
  else if (key === 'v') world.warCry();
  else if (key === 'x') world.rally();
  else if (key === 'h') world.buildHut();
  else if (key === 'o') world.requestOutpost();
  else if (key === 'f') ui.openModal('forge');
  else if (key === 'k') ui.openModal('skills');
  else if (key === 't') ui.openModal('altar');
  else if (key === 'g') ui.openModal('guide');
  else if (key === 'm') ui.openModal('mapSelect');
  else if (key === 'c') {
    const point = world.actionPoint();
    if (point) renderer.focusOn(point.x, point.y);
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.key.toLowerCase());
});
window.addEventListener('blur', () => keys.clear());

window.addEventListener('beforeunload', () => saveGame());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveGame();
});

// ─────────────────────────────── main loop ───────────────────────────────

let lastTime = performance.now();
let hudTimer = 0;

function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  if (!ui.isPaused()) world.update(dt);
  renderer.update(dt, keys);
  renderer.draw();

  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.1;
    ui.update(0.1);
  }
  sound.tickMusic(dt);

  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => {
  renderer.resize();
  ui.applyUiScale();
});

requestAnimationFrame(frame);

// Lightweight debug handle (also handy for automated playtesting).
(window as unknown as { __orc: unknown }).__orc = { world, ui, renderer, meta, saveGame };
