import {
  BACKPACK_SLOTS,
  DISTRICTS,
  ITEMS,
  PLAYER_RADIUS,
  RECIPES,
  SCHEMA_VERSION,
  STASH_SLOTS,
  STATIONS,
  TICK_DT,
  type BaseInteractId,
  type ClientActionMsg,
  type ClientInputCmd,
  type DistrictId,
  type EquipSlotKey,
  type InventoryEntry,
  type PlayerProfile,
  type RaidLaunchManifest,
  type RaidOutcomeDelta,
  type SaveEnvelope,
} from '../protocol';
import { buildBaseHubMap, type BaseHubMap } from './maps';
import { stepPlayerMove } from './pathfinding';

export function cloneEntry(e: InventoryEntry | null): InventoryEntry | null {
  return e ? { ...e } : null;
}

export function cloneProfile(p: PlayerProfile): PlayerProfile {
  return {
    token: p.token,
    name: p.name,
    hp: p.hp,
    maxHp: p.maxHp,
    equipment: {
      primary: cloneEntry(p.equipment.primary),
      melee: cloneEntry(p.equipment.melee),
      armor: cloneEntry(p.equipment.armor),
      quickHeal: cloneEntry(p.equipment.quickHeal),
    },
    backpack: p.backpack.map(cloneEntry),
  };
}

export function makeFreshEntry(itemId: string, qty = 1): InventoryEntry {
  const def = ITEMS[itemId];
  const entry: InventoryEntry = { itemId, qty };
  if (def?.weapon) entry.ammoInMag = def.weapon.magSize;
  if (def?.armor) entry.durability = def.armor.maxDurability;
  return entry;
}

export function createStarterProfile(token: string, name: string): PlayerProfile {
  const backpack: (InventoryEntry | null)[] = Array(BACKPACK_SLOTS).fill(null);
  backpack[0] = makeFreshEntry('ammo_pistol', 16);
  backpack[1] = makeFreshEntry('lockpick', 1);
  backpack[2] = makeFreshEntry('flare', 1);
  return {
    token,
    name,
    hp: 100,
    maxHp: 100,
    equipment: {
      primary: makeFreshEntry('pistol', 1),
      melee: makeFreshEntry('crowbar', 1),
      armor: null,
      quickHeal: makeFreshEntry('bandage', 2),
    },
    backpack,
  };
}

export function createDefaultSave(hostToken: string, hostName: string): SaveEnvelope {
  const stash: (InventoryEntry | null)[] = Array(STASH_SLOTS).fill(null);
  stash[0] = makeFreshEntry('scrap', 8);
  stash[1] = makeFreshEntry('med_parts', 4);
  stash[2] = makeFreshEntry('electronics', 2);
  stash[3] = makeFreshEntry('weapon_parts', 2);
  stash[4] = makeFreshEntry('ammo_pistol', 16);
  stash[5] = makeFreshEntry('bandage', 2);
  stash[6] = makeFreshEntry('flare', 2);

  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: Date.now(),
    baseState: {
      stations: {
        workbench: 1,
        medbay: 1,
        generator: 1,
        radio: 1,
      },
      stash,
      stats: {
        raidsPlayed: 0,
        extractions: 0,
        kills: 0,
      },
    },
    profiles: {
      [hostToken]: createStarterProfile(hostToken, hostName),
    },
    activeRaidEscrow: null,
  };
}

export function getOrCreateProfile(save: SaveEnvelope, token: string, name: string): PlayerProfile {
  if (!save.profiles[token]) {
    save.profiles[token] = createStarterProfile(token, name);
  } else if (name) {
    save.profiles[token].name = name;
  }
  return save.profiles[token];
}

export function ensureStarterKit(profile: PlayerProfile): void {
  if (!profile.equipment.melee) {
    profile.equipment.melee = makeFreshEntry('crowbar', 1);
  }
  if (!profile.equipment.primary) {
    profile.equipment.primary = makeFreshEntry('pistol', 1);
    const hasAmmo = profile.backpack.some((b) => b && b.itemId === 'ammo_pistol' && b.qty > 0);
    if (!hasAmmo) {
      addItemToSlots(profile.backpack, makeFreshEntry('ammo_pistol', 8));
    }
  }
  if (profile.hp < 50) profile.hp = 50;
}

export function countItemInSlots(slots: readonly (InventoryEntry | null)[], itemId: string): number {
  let total = 0;
  for (const s of slots) {
    if (s && s.itemId === itemId) total += s.qty;
  }
  return total;
}

export function consumeItemFromSlots(slots: (InventoryEntry | null)[], itemId: string, qty: number): boolean {
  if (countItemInSlots(slots, itemId) < qty) return false;
  let rem = qty;
  for (let i = 0; i < slots.length && rem > 0; i++) {
    const s = slots[i];
    if (!s || s.itemId !== itemId) continue;
    const take = Math.min(s.qty, rem);
    s.qty -= take;
    rem -= take;
    if (s.qty <= 0) slots[i] = null;
  }
  return true;
}

export function addItemToSlots(slots: (InventoryEntry | null)[], incoming: InventoryEntry): number {
  const def = ITEMS[incoming.itemId];
  if (!def) return incoming.qty;
  let rem = incoming.qty;

  if (def.maxStack > 1) {
    for (const s of slots) {
      if (!s || s.itemId !== incoming.itemId || s.qty >= def.maxStack) continue;
      const add = Math.min(rem, def.maxStack - s.qty);
      s.qty += add;
      rem -= add;
      if (rem <= 0) return 0;
    }
  }

  for (let i = 0; i < slots.length && rem > 0; i++) {
    if (slots[i] !== null) continue;
    const add = Math.min(rem, def.maxStack);
    const copy: InventoryEntry = { itemId: incoming.itemId, qty: add };
    if (incoming.ammoInMag !== undefined) copy.ammoInMag = incoming.ammoInMag;
    if (incoming.durability !== undefined) copy.durability = incoming.durability;
    slots[i] = copy;
    rem -= add;
  }

  return rem;
}

export function canAcceptIntoEquip(slot: EquipSlotKey, entry: InventoryEntry): boolean {
  const def = ITEMS[entry.itemId];
  if (!def) return false;
  if (slot === 'primary') return def.category === 'weapon';
  if (slot === 'melee') return def.category === 'melee';
  if (slot === 'armor') return def.category === 'armor';
  if (slot === 'quickHeal') return def.category === 'med';
  return false;
}

export interface ActionFeedback {
  ok: boolean;
  message: string;
}

export function applyBaseAction(
  save: SaveEnvelope,
  actorToken: string,
  action: ClientActionMsg,
): ActionFeedback {
  const profile = save.profiles[actorToken];
  if (!profile) return { ok: false, message: 'Профиль игрока не найден.' };

  if (action.action === 'CRAFT') {
    const recipe = RECIPES.find((r) => r.id === action.recipeId);
    if (!recipe) return { ok: false, message: 'Неизвестный рецепт.' };
    const level = save.baseState.stations[recipe.station];
    if (level < recipe.stationLevel) {
      return { ok: false, message: `Нужен ${STATIONS[recipe.station].name} ур. ${recipe.stationLevel}.` };
    }
    for (const ing of recipe.ingredients) {
      if (countItemInSlots(save.baseState.stash, ing.itemId) < ing.qty) {
        return { ok: false, message: `Недостаточно: ${ITEMS[ing.itemId]?.name ?? ing.itemId}.` };
      }
    }
    const testStash = save.baseState.stash.map(cloneEntry);
    for (const ing of recipe.ingredients) consumeItemFromSlots(testStash, ing.itemId, ing.qty);
    const out = makeFreshEntry(recipe.output.itemId, recipe.output.qty);
    if (addItemToSlots(testStash, out) > 0) {
      return { ok: false, message: 'Склад базы переполнен.' };
    }
    save.baseState.stash = testStash;
    save.updatedAt = Date.now();
    return { ok: true, message: `Создано: ${recipe.name}` };
  }

  if (action.action === 'UPGRADE_STATION') {
    const def = STATIONS[action.stationId];
    const cur = save.baseState.stations[action.stationId];
    if (cur >= 3) return { ok: false, message: `${def.name} уже максимального уровня.` };
    const nextLvl = def.levels.find((l) => l.level === cur + 1);
    if (!nextLvl) return { ok: false, message: 'Уровень не найден.' };
    for (const c of nextLvl.cost) {
      if (countItemInSlots(save.baseState.stash, c.itemId) < c.qty) {
        return { ok: false, message: `Недостаточно: ${ITEMS[c.itemId]?.name ?? c.itemId}.` };
      }
    }
    for (const c of nextLvl.cost) consumeItemFromSlots(save.baseState.stash, c.itemId, c.qty);
    save.baseState.stations[action.stationId] = cur + 1;
    save.updatedAt = Date.now();
    return { ok: true, message: `${def.name} улучшен до ур. ${cur + 1}` };
  }

  if (action.action === 'MOVE_ITEM') {
    const getSlot = (area: typeof action.fromArea, slot: typeof action.fromSlot): InventoryEntry | null => {
      if (area === 'stash') return save.baseState.stash[slot as number] ?? null;
      if (area === 'backpack') return profile.backpack[slot as number] ?? null;
      return profile.equipment[slot as EquipSlotKey];
    };
    const setSlot = (area: typeof action.fromArea, slot: typeof action.fromSlot, val: InventoryEntry | null): void => {
      if (area === 'stash') save.baseState.stash[slot as number] = val;
      else if (area === 'backpack') profile.backpack[slot as number] = val;
      else profile.equipment[slot as EquipSlotKey] = val;
    };

    if (action.fromArea === action.toArea && action.fromSlot === action.toSlot) {
      return { ok: true, message: '' };
    }

    const fromVal = getSlot(action.fromArea, action.fromSlot);
    if (!fromVal) return { ok: false, message: 'Исходный слот пуст.' };
    const toVal = getSlot(action.toArea, action.toSlot);

    if (action.toArea === 'equip' && !canAcceptIntoEquip(action.toSlot as EquipSlotKey, fromVal)) {
      return { ok: false, message: 'Предмет не подходит для этого слота экипировки.' };
    }
    if (action.fromArea === 'equip' && toVal && !canAcceptIntoEquip(action.fromSlot as EquipSlotKey, toVal)) {
      return { ok: false, message: 'Невозможно поменять предметы местами.' };
    }

    const def = ITEMS[fromVal.itemId];
    if (toVal && toVal.itemId === fromVal.itemId && def && def.maxStack > 1) {
      const add = Math.min(fromVal.qty, def.maxStack - toVal.qty);
      if (add > 0) {
        toVal.qty += add;
        fromVal.qty -= add;
        if (fromVal.qty <= 0) setSlot(action.fromArea, action.fromSlot, null);
        save.updatedAt = Date.now();
        return { ok: true, message: '' };
      }
    }

    setSlot(action.toArea, action.toSlot, fromVal);
    setSlot(action.fromArea, action.fromSlot, toVal);
    save.updatedAt = Date.now();
    return { ok: true, message: '' };
  }

  if (action.action === 'CLAIM_PROFILE') {
    const old = save.profiles[action.oldToken];
    if (!old || action.oldToken === actorToken) {
      return { ok: false, message: 'Выбранный профиль недоступен.' };
    }
    save.profiles[actorToken] = cloneProfile(old);
    save.profiles[actorToken].token = actorToken;
    delete save.profiles[action.oldToken];
    save.updatedAt = Date.now();
    return { ok: true, message: `Профиль «${old.name}» привязан к текущему устройству.` };
  }

  return { ok: false, message: 'Действие недоступно на базе.' };
}

export function buildRaidManifest(
  save: SaveEnvelope,
  districtId: DistrictId,
  participants: { id: number; token: string; name: string }[],
  raidSeed: number,
  raidId: string,
): RaidLaunchManifest {
  const preRaidProfiles: Record<string, PlayerProfile> = {};
  const players = participants.map((p) => {
    const profile = getOrCreateProfile(save, p.token, p.name);
    ensureStarterKit(profile);
    const snap = cloneProfile(profile);
    preRaidProfiles[p.token] = cloneProfile(profile);
    return {
      id: p.id,
      token: p.token,
      name: profile.name,
      profile: snap,
    };
  });

  save.activeRaidEscrow = {
    raidId,
    districtId,
    preRaidProfiles,
    settledTokens: [],
  };
  save.baseState.stats.raidsPlayed += 1;
  save.updatedAt = Date.now();

  const genLvl = save.baseState.stations.generator;
  const medLvl = save.baseState.stations.medbay;
  const radLvl = save.baseState.stations.radio;

  return {
    raidId,
    districtId,
    raidSeed,
    surgeDelaySec: DISTRICTS[districtId].surgeTimeBaseSec + (genLvl - 1) * 30,
    batteryMaxSec: 200 + (genLvl - 1) * 60,
    echoCooldownSec: radLvl >= 3 ? 5 : 8,
    downedBonusSec: medLvl >= 3 ? 10 : 0,
    extraExtractUnlocked: radLvl >= 3,
    revealLootHints: radLvl >= 2,
    players,
  };
}

export function settlePlayerOutcome(save: SaveEnvelope, delta: RaidOutcomeDelta): number {
  const medLvl = save.baseState.stations.medbay;
  const healTarget = medLvl >= 3 ? 100 : medLvl === 2 ? 90 : 70;
  let lootDeposited = 0;

  const updated = cloneProfile(delta.finalProfile);
  updated.hp = Math.max(healTarget, Math.min(updated.maxHp, delta.hpAfter));

  if (delta.extracted) {
    save.baseState.stats.extractions += 1;
    for (let i = 0; i < updated.backpack.length; i++) {
      const entry = updated.backpack[i];
      if (!entry) continue;
      lootDeposited += entry.qty;
      const leftover = addItemToSlots(save.baseState.stash, entry);
      updated.backpack[i] = leftover > 0 ? { ...entry, qty: leftover } : null;
    }
  } else {
    updated.equipment = { primary: null, melee: null, armor: null, quickHeal: null };
    updated.backpack = Array(BACKPACK_SLOTS).fill(null);
    ensureStarterKit(updated);
  }

  save.baseState.stats.kills += delta.kills;
  save.profiles[delta.token] = updated;

  if (save.activeRaidEscrow && !save.activeRaidEscrow.settledTokens.includes(delta.token)) {
    save.activeRaidEscrow.settledTokens.push(delta.token);
    const allTokens = Object.keys(save.activeRaidEscrow.preRaidProfiles);
    if (allTokens.every((t) => save.activeRaidEscrow!.settledTokens.includes(t))) {
      save.activeRaidEscrow = null;
    }
  }
  save.updatedAt = Date.now();
  return lootDeposited;
}

export function recoverEscrowOnStartup(save: SaveEnvelope): boolean {
  if (!save.activeRaidEscrow) return false;
  for (const [token, preProfile] of Object.entries(save.activeRaidEscrow.preRaidProfiles)) {
    if (!save.activeRaidEscrow.settledTokens.includes(token)) {
      save.profiles[token] = cloneProfile(preProfile);
    }
  }
  save.activeRaidEscrow = null;
  save.updatedAt = Date.now();
  return true;
}

/** Shared walkable Base Hub movement & nearby station detector (used in Solo & Co-op). */
export class BaseHubSim {
  readonly map: BaseHubMap = buildBaseHubMap();
  private players = new Map<number, { x: number; y: number; aimAngle: number; moving: boolean }>();

  ensurePlayer(id: number, slotIndex: number): { x: number; y: number; aimAngle: number; moving: boolean; nearInteract: BaseInteractId | null } {
    let p = this.players.get(id);
    if (!p) {
      const sp = this.map.spawnPoints[slotIndex % this.map.spawnPoints.length];
      p = { x: sp.x, y: sp.y, aimAngle: 0, moving: false };
      this.players.set(id, p);
    }
    return { ...p, nearInteract: this.findNearStation(p.x, p.y) };
  }

  removePlayer(id: number): void {
    this.players.delete(id);
  }

  stepPlayer(id: number, cmd: ClientInputCmd): void {
    const p = this.ensurePlayer(id, id - 1);
    const moving = Math.hypot(cmd.moveX, cmd.moveY) > 0.1;
    const speed = cmd.mask & 1 ? 115 : 82;
    const next = stepPlayerMove(this.map.tiles, p.x, p.y, cmd.moveX, cmd.moveY, speed, TICK_DT, PLAYER_RADIUS);
    this.players.set(id, { x: next.x, y: next.y, aimAngle: cmd.aimAngle, moving });
  }

  findNearStation(x: number, y: number): BaseInteractId | null {
    let best: { id: BaseInteractId; d: number } | null = null;
    for (const s of this.map.stations) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d <= 32 && (!best || d < best.d)) best = { id: s.id, d };
    }
    return best ? best.id : null;
  }
}
