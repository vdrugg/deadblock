import type { EnemyKind } from '../../protocol';

export interface SurvivorDrawParams {
  x: number;
  y: number;
  aimAngle: number;
  moving: boolean;
  sneaking: boolean;
  downed: boolean;
  dead: boolean;
  armorId: string | null;
  heldWeaponId: string | null;
  reloading: boolean;
  recoil: number; // 0..1
  meleeSwingTimer: number; // >0 if mid-swing
  playerIndex: number; // 0..3
  name: string;
  isMe: boolean;
  hp: number;
  maxHp: number;
  animTimeSec: number;
  showOverheadName: boolean;
}

const SQUAD_ACCENTS = [
  { coat: '#4f6845', coatHi: '#6b8c5e', band: '#d6a442' }, // Player 1 Olive + Gold scarf
  { coat: '#3f5a75', coatHi: '#5a7ea3', band: '#6bc4d9' }, // Player 2 Cobalt + Cyan scarf
  { coat: '#6e523a', coatHi: '#947052', band: '#e07a3b' }, // Player 3 Russet + Orange scarf
  { coat: '#594866', coatHi: '#7a638c', band: '#cf74b6' }, // Player 4 Charcoal-Plum + Rose scarf
];

function drawPixelRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export function drawHeldWeapon(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  angle: number,
  weaponId: string | null,
  recoil: number,
  swingTimer: number,
): void {
  if (!weaponId) return;
  ctx.save();
  let drawAngle = angle;
  if (swingTimer > 0 && (weaponId === 'knife' || weaponId === 'crowbar')) {
    drawAngle += Math.sin(swingTimer * 18) * 1.15;
  }
  ctx.translate(Math.round(sx), Math.round(sy));
  ctx.rotate(drawAngle);
  const kick = Math.round(recoil * 3);

  // Hand holding grip
  ctx.fillStyle = '#cfa078';
  ctx.fillRect(3 - kick, -1, 3, 2);

  if (weaponId === 'aksu') {
    // Wood stock stub
    drawPixelRect(ctx, 1 - kick, -2, 3, 3, '#6e3f20');
    // Stamped receiver
    drawPixelRect(ctx, 3 - kick, -2, 8, 3, '#222830');
    drawPixelRect(ctx, 4 - kick, -2, 6, 1, '#586473');
    // Orange curved bakelite mag sticking out bottom-side
    drawPixelRect(ctx, 6 - kick, 1, 3, 3, '#c86826');
    // Wooden handguard & steel barrel + booster
    drawPixelRect(ctx, 9 - kick, -2, 4, 2, '#91552e');
    drawPixelRect(ctx, 13 - kick, -1, 3, 1, '#1a2026');
    drawPixelRect(ctx, 15 - kick, -2, 2, 2, '#3d4754');
  } else if (weaponId === 'shotgun') {
    // Long walnut stock
    drawPixelRect(ctx, 1 - kick, -2, 4, 3, '#7d4b2b');
    // Action + pump
    drawPixelRect(ctx, 4 - kick, -2, 7, 3, '#2d353e');
    drawPixelRect(ctx, 10 - kick, -1, 4, 2, '#915936');
    // Long heavy barrel
    drawPixelRect(ctx, 10 - kick, -2, 7, 1, '#667585');
  } else if (weaponId === 'pp_kedr') {
    drawPixelRect(ctx, 2 - kick, -2, 7, 3, '#2a313a');
    drawPixelRect(ctx, 3 - kick, -2, 5, 1, '#637180');
    // Stick mag
    drawPixelRect(ctx, 5 - kick, 1, 2, 3, '#1e232a');
    // Short stub barrel
    drawPixelRect(ctx, 9 - kick, -1, 3, 1, '#4c5763');
  } else if (weaponId === 'silenced_pistol') {
    drawPixelRect(ctx, 3 - kick, -1, 5, 2, '#45505e');
    // Long matte suppressor
    drawPixelRect(ctx, 8 - kick, -2, 6, 3, '#1f252b');
    drawPixelRect(ctx, 9 - kick, -2, 4, 1, '#3d4854');
  } else if (weaponId === 'pistol') {
    drawPixelRect(ctx, 3 - kick, -1, 6, 2, '#5a6675');
    drawPixelRect(ctx, 4 - kick, -1, 4, 1, '#98a6b5');
  } else if (weaponId === 'crowbar') {
    drawPixelRect(ctx, 4, -1, 9, 2, '#b8352c');
    drawPixelRect(ctx, 5, -1, 7, 1, '#dc5a4e');
    drawPixelRect(ctx, 12, -2, 2, 3, '#ced8e2');
  } else if (weaponId === 'knife') {
    drawPixelRect(ctx, 4, -1, 2, 2, '#5c3c24');
    drawPixelRect(ctx, 6, -1, 5, 1, '#cbd6e0');
    drawPixelRect(ctx, 10, -1, 2, 1, '#eef3f7');
  }

  ctx.restore();
}

export function drawSurvivorSprite(ctx: CanvasRenderingContext2D, p: SurvivorDrawParams): void {
  const sx = Math.round(p.x);
  const sy = Math.round(p.y);
  const palette = SQUAD_ACCENTS[Math.abs(p.playerIndex) % SQUAD_ACCENTS.length];
  const facingNorth = Math.sin(p.aimAngle) < -0.38;
  const facingLeft = Math.cos(p.aimAngle) < 0;

  if (p.dead) {
    // Fallen survivor outline
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(sx - 7, sy - 2, 14, 5);
    drawPixelRect(ctx, sx - 6, sy - 2, 11, 4, '#242b30');
    drawPixelRect(ctx, sx - 5, sy - 1, 7, 3, palette.coat);
    drawPixelRect(ctx, sx + 2, sy - 1, 3, 3, '#6b655e');
    return;
  }

  if (p.downed) {
    const pulse = Math.sin(p.animTimeSec * 6) > 0;
    ctx.fillStyle = 'rgba(0,0,0,0.48)';
    ctx.fillRect(sx - 7, sy - 2, 15, 5);
    drawPixelRect(ctx, sx - 6, sy - 3, 9, 4, palette.coat);
    drawPixelRect(ctx, sx + 3, sy - 3, 4, 4, '#d1a47b');
    ctx.fillStyle = pulse ? '#e5534b' : '#9c2d27';
    ctx.font = 'bold 6px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SOS', sx, sy - 6);
    return;
  }

  const walkCycle = p.moving ? p.animTimeSec * (p.sneaking ? 6.5 : 10.5) : 0;
  const stepL = p.moving ? Math.round(Math.sin(walkCycle) * 2) : 0;
  const stepR = p.moving ? Math.round(-Math.sin(walkCycle) * 2) : 0;
  const bob = p.moving ? (Math.abs(stepL) > 1 ? -1 : 0) : 0;
  const crouchOff = p.sneaking ? 2 : 0;

  // Ground contact shadow
  ctx.fillStyle = 'rgba(0,0,0,0.44)';
  ctx.fillRect(sx - 6, sy + 5, 12, 4);

  // Legs & heavy boots
  drawPixelRect(ctx, sx - 4, sy + 2 + crouchOff + Math.max(-1, stepL), 3, 5 - crouchOff / 2, '#1f262e');
  drawPixelRect(ctx, sx + 1, sy + 2 + crouchOff + Math.max(-1, stepR), 3, 5 - crouchOff / 2, '#1a2027');
  drawPixelRect(ctx, sx - 4, sy + 6 + stepL * 0.5, 3, 2, '#12161a');
  drawPixelRect(ctx, sx + 1, sy + 6 + stepR * 0.5, 3, 2, '#12161a');

  const bodyY = sy - 5 + bob + crouchOff;

  // Outline silhouette behind torso & head
  drawPixelRect(ctx, sx - 6, bodyY - 6, 12, 14, '#0f1317');

  // Backpack peeking slightly if facing away or sideways
  if (facingNorth) {
    drawPixelRect(ctx, sx - 4, bodyY - 1, 8, 7, '#4f4635');
    drawPixelRect(ctx, sx - 3, bodyY, 6, 5, '#695d46');
  }

  // Torso jacket + tactical armor overlay
  drawPixelRect(ctx, sx - 5, bodyY, 10, 7, palette.coat);
  drawPixelRect(ctx, sx - 4, bodyY, 8, 2, palette.coatHi);
  if (p.armorId === 'vest') {
    drawPixelRect(ctx, sx - 4, bodyY + 1, 8, 5, '#2b3640');
    drawPixelRect(ctx, sx - 3, bodyY + 2, 6, 1, '#485969');
    drawPixelRect(ctx, sx - 3, bodyY + 4, 6, 1, '#485969');
  } else if (p.armorId === 'jacket') {
    drawPixelRect(ctx, sx - 4, bodyY + 1, 8, 5, '#597546');
    drawPixelRect(ctx, sx, bodyY + 1, 1, 5, '#3b4f2f');
  }

  // Squad collar/scarf accent
  drawPixelRect(ctx, sx - 4, bodyY - 1, 8, 2, palette.band);

  // Head + hood/cap + directional face/eyes
  const headY = bodyY - 5;
  drawPixelRect(ctx, sx - 4, headY, 8, 6, '#383f47'); // dark cap/hood
  drawPixelRect(ctx, sx - 3, headY, 6, 2, palette.coatHi); // hood top highlight

  if (!facingNorth) {
    // Skin face
    drawPixelRect(ctx, sx - 3, headY + 2, 6, 4, '#d8aa80');
    drawPixelRect(ctx, sx - 3, headY + 5, 6, 1, '#b5845d');
    const eyeShift = facingLeft ? -1 : 1;
    drawPixelRect(ctx, sx - 2 + eyeShift, headY + 3, 1, 1, '#14181f');
    drawPixelRect(ctx, sx + 1 + eyeShift, headY + 3, 1, 1, '#14181f');
  } else {
    // Hooded back of head
    drawPixelRect(ctx, sx - 3, headY + 1, 6, 4, palette.coat);
  }

  // Held weapon in front/side
  const handY = bodyY + 3;
  drawHeldWeapon(ctx, sx + (facingLeft ? -2 : 2), handY, p.aimAngle, p.heldWeaponId, p.recoil, p.meleeSwingTimer);

  // Reloading bar over head
  if (p.reloading) {
    const pct = 0.5 + 0.5 * Math.sin(p.animTimeSec * 8);
    drawPixelRect(ctx, sx - 8, headY - 5, 16, 3, '#101418');
    drawPixelRect(ctx, sx - 7, headY - 4, Math.round(14 * pct), 1, '#e6b245');
  }

  if (p.showOverheadName && !p.isMe && p.hp < p.maxHp) {
    drawPixelRect(ctx, sx - 8, headY - 5, 16, 3, '#111519');
    drawPixelRect(ctx, sx - 7, headY - 4, Math.max(1, Math.round((14 * p.hp) / Math.max(1, p.maxHp))), 1, '#58b368');
  }
}

export interface EnemyDrawParams {
  kind: EnemyKind;
  x: number;
  y: number;
  angle: number;
  moving: boolean;
  hp: number;
  maxHp: number;
  alert: string;
  animTimeSec: number;
}

export function drawEnemySprite(ctx: CanvasRenderingContext2D, e: EnemyDrawParams): void {
  const sx = Math.round(e.x);
  const sy = Math.round(e.y);
  const dirX = Math.cos(e.angle);
  const dirY = Math.sin(e.angle);
  const facingLeft = dirX < 0;
  const chasing = e.alert === 'chase';
  const cycle = e.moving ? e.animTimeSec * (e.kind === 'runner' ? 14 : 7.5) : e.animTimeSec * 1.5;
  const stride = e.moving ? Math.round(Math.sin(cycle) * 2) : 0;
  const bob = e.moving ? (Math.abs(stride) > 1 ? -1 : 0) : 0;

  if (e.kind === 'beast') {
    // Elongated quadruped mutant hound rotated cleanly along direction!
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(sx - 7, sy + 2, 14, 5);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(e.angle);
    const lShift = e.moving ? Math.round(Math.sin(cycle) * 2) : 0;
    // 4 splayed legs
    drawPixelRect(ctx, -6 + lShift, -6, 3, 3, '#2c221d');
    drawPixelRect(ctx, -6 - lShift, 3, 3, 3, '#2c221d');
    drawPixelRect(ctx, 2 - lShift, -6, 3, 3, '#3b2e26');
    drawPixelRect(ctx, 2 + lShift, 3, 3, 3, '#3b2e26');
    // Outline + Muscular body
    drawPixelRect(ctx, -8, -4, 15, 8, '#14100e');
    drawPixelRect(ctx, -7, -3, 12, 6, '#4f3a2f');
    drawPixelRect(ctx, -5, -2, 8, 4, '#6b4f3e');
    // Spine ridges
    drawPixelRect(ctx, -5, -1, 2, 2, '#2d211b');
    drawPixelRect(ctx, -1, -1, 2, 2, '#2d211b');
    // Elongated head & white fangs
    drawPixelRect(ctx, 4, -3, 6, 6, '#3e2d24');
    drawPixelRect(ctx, 9, -2, 2, 1, '#e8dfd1');
    drawPixelRect(ctx, 9, 1, 2, 1, '#e8dfd1');
    // Glowing yellow-amber predator eyes
    drawPixelRect(ctx, 7, -2, 1, 1, '#f2b735');
    drawPixelRect(ctx, 7, 1, 1, 1, '#f2b735');
    ctx.restore();
  } else if (e.kind === 'mutant') {
    // Hulking 26px heavy brute with asymmetrical mutated crushing arm + bone spikes
    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.fillRect(sx - 9, sy + 6, 18, 6);
    const by = sy - 7 + bob;
    // Heavy legs
    drawPixelRect(ctx, sx - 6, sy + 2 + stride, 5, 6, '#1f231e');
    drawPixelRect(ctx, sx + 1, sy + 2 - stride, 5, 6, '#1a1e19');
    // Outline + Massive torso
    drawPixelRect(ctx, sx - 9, by - 5, 18, 16, '#121512');
    drawPixelRect(ctx, sx - 8, by, 16, 10, '#495443');
    drawPixelRect(ctx, sx - 6, by + 1, 11, 5, '#66755d');
    // Crimson exposed muscle + chitin shoulder plates
    drawPixelRect(ctx, sx - 7, by + 2, 4, 6, '#7a3532');
    drawPixelRect(ctx, sx + 4, by - 1, 6, 9, '#394235'); // giant right club arm
    drawPixelRect(ctx, sx + 5, by + 6, 5, 4, '#6e2d2b'); // bloody fist
    // Bone spikes on shoulders
    drawPixelRect(ctx, sx - 8, by - 3, 2, 3, '#d4ccb8');
    drawPixelRect(ctx, sx + 6, by - 4, 2, 4, '#d4ccb8');
    // Brutal deformed head & triple glowing amber eyes
    drawPixelRect(ctx, sx - 4, by - 4, 8, 5, '#596150');
    const ex = facingLeft ? -1 : 1;
    drawPixelRect(ctx, sx - 2 + ex, by - 2, 1, 1, '#ff9838');
    drawPixelRect(ctx, sx + 1 + ex, by - 2, 1, 1, '#ff9838');
    drawPixelRect(ctx, sx + ex, by - 3, 1, 1, '#ffd066');
  } else if (e.kind === 'runner') {
    // Lean hunched sprinter with red torn hoodie and bright crimson eyes
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(sx - 5, sy + 5, 10, 4);
    const by = sy - 4 + bob;
    drawPixelRect(ctx, sx - 3, sy + 2 + stride, 2, 5, '#1e2126');
    drawPixelRect(ctx, sx + 1, sy + 2 - stride, 2, 5, '#1a1d22');
    drawPixelRect(ctx, sx - 5, by - 4, 10, 11, '#141215');
    // Torn dark-crimson jacket + pale rib streaks
    drawPixelRect(ctx, sx - 4, by, 8, 6, '#6e2e32');
    drawPixelRect(ctx, sx - 2, by + 1, 4, 3, '#9c4347');
    // Clawed outstretched arms aligned lightly toward aim
    const armDx = Math.round(dirX * 4);
    const armDy = Math.round(dirY * 2);
    drawPixelRect(ctx, sx - 5 + armDx, by + armDy, 3, 2, '#99a89a');
    drawPixelRect(ctx, sx + 2 + armDx, by + armDy, 3, 2, '#99a89a');
    // Head + glowing bright red eyes
    drawPixelRect(ctx, sx - 3, by - 4, 6, 4, '#a2b3a3');
    const ex = facingLeft ? -1 : 1;
    drawPixelRect(ctx, sx - 2 + ex, by - 2, 1, 1, '#ff3b30');
    drawPixelRect(ctx, sx + 1 + ex, by - 2, 1, 1, '#ff3b30');
  } else {
    // 'infected' (Шатун): shambling undead with outstretched zombie arms
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(sx - 5, sy + 5, 10, 4);
    const by = sy - 5 + bob;
    drawPixelRect(ctx, sx - 3, sy + 2 + stride, 3, 5, '#272c33');
    drawPixelRect(ctx, sx + 1, sy + 2 - stride, 3, 5, '#20242a');
    drawPixelRect(ctx, sx - 5, by - 5, 10, 12, '#101417');
    // Tattered olive/grey shirt with dark stains
    drawPixelRect(ctx, sx - 4, by, 8, 7, '#58695e');
    drawPixelRect(ctx, sx - 2, by + 2, 4, 3, '#414f46');
    drawPixelRect(ctx, sx + 1, by + 4, 2, 2, '#692a2a');
    // Characteristic zombie arms reaching out toward player
    const rx = Math.round(dirX * 5);
    const ry = Math.round(dirY * 3);
    drawPixelRect(ctx, sx - 4 + rx, by + 1 + ry, 3, 2, '#7d947b');
    drawPixelRect(ctx, sx + 2 + rx, by + 1 + ry, 3, 2, '#7d947b');
    // Tilted rotting head
    drawPixelRect(ctx, sx - 3, by - 5, 6, 5, '#82997f');
    drawPixelRect(ctx, sx - 2, by - 5, 4, 2, '#3d473c');
    const ex = facingLeft ? -1 : 1;
    drawPixelRect(ctx, sx - 2 + ex, by - 3, 1, 1, chasing ? '#e67835' : '#cbd49c');
    drawPixelRect(ctx, sx + 1 + ex, by - 3, 1, 1, chasing ? '#e67835' : '#cbd49c');
  }

  // Damage HP bar when wounded
  if (e.hp < e.maxHp) {
    const bw = e.kind === 'mutant' ? 20 : 14;
    const bx = sx - Math.round(bw / 2);
    const by = sy - (e.kind === 'mutant' ? 16 : 13);
    drawPixelRect(ctx, bx - 1, by - 1, bw + 2, 3, '#0f1317');
    drawPixelRect(ctx, bx, by, Math.max(1, Math.round((bw * e.hp) / Math.max(1, e.maxHp))), 1, '#d64137');
  }
}

export function drawWorldFlare(ctx: CanvasRenderingContext2D, x: number, y: number, timeSec: number): void {
  const sx = Math.round(x);
  const sy = Math.round(y);
  const flicker = 0.75 + 0.25 * Math.sin(timeSec * 24 + x);

  // Warm ground halo
  const grad = ctx.createRadialGradient(sx, sy, 1, sx, sy, 16 * flicker);
  grad.addColorStop(0, 'rgba(255, 110, 72, 0.55)');
  grad.addColorStop(1, 'rgba(255, 70, 40, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(sx, sy, 16 * flicker, 0, Math.PI * 2);
  ctx.fill();

  // Flare casing + glowing tip
  drawPixelRect(ctx, sx - 3, sy - 1, 6, 2, '#14171c');
  drawPixelRect(ctx, sx - 2, sy - 1, 4, 1, '#cc392f');
  drawPixelRect(ctx, sx + 2, sy - 2, 2, 2, flicker > 0.85 ? '#fff2cc' : '#ff8c42');
}
