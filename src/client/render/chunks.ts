import { MAP_SIZE, TILE_SIZE, TileKind, type DistrictId } from '../../protocol';
import { PALETTE } from './palette';

export const CHUNK_TILES = 8;
export const CHUNK_PX = CHUNK_TILES * TILE_SIZE; // 384px

function hash2d(x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class TerrainChunkCache {
  private chunks = new Map<number, HTMLCanvasElement>();
  private decals = new Map<number, HTMLCanvasElement>();
  private key = '';
  private mode: 'bunker' | 'raid' = 'bunker';
  private districtId: DistrictId = 'suburb_01';
  private tiles: Uint8Array = new Uint8Array(0);
  private mapW = MAP_SIZE;
  private mapH = MAP_SIZE;

  syncMap(
    modeKey: string,
    mode: 'bunker' | 'raid',
    districtId: DistrictId,
    tiles: Uint8Array,
    mapW: number,
    mapH: number,
  ): void {
    this.mode = mode;
    this.districtId = districtId;
    this.tiles = tiles;
    this.mapW = mapW;
    this.mapH = mapH;
    if (this.key !== modeKey) {
      this.key = modeKey;
      this.chunks.clear();
      this.decals.clear();
    }
  }

  invalidateTile(tx: number, ty: number): void {
    const cx = Math.floor(tx / CHUNK_TILES);
    const cy = Math.floor(ty / CHUNK_TILES);
    this.chunks.delete(cy * 64 + cx);
    // Re-bake adjacent tiles for wall drop-shadow / road auto-connect
    if (tx % CHUNK_TILES === 0 && cx > 0) this.chunks.delete(cy * 64 + (cx - 1));
    if (tx % CHUNK_TILES === CHUNK_TILES - 1) this.chunks.delete(cy * 64 + (cx + 1));
    if (ty % CHUNK_TILES === 0 && cy > 0) this.chunks.delete((cy - 1) * 64 + cx);
    if (ty % CHUNK_TILES === CHUNK_TILES - 1) this.chunks.delete((cy + 1) * 64 + cx);
  }

  clearAllChunks(): void {
    this.chunks.clear();
  }

  private getOrBakeChunk(cx: number, cy: number): HTMLCanvasElement {
    const k = cy * 64 + cx;
    const existing = this.chunks.get(k);
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    canvas.width = CHUNK_PX;
    canvas.height = CHUNK_PX;
    const ctx = canvas.getContext('2d')!;

    const startTx = cx * CHUNK_TILES;
    const startTy = cy * CHUNK_TILES;

    for (let ly = 0; ly < CHUNK_TILES; ly++) {
      const ty = startTy + ly;
      if (ty < 0 || ty >= this.mapH) continue;
      for (let lx = 0; lx < CHUNK_TILES; lx++) {
        const tx = startTx + lx;
        if (tx < 0 || tx >= this.mapW) continue;
        this.drawTile(ctx, tx, ty, lx * TILE_SIZE, ly * TILE_SIZE);
      }
    }

    // Cast subtle top-down southern wall shadow onto walkable tiles below walls
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    for (let ly = 0; ly < CHUNK_TILES; ly++) {
      const ty = startTy + ly;
      if (ty <= 0 || ty >= this.mapH) continue;
      for (let lx = 0; lx < CHUNK_TILES; lx++) {
        const tx = startTx + lx;
        if (tx < 0 || tx >= this.mapW) continue;
        const here = this.tiles[ty * MAP_SIZE + tx] as TileKind;
        if (here === TileKind.WALL_SOLID) continue;
        const north = this.tiles[(ty - 1) * MAP_SIZE + tx] as TileKind;
        if (north === TileKind.WALL_SOLID || north === TileKind.RUBBLE) {
          ctx.fillRect(lx * TILE_SIZE, ly * TILE_SIZE, TILE_SIZE, 10);
        }
      }
    }

    this.chunks.set(k, canvas);
    return canvas;
  }

  private drawTile(ctx: CanvasRenderingContext2D, tx: number, ty: number, px: number, py: number): void {
    const t = this.tiles[ty * MAP_SIZE + tx] as TileKind;
    const r0 = hash2d(tx, ty, 1);
    const r1 = hash2d(tx, ty, 2);
    const r2 = hash2d(tx, ty, 3);
    const S = TILE_SIZE;

    if (t === TileKind.FLOOR_EXT) {
      ctx.fillStyle = r0 < 0.45 ? PALETTE.grassA : r0 < 0.8 ? PALETTE.grassB : PALETTE.grassC;
      ctx.fillRect(px, py, S, S);
      // Organic moss & clover tufts
      if (r1 < 0.55) {
        ctx.fillStyle = PALETTE.grassTip;
        const gx = px + 6 + Math.floor(r1 * 28);
        const gy = py + 8 + Math.floor(r2 * 26);
        ctx.fillRect(gx, gy, 3, 2);
        ctx.fillRect(gx + 5, gy - 3, 2, 4);
        ctx.fillRect(gx - 2, gy + 4, 2, 2);
      }
      if (r2 > 0.86) {
        ctx.fillStyle = '#364035';
        ctx.fillRect(px + Math.floor(r0 * 32) + 4, py + Math.floor(r1 * 32) + 4, 5, 4);
      }
      return;
    }

    if (t === TileKind.ROAD) {
      ctx.fillStyle = r0 < 0.5 ? PALETTE.roadA : PALETTE.roadB;
      ctx.fillRect(px, py, S, S);
      // Cracks & asphalt aggregate
      ctx.fillStyle = '#383e47';
      ctx.fillRect(px + Math.floor(r1 * 34) + 4, py + Math.floor(r2 * 34) + 4, 3, 2);
      if (r0 > 0.72) {
        ctx.strokeStyle = '#1d2127';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(px + 8 + r1 * 18, py + 6);
        ctx.lineTo(px + 18 + r2 * 16, py + 24);
        ctx.lineTo(px + 12 + r1 * 16, py + 42);
        ctx.stroke();
      }
      // Curb edges touching grass
      const nUp = ty > 0 ? this.tiles[(ty - 1) * MAP_SIZE + tx] : t;
      const nDn = ty < this.mapH - 1 ? this.tiles[(ty + 1) * MAP_SIZE + tx] : t;
      const nLt = tx > 0 ? this.tiles[ty * MAP_SIZE + (tx - 1)] : t;
      const nRt = tx < this.mapW - 1 ? this.tiles[ty * MAP_SIZE + (tx + 1)] : t;
      ctx.fillStyle = PALETTE.roadCurb;
      if (nUp === TileKind.FLOOR_EXT) ctx.fillRect(px, py, S, 4);
      if (nDn === TileKind.FLOOR_EXT) ctx.fillRect(px, py + S - 4, S, 4);
      if (nLt === TileKind.FLOOR_EXT) ctx.fillRect(px, py, 4, S);
      if (nRt === TileKind.FLOOR_EXT) ctx.fillRect(px + S - 4, py, 4, S);
      // Centerline along straight middle lane without checkerboard noise
      if (nLt === TileKind.ROAD && nRt === TileKind.ROAD && nUp === TileKind.ROAD && nDn === TileKind.ROAD) {
        if (tx % 2 === 0 && ty % 2 === 0) {
          ctx.fillStyle = 'rgba(20, 24, 29, 0.35)';
          ctx.fillRect(px + 10, py + 20, 14, 3);
        }
      } else if (nUp === TileKind.ROAD && nDn === TileKind.ROAD && nLt === TileKind.FLOOR_EXT && ty % 2 === 0) {
        ctx.fillStyle = 'rgba(177, 143, 61, 0.38)';
        ctx.fillRect(px + S - 3, py + 12, 4, 24);
      } else if (nLt === TileKind.ROAD && nRt === TileKind.ROAD && nUp === TileKind.FLOOR_EXT && tx % 2 === 0) {
        ctx.fillStyle = 'rgba(177, 143, 61, 0.38)';
        ctx.fillRect(px + 12, py + S - 3, 24, 4);
      }
      return;
    }

    if (t === TileKind.FLOOR_INT || t === TileKind.DOOR_OPEN) {
      if (this.mode === 'bunker') {
        ctx.fillStyle = (tx + ty) % 2 === 0 ? PALETTE.bunkerFloorA : PALETTE.bunkerFloorB;
        ctx.fillRect(px, py, S, S);
        ctx.strokeStyle = PALETTE.bunkerSeam;
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, S - 1, S - 1);
        // Subtle rivet dots & oil grime
        ctx.fillStyle = '#242b31';
        ctx.fillRect(px + 4, py + 4, 2, 2);
        ctx.fillRect(px + S - 6, py + S - 6, 2, 2);
        if (r2 > 0.85) {
          ctx.fillStyle = 'rgba(20, 16, 12, 0.25)';
          ctx.fillRect(px + 10, py + 12, 16, 10);
        }
        // Shooting range lane divider lines
        if (tx >= 11 && tx <= 23 && ty >= 3 && ty <= 6) {
          ctx.fillStyle = 'rgba(199, 140, 52, 0.35)';
          ctx.fillRect(px, py + S - 2, S, 2);
          if (tx === 13) ctx.fillRect(px + S - 4, py, 4, S);
        }
      } else if (this.districtId === 'clinic_01') {
        ctx.fillStyle = (tx + ty) % 2 === 0 ? PALETTE.clinicTileA : PALETTE.clinicTileB;
        ctx.fillRect(px, py, S, S);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(px, py + 23, S, 1);
        ctx.fillRect(px + 23, py, 1, S);
      } else if (this.districtId === 'depot_01' || this.districtId === 'checkpoint_01') {
        ctx.fillStyle = r0 < 0.5 ? PALETTE.depotConcA : PALETTE.depotConcB;
        ctx.fillRect(px, py, S, S);
        ctx.strokeStyle = 'rgba(0,0,0,0.22)';
        ctx.strokeRect(px + 0.5, py + 0.5, S - 1, S - 1);
        if (r1 > 0.8) {
          ctx.fillStyle = 'rgba(24, 18, 12, 0.35)';
          ctx.beginPath();
          ctx.arc(px + 24, py + 24, 9, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Wood plank parquet
        ctx.fillStyle = r0 < 0.5 ? PALETTE.floorIntA : PALETTE.floorIntB;
        ctx.fillRect(px, py, S, S);
        ctx.fillStyle = PALETTE.floorPlank;
        for (let pyOff = 4; pyOff < S; pyOff += 12) {
          ctx.fillRect(px + 1, py + pyOff, S - 2, 10);
          ctx.fillStyle = '#33271c';
          ctx.fillRect(px, py + pyOff + 10, S, 2);
          ctx.fillStyle = PALETTE.floorPlank;
        }
      }

      if (t === TileKind.DOOR_OPEN) {
        ctx.fillStyle = PALETTE.doorTrim;
        ctx.fillRect(px + 2, py + 2, 8, S - 4);
        ctx.fillStyle = PALETTE.doorClosed;
        ctx.fillRect(px + 3, py + 4, 5, S - 8);
      }
      return;
    }

    if (t === TileKind.WALL_SOLID) {
      ctx.fillStyle = PALETTE.wallFace;
      ctx.fillRect(px, py, S, S);
      // Bevelled parapet roof ridge + brickwork joints
      ctx.fillStyle = PALETTE.wallTop;
      ctx.fillRect(px + 1, py + 1, S - 2, S - 14);
      ctx.fillStyle = PALETTE.wallLight;
      ctx.fillRect(px + 2, py + 2, S - 4, 4);
      ctx.fillStyle = PALETTE.wallDark;
      ctx.fillRect(px, py + S - 4, S, 4);
      if (r0 > 0.4) {
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(px + 10, py + 14, 14, 2);
        ctx.fillRect(px + 28, py + 22, 10, 2);
      }
      return;
    }

    if (t === TileKind.WINDOW || t === TileKind.WINDOW_BROKEN) {
      ctx.fillStyle = PALETTE.floorIntB;
      ctx.fillRect(px, py, S, S);
      ctx.fillStyle = PALETTE.windowFrame;
      ctx.fillRect(px + 2, py + 14, S - 4, 20);
      if (t === TileKind.WINDOW) {
        ctx.fillStyle = PALETTE.windowGlass;
        ctx.fillRect(px + 5, py + 17, S - 10, 14);
        ctx.fillStyle = 'rgba(205, 234, 248, 0.45)';
        ctx.fillRect(px + 8, py + 19, 10, 3);
        ctx.fillRect(px + 26, py + 25, 10, 3);
      } else {
        ctx.fillStyle = '#1c2228';
        ctx.fillRect(px + 5, py + 17, S - 10, 14);
        // Jagged glass shards
        ctx.fillStyle = '#8eb5c7';
        ctx.fillRect(px + 7, py + 17, 5, 4);
        ctx.fillRect(px + 33, py + 27, 6, 4);
        ctx.fillRect(px + 19, py + 28, 3, 3);
      }
      return;
    }

    if (t === TileKind.DOOR_CLOSED || t === TileKind.DOOR_LOCKED || t === TileKind.DOOR_KEYCARD) {
      ctx.fillStyle = PALETTE.floorIntB;
      ctx.fillRect(px, py, S, S);
      ctx.fillStyle = t === TileKind.DOOR_KEYCARD ? '#394652' : PALETTE.doorTrim;
      ctx.fillRect(px + 3, py + 14, S - 6, 20);
      ctx.fillStyle = t === TileKind.DOOR_KEYCARD ? PALETTE.doorSteel : PALETTE.doorClosed;
      ctx.fillRect(px + 5, py + 16, S - 10, 16);
      // Brass doorknob
      ctx.fillStyle = '#d9a441';
      ctx.fillRect(px + S - 14, py + 22, 5, 4);

      if (t === TileKind.DOOR_LOCKED) {
        ctx.fillStyle = '#c9433a';
        ctx.fillRect(px + 18, py + 18, 12, 12);
        ctx.fillStyle = '#cbd4dc';
        ctx.fillRect(px + 20, py + 14, 8, 5);
      } else if (t === TileKind.DOOR_KEYCARD) {
        // Metallic door reinforcement + Glowing card reader
        ctx.fillStyle = '#252c33';
        ctx.fillRect(px + 8, py + 19, 20, 10);
        ctx.fillStyle = '#d9a441';
        ctx.fillRect(px + 14, py + 20, 8, 8);
        ctx.fillStyle = '#c9433a';
        ctx.fillRect(px + 32, py + 18, 6, 9);
        ctx.fillStyle = '#59b26a';
        ctx.fillRect(px + 33, py + 20, 4, 3);
      }
      return;
    }

    if (t === TileKind.LOW_COVER) {
      ctx.fillStyle = PALETTE.bunkerFloorB;
      ctx.fillRect(px, py, S, S);
      ctx.fillStyle = PALETTE.boardDark;
      ctx.fillRect(px + 4, py + 6, S - 8, S - 12);
      ctx.fillStyle = PALETTE.boardWood;
      ctx.fillRect(px + 6, py + 8, S - 12, 14);
      ctx.fillRect(px + 6, py + 26, S - 12, 14);
      ctx.fillStyle = '#9e7047';
      ctx.fillRect(px + 8, py + 10, S - 16, 3);
      return;
    }

    if (t === TileKind.RUBBLE) {
      ctx.fillStyle = '#2b2f33';
      ctx.fillRect(px, py, S, S);
      // Broken concrete slabs + rusted rebar
      ctx.fillStyle = '#545c63';
      ctx.fillRect(px + 4, py + 8, 22, 16);
      ctx.fillRect(px + 20, py + 22, 22, 18);
      ctx.fillStyle = '#717a82';
      ctx.fillRect(px + 6, py + 10, 18, 5);
      ctx.fillRect(px + 22, py + 24, 18, 6);
      ctx.fillStyle = '#3b4147';
      ctx.fillRect(px + 8, py + 30, 12, 10);
      ctx.strokeStyle = '#915238';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px + 6, py + 34);
      ctx.lineTo(px + 40, py + 12);
      ctx.moveTo(px + 14, py + 6);
      ctx.lineTo(px + 38, py + 40);
      ctx.stroke();
      return;
    }

    if (t === TileKind.EXTRACT_ZONE) {
      ctx.fillStyle = this.mode === 'bunker' ? '#2c3533' : '#25382b';
      ctx.fillRect(px, py, S, S);
      ctx.strokeStyle = PALETTE.extractGreen;
      ctx.lineWidth = 3;
      ctx.strokeRect(px + 3, py + 3, S - 6, S - 6);
      ctx.fillStyle = 'rgba(70, 158, 92, 0.32)';
      ctx.fillRect(px + 8, py + 16, 32, 6);
      ctx.fillRect(px + 8, py + 26, 32, 6);
      return;
    }

    if (t === TileKind.REVIVE_BEACON) {
      ctx.fillStyle = '#343b42';
      ctx.fillRect(px, py, S, S);
      ctx.fillStyle = '#1f252b';
      ctx.fillRect(px + 8, py + 8, S - 16, S - 16);
      ctx.fillStyle = PALETTE.beaconAmber;
      ctx.beginPath();
      ctx.arc(px + S * 0.5, py + S * 0.5, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#252b31';
      ctx.fillRect(px + 20, py + 20, 8, 8);
    }
  }

  stampDecal(worldX: number, worldY: number, kind: 'casing' | 'blood' | 'scorch', angle = 0): void {
    const cx = Math.floor(worldX / CHUNK_PX);
    const cy = Math.floor(worldY / CHUNK_PX);
    const k = cy * 64 + cx;
    let c = this.decals.get(k);
    if (!c) {
      if (this.decals.size > 48) {
        const firstKey = this.decals.keys().next().value;
        if (firstKey !== undefined) this.decals.delete(firstKey);
      }
      c = document.createElement('canvas');
      c.width = CHUNK_PX;
      c.height = CHUNK_PX;
      this.decals.set(k, c);
    }
    const ctx = c.getContext('2d')!;
    const lx = worldX - cx * CHUNK_PX;
    const ly = worldY - cy * CHUNK_PX;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(angle);
    if (kind === 'casing') {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(-1.5, -0.5, 4, 3);
      ctx.fillStyle = '#d4a246';
      ctx.fillRect(-2, -1, 4, 2);
    } else if (kind === 'blood') {
      ctx.fillStyle = 'rgba(130, 22, 20, 0.72)';
      ctx.beginPath();
      ctx.arc(0, 0, 5 + (Math.abs(worldX) % 4), 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(6, -3, 2.5, 0, Math.PI * 2);
      ctx.arc(-5, 4, 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(14, 15, 17, 0.65)';
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(30, 22, 16, 0.5)';
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawVisible(ctx: CanvasRenderingContext2D, camX: number, camY: number, viewW: number, viewH: number): void {
    const cMinX = Math.max(0, Math.floor(camX / CHUNK_PX));
    const cMaxX = Math.min(Math.ceil(this.mapW / CHUNK_TILES) - 1, Math.floor((camX + viewW) / CHUNK_PX));
    const cMinY = Math.max(0, Math.floor(camY / CHUNK_PX));
    const cMaxY = Math.min(Math.ceil(this.mapH / CHUNK_TILES) - 1, Math.floor((camY + viewH) / CHUNK_PX));

    for (let cy = cMinY; cy <= cMaxY; cy++) {
      for (let cx = cMinX; cx <= cMaxX; cx++) {
        const chunk = this.getOrBakeChunk(cx, cy);
        ctx.drawImage(chunk, cx * CHUNK_PX, cy * CHUNK_PX);
        const decal = this.decals.get(cy * 64 + cx);
        if (decal) ctx.drawImage(decal, cx * CHUNK_PX, cy * CHUNK_PX);
      }
    }
  }
}
