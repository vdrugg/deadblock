import { MAP_SIZE, TILE_SIZE, TileKind } from '../protocol';
import { blocksMovement } from './vision';

export interface FlowField {
  dist: Int16Array;
}

const DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function isEnemyPassable(tile: TileKind, canBreakDoors: boolean): boolean {
  if (!blocksMovement(tile)) return true;
  if (canBreakDoors && (tile === TileKind.DOOR_CLOSED || tile === TileKind.DOOR_LOCKED)) return true;
  return false;
}

/** Computes multi-source BFS distance map across the 64x64 grid in < 0.3 ms. */
export function computeFlowField(
  tiles: Uint8Array,
  targets: readonly { x: number; y: number }[],
  canBreakDoors: boolean,
): FlowField {
  const total = MAP_SIZE * MAP_SIZE;
  const dist = new Int16Array(total);
  dist.fill(-1);
  if (targets.length === 0) return { dist };

  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  for (const t of targets) {
    const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(t.x / TILE_SIZE)));
    const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(t.y / TILE_SIZE)));
    const idx = ty * MAP_SIZE + tx;
    if (dist[idx] === -1) {
      dist[idx] = 0;
      queue[tail++] = idx;
    }
  }

  while (head < tail) {
    const idx = queue[head++];
    const d = dist[idx];
    const cx = idx % MAP_SIZE;
    const cy = (idx / MAP_SIZE) | 0;

    for (const [ox, oy] of DIRS) {
      const nx = cx + ox;
      const ny = cy + oy;
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nIdx = ny * MAP_SIZE + nx;
      if (dist[nIdx] !== -1) continue;
      const tile = tiles[nIdx] as TileKind;
      if (!isEnemyPassable(tile, canBreakDoors)) continue;
      dist[nIdx] = d + 1;
      queue[tail++] = nIdx;
    }
  }

  return { dist };
}

export function sampleFlowDirection(
  field: FlowField,
  x: number,
  y: number,
): { dx: number; dy: number } | null {
  const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(x / TILE_SIZE)));
  const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(y / TILE_SIZE)));
  const idx = ty * MAP_SIZE + tx;
  const here = field.dist[idx];

  let bestDist = here >= 0 ? here : 9999;
  let bestTx = -1;
  let bestTy = -1;

  for (const [ox, oy] of DIRS) {
    const nx = tx + ox;
    const ny = ty + oy;
    if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
    const nd = field.dist[ny * MAP_SIZE + nx];
    if (nd >= 0 && nd < bestDist) {
      bestDist = nd;
      bestTx = nx;
      bestTy = ny;
    }
  }

  if (bestTx < 0) return null;
  const cx = bestTx * TILE_SIZE + TILE_SIZE * 0.5;
  const cy = bestTy * TILE_SIZE + TILE_SIZE * 0.5;
  const len = Math.hypot(cx - x, cy - y);
  if (len < 0.001) return null;
  return { dx: (cx - x) / len, dy: (cy - y) / len };
}

/** Local A* with strict node budget (default 64) for noise investigation without polluting chase FlowField. */
export function findNextStepAStar(
  tiles: Uint8Array,
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  canBreakDoors: boolean,
  maxNodes = 64,
): { dx: number; dy: number } | null {
  const stx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(sx / TILE_SIZE)));
  const sty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(sy / TILE_SIZE)));
  const gtx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(gx / TILE_SIZE)));
  const gty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(gy / TILE_SIZE)));
  if (stx === gtx && sty === gty) return null;

  const startIdx = sty * MAP_SIZE + stx;
  const goalIdx = gty * MAP_SIZE + gtx;
  const open: number[] = [startIdx];
  const gScore = new Map<number, number>([[startIdx, 0]]);
  const cameFrom = new Map<number, number>();
  const closed = new Set<number>();

  let bestNode = startIdx;
  let bestHeuristic = Math.abs(stx - gtx) + Math.abs(sty - gty);
  let expanded = 0;

  while (open.length > 0 && expanded < maxNodes) {
    let bestPos = 0;
    let bestF = 1e9;
    for (let i = 0; i < open.length; i++) {
      const idx = open[i];
      const cx = idx % MAP_SIZE;
      const cy = (idx / MAP_SIZE) | 0;
      const f = (gScore.get(idx) ?? 0) + Math.abs(cx - gtx) + Math.abs(cy - gty);
      if (f < bestF) {
        bestF = f;
        bestPos = i;
      }
    }
    const current = open.splice(bestPos, 1)[0];
    if (current === goalIdx) {
      bestNode = current;
      break;
    }
    closed.add(current);
    expanded++;

    const cx = current % MAP_SIZE;
    const cy = (current / MAP_SIZE) | 0;
    const h = Math.abs(cx - gtx) + Math.abs(cy - gty);
    if (h < bestHeuristic) {
      bestHeuristic = h;
      bestNode = current;
    }

    for (const [ox, oy] of DIRS) {
      const nx = cx + ox;
      const ny = cy + oy;
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nIdx = ny * MAP_SIZE + nx;
      if (closed.has(nIdx)) continue;
      const tile = tiles[nIdx] as TileKind;
      if (nIdx !== goalIdx && !isEnemyPassable(tile, canBreakDoors)) continue;
      const tentativeG = (gScore.get(current) ?? 0) + 1;
      if (tentativeG < (gScore.get(nIdx) ?? 1e9)) {
        cameFrom.set(nIdx, current);
        gScore.set(nIdx, tentativeG);
        if (!open.includes(nIdx)) open.push(nIdx);
      }
    }
  }

  let step = bestNode;
  while (cameFrom.has(step) && cameFrom.get(step) !== startIdx) {
    step = cameFrom.get(step)!;
  }
  if (step === startIdx) return null;
  const tx = step % MAP_SIZE;
  const ty = (step / MAP_SIZE) | 0;
  const wx = tx * TILE_SIZE + TILE_SIZE * 0.5;
  const wy = ty * TILE_SIZE + TILE_SIZE * 0.5;
  const len = Math.hypot(wx - sx, wy - sy);
  if (len < 0.001) return null;
  return { dx: (wx - sx) / len, dy: (wy - sy) / len };
}

/** Resolves circle-vs-tile AABB overlaps cleanly so actors slide along walls without clipping. */
export function resolveCircleTileCollisions(
  tiles: Uint8Array,
  x: number,
  y: number,
  radius: number,
): { x: number; y: number } {
  let rx = Math.max(radius, Math.min(MAP_SIZE * TILE_SIZE - radius, x));
  let ry = Math.max(radius, Math.min(MAP_SIZE * TILE_SIZE - radius, y));

  const minTx = Math.max(0, Math.floor((rx - radius - 2) / TILE_SIZE));
  const maxTx = Math.min(MAP_SIZE - 1, Math.floor((rx + radius + 2) / TILE_SIZE));
  const minTy = Math.max(0, Math.floor((ry - radius - 2) / TILE_SIZE));
  const maxTy = Math.min(MAP_SIZE - 1, Math.floor((ry + radius + 2) / TILE_SIZE));

  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      const tile = tiles[ty * MAP_SIZE + tx] as TileKind;
      if (!blocksMovement(tile)) continue;

      const left = tx * TILE_SIZE;
      const right = left + TILE_SIZE;
      const top = ty * TILE_SIZE;
      const bottom = top + TILE_SIZE;

      const closestX = rx < left ? left : rx > right ? right : rx;
      const closestY = ry < top ? top : ry > bottom ? bottom : ry;
      const dx = rx - closestX;
      const dy = ry - closestY;
      const distSq = dx * dx + dy * dy;

      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          rx += (dx / dist) * push;
          ry += (dy / dist) * push;
        } else {
          // Fallback push out from tile center
          const cx = left + TILE_SIZE * 0.5;
          const cy = top + TILE_SIZE * 0.5;
          const ox = rx - cx;
          const oy = ry - cy;
          if (Math.abs(ox) > Math.abs(oy)) {
            rx = ox >= 0 ? right + radius : left - radius;
          } else {
            ry = oy >= 0 ? bottom + radius : top - radius;
          }
        }
      }
    }
  }

  return { x: rx, y: ry };
}

/** Shared deterministic player step used by both authoritative sim and client prediction. */
export function stepPlayerMove(
  tiles: Uint8Array,
  x: number,
  y: number,
  moveX: number,
  moveY: number,
  speedPxPerSec: number,
  dtSec: number,
  radius: number,
): { x: number; y: number } {
  const len = Math.hypot(moveX, moveY);
  const nx = len > 1 ? moveX / len : moveX;
  const ny = len > 1 ? moveY / len : moveY;
  const nextX = x + nx * speedPxPerSec * dtSec;
  const nextY = y + ny * speedPxPerSec * dtSec;
  return resolveCircleTileCollisions(tiles, nextX, nextY, radius);
}
