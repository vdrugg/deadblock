import { TILE_SIZE, TileKind, type ContainerArchetype } from '../../protocol';
import type { BaseStationProp, WorldProp } from '../../sim';
import { PALETTE } from './palette';

function hash2d(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  return n % 100;
}

export class TileAtlas {
  private cache = new Map<string, HTMLCanvasElement>();

  getTile(kind: TileKind, tx: number, ty: number, variantKey = 0): HTMLCanvasElement {
    const varIdx = hash2d(tx, ty) % 5;
    const key = `${kind}:${varIdx}:${variantKey}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    const c = document.createElement('canvas');
    c.width = TILE_SIZE;
    c.height = TILE_SIZE;
    const ctx = c.getContext('2d')!;
    this.paintTile(ctx, kind, varIdx, variantKey);
    this.cache.set(key, c);
    return c;
  }

  private paintTile(ctx: CanvasRenderingContext2D, kind: TileKind, v: number, variantKey: number): void {
    const s = TILE_SIZE;
    switch (kind) {
      case TileKind.FLOOR_EXT: {
        if (variantKey === 20) {
          // Asphalt road
          ctx.fillStyle = PALETTE.roadA;
          ctx.fillRect(0, 0, s, s);
          ctx.fillStyle = '#363c45';
          ctx.fillRect((v * 5 + 2) % 13, 3, 2, 1);
          ctx.fillRect((v * 3 + 6) % 12, 11, 2, 1);
          break;
        }
        if (variantKey === 21) {
          // Painted road centerline
          ctx.fillStyle = PALETTE.roadA;
          ctx.fillRect(0, 0, s, s);
          ctx.fillStyle = PALETTE.roadLine;
          ctx.fillRect(3, 7, 10, 2);
          break;
        }
        // Seamless dark moss grass base with subtle organic tufts (no tile grid checkerboard!)
        ctx.fillStyle = '#233323';
        ctx.fillRect(0, 0, s, s);
        if (v === 0) {
          ctx.fillStyle = '#2c412c';
          ctx.fillRect(3, 4, 1, 2);
          ctx.fillRect(11, 10, 1, 2);
          ctx.fillStyle = '#1e2c1e';
          ctx.fillRect(7, 13, 2, 1);
        } else if (v === 1) {
          ctx.fillStyle = '#2f452e';
          ctx.fillRect(2, 11, 2, 1);
          ctx.fillRect(9, 3, 1, 2);
          ctx.fillStyle = '#3a5438';
          ctx.fillRect(10, 4, 1, 1);
        } else if (v === 2) {
          ctx.fillStyle = '#2a3d2a';
          ctx.fillRect(5, 7, 1, 2);
          ctx.fillRect(13, 4, 2, 1);
          ctx.fillStyle = '#1d2b1d';
          ctx.fillRect(10, 12, 2, 1);
        } else if (v === 3) {
          ctx.fillStyle = '#2b3d2b';
          ctx.fillRect(6, 2, 2, 2);
          ctx.fillRect(1, 9, 2, 2);
          ctx.fillStyle = '#374d35';
          ctx.fillRect(7, 2, 1, 1);
        } else {
          ctx.fillStyle = '#1f2e1f';
          ctx.fillRect(4, 10, 3, 2);
          ctx.fillStyle = '#2c412c';
          ctx.fillRect(12, 7, 1, 2);
        }
        break;
      }
      case TileKind.FLOOR_INT: {
        if (variantKey === 99) {
          // Bunker concrete slab floor
          ctx.fillStyle = v === 0 ? PALETTE.bunkerFloorA : PALETTE.bunkerFloorB;
          ctx.fillRect(0, 0, s, s);
          ctx.fillStyle = PALETTE.bunkerSeam;
          ctx.fillRect(0, 0, s, 1);
          ctx.fillRect(0, 0, 1, s);
          ctx.fillStyle = '#47525c';
          ctx.fillRect(2, 2, 1, 1);
          ctx.fillRect(14, 14, 1, 1);
        } else {
          ctx.fillStyle = v === 0 ? PALETTE.floorIntA : PALETTE.floorIntB;
          ctx.fillRect(0, 0, s, s);
          ctx.fillStyle = '#36291e';
          ctx.fillRect(0, 5, s, 1);
          ctx.fillRect(0, 11, s, 1);
          ctx.fillStyle = PALETTE.floorPlank;
          ctx.fillRect(3, 1, 8, 2);
          ctx.fillRect(1, 7, 10, 2);
          ctx.fillRect(5, 13, 9, 2);
        }
        break;
      }
      case TileKind.WALL_SOLID: {
        ctx.fillStyle = PALETTE.wallFace;
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = PALETTE.wallTop;
        ctx.fillRect(0, 0, s, 10);
        ctx.fillStyle = PALETTE.wallLight;
        ctx.fillRect(0, 0, s, 2);
        ctx.fillStyle = '#5a616b';
        ctx.fillRect(1, 4, 6, 4);
        ctx.fillRect(9, 4, 6, 4);
        ctx.fillStyle = PALETTE.wallDark;
        ctx.fillRect(0, 10, s, 2);
        ctx.fillRect(0, 14, s, 2);
        break;
      }
      case TileKind.WINDOW: {
        ctx.fillStyle = PALETTE.wallFace;
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = PALETTE.windowFrame;
        ctx.fillRect(2, 3, s - 4, s - 6);
        ctx.fillStyle = PALETTE.windowGlass;
        ctx.fillRect(3, 4, s - 6, s - 8);
        ctx.fillStyle = '#82adc2';
        ctx.fillRect(4, 5, 3, 2);
        ctx.fillRect(9, 9, 3, 1);
        break;
      }
      case TileKind.WINDOW_BROKEN: {
        ctx.fillStyle = PALETTE.wallFace;
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = '#20252b';
        ctx.fillRect(2, 3, s - 4, s - 6);
        ctx.fillStyle = '#739cb0';
        ctx.fillRect(3, 4, 2, 3);
        ctx.fillRect(11, 9, 2, 3);
        ctx.fillStyle = PALETTE.boardWood;
        ctx.fillRect(1, 7, s - 2, 2);
        break;
      }
      case TileKind.DOOR_CLOSED: {
        ctx.fillStyle = PALETTE.doorTrim;
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = PALETTE.doorClosed;
        ctx.fillRect(1, 3, s - 2, s - 6);
        ctx.fillStyle = '#996b45';
        ctx.fillRect(2, 4, s - 4, 2);
        ctx.fillStyle = '#d1a849';
        ctx.fillRect(s - 4, 7, 2, 2);
        break;
      }
      case TileKind.DOOR_LOCKED: {
        ctx.fillStyle = '#293038';
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = '#53606e';
        ctx.fillRect(1, 3, s - 2, s - 6);
        ctx.fillStyle = '#c9453e';
        ctx.fillRect(s - 5, 6, 3, 4);
        break;
      }
      case TileKind.DOOR_OPEN: {
        ctx.fillStyle = PALETTE.floorIntA;
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = PALETTE.doorTrim;
        ctx.fillRect(0, 0, 4, s);
        ctx.fillStyle = PALETTE.doorClosed;
        ctx.fillRect(1, 1, 2, s - 2);
        break;
      }
      case TileKind.LOW_COVER: {
        ctx.fillStyle = PALETTE.grassB;
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = '#3b372c';
        ctx.fillRect(1, 4, s - 2, 9);
        ctx.fillStyle = '#69624c';
        ctx.fillRect(2, 5, 6, 4);
        ctx.fillRect(8, 5, 6, 4);
        ctx.fillRect(4, 8, 8, 4);
        break;
      }
      case TileKind.EXTRACT_ZONE: {
        ctx.fillStyle = PALETTE.roadA;
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = 'rgba(70, 158, 92, 0.30)';
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = PALETTE.extractGreen;
        ctx.fillRect(0, 0, 5, 2);
        ctx.fillRect(s - 5, s - 2, 5, 2);
        break;
      }
      case TileKind.REVIVE_BEACON: {
        ctx.fillStyle = '#333a42';
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = PALETTE.beaconAmber;
        ctx.fillRect(3, 3, s - 6, 2);
        ctx.fillRect(3, s - 5, s - 6, 2);
        ctx.fillStyle = '#1d2228';
        ctx.fillRect(5, 5, s - 10, s - 10);
        ctx.fillStyle = '#ffd066';
        ctx.fillRect(7, 7, 2, 2);
        break;
      }
    }
  }
}

export function drawContainerProp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  kind: ContainerArchetype,
  searched: boolean,
  locked: boolean,
): void {
  const sx = Math.round(x);
  const sy = Math.round(y);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(sx - 6, sy + 4, 12, 3);

  ctx.fillStyle = '#111519';
  ctx.fillRect(sx - 6, sy - 6, 12, 11);

  if (kind === 'med') {
    ctx.fillStyle = searched ? '#495254' : '#ced6d8';
    ctx.fillRect(sx - 5, sy - 5, 10, 9);
    ctx.fillStyle = searched ? '#636d70' : '#b83932';
    ctx.fillRect(sx - 1, sy - 3, 2, 5);
    ctx.fillRect(sx - 3, sy - 2, 6, 2);
  } else if (kind === 'armory') {
    ctx.fillStyle = searched ? '#394652' : '#4d667d';
    ctx.fillRect(sx - 5, sy - 5, 10, 9);
    ctx.fillStyle = '#242c33';
    ctx.fillRect(sx - 5, sy - 1, 10, 1);
    ctx.fillStyle = '#d1a442';
    ctx.fillRect(sx - 1, sy - 2, 2, 2);
  } else if (kind === 'industrial') {
    ctx.fillStyle = searched ? '#3b4536' : '#566b47';
    ctx.fillRect(sx - 5, sy - 5, 10, 9);
    ctx.fillStyle = '#252c22';
    ctx.fillRect(sx - 5, sy - 1, 10, 1);
    ctx.fillStyle = '#d49a3a';
    ctx.fillRect(sx - 2, sy - 4, 4, 1);
  } else if (kind === 'death_bag') {
    ctx.fillStyle = searched ? '#383631' : '#63533d';
    ctx.fillRect(sx - 5, sy - 4, 10, 8);
    ctx.fillStyle = '#99825c';
    ctx.fillRect(sx - 3, sy - 3, 6, 2);
  } else {
    // 'kitchen'
    ctx.fillStyle = searched ? '#544636' : '#785e43';
    ctx.fillRect(sx - 5, sy - 4, 10, 8);
    ctx.fillStyle = '#997a58';
    ctx.fillRect(sx - 4, sy - 3, 8, 2);
  }

  if (locked && !searched) {
    ctx.fillStyle = '#e05248';
    ctx.fillRect(sx + 3, sy - 6, 3, 3);
  }
}

export function drawWorldProp(ctx: CanvasRenderingContext2D, prop: WorldProp, animTimeSec: number): void {
  const sx = Math.round(prop.x);
  const sy = Math.round(prop.y);

  switch (prop.kind) {
    case 'car': {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(prop.angle);
      const colors = [
        { body: '#8f4739', roof: '#b35c4b' },
        { body: '#495b6e', roof: '#60778f' },
        { body: '#8f793c', roof: '#b0964d' },
      ];
      const pal = colors[prop.colorVariant % colors.length];
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(-13, -7, 27, 16);
      // Tires
      ctx.fillStyle = '#14171c';
      ctx.fillRect(-10, -9, 5, 2);
      ctx.fillRect(5, -9, 5, 2);
      ctx.fillRect(-10, 7, 5, 2);
      ctx.fillRect(5, 7, 5, 2);
      // Car hull
      ctx.fillStyle = '#181c22';
      ctx.fillRect(-14, -8, 28, 16);
      ctx.fillStyle = pal.body;
      ctx.fillRect(-13, -7, 26, 14);
      // Windshield + rear window
      ctx.fillStyle = '#4f6d7d';
      ctx.fillRect(3, -5, 4, 10);
      ctx.fillRect(-8, -5, 3, 10);
      // Roof
      ctx.fillStyle = pal.roof;
      ctx.fillRect(-5, -6, 8, 12);
      // Headlights & taillights
      ctx.fillStyle = '#d9c68b';
      ctx.fillRect(12, -6, 1, 3);
      ctx.fillRect(12, 3, 1, 3);
      ctx.fillStyle = '#b83832';
      ctx.fillRect(-13, -6, 1, 3);
      ctx.fillRect(-13, 3, 1, 3);
      ctx.restore();
      break;
    }
    case 'ambulance': {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(prop.angle);
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.fillRect(-15, -8, 31, 18);
      ctx.fillStyle = '#181c22';
      ctx.fillRect(-16, -9, 32, 18);
      ctx.fillStyle = '#d6dedc';
      ctx.fillRect(-15, -8, 30, 16);
      ctx.fillStyle = '#c43b33';
      ctx.fillRect(-15, -2, 22, 4);
      ctx.fillRect(-8, -5, 4, 10); // roof red cross
      ctx.fillStyle = '#4c6d80';
      ctx.fillRect(7, -6, 4, 12);
      // Lightbar flash
      ctx.fillStyle = Math.sin(animTimeSec * 4) > 0 ? '#5ba8e6' : '#3a668a';
      ctx.fillRect(4, -5, 2, 4);
      ctx.fillStyle = Math.sin(animTimeSec * 4) < 0 ? '#eb594e' : '#8a342e';
      ctx.fillRect(4, 1, 2, 4);
      ctx.restore();
      break;
    }
    case 'truck': {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(prop.angle);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(-16, -8, 33, 18);
      ctx.fillStyle = '#15191c';
      ctx.fillRect(-17, -9, 34, 18);
      // Cargo tarp
      ctx.fillStyle = '#4e5942';
      ctx.fillRect(-16, -8, 22, 16);
      ctx.fillStyle = '#3b4532';
      ctx.fillRect(-12, -8, 2, 16);
      ctx.fillRect(-4, -8, 2, 16);
      // Olive cab
      ctx.fillStyle = '#5c6b4d';
      ctx.fillRect(6, -7, 10, 14);
      ctx.fillStyle = '#475f6e';
      ctx.fillRect(10, -5, 4, 10);
      ctx.restore();
      break;
    }
    case 'tree': {
      const sizeBoost = prop.colorVariant % 2 === 0 ? 0 : 2;
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.fillRect(sx - 8, sy + 2, 16, 8);
      // Bark trunk
      ctx.fillStyle = '#473021';
      ctx.fillRect(sx - 2, sy, 5, 7);
      // Dark leaf crown
      ctx.fillStyle = '#172719';
      ctx.fillRect(sx - 9 - sizeBoost, sy - 12, 18 + sizeBoost * 2, 13);
      ctx.fillStyle = '#253d24';
      ctx.fillRect(sx - 8 - sizeBoost, sy - 11, 16 + sizeBoost * 2, 10);
      ctx.fillStyle = '#345732';
      ctx.fillRect(sx - 6, sy - 10, 11, 6);
      ctx.fillRect(sx - 2, sy - 13, 6, 3);
      ctx.fillStyle = '#487344';
      ctx.fillRect(sx - 4, sy - 9, 5, 3);
      break;
    }
    case 'bush': {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(sx - 5, sy + 2, 10, 3);
      ctx.fillStyle = '#1d2e1c';
      ctx.fillRect(sx - 5, sy - 4, 10, 7);
      ctx.fillStyle = '#2f4a2c';
      ctx.fillRect(sx - 4, sy - 3, 8, 5);
      ctx.fillStyle = '#42663c';
      ctx.fillRect(sx - 2, sy - 3, 4, 2);
      break;
    }
    case 'lamp': {
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(sx - 3, sy + 4, 6, 3);
      ctx.fillStyle = '#22282e';
      ctx.fillRect(sx - 1, sy - 12, 2, 17);
      ctx.fillRect(sx - 2, sy + 3, 4, 3);
      ctx.fillStyle = '#3c4652';
      ctx.fillRect(sx - 3, sy - 13, 6, 3);
      ctx.fillStyle = '#ffe599';
      ctx.fillRect(sx - 2, sy - 11, 4, 2);
      break;
    }
    case 'bed': {
      ctx.fillStyle = '#1f2329';
      ctx.fillRect(sx - 7, sy - 9, 14, 18);
      ctx.fillStyle = '#48525e';
      ctx.fillRect(sx - 6, sy - 8, 12, 16);
      ctx.fillStyle = '#d4ccb8'; // pillow
      ctx.fillRect(sx - 5, sy - 7, 10, 4);
      ctx.fillStyle = prop.colorVariant % 2 === 0 ? '#5c6e59' : '#634d44';
      ctx.fillRect(sx - 5, sy - 2, 10, 9);
      break;
    }
    case 'table': {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(sx - 9, sy - 4, 18, 11);
      // Chairs
      ctx.fillStyle = '#4a3525';
      ctx.fillRect(sx - 6, sy - 8, 4, 2);
      ctx.fillRect(sx + 2, sy - 8, 4, 2);
      // Table surface
      ctx.fillStyle = '#2e1f14';
      ctx.fillRect(sx - 9, sy - 6, 18, 11);
      ctx.fillStyle = '#735036';
      ctx.fillRect(sx - 8, sy - 5, 16, 9);
      ctx.fillStyle = '#8c6444';
      ctx.fillRect(sx - 7, sy - 4, 14, 2);
      break;
    }
    case 'sofa': {
      ctx.fillStyle = '#2b1e1c';
      ctx.fillRect(sx - 10, sy - 5, 20, 10);
      ctx.fillStyle = '#6e3d36';
      ctx.fillRect(sx - 9, sy - 4, 18, 8);
      ctx.fillStyle = '#8a4f46';
      ctx.fillRect(sx - 7, sy - 1, 6, 4);
      ctx.fillRect(sx + 1, sy - 1, 6, 4);
      break;
    }
    case 'med_cabinet': {
      ctx.fillStyle = '#263033';
      ctx.fillRect(sx - 7, sy - 5, 14, 10);
      ctx.fillStyle = '#9aa8ab';
      ctx.fillRect(sx - 6, sy - 4, 12, 8);
      ctx.fillStyle = '#537687';
      ctx.fillRect(sx - 5, sy - 3, 4, 6);
      ctx.fillRect(sx + 1, sy - 3, 4, 6);
      ctx.fillStyle = '#c43b33';
      ctx.fillRect(sx - 1, sy - 1, 2, 2);
      break;
    }
    case 'crate_stack': {
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(sx - 8, sy - 3, 16, 10);
      ctx.fillStyle = '#2e2b21';
      ctx.fillRect(sx - 8, sy - 7, 16, 12);
      ctx.fillStyle = '#635c42';
      ctx.fillRect(sx - 7, sy - 6, 8, 7);
      ctx.fillStyle = '#7d7352';
      ctx.fillRect(sx + 1, sy - 4, 6, 7);
      break;
    }
  }
}

export function drawBaseStation(
  ctx: CanvasRenderingContext2D,
  st: BaseStationProp,
  level: number,
  isNear: boolean,
  animTimeSec: number,
): void {
  const sx = Math.round(st.x);
  const sy = Math.round(st.y);

  // Subtle floor pad beneath machine
  ctx.fillStyle = isNear ? 'rgba(222, 166, 62, 0.20)' : 'rgba(18, 23, 28, 0.45)';
  ctx.fillRect(sx - 16, sy - 12, 32, 24);
  if (isNear) {
    ctx.strokeStyle = '#e0a944';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx - 15.5, sy - 11.5, 31, 23);
  }

  switch (st.id) {
    case 'stash': {
      // Armoured steel locker + gun rack
      ctx.fillStyle = '#15191f';
      ctx.fillRect(sx - 12, sy - 10, 24, 18);
      ctx.fillStyle = '#4e5963';
      ctx.fillRect(sx - 11, sy - 9, 22, 16);
      ctx.fillStyle = '#687785';
      ctx.fillRect(sx - 10, sy - 8, 10, 14);
      ctx.fillStyle = '#2d353d';
      ctx.fillRect(sx + 2, sy - 8, 8, 14);
      // Safe combo dial & status LED
      ctx.fillStyle = '#d4a644';
      ctx.fillRect(sx - 4, sy - 2, 3, 3);
      ctx.fillStyle = Math.sin(animTimeSec * 3) > 0 ? '#57d17c' : '#2f7846';
      ctx.fillRect(sx + 4, sy - 6, 2, 2);
      break;
    }
    case 'workbench': {
      // Heavy steel-topped crafting bench + pegboard & desk lamp
      ctx.fillStyle = '#1a1512';
      ctx.fillRect(sx - 13, sy - 9, 26, 17);
      ctx.fillStyle = '#5c412d';
      ctx.fillRect(sx - 12, sy - 8, 24, 6); // back pegboard
      ctx.fillStyle = '#8b99a6';
      ctx.fillRect(sx - 10, sy - 6, 1, 3);
      ctx.fillRect(sx - 7, sy - 7, 2, 4);
      ctx.fillRect(sx - 3, sy - 6, 1, 3);
      ctx.fillStyle = '#78573c';
      ctx.fillRect(sx - 12, sy - 2, 24, 9);
      // Blueprint paper + vise + warm worklamp
      ctx.fillStyle = '#3f6a8c';
      ctx.fillRect(sx - 9, sy, 8, 5);
      ctx.fillStyle = '#a6c6de';
      ctx.fillRect(sx - 8, sy + 1, 5, 1);
      ctx.fillStyle = '#f5ca69';
      ctx.fillRect(sx + 7, sy - 7, 3, 2);
      break;
    }
    case 'medbay': {
      // Clinic bed + vitals monitor + illuminated cross
      ctx.fillStyle = '#182124';
      ctx.fillRect(sx - 13, sy - 9, 26, 17);
      ctx.fillStyle = '#bfd1cf';
      ctx.fillRect(sx - 12, sy - 6, 16, 12);
      ctx.fillStyle = '#c43b33';
      ctx.fillRect(sx - 6, sy - 3, 4, 6);
      ctx.fillRect(sx - 7, sy - 2, 6, 4);
      // Vitals CRT monitor on side stand
      ctx.fillStyle = '#2d373d';
      ctx.fillRect(sx + 5, sy - 8, 7, 9);
      ctx.fillStyle = '#172e26';
      ctx.fillRect(sx + 6, sy - 7, 5, 5);
      const pulseX = Math.floor((animTimeSec * 5) % 5);
      ctx.fillStyle = '#4ee087';
      ctx.fillRect(sx + 6 + pulseX, sy - 5, 1, 2);
      break;
    }
    case 'generator': {
      // Diesel generator unit with vibration & hazard yellow trim
      const vib = level >= 1 && Math.sin(animTimeSec * 40) > 0.3 ? 1 : 0;
      ctx.fillStyle = '#14171a';
      ctx.fillRect(sx - 12, sy - 9 + vib, 24, 17);
      ctx.fillStyle = '#785a27';
      ctx.fillRect(sx - 11, sy - 8 + vib, 22, 15);
      ctx.fillStyle = '#d19a38';
      ctx.fillRect(sx - 11, sy - 8 + vib, 22, 3);
      ctx.fillStyle = '#2b3238';
      ctx.fillRect(sx - 8, sy - 3 + vib, 10, 7);
      ctx.fillStyle = '#53606b';
      for (let gx = -7; gx <= 0; gx += 2) ctx.fillRect(sx + gx, sy - 2 + vib, 1, 5);
      ctx.fillStyle = Math.sin(animTimeSec * 6) > 0 ? '#ff9f40' : '#a85a1c';
      ctx.fillRect(sx + 6, sy - 3 + vib, 3, 3);
      break;
    }
    case 'radio': {
      // Tactical comms rack + glowing dual CRTs
      ctx.fillStyle = '#13181e';
      ctx.fillRect(sx - 12, sy - 9, 24, 17);
      ctx.fillStyle = '#3d4954';
      ctx.fillRect(sx - 11, sy - 8, 22, 15);
      ctx.fillStyle = '#1b2b38';
      ctx.fillRect(sx - 9, sy - 6, 8, 6);
      ctx.fillRect(sx + 1, sy - 6, 8, 6);
      // Oscilloscope wave
      const wave = Math.sin(animTimeSec * 8) > 0 ? 1 : 0;
      ctx.fillStyle = '#57c99f';
      ctx.fillRect(sx - 8, sy - 4 + wave, 6, 1);
      ctx.fillStyle = '#e0a944';
      ctx.fillRect(sx + 2, sy - 3, 6, 1);
      // Tall antenna LED
      ctx.fillStyle = '#75828f';
      ctx.fillRect(sx + 9, sy - 15, 1, 8);
      ctx.fillStyle = Math.sin(animTimeSec * 4) > 0 ? '#eb4c42' : '#5e211d';
      ctx.fillRect(sx + 9, sy - 16, 2, 2);
      break;
    }
    case 'map_gate': {
      // Heavy garage exit gate + corkboard quarantine zone map
      ctx.fillStyle = '#181d21';
      ctx.fillRect(sx - 12, sy - 11, 24, 21);
      ctx.fillStyle = '#4e5861';
      ctx.fillRect(sx - 11, sy - 10, 22, 19);
      ctx.fillStyle = '#6c7782';
      for (let ry = -8; ry <= 4; ry += 4) ctx.fillRect(sx - 10, sy + ry, 20, 2);
      // Corkboard map pinned on left panel
      ctx.fillStyle = '#8f6942';
      ctx.fillRect(sx - 9, sy - 8, 12, 9);
      ctx.fillStyle = '#4e7552';
      ctx.fillRect(sx - 8, sy - 7, 10, 7);
      ctx.fillStyle = '#e34f44';
      ctx.fillRect(sx - 6, sy - 5, 2, 2);
      ctx.fillRect(sx - 2, sy - 3, 2, 2);
      // Green exit beacon
      ctx.fillStyle = Math.sin(animTimeSec * 3.5) > -0.3 ? '#4ee087' : '#266b41';
      ctx.fillRect(sx + 6, sy - 9, 4, 3);
      break;
    }
  }

  // (Hi-DPI pill captions & [E] prompts are drawn razor-sharp in GameRenderer pass)
}
