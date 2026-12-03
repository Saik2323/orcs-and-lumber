import type { MapRuntimeState, PathPoint } from '../types.js';

const DIRS: Array<[number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, 1.4142],
  [1, -1, 1.4142],
  [-1, 1, 1.4142],
  [-1, -1, 1.4142],
];

export function isWalkable(map: MapRuntimeState, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  return map.tiles[y * map.width + x] === 0;
}

/**
 * A* over the tile grid. Trees, stone, ore and the Heart are obstacles.
 * `goalAdjacent` finds a walkable tile touching (tx, ty), which is what a
 * woodcutter actually needs.
 */
export function findPath(
  map: MapRuntimeState,
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  goalAdjacent: boolean,
  maxExpand = 5000,
): PathPoint[] | null {
  const w = map.width;
  const h = map.height;
  const startX = Math.max(0, Math.min(w - 1, Math.round(sx)));
  const startY = Math.max(0, Math.min(h - 1, Math.round(sy)));
  const start = startY * w + startX;

  const isGoal = (x: number, y: number): boolean => {
    if (goalAdjacent) {
      if (Math.abs(x - tx) > 1 || Math.abs(y - ty) > 1) return false;
      if (x === tx && y === ty) return false;
      return isWalkable(map, x, y);
    }
    return x === tx && y === ty;
  };

  if (isGoal(startX, startY)) return [];

  const size = w * h;
  const g = new Float32Array(size).fill(Infinity);
  const f = new Float32Array(size).fill(Infinity);
  const came = new Int32Array(size).fill(-1);
  const closed = new Uint8Array(size);

  const hx = (x: number, y: number): number => {
    const dx = Math.abs(x - tx);
    const dy = Math.abs(y - ty);
    return (dx + dy) + (1.4142 - 2) * Math.min(dx, dy);
  };

  const heap: number[] = [start];
  const fScore: number[] = [hx(startX, startY)];
  g[start] = 0;
  f[start] = fScore[0];

  const push = (node: number, score: number): void => {
    heap.push(node);
    fScore.push(score);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fScore[p] <= fScore[i]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      [fScore[p], fScore[i]] = [fScore[i], fScore[p]];
      i = p;
    }
  };

  const pop = (): number => {
    const top = heap[0];
    const lastNode = heap.pop() as number;
    const lastScore = fScore.pop() as number;
    if (heap.length > 0) {
      heap[0] = lastNode;
      fScore[0] = lastScore;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let best = i;
        if (l < heap.length && fScore[l] < fScore[best]) best = l;
        if (r < heap.length && fScore[r] < fScore[best]) best = r;
        if (best === i) break;
        [heap[best], heap[i]] = [heap[i], heap[best]];
        [fScore[best], fScore[i]] = [fScore[i], fScore[best]];
        i = best;
      }
    }
    return top;
  };

  let expanded = 0;
  let found = -1;
  while (heap.length > 0 && expanded < maxExpand) {
    const current = pop();
    if (closed[current]) continue;
    closed[current] = 1;
    expanded++;

    const cx = current % w;
    const cy = (current / w) | 0;
    if (current !== start && isGoal(cx, cy)) {
      found = current;
      break;
    }

    for (const [dx, dy, cost] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (!isWalkable(map, nx, ny)) continue;
      if (dx !== 0 && dy !== 0) {
        if (!isWalkable(map, cx + dx, cy) || !isWalkable(map, cx, cy + dy)) continue;
      }
      const ni = ny * w + nx;
      if (closed[ni]) continue;
      const tentative = g[current] + cost;
      if (tentative < g[ni]) {
        g[ni] = tentative;
        came[ni] = current;
        const score = tentative + hx(nx, ny) * 1.02;
        if (score < f[ni]) {
          f[ni] = score;
          push(ni, score);
        }
      }
    }
  }

  if (found < 0) {
    if (isGoal(startX, startY)) return [];
    return null;
  }

  const reversed: PathPoint[] = [];
  let node = found;
  while (node !== start && node >= 0) {
    const x = node % w;
    const y = (node / w) | 0;
    reversed.push({ x: x + 0.5, y: y + 0.5 });
    node = came[node];
  }
  reversed.reverse();
  if (reversed.length === 0) return [];
  return reversed;
}

/** Picks the walkable neighbour slot of a target tile that is closest to the unit. */
export function adjacentSlot(map: MapRuntimeState, ux: number, uy: number, tx: number, ty: number): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = tx + dx;
      const ny = ty + dy;
      if (!isWalkable(map, nx, ny)) continue;
      const d = Math.hypot(nx + 0.5 - ux, ny + 0.5 - uy);
      if (d < bestD) {
        bestD = d;
        best = { x: nx, y: ny };
      }
    }
  }
  return best;
}
