import { ITEMS, WeaponVisualFlag, type EnemySnapshot } from '../../protocol';
import { PALETTE } from './palette';

export interface DrawSurvivorOpts {
  x: number;
  y: number;
  aimAngle: number;
  moving: boolean;
  sneaking: boolean;
  sprinting: boolean;
  downed: boolean;
  timeSec: number;
  name: string;
  isMe: boolean;
  hp: number;
  maxHp: number;
  heldWeaponId: string | null;
  wFlags: number;
  armorId: string | null;
  helmetId: string | null;
  maskId: string | null;
  backpackGearId: string | null;
  laserEnd?: { x: number; y: number } | null;
}

const ARMOR_COLORS: Record<string, string> = {
  jacket: '#424d57',
  vest: '#485941',
  plate_carrier: '#7a6c50',
  exo_rig: '#363f47',
};

const PACK_COLORS: Record<string, { fill: string; w: number; h: number }> = {
  pack_scav: { fill: '#755d42', w: 10, h: 16 },
  pack_raid: { fill: '#45543d', w: 12, h: 20 },
  pack_heavy: { fill: '#574c38', w: 15, h: 24 },
};

function drawHeldWeapon(
  ctx: CanvasRenderingContext2D,
  weaponId: string | null,
  wFlags: number,
  isMelee: boolean,
): void {
  if (!weaponId) return;

  if (isMelee) {
    ctx.save();
    ctx.translate(14, 7);
    if (weaponId === 'fire_axe') {
      ctx.fillStyle = '#8f5e36';
      ctx.fillRect(-4, -1.5, 22, 3);
      ctx.fillStyle = '#b53328';
      ctx.fillRect(12, -6, 6, 9);
    } else if (weaponId === 'crowbar') {
      ctx.fillStyle = '#a8322a';
      ctx.fillRect(-3, -1.5, 19, 3);
      ctx.fillStyle = '#c2ccd4';
      ctx.fillRect(14, -3, 4, 5);
    } else {
      ctx.fillStyle = '#5c4430';
      ctx.fillRect(-3, -1.5, 7, 3);
      ctx.fillStyle = '#c4cfd9';
      ctx.fillRect(4, -1, 12, 2);
    }
    ctx.restore();
    return;
  }

  // Long rifles vs compact pistols/SMGs
  const isLong =
    weaponId === 'svd' ||
    weaponId === 'mosin' ||
    weaponId === 'sks' ||
    weaponId === 'akm' ||
    weaponId === 'm4a1' ||
    weaponId === 'shotgun' ||
    weaponId === 'saiga12' ||
    weaponId === 'as_val' ||
    weaponId === 'ppsh41';
  const isPistol =
    weaponId === 'zip_gun' ||
    weaponId === 'pistol' ||
    weaponId === 'silenced_pistol' ||
    weaponId === 'tt33' ||
    weaponId === 'sawed_off';

  const barrelLen = isPistol ? 14 : isLong ? 28 : 21;
  const woodStock = weaponId === 'akm' || weaponId === 'sks' || weaponId === 'ppsh41' || weaponId === 'svd' || weaponId === 'sawed_off';

  ctx.save();
  ctx.translate(10, 4);

  // Rifle wood stock or buttstock
  if (!isPistol) {
    ctx.fillStyle = woodStock ? '#7c4c2b' : '#2a3036';
    ctx.fillRect(-9, -2.5, 9, 5);
  }

  // Receiver
  ctx.fillStyle = '#333a42';
  ctx.fillRect(0, -3, isPistol ? 10 : 15, 6);

  // Barrel & shroud
  ctx.fillStyle = weaponId === 'as_val' || weaponId === 'silenced_pistol' ? '#23282e' : '#535e69';
  ctx.fillRect(isPistol ? 7 : 12, -2, barrelLen - (isPistol ? 7 : 10), weaponId === 'as_val' ? 4.5 : 3.5);

  // Forend / wood handguard / AK curve mag
  if (weaponId === 'akm' || weaponId === 'aksu') {
    ctx.fillStyle = weaponId === 'aksu' ? '#b85a2a' : '#854e2b';
    ctx.fillRect(10, -2.5, 7, 5);
  }
  if (weaponId === 'ppsh41') {
    ctx.fillStyle = '#32383e';
    ctx.beginPath();
    ctx.arc(8, 5, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Attached Suppressor
  if (wFlags & WeaponVisualFlag.SUPPRESSED && weaponId !== 'silenced_pistol' && weaponId !== 'as_val') {
    ctx.fillStyle = '#22272c';
    ctx.fillRect(barrelLen, -2.5, 11, 5);
    ctx.fillStyle = '#3e4752';
    ctx.fillRect(barrelLen + 2, -1.5, 7, 3);
  }

  // Attached Optic housing
  if (wFlags & WeaponVisualFlag.OPTIC) {
    ctx.fillStyle = '#1d2226';
    ctx.fillRect(3, -4.5, 8, 9);
    ctx.fillStyle = '#5c91ab';
    ctx.fillRect(9, -3, 2, 6);
  }

  // Extended mag sticking sideways slightly
  if (wFlags & WeaponVisualFlag.EXT_MAG) {
    ctx.fillStyle = '#99532b';
    ctx.fillRect(6, 2.5, 5, 6);
  }

  // Taclight emitter
  if (wFlags & WeaponVisualFlag.TACLIGHT_ON) {
    ctx.fillStyle = '#e8cf79';
    ctx.fillRect(barrelLen - 2, -4.5, 4, 2);
  }

  ctx.restore();
}

export function drawSurvivor(ctx: CanvasRenderingContext2D, opts: DrawSurvivorOpts): void {
  const { x, y, aimAngle, moving, sneaking, downed, timeSec } = opts;

  // Draw laser sight ray first under operator's hands/weapon tip
  if (!downed && opts.wFlags & WeaponVisualFlag.LASER_ON && opts.laserEnd) {
    ctx.save();
    const gunMuzzleX = x + Math.cos(aimAngle) * 26 - Math.sin(aimAngle) * 4;
    const gunMuzzleY = y + Math.sin(aimAngle) * 26 + Math.cos(aimAngle) * 4;
    ctx.strokeStyle = 'rgba(218, 52, 42, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(gunMuzzleX, gunMuzzleY);
    ctx.lineTo(opts.laserEnd.x, opts.laserEnd.y);
    ctx.stroke();

    ctx.fillStyle = '#ff4b3e';
    ctx.beginPath();
    ctx.arc(opts.laserEnd.x, opts.laserEnd.y, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(x, y);

  // Soft elliptical contact shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.beginPath();
  ctx.ellipse(2, 4, downed ? 18 : 15, downed ? 12 : 15, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.rotate(aimAngle);
  if (sneaking) ctx.scale(0.92, 0.92);
  if (downed) ctx.scale(1.12, 0.85);

  const stride = moving ? Math.sin(timeSec * (opts.sprinting ? 14 : 9)) * 6 : 0;

  // Boots striding
  ctx.fillStyle = '#21262b';
  ctx.fillRect(-5 + stride, -11, 9, 6);
  ctx.fillRect(-5 - stride, 5, 9, 6);

  // Backpack on back (-X side)
  if (opts.backpackGearId && PACK_COLORS[opts.backpackGearId]) {
    const pk = PACK_COLORS[opts.backpackGearId];
    ctx.fillStyle = pk.fill;
    ctx.fillRect(-10 - pk.w * 0.7, -pk.h * 0.5, pk.w, pk.h);
    ctx.fillStyle = '#2d3338';
    ctx.fillRect(-10 - pk.w * 0.3, -pk.h * 0.4, 3, pk.h * 0.8);
  }

  // Shoulders & Armor Rig
  const armorCol = (opts.armorId && ARMOR_COLORS[opts.armorId]) || '#4d5761';
  ctx.fillStyle = armorCol;
  ctx.beginPath();
  ctx.roundRect(-9, -15, 18, 30, 6);
  ctx.fill();

  if (opts.armorId === 'exo_rig') {
    ctx.fillStyle = '#8b96a1';
    ctx.fillRect(-6, -17, 10, 4);
    ctx.fillRect(-6, 13, 10, 4);
  } else if (opts.armorId === 'plate_carrier' || opts.armorId === 'vest') {
    ctx.fillStyle = '#2e352b';
    ctx.fillRect(-5, -10, 12, 20);
  }

  // Hands clasping weapon
  const def = opts.heldWeaponId ? ITEMS[opts.heldWeaponId] : null;
  const isMelee = Boolean(def?.melee) || opts.heldWeaponId === null;
  ctx.fillStyle = '#cba887';
  if (!downed) {
    ctx.beginPath();
    ctx.arc(10, 7, 4, 0, Math.PI * 2);
    ctx.arc(isMelee ? 4 : 15, isMelee ? -8 : 1, 4, 0, Math.PI * 2);
    ctx.fill();
    drawHeldWeapon(ctx, opts.heldWeaponId, opts.wFlags, isMelee);
  }

  // Head / Mask / Helmet
  ctx.fillStyle = '#d4b392';
  ctx.beginPath();
  ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
  ctx.fill();

  if (opts.maskId) {
    // GP-5 rubber gas mask + lenses + snout filter
    ctx.fillStyle = '#6c736f';
    ctx.beginPath();
    ctx.arc(1, 0, 9.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4e6f7d';
    ctx.beginPath();
    ctx.arc(6.5, -3.8, 2.6, 0, Math.PI * 2);
    ctx.arc(6.5, 3.8, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3d5238';
    ctx.fillRect(8, -2.8, 6, 5.6);
  } else {
    // Dark tactical hair
    ctx.fillStyle = '#2d2621';
    ctx.beginPath();
    ctx.arc(-2, 0, 9, Math.PI * 0.5, Math.PI * 1.5);
    ctx.fill();
  }

  if (opts.helmetId === 'cap_kevlar') {
    ctx.fillStyle = '#455440';
    ctx.beginPath();
    ctx.arc(-0.5, 0, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#313d2e';
    ctx.fillRect(5, -6, 6, 12);
  } else if (opts.helmetId === 'helmet_altyn') {
    ctx.fillStyle = '#4f594b';
    ctx.beginPath();
    ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
    ctx.fill();
    // Altyn lowered armored visor slit
    ctx.fillStyle = '#5f695a';
    ctx.fillRect(6, -7, 6, 14);
    ctx.fillStyle = '#171c21';
    ctx.fillRect(10.5, -4.5, 1.5, 9);
  }

  // Jammed bolt smoke wisp
  if (opts.wFlags & WeaponVisualFlag.JAMMED && !downed) {
    ctx.fillStyle = 'rgba(220, 95, 70, 0.78)';
    ctx.beginPath();
    ctx.arc(18, 4 + Math.sin(timeSec * 12) * 2, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Operator nameplate & HP bar above head
  ctx.font = '600 11px monospace';
  ctx.textAlign = 'center';
  const label = downed ? `${opts.name} [РАНЕН]` : opts.name;
  ctx.fillStyle = 'rgba(10, 13, 17, 0.72)';
  const tw = ctx.measureText(label).width + 10;
  ctx.fillRect(-tw * 0.5, -34, tw, 15);
  ctx.fillStyle = downed ? '#d96b59' : opts.isMe ? '#eae2cf' : '#96bfa1';
  ctx.fillText(label, 0, -23);

  if (opts.hp < opts.maxHp) {
    const bw = 34;
    const pct = Math.max(0, Math.min(1, opts.hp / Math.max(1, opts.maxHp)));
    ctx.fillStyle = '#181d22';
    ctx.fillRect(-bw * 0.5, -40, bw, 4);
    ctx.fillStyle = pct > 0.5 ? PALETTE.healthGreen : pct > 0.25 ? PALETTE.healthWarn : PALETTE.healthCrit;
    ctx.fillRect(-bw * 0.5, -40, bw * pct, 4);
  }

  ctx.restore();
}

export function drawEnemy(ctx: CanvasRenderingContext2D, e: EnemySnapshot, timeSec: number): void {
  ctx.save();
  ctx.translate(e.x, e.y);

  const isBoss = e.kind === 'boss_chemist' || e.kind === 'boss_warden';
  const rad =
    e.kind === 'crawler' || e.kind === 'beast'
      ? 13.5
      : e.kind === 'mutant'
        ? 20
        : isBoss
          ? 21
          : 15.5;

  // Boss telegraphed windup danger ring
  if (e.windup) {
    const pulse = 0.45 + 0.35 * Math.sin(timeSec * 24);
    ctx.strokeStyle = e.kind === 'boss_chemist' ? `rgba(145, 201, 62, ${pulse})` : `rgba(218, 66, 52, ${pulse})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 36 + Math.sin(timeSec * 12) * 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(2, 4, rad + 2, rad + 1, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.rotate(e.angle);

  switch (e.kind) {
    case 'crawler': {
      ctx.fillStyle = '#47423c';
      ctx.fillRect(-14, -10, 22, 20);
      ctx.fillStyle = '#736559';
      ctx.beginPath();
      ctx.arc(5, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#635347';
      ctx.fillRect(6, -12, 10, 4);
      ctx.fillRect(6, 8, 10, 4);
      break;
    }

    case 'infected': {
      ctx.fillStyle = '#4c5952';
      ctx.beginPath();
      ctx.roundRect(-8, -14, 16, 28, 5);
      ctx.fill();
      ctx.fillStyle = '#7a8a78';
      ctx.fillRect(4, -13, 10, 5);
      ctx.fillRect(4, 8, 10, 5);
      ctx.beginPath();
      ctx.arc(1, 0, 8.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'runner': {
      ctx.fillStyle = '#753832';
      ctx.beginPath();
      ctx.roundRect(-8, -13, 16, 26, 5);
      ctx.fill();
      ctx.fillStyle = '#b0564b';
      ctx.fillRect(6, -12, 12, 4);
      ctx.fillRect(6, 8, 12, 4);
      ctx.fillStyle = '#876f69';
      ctx.beginPath();
      ctx.arc(2, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d9483b';
      ctx.fillRect(8, -3, 2, 2);
      ctx.fillRect(8, 1, 2, 2);
      break;
    }

    case 'spitter': {
      ctx.fillStyle = '#3d4f38';
      ctx.beginPath();
      ctx.roundRect(-10, -15, 20, 30, 8);
      ctx.fill();
      ctx.fillStyle = '#8cc43d';
      ctx.beginPath();
      ctx.arc(-3, -7, 4.5, 0, Math.PI * 2);
      ctx.arc(-4, 6, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#637d57';
      ctx.beginPath();
      ctx.arc(3, 0, 8.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'beast': {
      ctx.fillStyle = '#523b32';
      ctx.beginPath();
      ctx.ellipse(-2, 0, 15, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#6e4e40';
      ctx.beginPath();
      ctx.arc(10, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e0b341';
      ctx.fillRect(13, -4, 3, 2.5);
      ctx.fillRect(13, 1.5, 3, 2.5);
      break;
    }

    case 'raider': {
      ctx.fillStyle = '#363d45';
      ctx.beginPath();
      ctx.roundRect(-9, -15, 18, 30, 5);
      ctx.fill();
      // Raider AK rifle
      ctx.fillStyle = '#1f2429';
      ctx.fillRect(6, 2, 22, 4);
      ctx.fillStyle = '#734427';
      ctx.fillRect(12, 2, 6, 4);
      // Balaclava head
      ctx.fillStyle = '#24292e';
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cfa885';
      ctx.fillRect(5, -4, 3, 8);
      break;
    }

    case 'mutant': {
      ctx.fillStyle = '#4a4e54';
      ctx.beginPath();
      ctx.roundRect(-13, -19, 26, 38, 8);
      ctx.fill();
      ctx.fillStyle = '#686e75';
      ctx.beginPath();
      ctx.arc(8, -15, 8, 0, Math.PI * 2);
      ctx.arc(8, 15, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#735852';
      ctx.beginPath();
      ctx.arc(4, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'boss_chemist': {
      // Glowing backpack acid vats
      ctx.fillStyle = '#2a382c';
      ctx.fillRect(-16, -15, 10, 30);
      ctx.fillStyle = '#8cc43d';
      ctx.fillRect(-14, -12, 6, 10);
      ctx.fillRect(-14, 2, 6, 10);
      // Heavy hazmat suit
      ctx.fillStyle = '#8c7d3e';
      ctx.beginPath();
      ctx.roundRect(-10, -18, 22, 36, 8);
      ctx.fill();
      ctx.fillStyle = '#2a3036';
      ctx.beginPath();
      ctx.arc(4, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a3e048';
      ctx.fillRect(11, -5, 4, 10);
      break;
    }

    case 'boss_warden': {
      // Armored Depot Juggernaut Exo-Suit
      ctx.fillStyle = '#2f3740';
      ctx.beginPath();
      ctx.roundRect(-13, -21, 26, 42, 7);
      ctx.fill();
      ctx.fillStyle = '#63707d';
      ctx.fillRect(-9, -23, 14, 7);
      ctx.fillRect(-9, 16, 14, 7);
      // Heavy Machine Gun
      ctx.fillStyle = '#1b2024';
      ctx.fillRect(8, 2, 26, 6);
      // Riot helmet
      ctx.fillStyle = '#3d4652';
      ctx.beginPath();
      ctx.arc(3, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#db4439';
      ctx.fillRect(12, -5, 2.5, 10);
      break;
    }
  }

  ctx.restore();

  if (e.hp < e.maxHp || isBoss) {
    const bw = isBoss ? 48 : 30;
    const pct = Math.max(0, Math.min(1, e.hp / Math.max(1, e.maxHp)));
    ctx.fillStyle = 'rgba(14, 17, 21, 0.85)';
    ctx.fillRect(-bw * 0.5, -rad - 12, bw, isBoss ? 6 : 4);
    ctx.fillStyle = isBoss ? '#d9a441' : '#c9433a';
    ctx.fillRect(-bw * 0.5, -rad - 12, bw * pct, isBoss ? 6 : 4);
  }

  ctx.restore();
}
