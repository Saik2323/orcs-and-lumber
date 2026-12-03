import { AXE_TIERS } from '../data.js';
import type { World } from '../sim/world.js';
import type { Unit } from '../types.js';
import {
  drawBeacon,
  drawCamp,
  drawHeart,
  drawMonument,
  drawOutpost,
  drawSawdust,
  drawSpirit,
  drawStump,
  drawTree,
  drawUnit,
  treeSprite,
} from './sprites.js';

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

const MIN_ZOOM = 18;
const MAX_ZOOM = 76;

function hash(x: number, y: number, seed = 1): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

export class Renderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  world: World;
  cam: Camera;
  hover: { x: number; y: number } | null = null;
  width = 0;
  height = 0;
  dpr = 1;
  private shakeX = 0;
  private shakeY = 0;

  constructor(canvas: HTMLCanvasElement, world: World) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is unavailable');
    this.ctx = ctx;
    this.world = world;
    this.cam = { x: world.map.campX + 0.5, y: world.map.campY + 1, zoom: 38 };
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = Math.max(320, rect.width || window.innerWidth);
    this.height = Math.max(240, rect.height || window.innerHeight);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.imageSmoothingEnabled = false;
    this.clampCamera();
  }

  centerOnCamp(): void {
    this.cam.x = this.world.map.campX + 0.5;
    this.cam.y = this.world.map.campY + 1;
    this.cam.zoom = 38;
    this.clampCamera();
  }

  focusOn(tx: number, ty: number): void {
    this.cam.x = tx;
    this.cam.y = ty;
    this.clampCamera();
  }

  zoomAt(delta: number, px: number, py: number): void {
    const before = this.screenToWorld(px, py);
    this.cam.zoom = clamp(this.cam.zoom * (delta > 0 ? 0.88 : 1.12), MIN_ZOOM, MAX_ZOOM);
    const after = this.screenToWorld(px, py);
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
    this.clampCamera();
  }

  panBy(dxTiles: number, dyTiles: number): void {
    this.cam.x += dxTiles;
    this.cam.y += dyTiles;
    this.clampCamera();
  }

  clampCamera(): void {
    if (!this.world.map) return;
    const halfW = this.width / (2 * this.cam.zoom);
    const halfH = this.height / (2 * this.cam.zoom);
    const m = this.world.map;
    if (m.width > halfW * 2) this.cam.x = clamp(this.cam.x, halfW, m.width - halfW);
    else this.cam.x = m.width / 2;
    if (m.height > halfH * 2) this.cam.y = clamp(this.cam.y, halfH, m.height - halfH);
    else this.cam.y = m.height / 2;
  }

  screenToWorld(px: number, py: number): { x: number; y: number } {
    return {
      x: this.cam.x + (px - this.width / 2) / this.cam.zoom,
      y: this.cam.y + (py - this.height / 2) / this.cam.zoom,
    };
  }

  tileAt(px: number, py: number): { x: number; y: number } {
    const w = this.screenToWorld(px, py);
    return { x: Math.floor(w.x), y: Math.floor(w.y) };
  }

  worldToScreen(tx: number, ty: number): { x: number; y: number } {
    return {
      x: (tx - this.cam.x) * this.cam.zoom + this.width / 2,
      y: (ty - this.cam.y) * this.cam.zoom + this.height / 2,
    };
  }

  private sx(tx: number): number {
    return (tx - this.cam.x) * this.cam.zoom + this.width / 2;
  }

  private sy(ty: number): number {
    return (ty - this.cam.y) * this.cam.zoom + this.height / 2;
  }

  update(dt: number, keys: Set<string>): void {
    const speed = (keys.has('shift') ? 2.4 : 1) * 9 / this.cam.zoom;
    if (keys.has('a') || keys.has('arrowleft')) this.panBy(-speed * dt * 22, 0);
    if (keys.has('d') || keys.has('arrowright')) this.panBy(speed * dt * 22, 0);
    if (keys.has('w') || keys.has('arrowup')) this.panBy(0, -speed * dt * 22);
    if (keys.has('s') || keys.has('arrowdown')) this.panBy(0, speed * dt * 22);
    if (this.world.shake > 0) {
      const amp = this.world.shake * 12;
      this.shakeX = (Math.random() - 0.5) * amp;
      this.shakeY = (Math.random() - 0.5) * amp;
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }
  }

  draw(): void {
    const ctx = this.ctx;
    const { map, def } = this.world;
    const z = this.cam.zoom;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = def.fogColor;
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.save();
    ctx.translate(this.shakeX, this.shakeY);

    const x0 = Math.max(0, Math.floor(this.cam.x - this.width / (2 * z)) - 1);
    const x1 = Math.min(map.width - 1, Math.ceil(this.cam.x + this.width / (2 * z)) + 1);
    const y0 = Math.max(0, Math.floor(this.cam.y - this.height / (2 * z)) - 1);
    const y1 = Math.min(map.height - 1, Math.ceil(this.cam.y + this.height / (2 * z)) + 1);

    this.drawGround(x0, y0, x1, y1);
    this.drawTrails(x0, y0, x1, y1);

    const drawables: Array<{ y: number; draw: () => void }> = [];

    // Forest trees
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const idx = ty * map.width + tx;
        if (!map.explored[idx]) continue;
        const kind = map.tiles[idx];
        if (kind >= 1 && kind <= 5) {
          const palette = def.treePalette[kind];
          if (!palette) continue;
          const variant = Math.floor(hash(tx, ty, 13) * 4);
          const sprite = treeSprite(kind, palette, def.id, variant);
          const sway = Math.sin(this.world.time * 1.1 + hash(tx, ty, 5) * 6.28) * 0.06;
          const px = this.sx(tx + 0.5);
          const py = this.sy(ty + 1.05);
          drawables.push({
            y: ty + 1.05,
            draw: () => drawTree(ctx, px, py, z / 32, sprite, sway),
          });
        } else if (kind === 11) {
          const palette = def.treePalette[1];
          const sprite = treeSprite(1, palette, def.id, 0);
          const px = this.sx(tx + 0.5);
          const py = this.sy(ty + 1);
          drawables.push({ y: ty + 1, draw: () => drawTree(ctx, px, py, (z / 32) * 0.55, sprite, 0.1) });
        } else if (kind === 6) {
          const px = this.sx(tx + 0.5);
          const py = this.sy(ty + 1);
          drawables.push({ y: ty + 0.9, draw: () => this.drawOre(px, py, z / 32) });
        } else if (kind === 7) {
          const px = this.sx(tx + 0.5);
          const py = this.sy(ty + 1);
          drawables.push({ y: ty + 0.9, draw: () => this.drawRune(px, py, z / 32, tx + ty) });
        } else if (kind === 8) {
          const px = this.sx(tx + 0.5);
          const py = this.sy(ty + 0.95);
          drawables.push({ y: ty + 0.95, draw: () => this.drawCrate(px, py, z / 32) });
        } else if (kind === 12) {
          const px = this.sx(tx + 0.5);
          const py = this.sy(ty + 1);
          drawables.push({ y: ty + 0.95, draw: () => this.drawKeg(px, py, z / 32) });
        } else if (kind === 9) {
          const px = this.sx(tx + 0.5);
          const py = this.sy(ty + 0.9);
          let edges = 0;
          if (this.world.tileKind(tx - 1, ty) !== 9) edges |= 1;
          if (this.world.tileKind(tx + 1, ty) !== 9) edges |= 2;
          if (this.world.tileKind(tx, ty - 1) !== 9) edges |= 4;
          if (this.world.tileKind(tx, ty + 1) !== 9) edges |= 8;
          drawables.push({
            y: ty + 0.9,
            draw: () =>
              drawMonument(ctx, px, py, z / 32, map.monumentRevealed, Math.floor(hash(tx, ty, 31) * 100), this.world.time, edges),
          });
        }
      }
    }

    // Camp
    const campPx = this.sx(map.campX + 0.5);
    const campPy = this.sy(map.campY + 3.2);
    drawables.push({ y: map.campY + 3.2, draw: () => drawCamp(ctx, campPx, campPy, z / 32, this.world.time) });

    // Heart
    const heartVisible = this.world.heartDiscovered || this.heartExplored();
    if (heartVisible && !map.heartBroken) {
      const hx = this.sx(map.heartX + 0.5);
      const hy = this.sy(map.heartY + 2.1);
      drawables.push({ y: map.heartY + 2.1, draw: () => drawHeart(ctx, hx, hy, z / 32, this.world.time) });
    }

    // Outposts & beacon
    for (const o of map.outposts) {
      const px = this.sx(o.x + 0.5);
      const py = this.sy(o.y + 1.1);
      drawables.push({ y: o.y + 1.1, draw: () => drawOutpost(ctx, px, py, z / 32, this.world.time) });
    }
    if (map.beacon.active) {
      const px = this.sx(map.beacon.x);
      const py = this.sy(map.beacon.y + 0.6);
      drawables.push({
        y: map.beacon.y + 0.6,
        draw: () => drawBeacon(ctx, px, py, z / 32, this.world.time, map.beacon.timer),
      });
    }

    // Spirits
    for (const sp of map.spirits) {
      const px = this.sx(sp.x);
      const py = this.sy(sp.y);
      drawables.push({
        y: sp.y,
        draw: () => {
          drawSpirit(ctx, px, py, z / 32, this.world.time, sp.banshee);
          if (sp.hp < sp.maxHp) {
            const w = z * 0.9;
            ctx.fillStyle = 'rgba(0,0,0,0.6)';
            ctx.fillRect(px - w / 2, py - z * 1.35, w, 3);
            ctx.fillStyle = '#6ee7b7';
            ctx.fillRect(px - w / 2, py - z * 1.35, (w * sp.hp) / sp.maxHp, 3);
          }
        },
      });
    }

    // Units
    for (const u of this.world.units) {
      const px = this.sx(u.x);
      const py = this.sy(u.y);
      if (px < -80 || py < -80 || px > this.width + 80 || py > this.height + 80) continue;
      drawables.push({ y: u.y, draw: () => this.drawUnit(u, px, py) });
    }

    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.draw();

    // Fog of war
    this.drawFog(x0, y0, x1, y1);

    // Effects on top
    this.drawParticles();
    this.drawFloaters();
    this.drawOverlays();

    ctx.restore();
  }

  private heartExplored(): boolean {
    const m = this.world.map;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = m.heartX + dx;
        const y = m.heartY + dy;
        if (x >= 0 && y >= 0 && x < m.width && y < m.height && m.explored[y * m.width + x]) return true;
      }
    }
    return false;
  }

  private drawGround(x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.ctx;
    const { map, def } = this.world;
    const z = this.cam.zoom;
    const campR = 6.5;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const idx = ty * map.width + tx;
        const px = this.sx(tx);
        const py = this.sy(ty);
        if (!map.explored[idx]) continue;
        const kind = map.tiles[idx];
        const h = hash(tx, ty, 3);
        const isCamp = Math.hypot(tx - map.campX, ty - map.campY) < campR;
        const tr = map.trail[idx];
        if (kind === 0) {
          if (tr > 0.15) ctx.fillStyle = h > 0.5 ? '#4a3a26' : '#43331f';
          else ctx.fillStyle = isCamp ? '#3d3021' : h > 0.5 ? '#3a2f1f' : '#33291b';
        } else if (kind === 9) {
          ctx.fillStyle = '#2b3833';
        } else if (kind === 10) {
          ctx.fillStyle = '#1b3324';
        } else {
          ctx.fillStyle = h > 0.5 ? def.groundColor : def.groundAltColor;
        }
        ctx.fillRect(Math.floor(px), Math.floor(py), Math.ceil(z) + 1, Math.ceil(z) + 1);

        if (kind === 0 && !isCamp) {
          if (hash(tx, ty, 11) > 0.78) drawStump(ctx, px + z * 0.5, py + z * 0.85, z / 32, tx + ty * 97);
          if (hash(tx, ty, 17) > 0.5) drawSawdust(ctx, px + z * 0.5, py + z * 0.5, z / 32, tx * 3 + ty);
          const pile = map.pileWood[idx];
          if (pile > 0.4) this.drawLogPile(px + z * 0.5, py + z * 0.7, z / 32, pile);
          const g = hash(tx, ty, 29);
          if (g > 0.62) {
            ctx.fillStyle = g > 0.9 ? 'rgba(110,143,82,0.55)' : 'rgba(78,104,58,0.45)';
            const gx = px + z * (0.15 + hash(tx, ty, 31) * 0.62);
            const gy = py + z * (0.35 + hash(tx, ty, 33) * 0.45);
            ctx.fillRect(gx, gy, Math.max(1, z * 0.05), Math.max(2, z * 0.14));
            ctx.fillRect(gx + z * 0.09, gy + z * 0.04, Math.max(1, z * 0.05), Math.max(1.5, z * 0.11));
            ctx.fillRect(gx - z * 0.07, gy + z * 0.05, Math.max(1, z * 0.04), Math.max(1.5, z * 0.09));
          }
          if (g < 0.055) {
            ctx.fillStyle = g < 0.02 ? '#e9c46a' : '#c084fc';
            ctx.fillRect(px + z * 0.5, py + z * 0.4, Math.max(1.5, z * 0.07), Math.max(1.5, z * 0.07));
          }
          const bh = hash(tx, ty, 41);
          if (bh > 0.93) {
            const bx = px + z * 0.5;
            const by = py + z * 0.55;
            ctx.fillStyle = 'rgba(0,0,0,0.22)';
            ctx.beginPath();
            ctx.ellipse(bx, by + z * 0.16, z * 0.26, z * 0.1, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#2f4a26';
            ctx.beginPath();
            ctx.ellipse(bx - z * 0.08, by, z * 0.17, z * 0.15, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(bx + z * 0.1, by - z * 0.02, z * 0.14, z * 0.12, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#476b34';
            ctx.beginPath();
            ctx.ellipse(bx - z * 0.04, by - z * 0.07, z * 0.09, z * 0.07, 0, 0, Math.PI * 2);
            ctx.fill();
          } else if (bh > 0.885) {
            const rx = px + z * (0.3 + hash(tx, ty, 43) * 0.4);
            const ry = py + z * (0.4 + hash(tx, ty, 45) * 0.35);
            ctx.fillStyle = 'rgba(0,0,0,0.22)';
            ctx.beginPath();
            ctx.ellipse(rx, ry + z * 0.05, z * 0.11, z * 0.05, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#6b7280';
            ctx.beginPath();
            ctx.ellipse(rx, ry, z * 0.1, z * 0.08, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#9ca3af';
            ctx.beginPath();
            ctx.ellipse(rx - z * 0.02, ry - z * 0.02, z * 0.05, z * 0.04, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (kind !== 0 && kind !== 9 && kind !== 10) {
          // small ground flecks under trees
          ctx.fillStyle = 'rgba(20,20,16,0.25)';
          ctx.fillRect(px + z * 0.5, py + z * 0.7, 2, 2);
        }
      }
    }
    this.drawClearingEdges(x0, y0, x1, y1);
  }

  private drawClearingEdges(x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.ctx;
    const { map, def } = this.world;
    const z = this.cam.zoom;
    const lw = Math.max(1.2, z * 0.055);
    ctx.lineWidth = lw;
    ctx.strokeStyle = def.edgeGlowColor;
    ctx.globalAlpha = 0.16;
    ctx.beginPath();
    let any = false;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const idx = ty * map.width + tx;
        if (!map.explored[idx] || map.tiles[idx] !== 0) continue;
        const px = this.sx(tx);
        const py = this.sy(ty);
        const left = tx > 0 ? map.tiles[idx - 1] : 0;
        const right = tx < map.width - 1 ? map.tiles[idx + 1] : 0;
        const up = ty > 0 ? map.tiles[idx - map.width] : 0;
        const down = ty < map.height - 1 ? map.tiles[idx + map.width] : 0;
        const isTree = (k: number) => (k >= 1 && k <= 5) || k === 11;
        if (isTree(up)) {
          ctx.moveTo(px, py + lw / 2);
          ctx.lineTo(px + z, py + lw / 2);
          any = true;
        }
        if (isTree(left)) {
          ctx.moveTo(px + lw / 2, py);
          ctx.lineTo(px + lw / 2, py + z);
          any = true;
        }
        if (isTree(right)) {
          ctx.moveTo(px + z - lw / 2, py);
          ctx.lineTo(px + z - lw / 2, py + z);
          any = true;
        }
        if (isTree(down)) {
          ctx.moveTo(px, py + z - lw / 2);
          ctx.lineTo(px + z, py + z - lw / 2);
          any = true;
        }
      }
    }
    if (any) ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawTrails(x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.ctx;
    const { map } = this.world;
    const z = this.cam.zoom;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const idx = ty * map.width + tx;
        if (!map.explored[idx]) continue;
        const t = map.trail[idx];
        if (t < 0.55) continue;
        const px = this.sx(tx + 0.5);
        const py = this.sy(ty + 0.5);
        const g = ctx.createRadialGradient(px, py, 1, px, py, z * 0.8);
        g.addColorStop(0, `rgba(250,204,21,${0.22 * t})`);
        g.addColorStop(1, 'rgba(250,204,21,0)');
        ctx.fillStyle = g;
        ctx.fillRect(px - z, py - z, z * 2, z * 2);
      }
    }
  }

  private drawLogPile(px: number, py: number, s: number, amount: number): void {
    const ctx = this.ctx;
    const n = Math.min(4, 1 + Math.floor(amount / 6));
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#6b4423' : '#7c5228';
      ctx.beginPath();
      ctx.roundRect(px - 9 * s + (i % 2) * 2 * s, py - i * 3.4 * s, 16 * s, 3 * s, 1.4 * s);
      ctx.fill();
      ctx.fillStyle = '#c9a26b';
      ctx.beginPath();
      ctx.arc(px + 6.4 * s + (i % 2) * 2 * s, py - i * 3.4 * s + 1.5 * s, 1.5 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawOre(px: number, py: number, s: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(px, py, 12 * s, 5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6b7280';
    ctx.beginPath();
    ctx.moveTo(px - 11 * s, py);
    ctx.lineTo(px - 6 * s, py - 14 * s);
    ctx.lineTo(px + 2 * s, py - 18 * s);
    ctx.lineTo(px + 10 * s, py - 9 * s);
    ctx.lineTo(px + 9 * s, py);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#9ca3af';
    ctx.beginPath();
    ctx.moveTo(px - 6 * s, py - 1 * s);
    ctx.lineTo(px - 5 * s, py - 12 * s);
    ctx.lineTo(px + 1 * s, py - 15 * s);
    ctx.lineTo(px + 2 * s, py - 4 * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(px - 6 * s, py - 9 * s, 3 * s, 3 * s);
    ctx.fillRect(px + 2 * s, py - 12 * s, 2.4 * s, 2.4 * s);
    ctx.fillRect(px + 5 * s, py - 5 * s, 2 * s, 2 * s);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(px - 5 * s, py - 8 * s, 1.2 * s, 1.2 * s);
  }

  private drawRune(px: number, py: number, s: number, seed: number): void {
    const ctx = this.ctx;
    const pulse = 0.55 + Math.sin(this.world.time * 2.4 + seed) * 0.25;
    const g = ctx.createRadialGradient(px, py - 8 * s, 1, px, py - 8 * s, 26 * s);
    g.addColorStop(0, `rgba(168,85,247,${0.25 * pulse})`);
    g.addColorStop(1, 'rgba(168,85,247,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py - 8 * s, 26 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4c1d95';
    ctx.beginPath();
    ctx.moveTo(px - 9 * s, py);
    ctx.lineTo(px - 6 * s, py - 22 * s);
    ctx.lineTo(px + 2 * s, py - 26 * s);
    ctx.lineTo(px + 8 * s, py - 18 * s);
    ctx.lineTo(px + 7 * s, py);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#6d28d9';
    ctx.beginPath();
    ctx.moveTo(px - 5 * s, py - 2 * s);
    ctx.lineTo(px - 3 * s, py - 20 * s);
    ctx.lineTo(px + 2 * s, py - 23 * s);
    ctx.lineTo(px + 4 * s, py - 16 * s);
    ctx.lineTo(px + 3 * s, py - 2 * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = `rgba(216,180,254,${pulse + 0.3})`;
    ctx.fillRect(px - 1 * s, py - 18 * s, 2 * s, 10 * s);
    ctx.fillRect(px - 5 * s, py - 14 * s, 9 * s, 2 * s);
    ctx.fillRect(px - 3 * s, py - 8 * s, 5 * s, 2 * s);
  }

  private drawCrate(px: number, py: number, s: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(px, py, 11 * s, 4.4 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5b3a20';
    ctx.fillRect(px - 10 * s, py - 18 * s, 20 * s, 18 * s);
    ctx.fillStyle = '#7c5228';
    ctx.fillRect(px - 9 * s, py - 17 * s, 18 * s, 16 * s);
    ctx.fillStyle = '#c9a26b';
    ctx.fillRect(px - 9 * s, py - 17 * s, 18 * s, 1.6 * s);
    ctx.fillRect(px - 9 * s, py - 4 * s, 18 * s, 1.6 * s);
    ctx.strokeStyle = '#a16207';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(px - 9 * s, py - 17 * s);
    ctx.lineTo(px + 9 * s, py - 2 * s);
    ctx.moveTo(px + 9 * s, py - 17 * s);
    ctx.lineTo(px - 9 * s, py - 2 * s);
    ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(px - 1.4 * s, py - 11 * s, 2.8 * s, 3 * s);
  }

  private drawKeg(px: number, py: number, s: number): void {
    const ctx = this.ctx;
    const pulse = 0.6 + Math.sin(this.world.time * 5) * 0.3;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(px, py, 9 * s, 4 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.ellipse(px, py - 9 * s, 8 * s, 10 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.ellipse(px - 1 * s, py - 10 * s, 6 * s, 8 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(px - 8 * s, py - 13 * s, 16 * s, 2 * s);
    ctx.fillRect(px - 8 * s, py - 6 * s, 16 * s, 2 * s);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(px - 2 * s, py - 16 * s, 4 * s, 2 * s);
    ctx.fillStyle = `rgba(251,191,36,${pulse})`;
    ctx.beginPath();
    ctx.arc(px, py - 18 * s, 2.4 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawUnit(u: Unit, px: number, py: number): void {
    const axe = AXE_TIERS[Math.max(0, Math.min(AXE_TIERS.length - 1, this.world.run.axeTier))];
    drawUnit(this.ctx, {
      type: u.type,
      x: px,
      y: py,
      scale: this.cam.zoom / 26,
      time: this.world.time,
      angle: u.angle,
      state: u.state,
      carry: u.carryWood,
      carryMax: Math.max(1, this.world.carryOf(u)),
      step: u.stepTimer,
      swing: u.swingPhase,
      axe: { blade: axe.bladeColor, glow: axe.glowColor, handle: axe.handleColor },
      evo: u.type === 'peon' || u.type === 'grunt' || u.type === 'wagon' || u.type === 'shaman' || u.type === 'shredder' ? this.world.evolutionFor(u.type) : undefined,
    });
  }

  private drawFog(x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.ctx;
    const { map, def } = this.world;
    const z = this.cam.zoom;
    for (let ty = y0; ty <= y1; ty++) {
      let runStart = -1;
      for (let tx = x0; tx <= x1 + 1; tx++) {
        const known = tx <= x1 && map.explored[ty * map.width + tx];
        if (!known && runStart < 0) runStart = tx;
        if ((known || tx > x1) && runStart >= 0) {
          const px = this.sx(runStart);
          const py = this.sy(ty);
          ctx.fillStyle = def.fogColor;
          ctx.fillRect(Math.floor(px) - 1, Math.floor(py) - 1, Math.ceil((tx - runStart) * z) + 2, Math.ceil(z) + 2);
          runStart = -1;
        }
      }
      for (let tx = x0; tx <= x1; tx++) {
        if (map.explored[ty * map.width + tx]) continue;
        const px = this.sx(tx);
        const py = this.sy(ty);
        const h = hash(tx, ty, 23);
        if (h > 0.72) {
          ctx.fillStyle = 'rgba(255,255,255,0.018)';
          ctx.fillRect(px + h * z * 0.4, py + z * 0.3, z * 0.5, z * 0.18);
        }
      }
    }
    // Soften the boundary of the known world with a translucent fog rim.
    ctx.fillStyle = def.fogColor;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const idx = ty * map.width + tx;
        if (!map.explored[idx]) continue;
        const nearFog =
          (tx > 0 && !map.explored[idx - 1]) ||
          (tx < map.width - 1 && !map.explored[idx + 1]) ||
          (ty > 0 && !map.explored[idx - map.width]) ||
          (ty < map.height - 1 && !map.explored[idx + map.width]);
        if (!nearFog) continue;
        ctx.globalAlpha = 0.32;
        ctx.fillRect(this.sx(tx), this.sy(ty), z + 1, z + 1);
        ctx.globalAlpha = 1;
      }
    }
  }

  private drawParticles(): void {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    for (const p of this.world.particles) {
      const px = this.sx(p.x);
      const py = this.sy(p.y);
      const a = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.globalAlpha = a;
      if (p.kind === 'smoke') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, p.size * (z / 32) * (2 - a), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.fillStyle = p.color;
        ctx.fillRect(px, py, Math.max(1, p.size * 2), Math.max(1, p.size * 2));
      } else {
        ctx.fillStyle = p.color;
        ctx.fillRect(px, py, Math.max(1, p.size * (z / 40)), Math.max(1, p.size * 1.4));
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawFloaters(): void {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    ctx.textAlign = 'center';
    for (const f of this.world.floaters) {
      const px = this.sx(f.x);
      const py = this.sy(f.y);
      const a = Math.min(1, f.life / (f.maxLife * 0.5));
      ctx.globalAlpha = a;
      const size = Math.max(9, Math.round(z * 0.32 * f.scale));
      ctx.font = `700 ${size}px "Trebuchet MS", "Segoe UI", sans-serif`;
      ctx.lineWidth = Math.max(2, size * 0.22);
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(f.text, px, py);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, px, py);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  private drawOverlays(): void {
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const world = this.world;
    const map = world.map;

    // Heart HP bar
    if (world.heartDiscovered && !map.heartBroken) {
      const hp = world.currentHeartHp();
      if (hp.max > 0) {
        const px = this.sx(map.heartX + 0.5);
        const py = this.sy(map.heartY - 1.2);
        const w = z * 3.4;
        const ratio = hp.hp / hp.max;
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(px - w / 2 - 2, py - 2, w + 4, 10);
        ctx.fillStyle = '#7f1d1d';
        ctx.fillRect(px - w / 2, py, w, 6);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(px - w / 2, py, w * ratio, 6);
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillRect(px - w / 2, py, w * ratio, 2);
      }
    }

    // Placement previews
    if (this.hover) {
      const hx = this.sx(this.hover.x + 0.5);
      const hy = this.sy(this.hover.y + 0.5);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(this.sx(this.hover.x), this.sy(this.hover.y), z, z);
      if (world.run.pendingSapperLaunch) {
        const r = world.sapperRadius() * z;
        ctx.strokeStyle = 'rgba(249,115,22,0.85)';
        ctx.fillStyle = 'rgba(249,115,22,0.12)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hx, hy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (world.run.pendingOutpostPlace) {
        const ok = world.canPlaceOutpostAt(this.hover.x, this.hover.y);
        ctx.strokeStyle = ok ? 'rgba(74,222,128,0.9)' : 'rgba(248,113,113,0.9)';
        ctx.fillStyle = ok ? 'rgba(74,222,128,0.14)' : 'rgba(248,113,113,0.14)';
        ctx.lineWidth = 2;
        ctx.fillRect(this.sx(this.hover.x) - z, this.sy(this.hover.y) - z, z * 3, z * 3);
        ctx.strokeRect(this.sx(this.hover.x) - z, this.sy(this.hover.y) - z, z * 3, z * 3);
      } else if (world.run.pendingBeaconPlace) {
        const ok = world.isExplored(this.hover.x, this.hover.y);
        ctx.strokeStyle = ok ? 'rgba(250,204,21,0.9)' : 'rgba(248,113,113,0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hx, hy, z * 1.4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  drawMinimap(target: CanvasRenderingContext2D, size: number): void {
    const { map } = this.world;
    const cell = size / Math.max(map.width, map.height);
    target.clearRect(0, 0, size, size);
    target.fillStyle = '#070d09';
    target.fillRect(0, 0, size, size);
    const w = Math.ceil(cell) + 1;
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const idx = y * map.width + x;
        if (!map.explored[idx]) continue;
        const kind = map.tiles[idx];
        let color = '#2c2418';
        if (kind >= 1 && kind <= 5) {
          color = this.world.def.treePalette[kind]?.base ?? '#226b36';
        } else if (kind === 6) color = '#fbbf24';
        else if (kind === 7) color = '#a855f7';
        else if (kind === 8) color = '#f97316';
        else if (kind === 9) color = map.monumentRevealed ? '#94a3b8' : '#1f3a2e';
        else if (kind === 10) color = '#22c55e';
        else if (kind === 11) color = '#16a34a';
        else if (kind === 12) color = '#b91c1c';
        target.fillStyle = color;
        target.fillRect(x * cell, y * cell, w, w);
      }
    }
    // outposts
    target.fillStyle = '#f59e0b';
    for (const o of map.outposts) target.fillRect(o.x * cell - 1, o.y * cell - 1, Math.max(3, cell * 2), Math.max(3, cell * 2));
    // camp
    target.fillStyle = '#fbbf24';
    target.beginPath();
    target.arc((map.campX + 0.5) * cell, (map.campY + 0.5) * cell, Math.max(3, cell * 1.6), 0, Math.PI * 2);
    target.fill();
    // heart
    if (this.world.heartDiscovered) {
      target.fillStyle = map.heartBroken ? '#64748b' : '#4ade80';
      target.beginPath();
      target.arc((map.heartX + 0.5) * cell, (map.heartY + 0.5) * cell, Math.max(3, cell * 1.8), 0, Math.PI * 2);
      target.fill();
    }
    // units
    target.fillStyle = '#e5e7eb';
    for (const u of this.world.units) {
      target.fillRect(u.x * cell, u.y * cell, Math.max(1.5, cell), Math.max(1.5, cell));
    }
    // spirits
    target.fillStyle = '#67e8f9';
    for (const sp of map.spirits) target.fillRect(sp.x * cell - 1, sp.y * cell - 1, 3, 3);
    // beacon
    if (map.beacon.active) {
      target.fillStyle = '#facc15';
      target.fillRect(map.beacon.x * cell - 2, map.beacon.y * cell - 2, 4, 4);
    }
    // viewport
    const vx = (this.cam.x - this.width / (2 * this.cam.zoom)) * cell;
    const vy = (this.cam.y - this.height / (2 * this.cam.zoom)) * cell;
    const vw = (this.width / this.cam.zoom) * cell;
    const vh = (this.height / this.cam.zoom) * cell;
    target.strokeStyle = 'rgba(255,255,255,0.65)';
    target.lineWidth = 1;
    target.strokeRect(vx, vy, vw, vh);
  }
}
