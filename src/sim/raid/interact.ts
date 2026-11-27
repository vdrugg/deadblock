import {
  BEACON_USE_RADIUS,
  CONTAINER_REACH_RADIUS,
  DOOR_BLOCK_RADIUS,
  INTERACT_TILE_RADIUS,
  ITEMS,
  MAP_SIZE,
  PLAYER_RADIUS,
  REVIVE_DOWNED_RADIUS,
  TICK_DT,
  TILE_SIZE,
  TileKind,
  type InventoryEntry,
  type PlayerProfile,
  type SimEventPayload,
  type TraumaState,
} from '../../protocol';
import type { SimEnemy } from '../ai';
import { addItemToSlots, cloneEntry, consumeItemFromSlots, countItemInSlots } from '../baseEngine';
import type { DistrictMap, MapContainerDef } from '../maps';
import { resolveCircleTileCollisions } from '../pathfinding';

export interface SimPlayerInteract {
  id: number;
  name: string;
  token: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  kills: number;
  status: string;
  trauma: TraumaState;
  profile: PlayerProfile;
  openContainerId: number | null;
  lockpickContainerId: number | null;
  lockpickSeed: number;
  interactTargetKey: string | null;
  interactProgress: number;
  interactLabel: string;
  extractProgressSec: number;
  spectateId: number;
  settled: boolean;
  profileDirty: boolean;
}

export interface InteractContext {
  map: DistrictMap;
  players: SimPlayerInteract[];
  enemies: SimEnemy[];
  searchedContainers: Set<number>;
  beaconCooldownSec: number;
  beaconSirenAccum: number;
  extraExtractUnlocked: boolean;
  holdingE: boolean;
  justPressedE: boolean;
  setTile: (tx: number, ty: number, tile: TileKind) => void;
  addNoise: (x: number, y: number, radius: number, src: 'self', playerId: number) => void;
  emit: (ev: SimEventPayload) => void;
  setBeaconCooldown: (val: number) => void;
  setBeaconSirenAccum: (val: number) => void;
  onPlayerExtracted: (p: SimPlayerInteract) => void;
}

function findNearestInteractTile(tiles: Uint8Array, px: number, py: number): { tx: number; ty: number; tile: TileKind } | null {
  const ptx = Math.floor(px / TILE_SIZE);
  const pty = Math.floor(py / TILE_SIZE);
  let best: { tx: number; ty: number; tile: TileKind; dist: number } | null = null;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const tx = ptx + dx;
      const ty = pty + dy;
      if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) continue;
      const tile = tiles[ty * MAP_SIZE + tx] as TileKind;
      if (
        tile === TileKind.DOOR_CLOSED ||
        tile === TileKind.DOOR_OPEN ||
        tile === TileKind.DOOR_LOCKED ||
        tile === TileKind.DOOR_KEYCARD ||
        tile === TileKind.WINDOW ||
        tile === TileKind.WINDOW_BROKEN
      ) {
        const cx = tx * TILE_SIZE + TILE_SIZE * 0.5;
        const cy = ty * TILE_SIZE + TILE_SIZE * 0.5;
        const dist = Math.hypot(cx - px, cy - py);
        if (dist <= INTERACT_TILE_RADIUS && (!best || dist < best.dist)) {
          best = { tx, ty, tile, dist };
        }
      }
    }
  }
  return best ? { tx: best.tx, ty: best.ty, tile: best.tile } : null;
}

export function findNearestContainer(containers: readonly MapContainerDef[], px: number, py: number): MapContainerDef | null {
  let best: { c: MapContainerDef; d: number } | null = null;
  for (const c of containers) {
    const d = Math.hypot(c.x - px, c.y - py);
    if (d <= CONTAINER_REACH_RADIUS && (!best || d < best.d)) best = { c, d };
  }
  return best ? best.c : null;
}

function consumeKeycard(profile: PlayerProfile, districtId: string): boolean {
  const match = (s: InventoryEntry | null) => s && ITEMS[s.itemId]?.keycardDistrict === districtId;
  for (let i = 0; i < profile.backpack.length; i++) {
    const s = profile.backpack[i];
    if (match(s)) {
      const rem = (s!.durability ?? 3) - 1;
      if (rem <= 0) profile.backpack[i] = null;
      else s!.durability = rem;
      return true;
    }
  }
  for (let i = 0; i < profile.safeBox.length; i++) {
    const s = profile.safeBox[i];
    if (match(s)) {
      const rem = (s!.durability ?? 3) - 1;
      if (rem <= 0) profile.safeBox[i] = null;
      else s!.durability = rem;
      return true;
    }
  }
  return false;
}

export function stepPlayerInteraction(p: SimPlayerInteract, ctx: InteractContext, currentTick: number): void {
  const { map, players, enemies, searchedContainers, holdingE, justPressedE } = ctx;
  const tx = Math.floor(p.x / TILE_SIZE);
  const ty = Math.floor(p.y / TILE_SIZE);
  const standingTile = map.tiles[ty * MAP_SIZE + tx] as TileKind;

  // 1. Extraction zone countdown
  if (standingTile === TileKind.EXTRACT_ZONE) {
    p.extractProgressSec += TICK_DT;
    p.interactLabel = `Эвакуация: ${p.extractProgressSec.toFixed(1)} / 5.0с`;
    p.interactProgress = Math.min(1, p.extractProgressSec / 5.0);
    if (p.extractProgressSec >= 5.0) {
      p.status = 'EXTRACTED_SPECTATING';
      p.settled = true;
      p.openContainerId = null;
      p.lockpickContainerId = null;
      const alive = players.find((a) => a.id !== p.id && (a.status === 'IN_RAID' || a.status === 'DOWNED'));
      if (alive) p.spectateId = alive.id;
      ctx.emit({ type: 'PLAYER_STATUS', playerId: p.id, status: 'EXTRACTED_SPECTATING', reason: 'Эвакуировался!' });
      ctx.onPlayerExtracted(p);
    }
    return;
  } else {
    p.extractProgressSec = 0;
  }

  // 2. Revive downed co-op ally (auto-stabilizes bleed for survivor!)
  const downedAlly = players.find(
    (a) => a.id !== p.id && a.status === 'DOWNED' && Math.hypot(a.x - p.x, a.y - p.y) <= REVIVE_DOWNED_RADIUS,
  );
  if (downedAlly) {
    const stimIdx = p.profile.belt.findIndex((x) => x?.itemId === 'stim' && x.qty > 0);
    const dur = stimIdx >= 0 ? 1.0 : 3.0;
    p.interactLabel = stimIdx >= 0 ? `[E] Поднять (${downedAlly.name}, стим 1с)` : `[E] Поднять (${downedAlly.name}, 3с)`;
    if (holdingE) {
      if (p.interactTargetKey !== `rev:${downedAlly.id}`) {
        p.interactTargetKey = `rev:${downedAlly.id}`;
        p.interactProgress = 0;
      }
      p.interactProgress += TICK_DT / dur;
      if (p.interactProgress >= 1) {
        if (stimIdx >= 0 && p.profile.belt[stimIdx]) {
          p.profile.belt[stimIdx]!.qty -= 1;
          if (p.profile.belt[stimIdx]!.qty <= 0) p.profile.belt[stimIdx] = null;
          p.profileDirty = true;
        }
        downedAlly.status = 'IN_RAID';
        downedAlly.hp = stimIdx >= 0 ? 75 : 42;
        downedAlly.trauma.bleed = 0;
        downedAlly.profileDirty = true;
        p.interactProgress = 0;
        p.interactTargetKey = null;
        ctx.emit({ type: 'PLAYER_STATUS', playerId: downedAlly.id, status: 'IN_RAID', reason: 'Поднят союзником' });
      }
      return;
    }
    p.interactProgress = 0;
    return;
  }

  // 3. Co-op Echo Beacon Revive
  const echoAllies = players.filter((a) => a.status === 'ECHO_PING');
  if (
    echoAllies.length > 0 &&
    ctx.beaconCooldownSec <= 0 &&
    Math.hypot(map.beaconTile.x - p.x, map.beaconTile.y - p.y) <= BEACON_USE_RADIUS
  ) {
    p.interactLabel = '[E] Маяк возрождения (5с — громко!)';
    if (holdingE) {
      if (p.interactTargetKey !== 'beacon') {
        p.interactTargetKey = 'beacon';
        p.interactProgress = 0;
      }
      p.interactProgress += TICK_DT / 5.0;
      const nextSiren = ctx.beaconSirenAccum + TICK_DT;
      ctx.setBeaconSirenAccum(nextSiren >= 1.0 ? 0 : nextSiren);
      if (nextSiren >= 1.0) {
        ctx.addNoise(map.beaconTile.x, map.beaconTile.y, 960, 'self', p.id);
      }
      if (p.interactProgress >= 1) {
        for (const dead of echoAllies) {
          dead.status = 'IN_RAID';
          dead.hp = 45;
          dead.trauma = { bleed: 0, fracture: false, hunger: 65, thirst: 65, radiation: 0 };
          dead.x = map.beaconTile.x;
          dead.y = map.beaconTile.y;
          dead.profile.equipment = {
            primary: null,
            secondary: null,
            melee: { itemId: 'crowbar', qty: 1 },
            armor: null,
            helmet: null,
            mask: null,
            backpackGear: null,
          };
          dead.profile.backpack = dead.profile.backpack.map(() => null);
          dead.profileDirty = true;
          ctx.emit({ type: 'PLAYER_STATUS', playerId: dead.id, status: 'IN_RAID', reason: 'Возрождён на маяке!' });
        }
        ctx.setBeaconCooldown(60);
        p.interactProgress = 0;
        p.interactTargetKey = null;
      }
      return;
    }
    p.interactProgress = 0;
    return;
  }

  // 4. Doors, Keycard Doors, Locked Doors, Windows
  const doorTile = findNearestInteractTile(map.tiles, p.x, p.y);
  if (doorTile) {
    const { tx: dtx, ty: dty, tile } = doorTile;
    const cx = dtx * TILE_SIZE + TILE_SIZE * 0.5;
    const cy = dty * TILE_SIZE + TILE_SIZE * 0.5;

    if (tile === TileKind.DOOR_KEYCARD) {
      const hasCard =
        p.profile.backpack.some((s) => s && ITEMS[s.itemId]?.keycardDistrict === map.districtId) ||
        p.profile.safeBox.some((s) => s && ITEMS[s.itemId]?.keycardDistrict === map.districtId);
      p.interactLabel = hasCard ? '[E] Приложить ключ-карту' : 'Закрыто: нужна Ключ-карта района!';
      if (justPressedE) {
        if (hasCard && consumeKeycard(p.profile, map.districtId)) {
          p.profileDirty = true;
          ctx.setTile(dtx, dty, TileKind.DOOR_OPEN);
          ctx.addNoise(cx, cy, 240, 'self', p.id);
          ctx.emit({ type: 'TOAST', text: 'Терминал принял ключ-карту! Вход открыт.', tone: 'ok' });
        } else {
          ctx.emit({ type: 'TOAST', text: 'Нужна ключ-карта в рюкзаке или подсумке!', tone: 'warn' });
        }
      }
      p.interactProgress = 0;
      return;
    }

    if (tile === TileKind.DOOR_LOCKED) {
      const hasPick = countItemInSlots(p.profile.backpack, 'lockpick') > 0;
      p.interactLabel = hasPick ? '[E] Вскрыть отмычкой (0.8с)' : '[E] Взломать ломом (2.5с, шум!)';
      if (holdingE) {
        const key = `lock:${dtx},${dty}`;
        if (p.interactTargetKey !== key) {
          p.interactTargetKey = key;
          p.interactProgress = 0;
        }
        p.interactProgress += TICK_DT / (hasPick ? 0.8 : 2.5);
        if (p.interactProgress >= 1) {
          if (hasPick) {
            consumeItemFromSlots(p.profile.backpack, 'lockpick', 1);
            p.profileDirty = true;
          }
          ctx.setTile(dtx, dty, TileKind.DOOR_OPEN);
          ctx.addNoise(cx, cy, hasPick ? 120 : 570, 'self', p.id);
          p.interactProgress = 0;
          p.interactTargetKey = null;
        }
        return;
      }
      p.interactProgress = 0;
      return;
    }

    if (tile === TileKind.DOOR_CLOSED || tile === TileKind.DOOR_OPEN) {
      p.interactLabel = tile === TileKind.DOOR_CLOSED ? '[E] Открыть дверь' : '[E] Закрыть дверь';
      if (justPressedE) {
        const next = tile === TileKind.DOOR_CLOSED ? TileKind.DOOR_OPEN : TileKind.DOOR_CLOSED;
        const occupied =
          next === TileKind.DOOR_CLOSED &&
          (players.some((a) => a.status === 'IN_RAID' && Math.hypot(a.x - cx, a.y - cy) < DOOR_BLOCK_RADIUS) ||
            enemies.some((e) => e.hp > 0 && Math.hypot(e.x - cx, e.y - cy) < DOOR_BLOCK_RADIUS));
        if (!occupied) {
          ctx.setTile(dtx, dty, next);
          ctx.addNoise(cx, cy, 225, 'self', p.id);
        }
      }
      p.interactProgress = 0;
      return;
    }

    if (tile === TileKind.WINDOW) {
      p.interactLabel = '[E] Выбить окно (шум)';
      if (justPressedE) {
        ctx.setTile(dtx, dty, TileKind.WINDOW_BROKEN);
        ctx.addNoise(cx, cy, 480, 'self', p.id);
      }
      p.interactProgress = 0;
      return;
    }

    if (tile === TileKind.WINDOW_BROKEN) {
      p.interactLabel = '[E] Перелезть через окно';
      if (justPressedE) {
        const dx = cx - p.x;
        const dy = cy - p.y;
        const stepX = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx || 1) : 0;
        const stepY = Math.abs(dy) > Math.abs(dx) ? Math.sign(dy || 1) : 0;
        const destX = (dtx + stepX) * TILE_SIZE + TILE_SIZE * 0.5;
        const destY = (dty + stepY) * TILE_SIZE + TILE_SIZE * 0.5;
        const res = resolveCircleTileCollisions(map.tiles, destX, destY, PLAYER_RADIUS);
        p.x = res.x;
        p.y = res.y;
        ctx.addNoise(cx, cy, 165, 'self', p.id);
      }
      p.interactProgress = 0;
      return;
    }
  }

  // 5. Containers & Locked Safes (Lockpick Minigame)
  const cont = findNearestContainer(map.containers, p.x, p.y);
  if (cont) {
    if (cont.locked) {
      const hasPick = countItemInSlots(p.profile.backpack, 'lockpick') > 0;
      p.interactLabel = hasPick
        ? `[E] Взломать сейф (Ур.${cont.lockLevel ?? 2}, отмычка)`
        : 'Сейф заперт — нужна отмычка в рюкзаке!';
      if (justPressedE) {
        if (hasPick) {
          p.lockpickContainerId = p.lockpickContainerId === cont.id ? null : cont.id;
          p.lockpickSeed = (currentTick * 7919 + cont.id * 97) >>> 0;
        } else {
          ctx.emit({ type: 'TOAST', text: 'Сейф закрыт: скрафтите или найдите отмычки!', tone: 'warn' });
        }
      }
      p.interactProgress = 0;
      return;
    }

    const hasItems = cont.items.some((x) => x !== null);
    if (searchedContainers.has(cont.id)) {
      p.interactLabel = hasItems ? '[E] Открыть добычу' : 'Пусто';
      if (justPressedE) p.openContainerId = p.openContainerId === cont.id ? null : cont.id;
      p.interactProgress = 0;
      return;
    }

    p.interactLabel = cont.kind === 'death_bag' ? '[E] Осмотреть рюкзак' : '[E] Обыскать (1.1с)';
    if (holdingE) {
      const key = `loot:${cont.id}`;
      if (p.interactTargetKey !== key) {
        p.interactTargetKey = key;
        p.interactProgress = 0;
        ctx.addNoise(cont.x, cont.y, 195, 'self', p.id);
      }
      p.interactProgress += TICK_DT / 1.1;
      if (p.interactProgress >= 1) {
        searchedContainers.add(cont.id);
        p.openContainerId = cont.id;
        p.interactProgress = 0;
        p.interactTargetKey = null;
        ctx.emit({
          type: 'CONTAINER_UPDATED',
          container: {
            id: cont.id,
            x: cont.x,
            y: cont.y,
            kind: cont.kind,
            searched: true,
            itemCount: cont.items.filter(Boolean).length,
            locked: false,
          },
        });
      }
      return;
    }
    p.interactProgress = 0;
    return;
  }

  p.interactLabel = '';
  p.interactProgress = 0;
  p.interactTargetKey = null;
}

export function takeContainerSlotItem(
  p: SimPlayerInteract,
  cont: MapContainerDef,
  slotIndex: number,
  emit: (ev: SimEventPayload) => void,
): boolean {
  const entry = cont.items[slotIndex];
  if (!entry) return false;

  // Allow ammo/meds auto-stack into belt too if backpack is full
  let leftover = addItemToSlots(p.profile.backpack, entry, p.profile.backpack.length);
  if (leftover > 0 && (ITEMS[entry.itemId]?.category === 'med' || ITEMS[entry.itemId]?.category === 'ordnance')) {
    leftover = addItemToSlots(p.profile.belt, { ...entry, qty: leftover }, p.profile.belt.length);
  }
  const taken = entry.qty - leftover;
  if (taken <= 0) {
    emit({ type: 'TOAST', text: 'Рюкзак переполнен! Сбросьте лишнее (клик по ячейке).', tone: 'warn' });
    return false;
  }
  cont.items[slotIndex] = leftover > 0 ? { ...cloneEntry(entry)!, qty: leftover } : null;
  p.profileDirty = true;
  emit({ type: 'LOOT_TAKEN', playerId: p.id, itemId: entry.itemId, qty: taken });
  emit({
    type: 'CONTAINER_UPDATED',
    container: {
      id: cont.id,
      x: cont.x,
      y: cont.y,
      kind: cont.kind,
      searched: true,
      itemCount: cont.items.filter(Boolean).length,
      locked: cont.locked,
      lockLevel: cont.lockLevel,
    },
  });
  return true;
}
