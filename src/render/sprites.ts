import type { TreeDef, UnitState, UnitType } from '../types.js';

export interface AxeColors {
  blade: string;
  glow: string;
  handle: string;
}

type AnyCtx = CanvasRenderingContext2D;

const treeCache = new Map<string, HTMLCanvasElement>();

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function rng(seed: number): () => number {
  let s = (seed | 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return ((s >>> 0) % 100000) / 100000;
  };
}

function box(ctx: AnyCtx, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function ellipse(ctx: AnyCtx, x: number, y: number, rx: number, ry: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

// ─────────────────────────────── trees ───────────────────────────────

function buildPine(ctx: AnyCtx, p: TreeDef, r: () => number): void {
  const cx = 24 + (r() - 0.5) * 3;
  box(ctx, cx - 2, 44, 5, 18, '#3b2515');
  box(ctx, cx - 2, 44, 2, 18, '#57381f');
  const layers = 4;
  for (let i = 0; i < layers; i++) {
    const w = 34 - i * 7 + r() * 3;
    const y = 14 + i * 9;
    const h = 15;
    ctx.fillStyle = p.base;
    ctx.beginPath();
    ctx.moveTo(cx, y);
    ctx.lineTo(cx + w / 2, y + h);
    ctx.lineTo(cx - w / 2, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = p.dark;
    ctx.beginPath();
    ctx.moveTo(cx + 1, y + 1);
    ctx.lineTo(cx + w / 2, y + h);
    ctx.lineTo(cx + 1, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = p.hi;
    ctx.beginPath();
    ctx.moveTo(cx - 1, y + 1);
    ctx.lineTo(cx - w / 2 + 1, y + h - 1);
    ctx.lineTo(cx - w / 2 + 6, y + h - 1);
    ctx.closePath();
    ctx.fill();
  }
  box(ctx, cx - 1, 10, 2, 6, p.hi);
}

function buildOak(ctx: AnyCtx, p: TreeDef, r: () => number): void {
  const cx = 24 + (r() - 0.5) * 4;
  box(ctx, cx - 3, 40, 7, 22, '#3b2515');
  box(ctx, cx - 3, 40, 3, 22, '#5a3a1e');
  box(ctx, cx - 8, 52, 4, 8, '#33200f');
  box(ctx, cx + 4, 53, 4, 7, '#33200f');
  const blobs: Array<[number, number, number]> = [
    [cx, 22, 13],
    [cx - 10, 30, 9],
    [cx + 10, 29, 9],
    [cx - 5, 14, 8],
    [cx + 6, 16, 8],
    [cx, 34, 9],
  ];
  for (const [bx, by, br] of blobs) ellipse(ctx, bx + 1, by + 2, br, br * 0.8, p.dark);
  for (const [bx, by, br] of blobs) ellipse(ctx, bx, by, br, br * 0.8, p.base);
  ellipse(ctx, cx - 4, 18, 8, 6, p.hi);
  ellipse(ctx, cx - 11, 27, 5, 4, p.hi);
  ctx.fillStyle = p.dark;
  for (let i = 0; i < 4; i++) {
    box(ctx, cx + 2 + r() * 9, 22 + r() * 14, 3, 2, p.dark);
  }
}

function buildRedwood(ctx: AnyCtx, p: TreeDef, r: () => number): void {
  const cx = 24 + (r() - 0.5) * 3;
  box(ctx, cx - 5, 20, 10, 42, p.dark);
  box(ctx, cx - 4, 20, 8, 42, '#5b3a20');
  box(ctx, cx - 4, 20, 3, 42, '#7a4f2a');
  box(ctx, cx - 9, 54, 5, 7, '#402815');
  box(ctx, cx + 5, 54, 5, 7, '#402815');
  for (let i = 0; i < 4; i++) {
    const y = 8 + i * 8;
    const w = 26 - i * 4;
    ellipse(ctx, cx, y + 3, w, 5, p.dark);
    ellipse(ctx, cx, y, w * 0.92, 4.4, p.base);
    box(ctx, cx - w * 0.4, y - 1, w * 0.4, 2, p.hi);
  }
  box(ctx, cx - 1, 2, 2, 8, p.hi);
}

function buildIronwood(ctx: AnyCtx, p: TreeDef, r: () => number): void {
  const cx = 24 + (r() - 0.5) * 3;
  box(ctx, cx - 4, 38, 8, 24, p.dark);
  box(ctx, cx - 3, 38, 5, 24, p.base);
  box(ctx, cx - 3, 38, 2, 24, p.hi);
  box(ctx, cx - 10, 54, 5, 6, p.dark);
  box(ctx, cx + 6, 54, 5, 6, p.dark);
  const pts: Array<[number, number, number]> = [
    [0, 20, 14],
    [-11, 27, 9],
    [11, 27, 9],
    [0, 9, 8],
  ];
  for (const [dx, y, rad] of pts) {
    ctx.fillStyle = p.dark;
    ctx.beginPath();
    ctx.moveTo(cx + dx, y - rad);
    ctx.lineTo(cx + dx + rad, y);
    ctx.lineTo(cx + dx + rad * 0.4, y + rad * 0.8);
    ctx.lineTo(cx + dx - rad * 0.7, y + rad * 0.7);
    ctx.lineTo(cx + dx - rad, y - rad * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = p.base;
    ctx.beginPath();
    ctx.moveTo(cx + dx, y - rad + 2);
    ctx.lineTo(cx + dx + rad - 3, y);
    ctx.lineTo(cx + dx + rad * 0.3, y + rad * 0.6);
    ctx.lineTo(cx + dx - rad * 0.5, y + rad * 0.5);
    ctx.lineTo(cx + dx - rad + 2, y);
    ctx.closePath();
    ctx.fill();
    box(ctx, cx + dx - 3, y - 4, 4, 2, p.hi);
    box(ctx, cx + dx + 3, y + 2, 2, 2, p.dark);
  }
  box(ctx, cx - 1, 14, 2, 8, p.hi);
}

function buildFelwood(ctx: AnyCtx, p: TreeDef, r: () => number): void {
  const cx = 24 + (r() - 0.5) * 4;
  ctx.strokeStyle = p.dark;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(cx, 60);
  ctx.quadraticCurveTo(cx - 8, 44, cx + 3, 26);
  ctx.stroke();
  ctx.strokeStyle = p.base;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx + 1, 60);
  ctx.quadraticCurveTo(cx - 6, 44, cx + 2, 26);
  ctx.stroke();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.55 + (r() - 0.5) * 0.3;
    const len = 16 + r() * 10;
    const bx = cx + Math.cos(a) * 8;
    const by = 30 + Math.sin(a) * 3;
    const tx = bx + Math.cos(a) * len;
    const ty = by + Math.sin(a) * len;
    ctx.strokeStyle = p.base;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.fillStyle = p.dark;
    ctx.beginPath();
    ctx.arc(tx, ty, 5, 0, Math.PI * 2);
    ctx.fill();
    box(ctx, tx - 2, ty - 2, 3, 2, p.hi);
  }
  for (let i = 0; i < 6; i++) {
    box(ctx, cx - 12 + r() * 26, 12 + r() * 26, 1.5, 1.5, p.hi);
  }
}

export function treeSprite(kind: number, palette: TreeDef, biomeId: string, variant: number): HTMLCanvasElement {
  const key = `${biomeId}:${kind}:${variant}`;
  const cached = treeCache.get(key);
  if (cached) return cached;
  const canvas = makeCanvas(48, 64);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = false;
  const r = rng(kind * 977 + variant * 131 + 7);
  if (kind === 1) buildPine(ctx, palette, r);
  else if (kind === 2) buildOak(ctx, palette, r);
  else if (kind === 3) buildRedwood(ctx, palette, r);
  else if (kind === 4) buildIronwood(ctx, palette, r);
  else buildFelwood(ctx, palette, r);
  treeCache.set(key, canvas);
  return canvas;
}

export function drawTree(ctx: AnyCtx, x: number, y: number, scale: number, sprite: HTMLCanvasElement, sway: number): void {
  const w = sprite.width * scale;
  const h = sprite.height * scale;
  const dx = Math.sin(sway) * scale * 0.8;
  ctx.drawImage(sprite, Math.round(x - w / 2 + dx), Math.round(y - h + 2 * scale), Math.round(w), Math.round(h));
}

export function drawStump(ctx: AnyCtx, x: number, y: number, scale: number, seed: number): void {
  const r = rng(seed);
  const s = scale;
  ellipse(ctx, x, y - 1 * s, 5 * s, 2.4 * s, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = '#5c3d22';
  ctx.fillRect(x - 3.5 * s, y - 5 * s, 7 * s, 4 * s);
  ctx.fillStyle = '#a97c4a';
  ctx.fillRect(x - 3.5 * s, y - 5 * s, 7 * s, 1.4 * s);
  ctx.fillStyle = '#c9a26b';
  ctx.fillRect(x - 2.5 * s, y - 4.8 * s, 5 * s, 1 * s);
  if (r() > 0.6) {
    ctx.fillStyle = '#7f9a4a';
    ctx.fillRect(x + 2 * s, y - 3 * s, 2 * s, 1.4 * s);
  }
}

export function drawSawdust(ctx: AnyCtx, x: number, y: number, scale: number, seed: number): void {
  const r = rng(seed + 911);
  ctx.fillStyle = 'rgba(201,162,107,0.35)';
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(x + (r() - 0.5) * 16 * scale, y + (r() - 0.5) * 10 * scale, 1.4 * scale, 1 * scale);
  }
}

// ─────────────────────────────── camp ───────────────────────────────

export function drawCamp(ctx: AnyCtx, cx: number, cy: number, scale: number, time: number): void {
  const s = scale;
  // dirt pad
  ctx.fillStyle = '#3a2e1f';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 8 * s, 78 * s, 46 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(90,68,40,0.45)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 10 * s, 60 * s, 33 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // log pile left
  for (let i = 0; i < 6; i++) {
    const lx = cx - 58 * s + (i % 3) * 17 * s;
    const ly = cy + 18 * s - Math.floor(i / 3) * 6 * s;
    ctx.fillStyle = '#6b4423';
    ctx.beginPath();
    ctx.roundRect(lx, ly, 16 * s, 5 * s, 2 * s);
    ctx.fill();
    ctx.fillStyle = '#c9a26b';
    ctx.beginPath();
    ctx.ellipse(lx + 15 * s, ly + 2.5 * s, 2.2 * s, 2.6 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // main mill hut
  const hx = cx - 20 * s;
  const hy = cy - 10 * s;
  // walls
  ctx.fillStyle = '#4a3320';
  ctx.fillRect(hx, hy, 62 * s, 40 * s);
  ctx.fillStyle = '#6b4a2b';
  ctx.fillRect(hx + 3 * s, hy + 3 * s, 56 * s, 34 * s);
  // planks
  ctx.fillStyle = 'rgba(60,42,24,0.45)';
  for (let i = 0; i < 5; i++) ctx.fillRect(hx + 3 * s, hy + (7 + i * 7) * s, 56 * s, 1 * s);
  // door
  ctx.fillStyle = '#2b1d10';
  ctx.fillRect(hx + 24 * s, hy + 18 * s, 14 * s, 20 * s);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(hx + 33 * s, hy + 28 * s, 2 * s, 2 * s);
  // roof
  ctx.fillStyle = '#2f2013';
  ctx.beginPath();
  ctx.moveTo(hx - 9 * s, hy + 3 * s);
  ctx.lineTo(hx + 31 * s, hy - 22 * s);
  ctx.lineTo(hx + 71 * s, hy + 3 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#4a3320';
  ctx.beginPath();
  ctx.moveTo(hx - 5 * s, hy + 2 * s);
  ctx.lineTo(hx + 31 * s, hy - 18 * s);
  ctx.lineTo(hx + 67 * s, hy + 2 * s);
  ctx.closePath();
  ctx.fill();
  // roof planks
  ctx.fillStyle = 'rgba(30,20,11,0.35)';
  for (let i = 1; i < 4; i++) ctx.fillRect(hx - 5 * s + i * 16 * s, hy - 7 * s + i * 2 * s, 1.4 * s, 10 * s);
  // chimney + smoke
  ctx.fillStyle = '#3b3b3b';
  ctx.fillRect(hx + 50 * s, hy - 24 * s, 7 * s, 16 * s);
  for (let i = 0; i < 4; i++) {
    const t = (time * 0.35 + i * 0.35) % 1;
    ctx.fillStyle = `rgba(190,190,190,${0.22 * (1 - t)})`;
    ctx.beginPath();
    ctx.arc(hx + 53 * s + Math.sin(t * 6 + i) * 4 * s, hy - 26 * s - t * 34 * s, (3 + t * 8) * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // saw blade on right
  const sx = cx + 46 * s;
  const sy = cy + 6 * s;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(time * 1.4);
  ctx.fillStyle = '#8a939b';
  ctx.beginPath();
  ctx.arc(0, 0, 11 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#cbd5e1';
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i / 8) * Math.PI * 2);
    ctx.fillRect(-1.4 * s, -13 * s, 2.8 * s, 5 * s);
    ctx.restore();
  }
  ctx.fillStyle = '#4b5563';
  ctx.beginPath();
  ctx.arc(0, 0, 3 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#3b2515';
  ctx.fillRect(sx - 2 * s, sy + 10 * s, 4 * s, 14 * s);

  // banner
  const bx = cx + 74 * s;
  const by = cy - 26 * s;
  ctx.fillStyle = '#3b2515';
  ctx.fillRect(bx, by, 3 * s, 48 * s);
  ctx.fillStyle = '#8b1a1a';
  ctx.beginPath();
  ctx.moveTo(bx + 3 * s, by + 2 * s);
  ctx.lineTo(bx + 30 * s, by + 8 * s);
  ctx.lineTo(bx + 3 * s, by + 14 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(bx + 10 * s, by + 6 * s, 3 * s, 3 * s);
  ctx.fillRect(bx + 13 * s, by + 4 * s, 2 * s, 7 * s);

  // campfire
  const fx = cx - 62 * s;
  const fy = cy + 6 * s;
  ctx.fillStyle = '#2b1d10';
  ctx.beginPath();
  ctx.ellipse(fx, fy + 2 * s, 11 * s, 5 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 3; i++) {
    const flick = 0.7 + Math.sin(time * 8 + i) * 0.3;
    ctx.fillStyle = i === 0 ? '#f97316' : i === 1 ? '#fbbf24' : '#fde68a';
    ctx.beginPath();
    ctx.ellipse(fx + (i - 1) * 1.5 * s, fy - (4 + i * 2) * s * flick, (7 - i * 2) * s, (9 - i * 2.4) * s * flick, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const glow = ctx.createRadialGradient(fx, fy, 2 * s, fx, fy, 34 * s);
  glow.addColorStop(0, 'rgba(249,115,22,0.28)');
  glow.addColorStop(1, 'rgba(249,115,22,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(fx, fy, 34 * s, 0, Math.PI * 2);
  ctx.fill();

  // torches
  for (const tx of [hx - 14 * s, hx + 76 * s]) {
    const ty = hy + 16 * s;
    ctx.fillStyle = '#3b2515';
    ctx.fillRect(tx, ty, 2.4 * s, 18 * s);
    const f = 0.7 + Math.sin(time * 9 + tx) * 0.3;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.ellipse(tx + 1.2 * s, ty - 2 * s, 3 * s * f, 5 * s * f, 0, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(tx + 1.2 * s, ty - 2 * s, 1, tx + 1.2 * s, ty - 2 * s, 20 * s);
    g.addColorStop(0, 'rgba(251,191,36,0.22)');
    g.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(tx + 1.2 * s, ty - 2 * s, 20 * s, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawOutpost(ctx: AnyCtx, cx: number, cy: number, scale: number, time: number): void {
  const s = scale;
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 12 * s, 30 * s, 14 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4a3320';
  ctx.fillRect(cx - 20 * s, cy - 10 * s, 38 * s, 22 * s);
  ctx.fillStyle = '#6b4a2b';
  ctx.fillRect(cx - 17 * s, cy - 7 * s, 32 * s, 17 * s);
  ctx.fillStyle = '#2f2013';
  ctx.beginPath();
  ctx.moveTo(cx - 26 * s, cy - 8 * s);
  ctx.lineTo(cx - 1 * s, cy - 26 * s);
  ctx.lineTo(cx + 24 * s, cy - 8 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#c9a26b';
  ctx.fillRect(cx - 3 * s, cy + 2 * s, 8 * s, 4 * s);
  ctx.fillRect(cx - 1 * s, cy + 6 * s, 9 * s, 4 * s);
  // flag
  ctx.fillStyle = '#3b2515';
  ctx.fillRect(cx + 16 * s, cy - 38 * s, 2.4 * s, 34 * s);
  const wave = Math.sin(time * 3) * 2 * s;
  ctx.fillStyle = '#b91c1c';
  ctx.beginPath();
  ctx.moveTo(cx + 18 * s, cy - 37 * s);
  ctx.lineTo(cx + 38 * s + wave, cy - 31 * s);
  ctx.lineTo(cx + 18 * s, cy - 25 * s);
  ctx.closePath();
  ctx.fill();
  const g = ctx.createRadialGradient(cx, cy - 6 * s, 2, cx, cy - 6 * s, 34 * s);
  g.addColorStop(0, 'rgba(251,146,60,0.16)');
  g.addColorStop(1, 'rgba(251,146,60,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy - 6 * s, 34 * s, 0, Math.PI * 2);
  ctx.fill();
}

export function drawHeart(ctx: AnyCtx, cx: number, cy: number, scale: number, time: number): void {
  const s = scale;
  const pulse = 1 + Math.sin(time * 1.8) * 0.04;
  const glow = ctx.createRadialGradient(cx, cy - 16 * s, 6 * s, cx, cy - 16 * s, 92 * s);
  glow.addColorStop(0, 'rgba(74,222,128,0.35)');
  glow.addColorStop(0.5, 'rgba(34,197,94,0.12)');
  glow.addColorStop(1, 'rgba(34,197,94,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy - 16 * s, 92 * s, 0, Math.PI * 2);
  ctx.fill();

  // roots
  ctx.strokeStyle = '#3f2d1c';
  ctx.lineWidth = 7 * s;
  for (let i = 0; i < 5; i++) {
    const a = Math.PI * (0.15 + i * 0.17);
    ctx.beginPath();
    ctx.moveTo(cx, cy + 42 * s);
    ctx.quadraticCurveTo(cx + Math.cos(a) * 40 * s, cy + 52 * s, cx + Math.cos(a) * 62 * s, cy + 62 * s);
    ctx.stroke();
  }
  // trunk
  ctx.fillStyle = '#3f2d1c';
  ctx.beginPath();
  ctx.moveTo(cx - 20 * s, cy + 46 * s);
  ctx.lineTo(cx - 12 * s, cy - 26 * s);
  ctx.lineTo(cx + 12 * s, cy - 26 * s);
  ctx.lineTo(cx + 20 * s, cy + 46 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5a4227';
  ctx.beginPath();
  ctx.moveTo(cx - 15 * s, cy + 44 * s);
  ctx.lineTo(cx - 8 * s, cy - 22 * s);
  ctx.lineTo(cx + 4 * s, cy - 22 * s);
  ctx.lineTo(cx + 8 * s, cy + 44 * s);
  ctx.closePath();
  ctx.fill();
  // glowing runes
  for (let i = 0; i < 4; i++) {
    const ry = cy + 20 * s - i * 12 * s;
    ctx.fillStyle = `rgba(134,239,172,${0.5 + Math.sin(time * 3 + i) * 0.3})`;
    ctx.fillRect(cx - 2 * s, ry, 4 * s, 2 * s);
    ctx.fillRect(cx - 4 * s, ry + 4 * s, 8 * s, 2 * s);
  }
  // canopy
  const canopy: Array<[number, number, number]> = [
    [0, -44, 44],
    [-32, -30, 30],
    [32, -30, 30],
    [-16, -56, 30],
    [18, -54, 28],
    [0, -26, 34],
  ];
  for (const [dx, dy, rr] of canopy) {
    ellipse(ctx, cx + dx * s, cy + dy * s, rr * s * pulse, rr * 0.82 * s * pulse, '#14532d');
  }
  for (const [dx, dy, rr] of canopy) {
    ellipse(ctx, cx + dx * s - 3 * s, cy + dy * s - 4 * s, rr * 0.82 * s * pulse, rr * 0.62 * s * pulse, '#166534');
  }
  ellipse(ctx, cx - 20 * s, cy - 50 * s, 18 * s, 12 * s, '#22c55e');
  ellipse(ctx, cx + 2 * s, cy - 60 * s, 14 * s, 9 * s, '#4ade80');
  // core
  ctx.fillStyle = `rgba(190,255,190,${0.55 + Math.sin(time * 4) * 0.25})`;
  ctx.beginPath();
  ctx.arc(cx, cy + 2 * s, 8 * s * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fef9c3';
  ctx.beginPath();
  ctx.arc(cx, cy + 2 * s, 3.4 * s * pulse, 0, Math.PI * 2);
  ctx.fill();
  // falling motes
  for (let i = 0; i < 6; i++) {
    const t = (time * 0.4 + i * 0.18) % 1;
    ctx.fillStyle = `rgba(134,239,172,${0.5 * (1 - t)})`;
    ctx.beginPath();
    ctx.arc(cx + Math.sin(time + i * 2) * 34 * s, cy - 40 * s + t * 80 * s, 1.8 * s, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawMonument(
  ctx: AnyCtx,
  x: number,
  y: number,
  scale: number,
  revealed: boolean,
  seed: number,
  time: number,
  edges = 0,
): void {
  const s = scale;
  const r = rng(seed);
  if (!revealed) {
    // mossy bramble mound hiding the relief
    ctx.fillStyle = '#12211a';
    ctx.beginPath();
    ctx.ellipse(x, y - 4 * s, 15 * s, 12 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1c3327';
    ctx.beginPath();
    ctx.ellipse(x - 2 * s, y - 7 * s, 12 * s, 9 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#254b36';
    ctx.lineWidth = 1.2 * s;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(x - 10 * s + i * 8 * s, y + 4 * s);
      ctx.lineTo(x - 6 * s + i * 8 * s, y - 10 * s + r() * 4 * s);
      ctx.stroke();
    }
    return;
  }

  // Ancient stone relief: seamless mosaic with bevels, moss and sparse runes.
  const tone = seed % 3;
  const base = tone === 0 ? '#35453e' : tone === 1 ? '#31403a' : '#3a4b43';
  const hi = '#55695e';
  const lo = '#1e2a25';
  ctx.fillStyle = base;
  ctx.fillRect(x - 15 * s, y - 26 * s, 30 * s, 28 * s);
  ctx.fillStyle = hi;
  ctx.fillRect(x - 15 * s, y - 26 * s, 30 * s, 3 * s);
  ctx.fillRect(x - 15 * s, y - 26 * s, 2.4 * s, 28 * s);
  ctx.fillStyle = lo;
  ctx.fillRect(x - 15 * s, y - 3 * s, 30 * s, 5 * s);
  ctx.fillRect(x + 13 * s, y - 26 * s, 2 * s, 28 * s);
  // chiselled cracks
  ctx.fillStyle = 'rgba(14,20,17,0.5)';
  if (seed % 4 === 0) ctx.fillRect(x - 6 * s, y - 20 * s, 1.4 * s, 8 * s);
  if (seed % 5 === 0) ctx.fillRect(x + 4 * s, y - 14 * s, 5 * s, 1.4 * s);
  // moss
  if (seed % 3 === 0) {
    ctx.fillStyle = 'rgba(74,222,128,0.22)';
    ctx.fillRect(x - 12 * s, y - 23 * s, 6 * s, 3 * s);
    ctx.fillRect(x + 3 * s, y - 8 * s, 8 * s, 2 * s);
  }
  // sparse glowing runes
  if (seed % 3 === 0) {
    const glow = `rgba(251,191,36,${0.5 + Math.sin(time * 2.2 + seed) * 0.25})`;
    ctx.fillStyle = glow;
    ctx.fillRect(x - 1.6 * s, y - 21 * s, 3.2 * s, 9 * s);
    ctx.fillRect(x - 5 * s, y - 17 * s, 10 * s, 2 * s);
    if (seed % 6 === 0) {
      ctx.fillRect(x - 4 * s, y - 11 * s, 2 * s, 2 * s);
      ctx.fillRect(x + 2 * s, y - 11 * s, 2 * s, 2 * s);
    }
  } else if (seed % 4 === 1) {
    ctx.fillStyle = 'rgba(203,213,225,0.18)';
    ctx.fillRect(x - 4 * s, y - 18 * s, 2 * s, 2 * s);
    ctx.fillRect(x + 1 * s, y - 18 * s, 2 * s, 2 * s);
    ctx.fillRect(x - 2 * s, y - 15 * s, 4 * s, 1.4 * s);
  }
  // outer silhouette rim
  if (edges) {
    ctx.strokeStyle = 'rgba(251,191,36,0.34)';
    ctx.lineWidth = Math.max(1, 1.4 * s);
    ctx.beginPath();
    if (edges & 1) {
      ctx.moveTo(x - 15 * s, y - 26 * s);
      ctx.lineTo(x - 15 * s, y);
    }
    if (edges & 2) {
      ctx.moveTo(x + 15 * s, y - 26 * s);
      ctx.lineTo(x + 15 * s, y);
    }
    if (edges & 4) {
      ctx.moveTo(x - 15 * s, y - 26 * s);
      ctx.lineTo(x + 15 * s, y - 26 * s);
    }
    if (edges & 8) {
      ctx.moveTo(x - 15 * s, y);
      ctx.lineTo(x + 15 * s, y);
    }
    ctx.stroke();
  }
}

// ─────────────────────────────── spirits / banner ───────────────────────────────

export function drawSpirit(ctx: AnyCtx, x: number, y: number, scale: number, time: number, banshee: boolean): void {
  const s = scale;
  const bob = Math.sin(time * 1.7) * 3 * s;
  const glow = ctx.createRadialGradient(x, y - 12 * s + bob, 2 * s, x, y - 12 * s + bob, 30 * s);
  glow.addColorStop(0, banshee ? 'rgba(196,181,253,0.4)' : 'rgba(110,231,183,0.4)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y - 12 * s + bob, 30 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = banshee ? 'rgba(196,181,253,0.75)' : 'rgba(167,243,208,0.75)';
  ctx.beginPath();
  ctx.moveTo(x, y - 30 * s + bob);
  ctx.quadraticCurveTo(x + 13 * s, y - 14 * s + bob, x + 7 * s, y + 2 * s);
  ctx.quadraticCurveTo(x, y - 5 * s + bob, x - 7 * s, y + 2 * s);
  ctx.quadraticCurveTo(x - 13 * s, y - 14 * s + bob, x, y - 30 * s + bob);
  ctx.fill();
  ctx.fillStyle = 'rgba(15,23,42,0.8)';
  ctx.fillRect(x - 5 * s, y - 22 * s + bob, 3 * s, 3 * s);
  ctx.fillRect(x + 2 * s, y - 22 * s + bob, 3 * s, 3 * s);
  ctx.fillStyle = banshee ? 'rgba(233,213,255,0.9)' : 'rgba(209,250,229,0.9)';
  ctx.fillRect(x - 4 * s, y - 16 * s + bob, 8 * s, 1.4 * s);
}

export function drawBeacon(ctx: AnyCtx, x: number, y: number, scale: number, time: number, ttl: number): void {
  const s = scale;
  const pulse = 0.6 + Math.sin(time * 4) * 0.25;
  ctx.strokeStyle = `rgba(250,204,21,${0.28 * pulse})`;
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.arc(x, y, 26 * s, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#3b2515';
  ctx.fillRect(x - 1.6 * s, y - 34 * s, 3.2 * s, 34 * s);
  const wave = Math.sin(time * 4) * 3 * s;
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(x + 1.6 * s, y - 34 * s);
  ctx.lineTo(x + 24 * s + wave, y - 27 * s);
  ctx.lineTo(x + 1.6 * s, y - 20 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#7f1d1d';
  ctx.beginPath();
  ctx.moveTo(x + 1.6 * s, y - 28 * s);
  ctx.lineTo(x + 12 * s + wave * 0.5, y - 24 * s);
  ctx.lineTo(x + 1.6 * s, y - 20 * s);
  ctx.closePath();
  ctx.fill();
  if (ttl < 8) {
    ctx.fillStyle = `rgba(250,204,21,${(1 - ttl / 8) * 0.25})`;
    ctx.beginPath();
    ctx.arc(x, y, 40 * s, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ─────────────────────────────── units ───────────────────────────────

export interface UnitDrawOpts {
  type: UnitType;
  x: number;
  y: number;
  scale: number;
  time: number;
  angle: number;
  state: UnitState;
  carry: number;
  carryMax: number;
  step: number;
  swing: number;
  axe: AxeColors;
  evo?: 'a' | 'b';
}

function unitShadow(ctx: AnyCtx, x: number, y: number, s: number, w = 8): void {
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(x, y, w * s, w * 0.4 * s, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawAxe(ctx: AnyCtx, x: number, y: number, s: number, angle: number, axe: AxeColors): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = axe.handle;
  ctx.fillRect(-1 * s, -1 * s, 10 * s, 2.4 * s);
  ctx.fillStyle = axe.blade;
  ctx.beginPath();
  ctx.moveTo(8 * s, -5 * s);
  ctx.lineTo(13 * s, 0);
  ctx.lineTo(8 * s, 5 * s);
  ctx.lineTo(7 * s, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = axe.glow;
  ctx.fillRect(8 * s, -4 * s, 1.4 * s, 8 * s);
  ctx.restore();
}

function drawOrcHead(ctx: AnyCtx, s: number, skin: string, dark: string): void {
  box(ctx, -5 * s, -27 * s, 10 * s, 9 * s, skin);
  box(ctx, -5 * s, -27 * s, 3 * s, 9 * s, dark);
  box(ctx, -8 * s, -25 * s, 3 * s, 2.6 * s, skin);
  box(ctx, 5 * s, -25 * s, 3 * s, 2.6 * s, skin);
  box(ctx, -3 * s, -24 * s, 2 * s, 2 * s, '#111827');
  box(ctx, 1 * s, -24 * s, 2 * s, 2 * s, '#111827');
  box(ctx, -4 * s, -21 * s, 1.6 * s, 2 * s, '#fef9c3');
  box(ctx, 2 * s, -21 * s, 1.6 * s, 2 * s, '#fef9c3');
  box(ctx, -2 * s, -19 * s, 4 * s, 1.2 * s, '#3f2a17');
}

function drawLogs(ctx: AnyCtx, s: number, count: number, vertical = false): void {
  const n = Math.min(3, Math.max(1, count));
  for (let i = 0; i < n; i++) {
    const yy = -20 * s - i * 3.4 * s;
    ctx.fillStyle = '#6b4423';
    ctx.fillRect(-9 * s, yy, 16 * s, 3 * s);
    ctx.fillStyle = '#c9a26b';
    ctx.fillRect(6 * s, yy, 2 * s, 3 * s);
    ctx.fillStyle = '#8a5a30';
    ctx.fillRect(-8 * s, yy, 14 * s, 0.8 * s);
  }
  if (vertical) {
    ctx.fillStyle = '#6b4423';
    ctx.fillRect(-1.5 * s, -32 * s, 3 * s, 14 * s);
  }
}

function drawPeon(ctx: AnyCtx, o: UnitDrawOpts): void {
  const s = o.scale;
  const walking = o.state === 'to_work' || o.state === 'returning' || o.state === 'fleeing';
  const walk = walking ? Math.sin(o.step * 5) * 2.2 : 0;
  const chop = o.state === 'chopping' ? Math.sin(o.swing * 2.4) : 0;
  box(ctx, -4 * s, -9 * s + walk * s, 3 * s, 9 * s, '#3f2a17');
  box(ctx, 1 * s, -9 * s - walk * s, 3 * s, 9 * s, '#4a3320');
  box(ctx, -6 * s, -20 * s, 12 * s, 12 * s, '#6b4a2b');
  box(ctx, -6 * s, -12 * s, 12 * s, 2 * s, '#2b1d10');
  box(ctx, -5 * s, -21 * s, 10 * s, 2 * s, '#8a5a30');
  drawOrcHead(ctx, s, '#7fb069', '#5c8a4b');
  if (o.evo === 'b') {
    // foreman banner on back
    box(ctx, 5 * s, -26 * s, 1.4 * s, 16 * s, '#3b2515');
    box(ctx, 6.4 * s, -26 * s, 6 * s, 4 * s, '#dc2626');
  }
  if (o.evo === 'a') {
    box(ctx, -7 * s, -22 * s, 3 * s, 3 * s, '#a16207');
    box(ctx, 4 * s, -22 * s, 3 * s, 3 * s, '#a16207');
  }
  drawAxe(ctx, 6 * s, -16 * s + Math.sin(chop * 3) * 2 * s, s, -0.7 + chop * 1.1, o.axe);
  if (o.carry > 0) drawLogs(ctx, s, Math.ceil((o.carry / Math.max(1, o.carryMax)) * 3));
}

function drawGrunt(ctx: AnyCtx, o: UnitDrawOpts): void {
  const s = o.scale;
  const walking = o.state === 'to_work' || o.state === 'returning' || o.state === 'chasing_spirit' || o.state === 'fleeing';
  const walk = walking ? Math.sin(o.step * 4.5) * 2.4 : 0;
  const chop = o.state === 'chopping' ? Math.sin(o.swing * 2.2) : 0;
  box(ctx, -5 * s, -10 * s + walk * s, 4 * s, 10 * s, '#3f2a17');
  box(ctx, 1 * s, -10 * s - walk * s, 4 * s, 10 * s, '#4a3320');
  box(ctx, -8 * s, -23 * s, 16 * s, 14 * s, '#4b5563');
  box(ctx, -8 * s, -23 * s, 5 * s, 14 * s, '#374151');
  box(ctx, -8 * s, -14 * s, 16 * s, 3 * s, '#1f2937');
  box(ctx, -10 * s, -24 * s, 6 * s, 4 * s, '#7f1d1d');
  box(ctx, 4 * s, -24 * s, 6 * s, 4 * s, '#7f1d1d');
  box(ctx, -7 * s, -24 * s, 14 * s, 2 * s, '#b91c1c');
  drawOrcHead(ctx, s, '#6b8f3f', '#4c6b2c');
  if (o.evo === 'a') {
    box(ctx, -11 * s, -18 * s, 3 * s, 3 * s, '#f87171');
    box(ctx, 8 * s, -18 * s, 3 * s, 3 * s, '#f87171');
  }
  drawAxe(ctx, 8 * s, -18 * s + Math.sin(chop * 3.2) * 2.4 * s, s, -0.8 + chop * 1.25, o.axe);
  if (o.carry > 0) drawLogs(ctx, s, Math.ceil((o.carry / Math.max(1, o.carryMax)) * 3), true);
}

function drawShaman(ctx: AnyCtx, o: UnitDrawOpts): void {
  const s = o.scale;
  const bob = Math.sin(o.time * 2.2) * 1.4 * s;
  ctx.fillStyle = '#3b2b5a';
  ctx.beginPath();
  ctx.moveTo(-7 * s, 0);
  ctx.lineTo(-4 * s, -22 * s + bob);
  ctx.lineTo(5 * s, -22 * s + bob);
  ctx.lineTo(8 * s, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5b3f86';
  ctx.beginPath();
  ctx.moveTo(-4 * s, -2 * s);
  ctx.lineTo(-2 * s, -20 * s + bob);
  ctx.lineTo(3 * s, -20 * s + bob);
  ctx.lineTo(5 * s, -2 * s);
  ctx.closePath();
  ctx.fill();
  box(ctx, -5 * s, -24 * s, 10 * s, 5 * s, '#7c3aed');
  drawOrcHead(ctx, s, '#6b8f3f', '#4c6b2c');
  // staff
  box(ctx, 8 * s, -30 * s + bob, 2 * s, 30 * s, '#4a3320');
  const orbGlow = 0.5 + Math.sin(o.time * 4) * 0.3;
  ctx.fillStyle = `rgba(147,197,253,${0.5 + orbGlow * 0.4})`;
  ctx.beginPath();
  ctx.arc(9 * s, -33 * s + bob, 4.6 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e0f2fe';
  ctx.beginPath();
  ctx.arc(9 * s, -33 * s + bob, 1.8 * s, 0, Math.PI * 2);
  ctx.fill();
}

function drawWagon(ctx: AnyCtx, o: UnitDrawOpts): void {
  const s = o.scale;
  const dir = Math.cos(o.angle) < 0 ? -1 : 1;
  const walk = Math.sin(o.step * 4) * 1.6;
  const loadRatio = o.carryMax > 0 ? o.carry / o.carryMax : 0;
  // kodo
  box(ctx, -16 * s, -16 * s + walk * s, 8 * s, 12 * s, '#5b3a20');
  box(ctx, -18 * s, -18 * s, 7 * s, 7 * s, '#6b4423');
  box(ctx, -21 * s, -16 * s, 4 * s, 3 * s, '#8a5a30');
  box(ctx, -16 * s, -20 * s, 8 * s, 4 * s, '#4a2e18');
  // cart
  box(ctx, -4 * s, -18 * s, 22 * s, 13 * s, '#6b4a2b');
  box(ctx, -4 * s, -18 * s, 22 * s, 2.5 * s, '#8a5a30');
  box(ctx, -4 * s, -7 * s, 22 * s, 2 * s, '#3b2515');
  ctx.fillStyle = '#2b1d10';
  ctx.beginPath();
  ctx.arc(-1 * s, -3 * s, 4 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(14 * s, -3 * s, 4 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8a939b';
  ctx.beginPath();
  ctx.arc(-1 * s, -3 * s, 1.6 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(14 * s, -3 * s, 1.6 * s, 0, Math.PI * 2);
  ctx.fill();
  // logs in cart
  const logs = Math.ceil(loadRatio * 4);
  for (let i = 0; i < logs; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#6b4423' : '#7c5228';
    ctx.fillRect(-3 * s + i * 2 * s, -22 * s - (i % 2) * 3 * s, 18 * s, 3 * s);
    ctx.fillStyle = '#c9a26b';
    ctx.fillRect(-3 * s + i * 2 * s + 16 * s, -22 * s - (i % 2) * 3 * s, 2 * s, 3 * s);
  }
  if (o.evo === 'b') {
    box(ctx, 10 * s, -26 * s, 5 * s, 5 * s, '#4b5563');
    box(ctx, 12 * s, -30 * s, 2 * s, 4 * s, '#9ca3af');
  }
  void dir;
}

function drawShredder(ctx: AnyCtx, o: UnitDrawOpts): void {
  const s = o.scale;
  const walk = o.state === 'to_work' || o.state === 'returning' ? Math.sin(o.step * 5) * 1.8 : 0;
  // legs
  box(ctx, -7 * s, -8 * s + walk * s, 4 * s, 8 * s, '#4b5563');
  box(ctx, 3 * s, -8 * s - walk * s, 4 * s, 8 * s, '#4b5563');
  // chassis
  box(ctx, -10 * s, -26 * s, 20 * s, 19 * s, '#4b5563');
  box(ctx, -10 * s, -26 * s, 20 * s, 4 * s, '#6b7280');
  box(ctx, -8 * s, -22 * s, 16 * s, 9 * s, '#1f2937');
  // goblin pilot
  box(ctx, -3 * s, -31 * s, 7 * s, 6 * s, '#65a30d');
  box(ctx, -4 * s, -33 * s, 9 * s, 3 * s, '#166534');
  box(ctx, -2 * s, -29 * s, 1.6 * s, 1.6 * s, '#fef08a');
  box(ctx, 1 * s, -29 * s, 1.6 * s, 1.6 * s, '#fef08a');
  // saw arm
  const sx = 14 * s;
  const sy = -16 * s;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(o.time * 12);
  ctx.fillStyle = '#9ca3af';
  ctx.beginPath();
  ctx.arc(0, 0, 8 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e5e7eb';
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i / 6) * Math.PI * 2);
    ctx.fillRect(-1 * s, -10 * s, 2 * s, 4 * s);
    ctx.restore();
  }
  ctx.fillStyle = '#374151';
  ctx.beginPath();
  ctx.arc(0, 0, 2.4 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  box(ctx, 8 * s, -22 * s, 8 * s, 3 * s, '#f59e0b');
  // exhaust
  for (let i = 0; i < 2; i++) {
    const t = (o.time * 0.7 + i * 0.5) % 1;
    ctx.fillStyle = `rgba(148,163,184,${0.3 * (1 - t)})`;
    ctx.beginPath();
    ctx.arc(-4 * s, -30 * s - t * 12 * s, (2 + t * 5) * s, 0, Math.PI * 2);
    ctx.fill();
  }
  if (o.evo === 'b') box(ctx, -12 * s, -20 * s, 3 * s, 8 * s, '#ef4444');
  if (o.carry > 0) {
    ctx.fillStyle = '#6b4423';
    ctx.fillRect(-12 * s, -34 * s, 18 * s, 4 * s);
    ctx.fillStyle = '#c9a26b';
    ctx.fillRect(5 * s, -34 * s, 2 * s, 4 * s);
  }
}

function drawRaider(ctx: AnyCtx, o: UnitDrawOpts): void {
  const s = o.scale;
  const dir = Math.cos(o.angle) < 0 ? -1 : 1;
  // wolf
  box(ctx, -16 * s, -12 * s, 26 * s, 8 * s, '#4b5563');
  box(ctx, -18 * s, -16 * s, 8 * s, 7 * s, '#6b7280');
  box(ctx, -21 * s, -14 * s, 5 * s, 3 * s, '#9ca3af');
  box(ctx, -16 * s, -19 * s, 4 * s, 4 * s, '#4b5563');
  box(ctx, -18 * s, -16 * s, 1.6 * s, 1.6 * s, '#fbbf24');
  const run = Math.sin(o.step * 8) * 3;
  box(ctx, -14 * s, -4 * s + run * s, 3 * s, 5 * s, '#374151');
  box(ctx, -6 * s, -4 * s - run * s, 3 * s, 5 * s, '#374151');
  box(ctx, 6 * s, -4 * s + run * s, 3 * s, 5 * s, '#374151');
  // rider
  box(ctx, -6 * s, -27 * s, 10 * s, 12 * s, '#7f1d1d');
  drawOrcHead(ctx, s, '#6b8f3f', '#4c6b2c');
  // banner
  box(ctx, 6 * s, -34 * s, 2 * s, 22 * s, '#3b2515');
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(8 * s, -34 * s);
  ctx.lineTo(20 * s, -29 * s);
  ctx.lineTo(8 * s, -24 * s);
  ctx.closePath();
  ctx.fill();
  void dir;
}

function drawSapper(ctx: AnyCtx, o: UnitDrawOpts): void {
  const s = o.scale;
  const run = Math.sin(o.step * 7) * 2;
  box(ctx, -4 * s, -8 * s + run * s, 3 * s, 8 * s, '#422006');
  box(ctx, 1 * s, -8 * s - run * s, 3 * s, 8 * s, '#422006');
  box(ctx, -5 * s, -18 * s, 10 * s, 11 * s, '#166534');
  box(ctx, -4 * s, -24 * s, 9 * s, 7 * s, '#65a30d');
  box(ctx, -6 * s, -26 * s, 5 * s, 3 * s, '#84cc16');
  box(ctx, -4 * s, -22 * s, 1.6 * s, 1.6 * s, '#111827');
  box(ctx, 1 * s, -22 * s, 1.6 * s, 1.6 * s, '#111827');
  // bomb
  const bx = 7 * s;
  const by = -14 * s + run * s;
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.arc(bx + 4 * s, by, 7 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4b5563';
  ctx.beginPath();
  ctx.arc(bx + 2 * s, by - 2 * s, 2.4 * s, 0, Math.PI * 2);
  ctx.fill();
  box(ctx, bx + 3 * s, by - 9 * s, 2 * s, 3 * s, '#a16207');
  const spark = Math.sin(o.time * 20) * 0.5 + 0.5;
  ctx.fillStyle = `rgba(251,191,36,${0.5 + spark * 0.5})`;
  ctx.beginPath();
  ctx.arc(bx + 4 * s, by - 10 * s, 2 * s * (0.7 + spark * 0.5), 0, Math.PI * 2);
  ctx.fill();
}

export function drawUnit(ctx: AnyCtx, o: UnitDrawOpts): void {
  const s = o.scale;
  ctx.save();
  ctx.translate(o.x, o.y);
  unitShadow(ctx, 0, 0, s, o.type === 'wagon' ? 16 : o.type === 'shredder' ? 12 : 8);
  const dir = o.type === 'wagon' || o.type === 'raider' ? (Math.cos(o.angle) < 0 ? -1 : 1) : o.type === 'shredder' ? (Math.cos(o.angle) < 0.2 ? 1 : -1) : Math.cos(o.angle) < 0 ? -1 : 1;
  ctx.save();
  ctx.scale(dir, 1);
  if (o.type === 'peon') drawPeon(ctx, o);
  else if (o.type === 'grunt') drawGrunt(ctx, o);
  else if (o.type === 'shaman') drawShaman(ctx, o);
  else if (o.type === 'wagon') drawWagon(ctx, o);
  else if (o.type === 'shredder') drawShredder(ctx, o);
  else if (o.type === 'raider') drawRaider(ctx, o);
  else drawSapper(ctx, o);
  ctx.restore();
  ctx.restore();
}

export function unitBodyHeight(type: UnitType): number {
  if (type === 'wagon') return 24;
  if (type === 'shredder') return 34;
  if (type === 'raider') return 36;
  return 28;
}
