import {
  ENEMIES,
  ENEMY_HITBOX_BONUS,
  ENEMY_RADIUS,
  HIT_REWIND_MAX_TICKS,
  ITEMS,
  MAP_SIZE,
  PLAYER_RADIUS,
  TILE_SIZE,
  TileKind,
  type InventoryEntry,
  type ItemDef,
  type PlayerProfile,
  type SimEventPayload,
  type TraumaState,
} from '../../protocol';
import type { SimEnemy } from '../ai';
import { countItemInSlots } from '../baseEngine';
import type { Rng } from '../rng';
import {
  applyShotWearAndCheckJam,
  computeArmorPenetratedDamage,
  computeEffectiveWeaponStats,
} from '../weapons';
import { castRayGridDDA, raySegmentCircleHit } from '../vision';

export interface SimPlayerCombat {
  id: number;
  token: string;
  name: string;
  x: number;
  y: number;
  aimAngle: number;
  hp: number;
  maxHp: number;
  activeSlot: 0 | 1 | 2;
  profile: PlayerProfile;
  fireCooldownMs: number;
  meleeCooldownMs: number;
  jamImmunityShots: number;
  kills: number;
  killsByKind: Partial<Record<SimEnemy['kind'], number>>;
  bossKills: number;
  profileDirty: boolean;
}

export interface EnemyPosFrame {
  tick: number;
  pos: Map<number, { x: number; y: number }>;
}

export function getActiveGunEntry(p: SimPlayerCombat): InventoryEntry | null {
  if (p.activeSlot === 0) return p.profile.equipment.primary;
  if (p.activeSlot === 1) return p.profile.equipment.secondary;
  return null;
}

export function countAllAmmoForCaliber(profile: PlayerProfile, ammoItemId: string): number {
  return countItemInSlots(profile.backpack, ammoItemId) + countItemInSlots(profile.belt, ammoItemId);
}

export function findNextCaliberAmmoId(profile: PlayerProfile, caliber: string, currentId: string): string | null {
  const candidates = new Set<string>();
  const scan = (slots: readonly (InventoryEntry | null)[]) => {
    for (const s of slots) {
      if (!s) continue;
      const def = ITEMS[s.itemId];
      if (def?.ammo?.caliber === caliber) candidates.add(def.id);
    }
  };
  scan(profile.backpack);
  scan(profile.belt);
  if (candidates.size === 0) return null;
  const list = [...candidates].sort();
  if (list.length === 1) return list[0] === currentId ? null : list[0];
  const idx = list.indexOf(currentId);
  return list[(idx + 1) % list.length];
}

export function performPlayerMelee(
  p: SimPlayerCombat,
  enemies: SimEnemy[],
  tiles: Uint8Array,
  addNoise: (x: number, y: number, r: number, src: 'self', pid: number) => void,
  emit: (ev: SimEventPayload) => void,
  onEnemyKilled: (enemy: SimEnemy, killer: SimPlayerCombat | null) => void,
): void {
  const mEntry = p.profile.equipment.melee;
  const mDef = (mEntry ? ITEMS[mEntry.itemId]?.melee : undefined) ?? ITEMS.shiv.melee!;
  p.meleeCooldownMs = mDef.cooldownMs;
  addNoise(p.x, p.y, mDef.noisePx, 'self', p.id);
  emit({
    type: 'MELEE_SWING',
    playerId: p.id,
    x: p.x,
    y: p.y,
    angle: p.aimAngle,
    range: mDef.rangePx,
  });

  const halfArc = ((mDef.arcDeg * Math.PI) / 180) * 0.5;
  for (const e of enemies) {
    if (e.hp <= 0) continue;
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    const d = Math.hypot(dx, dy);
    const hitRange = mDef.rangePx + (ENEMIES[e.kind].radiusPx ?? ENEMY_RADIUS);
    if (d > hitRange) continue;
    const ang = Math.atan2(dy, dx);
    let diff = ((ang - p.aimAngle + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) > halfArc && d > PLAYER_RADIUS * 2.2) continue;

    const wall = castRayGridDDA(tiles, p.x, p.y, ang, d, { stopOnBulletBlock: true });
    if (wall.hitWall && wall.dist < d - 12) continue;

    // Backstab bonus if enemy is unaware (patrol/search/investigate from behind)
    let facingDiff = Math.abs((((ang - e.angle + Math.PI) % (Math.PI * 2)) - Math.PI));
    const isBackstab = e.alert !== 'chase' && facingDiff < 1.1;
    const dmg = Math.round(mDef.damage * (isBackstab ? mDef.backstabMult ?? 2.0 : 1.0));

    e.x += Math.cos(ang) * mDef.knockbackPx;
    e.y += Math.sin(ang) * mDef.knockbackPx;
    damageEnemyEntity(e, dmg, 0.25, p, emit, onEnemyKilled);
  }
}

export function performPlayerShot(
  p: SimPlayerCombat,
  viewTick: number,
  currentTick: number,
  enemies: SimEnemy[],
  enemyHistory: EnemyPosFrame[],
  tiles: Uint8Array,
  rng: Rng,
  setTile: (tx: number, ty: number, t: TileKind) => void,
  addNoise: (x: number, y: number, r: number, src: 'self', pid: number) => void,
  emit: (ev: SimEventPayload) => void,
  onEnemyKilled: (enemy: SimEnemy, killer: SimPlayerCombat | null) => void,
): void {
  const w = getActiveGunEntry(p);
  if (!w) return;
  const eff = computeEffectiveWeaponStats(w);
  if (!eff) return;

  if (w.jammed) {
    p.fireCooldownMs = 260;
    emit({ type: 'TOAST', text: 'Оружие заклинило! Нажмите [R] чтобы передёрнуть затвор.', tone: 'danger' });
    return;
  }

  if ((w.ammoInMag ?? 0) <= 0) {
    p.fireCooldownMs = 300;
    emit({ type: 'TOAST', text: 'Магазин пуст! [R] Перезарядка', tone: 'warn' });
    return;
  }

  // Deterministic jam & durability wear
  const jammed = applyShotWearAndCheckJam(w, eff, rng, p.jamImmunityShots);
  if (p.jamImmunityShots > 0) p.jamImmunityShots -= 1;
  p.profileDirty = true;

  if (jammed) {
    p.fireCooldownMs = 300;
    emit({ type: 'WEAPON_JAMMED', playerId: p.id });
    emit({ type: 'TOAST', text: 'КЛИН ЗАТВОРА! Нажмите [R] чтобы устранить!', tone: 'danger' });
    return;
  }

  w.ammoInMag = (w.ammoInMag ?? 1) - 1;
  p.fireCooldownMs = eff.cooldownMs;
  addNoise(p.x, p.y, eff.noisePx, 'self', p.id);

  // Bounded lag compensation
  const rewindTicks = Math.min(HIT_REWIND_MAX_TICKS, Math.max(0, currentTick - viewTick));
  const targetTick = Math.max(0, currentTick - rewindTicks);
  let historyFrame = enemyHistory[enemyHistory.length - 1];
  for (let i = enemyHistory.length - 1; i >= 0; i--) {
    if (enemyHistory[i].tick <= targetTick) {
      historyFrame = enemyHistory[i];
      break;
    }
  }

  for (let i = 0; i < eff.pellets; i++) {
    const spread = ((eff.spreadDeg * Math.PI) / 180) * (rng.next() - 0.5);
    const rayAngle = p.aimAngle + spread;
    const wallHit = castRayGridDDA(tiles, p.x, p.y, rayAngle, eff.rangePx, {
      stopOnBulletBlock: true,
      recordWindows: true,
    });

    for (const bw of wallHit.brokenWindows) {
      setTile(bw.tx, bw.ty, TileKind.WINDOW_BROKEN);
      addNoise(bw.tx * TILE_SIZE + TILE_SIZE * 0.5, bw.ty * TILE_SIZE + TILE_SIZE * 0.5, 480, 'self', p.id);
    }

    let bestT = 1.0;
    let hitEnemy: SimEnemy | null = null;
    for (const e of enemies) {
      if (e.hp <= 0) continue;
      const eDef = ENEMIES[e.kind];
      const hitRad = (eDef.radiusPx ?? ENEMY_RADIUS) + ENEMY_HITBOX_BONUS;
      const pos = historyFrame?.pos.get(e.id) ?? { x: e.x, y: e.y };
      const t = raySegmentCircleHit(p.x, p.y, wallHit.x, wallHit.y, pos.x, pos.y, hitRad);
      if (t !== null && t < bestT) {
        bestT = t;
        hitEnemy = e;
      }
    }

    const endX = p.x + (wallHit.x - p.x) * bestT;
    const endY = p.y + (wallHit.y - p.y) * bestT;
    emit({
      type: 'SHOT_FIRED',
      playerId: p.id,
      x1: p.x,
      y1: p.y,
      x2: endX,
      y2: endY,
      weaponId: w.itemId,
      hit: hitEnemy !== null,
      suppressed: eff.hasSuppressor,
    });

    if (hitEnemy) {
      damageEnemyEntity(hitEnemy, eff.damage, eff.armorPen, p, emit, onEnemyKilled);
    }
  }
}

export function damageEnemyEntity(
  e: SimEnemy,
  rawDmg: number,
  ammoPen: number,
  attacker: SimPlayerCombat | null,
  emit: (ev: SimEventPayload) => void,
  onEnemyKilled: (enemy: SimEnemy, killer: SimPlayerCombat | null) => void,
): void {
  const def = ENEMIES[e.kind];
  const { damage, blockedFrac } = computeArmorPenetratedDamage(rawDmg, ammoPen, def.armorMitigation);
  e.hp -= damage;
  e.alert = 'chase';
  if (attacker) e.targetPlayerId = attacker.id;
  e.timerSec = 6.5;

  emit({
    type: 'HIT',
    x: e.x,
    y: e.y,
    targetType: 'enemy',
    targetId: e.id,
    dmg: damage,
    armored: blockedFrac > 0.25,
  });

  if (e.hp <= 0) {
    e.hp = 0;
    if (attacker) {
      attacker.kills += 1;
      attacker.killsByKind[e.kind] = (attacker.killsByKind[e.kind] ?? 0) + 1;
      if (def.isBoss) attacker.bossKills += 1;
    }
    onEnemyKilled(e, attacker);
  }
}

export function applyIncomingPlayerHit(
  profile: PlayerProfile,
  hp: number,
  trauma: TraumaState,
  rawDmg: number,
  bleedChance: number,
  fractureChance: number,
  isAcid: boolean,
  rng: Rng,
  emit: (ev: SimEventPayload) => void,
): { hp: number; armoredHit: boolean; traumaDirty: boolean } {
  let dmg = rawDmg;
  let armoredHit = false;

  const armor = profile.equipment.armor;
  const aDef = armor ? ITEMS[armor.itemId]?.armor : undefined;
  const helmet = profile.equipment.helmet;
  const hDef = helmet ? ITEMS[helmet.itemId]?.helmet : undefined;

  let totalMit = 0;
  if (armor && aDef && (armor.durability ?? 0) > 0) {
    totalMit += aDef.mitigation;
    armor.durability = Math.max(0, (armor.durability ?? aDef.maxDurability) - Math.ceil(rawDmg * 0.42));
    armoredHit = true;
    if (armor.durability <= 0) {
      profile.equipment.armor = null;
      emit({ type: 'TOAST', text: 'Бронежилет разрушен!', tone: 'danger' });
    }
  }
  if (helmet && hDef && (helmet.durability ?? 0) > 0) {
    totalMit += hDef.mitigation * 0.5;
    helmet.durability = Math.max(0, (helmet.durability ?? hDef.maxDurability) - Math.ceil(rawDmg * 0.25));
    if (helmet.durability <= 0) profile.equipment.helmet = null;
  }

  dmg = Math.max(1, Math.round(rawDmg * (1 - Math.min(0.78, totalMit))));
  const nextHp = Math.max(0, hp - dmg);

  let traumaDirty = false;
  if (isAcid) {
    const maskDef: ItemDef | undefined = profile.equipment.mask ? ITEMS[profile.equipment.mask.itemId] : undefined;
    const prot =
      maskDef?.mask && (profile.equipment.mask?.durability ?? 0) > 0 ? maskDef.mask.radProtect : 0;
    const radAdd = Math.round(9 * (1 - prot));
    if (radAdd > 0) {
      trauma.radiation = Math.min(100, trauma.radiation + radAdd);
      traumaDirty = true;
    }
  } else {
    const armorReducedBleed = armoredHit ? bleedChance * 0.55 : bleedChance;
    if (nextHp > 0 && rng.next() < armorReducedBleed) {
      if (trauma.bleed === 0) {
        trauma.bleed = 1;
        emit({ type: 'TOAST', text: 'Лёгкое кровотечение! Используйте бинт [Q].', tone: 'warn' });
      } else if (trauma.bleed === 1 && rng.next() < 0.45) {
        trauma.bleed = 2;
        emit({ type: 'TOAST', text: 'АРХИ-КРОВОТЕЧЕНИЕ! Срочно наложите жгут!', tone: 'danger' });
      }
      traumaDirty = true;
    }
    if (nextHp > 0 && fractureChance > 0 && !trauma.fracture && rng.next() < fractureChance) {
      trauma.fracture = true;
      emit({ type: 'TOAST', text: 'Перелом! Передвижение замедлено — используйте шину.', tone: 'danger' });
      traumaDirty = true;
    }
  }

  return { hp: nextHp, armoredHit, traumaDirty };
}

export function findPreferredOrdnance(profile: PlayerProfile, preferredId: string | null): { itemId: string; total: number } {
  const order = ['flare', 'grenade_frag', 'molotov', 'grenade_smoke'];
  const counts = new Map<string, number>();
  for (const id of order) {
    const n = countItemInSlots(profile.belt, id) + countItemInSlots(profile.backpack, id);
    if (n > 0) counts.set(id, n);
  }
  if (preferredId && counts.has(preferredId)) {
    return { itemId: preferredId, total: counts.get(preferredId)! };
  }
  for (const id of order) {
    if (counts.has(id)) return { itemId: id, total: counts.get(id)! };
  }
  return { itemId: preferredId ?? 'flare', total: 0 };
}

export function isWallBlockingExplosion(tiles: Uint8Array, x1: number, y1: number, x2: number, y2: number): boolean {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  if (dist < 10) return false;
  const hit = castRayGridDDA(tiles, x1, y1, Math.atan2(y2 - y1, x2 - x1), dist, { stopOnBulletBlock: true });
  return hit.hitWall && hit.dist < dist - TILE_SIZE * 0.2;
}

export function consumeItemFromBeltOrBackpack(profile: PlayerProfile, itemId: string, qty: number): boolean {
  const needFromBelt = Math.min(qty, countItemInSlots(profile.belt, itemId));
  let rem = qty;
  if (needFromBelt > 0) {
    for (let i = 0; i < profile.belt.length && rem > 0; i++) {
      const s = profile.belt[i];
      if (!s || s.itemId !== itemId) continue;
      const take = Math.min(rem, s.qty);
      s.qty -= take;
      rem -= take;
      if (s.qty <= 0) profile.belt[i] = null;
    }
  }
  if (rem > 0) {
    for (let i = 0; i < profile.backpack.length && rem > 0; i++) {
      const s = profile.backpack[i];
      if (!s || s.itemId !== itemId) continue;
      const take = Math.min(rem, s.qty);
      s.qty -= take;
      rem -= take;
      if (s.qty <= 0) profile.backpack[i] = null;
    }
  }
  return rem === 0;
}

export function getMapTileSafe(tiles: Uint8Array, tx: number, ty: number): TileKind {
  if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) return TileKind.WALL_SOLID;
  return tiles[ty * MAP_SIZE + tx] as TileKind;
}
