import type { BaseModuleId, BaseModuleState, ContainerSnapshot } from '../../protocol';
import type { BaseStationProp, BaseWorldProp } from '../../sim';
import { PALETTE } from './palette';

const CAR_PAINTS = ['#566c55', '#4b5e73', '#8c5a3c', '#736f5e'];

export function drawWorldProp(ctx: CanvasRenderingContext2D, prop: BaseWorldProp, timeSec: number): void {
  ctx.save();
  ctx.translate(prop.x, prop.y);
  ctx.rotate(prop.angle);

  switch (prop.kind) {
    case 'car': {
      const paint = CAR_PAINTS[prop.colorVariant % CAR_PAINTS.length];
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.fillRect(-46, -24, 96, 52);
      // Tires
      ctx.fillStyle = '#181c20';
      ctx.fillRect(-34, -25, 16, 5);
      ctx.fillRect(18, -25, 16, 5);
      ctx.fillRect(-34, 20, 16, 5);
      ctx.fillRect(18, 20, 16, 5);
      // Chassis
      ctx.fillStyle = paint;
      ctx.fillRect(-44, -22, 88, 44);
      ctx.fillStyle = '#2d353c';
      ctx.fillRect(-14, -19, 34, 38); // Glass cabin
      ctx.fillStyle = paint;
      ctx.fillRect(-8, -16, 20, 32); // Roof
      // Headlights & tail lights
      ctx.fillStyle = '#c4a962';
      ctx.fillRect(41, -18, 3, 7);
      ctx.fillRect(41, 11, 3, 7);
      ctx.fillStyle = '#99332c';
      ctx.fillRect(-44, -18, 3, 7);
      ctx.fillRect(-44, 11, 3, 7);
      break;
    }

    case 'ambulance': {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(-52, -26, 108, 56);
      ctx.fillStyle = '#181c20';
      ctx.fillRect(-38, -27, 18, 5);
      ctx.fillRect(22, -27, 18, 5);
      ctx.fillRect(-38, 22, 18, 5);
      ctx.fillRect(22, 22, 18, 5);
      // White box body
      ctx.fillStyle = '#c9c6b8';
      ctx.fillRect(-50, -24, 100, 48);
      ctx.fillStyle = '#b33b32';
      ctx.fillRect(-50, -6, 68, 12); // Red stripe
      ctx.fillRect(-24, -14, 16, 28);
      // Windshield + Lightbar
      ctx.fillStyle = '#2b3a42';
      ctx.fillRect(22, -20, 14, 40);
      ctx.fillStyle = '#477696';
      ctx.fillRect(16, -15, 5, 13);
      ctx.fillStyle = '#5ca0bd';
      ctx.fillRect(16, 2, 5, 13);
      break;
    }

    case 'truck': {
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.fillRect(-64, -29, 132, 62);
      ctx.fillStyle = '#181c20';
      ctx.fillRect(-48, -30, 18, 6);
      ctx.fillRect(-18, -30, 18, 6);
      ctx.fillRect(28, -30, 18, 6);
      ctx.fillRect(-48, 24, 18, 6);
      ctx.fillRect(-18, 24, 18, 6);
      ctx.fillRect(28, 24, 18, 6);
      // Cargo canvas tarp
      ctx.fillStyle = '#4f5945';
      ctx.fillRect(-62, -26, 86, 52);
      ctx.fillStyle = '#3d4535';
      for (let x = -54; x < 18; x += 14) {
        ctx.fillRect(x, -26, 3, 52);
      }
      // Armored Cab
      ctx.fillStyle = '#5c6652';
      ctx.fillRect(26, -24, 34, 48);
      ctx.fillStyle = '#243038';
      ctx.fillRect(42, -20, 10, 40);
      break;
    }

    case 'tree': {
      // Soft dark canopy shadow offset South-East
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.arc(8, 10, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3b2b1e';
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      const darkLeaf = prop.colorVariant % 2 === 0 ? '#1f3620' : '#263b21';
      const midLeaf = prop.colorVariant % 2 === 0 ? '#2b4a2b' : '#34512b';
      const topLeaf = prop.colorVariant % 2 === 0 ? '#3a6136' : '#436636';
      ctx.fillStyle = darkLeaf;
      ctx.beginPath();
      ctx.arc(-14, -10, 26, 0, Math.PI * 2);
      ctx.arc(16, -8, 25, 0, Math.PI * 2);
      ctx.arc(4, 16, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = midLeaf;
      ctx.beginPath();
      ctx.arc(-4, -4, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = topLeaf;
      ctx.beginPath();
      ctx.arc(2, -8, 16, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'bush': {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.arc(3, 4, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#264227';
      ctx.beginPath();
      ctx.arc(-6, -3, 13, 0, Math.PI * 2);
      ctx.arc(7, -1, 12, 0, Math.PI * 2);
      ctx.arc(0, 6, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#355934';
      ctx.beginPath();
      ctx.arc(-2, -3, 9, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'lamp': {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(-4, -2, 12, 12);
      ctx.fillStyle = '#475059';
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d9b45b';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'bed': {
      ctx.fillStyle = '#343c44';
      ctx.fillRect(-18, -30, 36, 60);
      ctx.fillStyle = '#536149';
      ctx.fillRect(-15, -14, 30, 40);
      ctx.fillStyle = '#cbc5b6';
      ctx.fillRect(-13, -27, 26, 12);
      break;
    }

    case 'table': {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(-28, -16, 58, 36);
      ctx.fillStyle = '#69492f';
      ctx.fillRect(-28, -18, 56, 36);
      ctx.fillStyle = '#7d5738';
      ctx.fillRect(-25, -15, 50, 30);
      break;
    }

    case 'sofa': {
      ctx.fillStyle = '#593c34';
      ctx.fillRect(-26, -16, 52, 32);
      ctx.fillStyle = '#6e4c42';
      ctx.fillRect(-22, -10, 44, 24);
      break;
    }

    case 'med_cabinet': {
      ctx.fillStyle = '#9aa8a6';
      ctx.fillRect(-18, -14, 36, 28);
      ctx.fillStyle = '#cbd4dc';
      ctx.fillRect(-15, -11, 30, 22);
      ctx.fillStyle = '#b83c34';
      ctx.fillRect(-2, -7, 4, 14);
      ctx.fillRect(-7, -2, 14, 4);
      break;
    }

    case 'crate_stack': {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(-20, -18, 44, 40);
      ctx.fillStyle = '#5c4b34';
      ctx.fillRect(-20, -20, 38, 36);
      ctx.fillStyle = '#755e40';
      ctx.fillRect(-17, -17, 32, 30);
      ctx.strokeStyle = '#3d301f';
      ctx.lineWidth = 2;
      ctx.strokeRect(-16, -16, 30, 28);
      ctx.beginPath();
      ctx.moveTo(-16, -16);
      ctx.lineTo(14, 12);
      ctx.stroke();
      break;
    }

    case 'rubble_pile': {
      ctx.fillStyle = '#474e54';
      ctx.fillRect(-22, -16, 44, 32);
      ctx.fillStyle = '#616a73';
      ctx.fillRect(-14, -10, 20, 14);
      ctx.fillRect(2, 0, 16, 12);
      break;
    }

    case 'target_dummy': {
      ctx.fillStyle = '#2d3338';
      ctx.fillRect(-10, -20, 20, 40);
      // Silhouette steel frame + armor overlay by armorClass
      const armor = prop.armorClass ?? 0;
      ctx.fillStyle = armor >= 4 ? '#323a42' : armor >= 2 ? '#4d5d43' : '#967c5c';
      ctx.fillRect(-8, -14, 16, 28);
      ctx.fillStyle = '#c45b4d';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#eae2cf';
      ctx.fillRect(-2, -2, 4, 4);
      break;
    }

    case 'hydro_rack': {
      ctx.fillStyle = '#353e45';
      ctx.fillRect(-22, -16, 44, 32);
      ctx.fillStyle = '#3f6e38';
      ctx.fillRect(-19, -12, 38, 10);
      ctx.fillRect(-19, 2, 38, 10);
      ctx.fillStyle = '#5eb854';
      ctx.fillRect(-15, -9, 10, 4);
      ctx.fillRect(2, 4, 12, 5);
      break;
    }

    case 'barrel_fire': {
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.arc(2, 3, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#61382c';
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#261a15';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      const f = Math.sin(timeSec * 14 + prop.x) * 2.2;
      ctx.fillStyle = '#e06928';
      ctx.beginPath();
      ctx.arc(f * 0.4, -1, 8 + f * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f2be52';
      ctx.beginPath();
      ctx.arc(-f * 0.3, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

export function drawContainerProp(
  ctx: CanvasRenderingContext2D,
  cont: ContainerSnapshot,
  revealLootHints: boolean,
  near: boolean,
  timeSec: number,
): void {
  ctx.save();
  ctx.translate(cont.x, cont.y);

  const empty = cont.searched && cont.itemCount === 0;
  ctx.globalAlpha = empty ? 0.62 : 1.0;

  if (near) {
    ctx.strokeStyle = cont.locked ? PALETTE.healthWarn : PALETTE.textMain;
    ctx.lineWidth = 2;
    ctx.strokeRect(-22, -22, 44, 44);
  }

  switch (cont.kind) {
    case 'safe': {
      ctx.fillStyle = '#2b3238';
      ctx.fillRect(-18, -18, 36, 36);
      ctx.fillStyle = '#48545e';
      ctx.fillRect(-14, -14, 28, 28);
      ctx.fillStyle = cont.locked ? '#d9a441' : '#59b26a';
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#20262b';
      ctx.fillRect(-2, -2, 4, 4);
      break;
    }
    case 'boss_chest':
    case 'airdrop': {
      const isDrop = cont.kind === 'airdrop';
      ctx.fillStyle = isDrop ? '#3d5239' : '#453d2e';
      ctx.fillRect(-20, -16, 40, 32);
      ctx.fillStyle = isDrop ? '#667a4e' : '#8a6d3b';
      ctx.fillRect(-16, -12, 32, 24);
      if (isDrop && Math.sin(timeSec * 6) > 0) {
        ctx.fillStyle = '#e86838';
        ctx.beginPath();
        ctx.arc(14, -10, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'med': {
      ctx.fillStyle = '#99342d';
      ctx.fillRect(-14, -11, 28, 22);
      ctx.fillStyle = '#e0dbd0';
      ctx.fillRect(-2, -6, 4, 12);
      ctx.fillRect(-6, -2, 12, 4);
      break;
    }
    case 'death_bag': {
      ctx.fillStyle = '#5e4631';
      ctx.beginPath();
      ctx.ellipse(0, 0, 16, 11, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8f5238';
      ctx.beginPath();
      ctx.arc(-8, -3, 6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'armory':
    case 'industrial': {
      ctx.fillStyle = cont.kind === 'armory' ? '#3f4c3d' : '#46525c';
      ctx.fillRect(-16, -15, 32, 30);
      ctx.fillStyle = cont.kind === 'armory' ? '#586954' : '#5e6d7a';
      ctx.fillRect(-12, -11, 24, 22);
      break;
    }
    default: { // 'kitchen' and wooden crates
      ctx.fillStyle = '#5c4932';
      ctx.fillRect(-16, -14, 32, 28);
      ctx.fillStyle = '#7c6242';
      ctx.fillRect(-13, -11, 26, 22);
      ctx.fillStyle = '#382c1d';
      ctx.fillRect(-13, -1, 26, 3);
      break;
    }
  }

  if (cont.locked) {
    ctx.fillStyle = '#c9433a';
    ctx.fillRect(8, -18, 9, 9);
  } else if (revealLootHints && !cont.searched && cont.itemCount > 0) {
    ctx.fillStyle = '#d9a441';
    ctx.beginPath();
    ctx.arc(14, -14, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawBunkerStation(
  ctx: CanvasRenderingContext2D,
  st: BaseStationProp,
  modules: Record<BaseModuleId, BaseModuleState> | null,
  powerRunning: boolean,
  near: boolean,
  timeSec: number,
): void {
  ctx.save();
  ctx.translate(st.x, st.y);

  const modId = (st.id === 'stash' ? 'stash_vault' : st.id) as BaseModuleId;
  const mod = modules && modId in modules ? modules[modId] : null;
  const built = mod ? mod.level > 0 : true;
  const destroyed = mod?.destroyed ?? false;

  if (near) {
    ctx.strokeStyle = PALETTE.bunkerHazard;
    ctx.lineWidth = 2;
    ctx.strokeRect(-26, -26, 52, 52);
  }

  if (st.id.startsWith('rubble_')) {
    ctx.fillStyle = '#575e66';
    ctx.fillRect(-20, -18, 40, 36);
    ctx.fillStyle = '#915238';
    ctx.fillRect(-16, -4, 32, 4);
    ctx.restore();
    return;
  }

  if (!built) {
    // Blueprint / tarped empty bay
    ctx.strokeStyle = 'rgba(153, 163, 173, 0.55)';
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(-18, -18, 36, 36);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(66, 77, 88, 0.45)';
    ctx.fillRect(-14, -14, 28, 28);
    ctx.restore();
    return;
  }

  switch (st.id) {
    case 'stash':
      ctx.fillStyle = '#2d3740';
      ctx.fillRect(-20, -20, 40, 40);
      ctx.fillStyle = '#4c5966';
      ctx.fillRect(-15, -15, 30, 30);
      ctx.fillStyle = '#d9a441';
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'workbench':
    case 'gunsmith':
      ctx.fillStyle = '#5e422b';
      ctx.fillRect(-22, -16, 44, 32);
      ctx.fillStyle = '#434b54';
      ctx.fillRect(-16, -10, 32, 8);
      ctx.fillStyle = '#a3aeb8';
      ctx.fillRect(-8, 2, 16, 6);
      break;
    case 'generator':
      ctx.fillStyle = '#474f57';
      ctx.fillRect(-20, -18, 40, 36);
      ctx.fillStyle = '#9c3a2f';
      ctx.fillRect(-16, -14, 24, 18);
      ctx.fillStyle = powerRunning ? '#59b26a' : '#73423b';
      ctx.beginPath();
      ctx.arc(13, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'radio':
      ctx.fillStyle = '#384238';
      ctx.fillRect(-20, -16, 40, 32);
      ctx.fillStyle = '#202621';
      ctx.fillRect(-14, -10, 18, 12);
      ctx.fillStyle = Math.sin(timeSec * 4) > 0 ? '#59b26a' : '#335c3b';
      ctx.fillRect(-11, -7, 10, 6);
      ctx.fillStyle = '#d9a441';
      ctx.fillRect(8, -8, 6, 6);
      break;
    case 'tailor':
      ctx.fillStyle = '#694e36';
      ctx.fillRect(-20, -16, 40, 32);
      ctx.fillStyle = '#4b5944';
      ctx.fillRect(-12, -11, 24, 22);
      break;
    case 'medbay':
      ctx.fillStyle = '#738280';
      ctx.fillRect(-20, -18, 40, 36);
      ctx.fillStyle = '#cfd8dc';
      ctx.fillRect(-16, -14, 32, 28);
      ctx.fillStyle = '#b83c34';
      ctx.fillRect(-2, -8, 4, 16);
      ctx.fillRect(-8, -2, 16, 4);
      break;
    case 'water_filter':
    case 'air_scrubber':
      ctx.fillStyle = '#3f505c';
      ctx.fillRect(-18, -18, 36, 36);
      ctx.fillStyle = '#628599';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'greenhouse':
      ctx.fillStyle = '#384038';
      ctx.fillRect(-20, -16, 40, 32);
      ctx.fillStyle = '#4d8c45';
      ctx.fillRect(-15, -11, 30, 22);
      break;
    case 'shooting_range':
      ctx.fillStyle = '#36424a';
      ctx.fillRect(-18, -16, 36, 32);
      ctx.fillStyle = '#d9a441';
      ctx.fillRect(-12, -10, 24, 12);
      break;
    case 'map_gate':
      ctx.fillStyle = '#363f47';
      ctx.fillRect(-20, -16, 40, 32);
      ctx.fillStyle = '#7a6845';
      ctx.fillRect(-15, -11, 30, 22);
      ctx.fillStyle = '#c9433a';
      ctx.fillRect(-4, -3, 6, 6);
      break;
  }

  if (destroyed) {
    ctx.strokeStyle = '#c9433a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-16, -16);
    ctx.lineTo(16, 16);
    ctx.moveTo(16, -16);
    ctx.lineTo(-16, 16);
    ctx.stroke();
  }

  ctx.restore();
}
