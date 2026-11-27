import { MAP_SIZE, TILE_SIZE, TileKind } from '../protocol';

export function blocksMovement(tile: TileKind): boolean {
  return (
    tile === TileKind.WALL_SOLID ||
    tile === TileKind.WINDOW ||
    tile === TileKind.WINDOW_BROKEN ||
    tile === TileKind.DOOR_CLOSED ||
    tile === TileKind.DOOR_LOCKED ||
    tile === TileKind.LOW_COVER
  );
}

export function blocksSight(tile: TileKind): boolean {
  return (
    tile === TileKind.WALL_SOLID ||
    tile === TileKind.DOOR_CLOSED ||
    tile === TileKind.DOOR_LOCKED
  );
}

export function blocksBullet(tile: TileKind): boolean {
  return (
    tile === TileKind.WALL_SOLID ||
    tile === TileKind.DOOR_CLOSED ||
    tile === TileKind.DOOR_LOCKED
  );
}

export interface RayHit {
  x: number;
  y: number;
  dist: number;
  hitWall: boolean;
  hitTx: number;
  hitTy: number;
  hitTile: TileKind | null;
  brokenWindows: { tx: number; ty: number }[];
}

/** Deterministic grid DDA raycast from (x0, y0) at angle up to maxDistPx. */
export function castRayGridDDA(
  tiles: Uint8Array,
  x0: number,
  y0: number,
  angle: number,
  maxDistPx: number,
  options: { stopOnBulletBlock?: boolean; recordWindows?: boolean } = {},
): RayHit {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const stepX = dx >= 0 ? 1 : -1;
  const stepY = dy >= 0 ? 1 : -1;

  let tx = Math.floor(x0 / TILE_SIZE);
  let ty = Math.floor(y0 / TILE_SIZE);

  const tDeltaX = Math.abs(dx) < 1e-8 ? 1e9 : TILE_SIZE / Math.abs(dx);
  const tDeltaY = Math.abs(dy) < 1e-8 ? 1e9 : TILE_SIZE / Math.abs(dy);

  let tMaxX =
    Math.abs(dx) < 1e-8
      ? 1e9
      : ((dx >= 0 ? (tx + 1) * TILE_SIZE - x0 : x0 - tx * TILE_SIZE) / Math.abs(dx));
  let tMaxY =
    Math.abs(dy) < 1e-8
      ? 1e9
      : ((dy >= 0 ? (ty + 1) * TILE_SIZE - y0 : y0 - ty * TILE_SIZE) / Math.abs(dy));

  const brokenWindows: { tx: number; ty: number }[] = [];
  let dist = 0;

  for (let iter = 0; iter < 128; iter++) {
    if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) {
      const clamped = Math.min(dist, maxDistPx);
      return {
        x: x0 + dx * clamped,
        y: y0 + dy * clamped,
        dist: clamped,
        hitWall: true,
        hitTx: tx,
        hitTy: ty,
        hitTile: TileKind.WALL_SOLID,
        brokenWindows,
      };
    }

    const tile = tiles[ty * MAP_SIZE + tx] as TileKind;
    if (options.recordWindows && tile === TileKind.WINDOW) {
      brokenWindows.push({ tx, ty });
    }

    const blocked = options.stopOnBulletBlock ? blocksBullet(tile) : blocksSight(tile);
    if (blocked && iter > 0) {
      const clamped = Math.min(dist, maxDistPx);
      return {
        x: x0 + dx * clamped,
        y: y0 + dy * clamped,
        dist: clamped,
        hitWall: true,
        hitTx: tx,
        hitTy: ty,
        hitTile: tile,
        brokenWindows,
      };
    }

    if (tMaxX < tMaxY) {
      dist = tMaxX;
      tMaxX += tDeltaX;
      tx += stepX;
    } else {
      dist = tMaxY;
      tMaxY += tDeltaY;
      ty += stepY;
    }

    if (dist >= maxDistPx) {
      return {
        x: x0 + dx * maxDistPx,
        y: y0 + dy * maxDistPx,
        dist: maxDistPx,
        hitWall: false,
        hitTx: -1,
        hitTy: -1,
        hitTile: null,
        brokenWindows,
      };
    }
  }

  return {
    x: x0 + dx * maxDistPx,
    y: y0 + dy * maxDistPx,
    dist: maxDistPx,
    hitWall: false,
    hitTx: -1,
    hitTy: -1,
    hitTile: null,
    brokenWindows,
  };
}

export function hasLineOfSight(tiles: Uint8Array, x1: number, y1: number, x2: number, y2: number): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 4) return true;
  const hit = castRayGridDDA(tiles, x1, y1, Math.atan2(dy, dx), dist);
  return !hit.hitWall || hit.dist >= dist - 2;
}

/** Counts distinct wall/closed-door tiles crossed between two world coordinates. */
export function countWallsBetween(tiles: Uint8Array, x1: number, y1: number, x2: number, y2: number): number {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  if (dist < TILE_SIZE) return 0;
  const steps = Math.ceil(dist / (TILE_SIZE * 0.5));
  let walls = 0;
  let prevIdx = -1;
  let insideWall = false;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const tx = Math.floor((x1 + (x2 - x1) * t) / TILE_SIZE);
    const ty = Math.floor((y1 + (y2 - y1) * t) / TILE_SIZE);
    if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) continue;
    const idx = ty * MAP_SIZE + tx;
    if (idx === prevIdx) continue;
    prevIdx = idx;
    const tile = tiles[idx] as TileKind;
    if (blocksSight(tile)) {
      if (!insideWall) {
        walls++;
        insideWall = true;
      }
    } else {
      insideWall = false;
    }
  }
  return walls;
}

/** Returns effective sound distance multiplier (50% attenuation per intervening wall). */
export function attenuatedSoundRadius(tiles: Uint8Array, sx: number, sy: number, lx: number, ly: number, baseRadius: number): number {
  const walls = countWallsBetween(tiles, sx, sy, lx, ly);
  if (walls === 0) return baseRadius;
  return baseRadius * Math.pow(0.5, walls);
}

export function raySegmentCircleHit(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  r: number,
): number | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return null;
  let t = ((cx - x1) * dx + (cy - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const px = x1 + dx * t;
  const py = y1 + dy * t;
  const distSq = (px - cx) * (px - cx) + (py - cy) * (py - cy);
  return distSq <= r * r ? t : null;
}
