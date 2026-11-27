import {
  BASE_MODULES,
  DISTRICTS,
  ITEMS,
  PRESTIGE_RULES,
  QUESTS,
  RECIPES,
  RUBBLE_ZONES,
  TRADERS,
} from './catalog';
import {
  BACKPACK_BASE_SLOTS,
  BACKPACK_MAX_SLOTS,
  BELT_SLOTS,
  INPUT_MASK_ALL,
  SAFEBOX_SLOTS,
  SCHEMA_VERSION,
  STASH_MAX_SLOTS,
} from './constants';
import {
  ensureValidModuleState,
  migrateSaveV1ToV2,
  sanitizeInventoryEntry,
  sanitizeRubbleList,
  sanitizeSaveSlots,
  sanitizeTraderRep,
} from './migrate';
import type {
  AttachmentSlot,
  BaseModuleId,
  BaseModuleState,
  ClientActionMsg,
  ClientHelloMsg,
  ClientInputCmd,
  DistrictId,
  EquipSlotKey,
  InventoryArea,
  PlayerProfile,
  RubbleZoneId,
  SaveEnvelope,
  TraderId,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Выживший';
  const cleaned = raw.replace(/[\r\n\t<>]/g, '').trim().slice(0, 18);
  return cleaned || 'Выживший';
}

export function sanitizeToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(cleaned)) return null;
  return cleaned;
}

export function validateHelloMsg(raw: unknown): ClientHelloMsg | null {
  if (!isPlainObject(raw) || raw.t !== 'hello') return null;
  if (typeof raw.protocolVersion !== 'number' || !Number.isInteger(raw.protocolVersion)) return null;
  if (typeof raw.contentHash !== 'string' || raw.contentHash.length > 32) return null;
  if (typeof raw.pin !== 'string' || raw.pin.length > 12) return null;
  const token = sanitizeToken(raw.playerToken);
  if (!token) return null;
  return {
    t: 'hello',
    protocolVersion: raw.protocolVersion,
    contentHash: raw.contentHash,
    pin: raw.pin.trim(),
    playerToken: token,
    name: sanitizeName(raw.name),
  };
}

export function validateInputCmd(raw: unknown): ClientInputCmd | null {
  if (!isPlainObject(raw) || raw.t !== 'input') return null;
  const inputSeq = raw.inputSeq;
  const viewTick = raw.viewTick;
  const sentAt = raw.sentAt;
  const moveX = raw.moveX;
  const moveY = raw.moveY;
  const aimAngle = raw.aimAngle;
  const activeSlot = raw.activeSlot;
  const mask = raw.mask;

  if (
    typeof inputSeq !== 'number' ||
    !Number.isInteger(inputSeq) ||
    inputSeq < 0 ||
    typeof viewTick !== 'number' ||
    !Number.isInteger(viewTick) ||
    viewTick < 0 ||
    typeof sentAt !== 'number' ||
    !Number.isFinite(sentAt) ||
    typeof moveX !== 'number' ||
    !Number.isFinite(moveX) ||
    typeof moveY !== 'number' ||
    !Number.isFinite(moveY) ||
    typeof aimAngle !== 'number' ||
    !Number.isFinite(aimAngle) ||
    typeof mask !== 'number' ||
    !Number.isInteger(mask)
  ) {
    return null;
  }

  let nx = clamp(moveX, -1, 1);
  let ny = clamp(moveY, -1, 1);
  const len = Math.hypot(nx, ny);
  if (len > 1) {
    nx /= len;
    ny /= len;
  }

  return {
    t: 'input',
    inputSeq,
    viewTick,
    sentAt,
    moveX: nx,
    moveY: ny,
    aimAngle: ((aimAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2),
    activeSlot: activeSlot === 0 || activeSlot === 1 || activeSlot === 2 ? activeSlot : 0,
    mask: mask & INPUT_MASK_ALL,
  };
}

const VALID_AREAS: readonly InventoryArea[] = ['stash', 'backpack', 'belt', 'safeBox', 'equip'];
const VALID_EQUIP_SLOTS: readonly EquipSlotKey[] = [
  'primary',
  'secondary',
  'melee',
  'armor',
  'helmet',
  'mask',
  'backpackGear',
];
const VALID_ATT_SLOTS: readonly AttachmentSlot[] = ['muzzle', 'optic', 'rail', 'mag'];

function validateAreaSlot(area: unknown, slot: unknown): boolean {
  if (typeof area !== 'string' || !VALID_AREAS.includes(area as InventoryArea)) return false;
  if (area === 'equip') {
    return typeof slot === 'string' && VALID_EQUIP_SLOTS.includes(slot as EquipSlotKey);
  }
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0) return false;
  if (area === 'stash') return slot < STASH_MAX_SLOTS;
  if (area === 'backpack') return slot < BACKPACK_MAX_SLOTS;
  if (area === 'belt') return slot < BELT_SLOTS;
  if (area === 'safeBox') return slot < SAFEBOX_SLOTS;
  return false;
}

export function validateActionMsg(raw: unknown): ClientActionMsg | null {
  if (!isPlainObject(raw) || raw.t !== 'action' || typeof raw.action !== 'string') return null;

  switch (raw.action) {
    case 'SET_NAME':
      return { t: 'action', action: 'SET_NAME', name: sanitizeName(raw.name) };
    case 'SELECT_DISTRICT':
      if (typeof raw.districtId !== 'string' || !(raw.districtId in DISTRICTS)) return null;
      return { t: 'action', action: 'SELECT_DISTRICT', districtId: raw.districtId as DistrictId };
    case 'SET_READY':
      return { t: 'action', action: 'SET_READY', ready: Boolean(raw.ready) };
    case 'START_RAID':
      return { t: 'action', action: 'START_RAID' };
    case 'CRAFT':
      if (typeof raw.recipeId !== 'string' || !RECIPES.some((r) => r.id === raw.recipeId)) return null;
      return { t: 'action', action: 'CRAFT', recipeId: raw.recipeId };
    case 'BUILD_MODULE':
      if (typeof raw.moduleId !== 'string' || !(raw.moduleId in BASE_MODULES)) return null;
      return { t: 'action', action: 'BUILD_MODULE', moduleId: raw.moduleId as BaseModuleId };
    case 'REPAIR_MODULE':
      if (typeof raw.moduleId !== 'string' || !(raw.moduleId in BASE_MODULES)) return null;
      return { t: 'action', action: 'REPAIR_MODULE', moduleId: raw.moduleId as BaseModuleId };
    case 'CLEAR_RUBBLE':
      if (typeof raw.zoneId !== 'string' || !(raw.zoneId in RUBBLE_ZONES)) return null;
      return { t: 'action', action: 'CLEAR_RUBBLE', zoneId: raw.zoneId as RubbleZoneId };
    case 'TOGGLE_GENERATOR':
      return { t: 'action', action: 'TOGGLE_GENERATOR', running: Boolean(raw.running) };
    case 'REFUEL_GENERATOR':
      if (!validateAreaSlot(raw.area, raw.slot) || raw.area === 'equip') return null;
      return { t: 'action', action: 'REFUEL_GENERATOR', area: raw.area as InventoryArea, slot: raw.slot as number };
    case 'MOVE_ITEM':
      if (!validateAreaSlot(raw.fromArea, raw.fromSlot) || !validateAreaSlot(raw.toArea, raw.toSlot)) return null;
      return {
        t: 'action',
        action: 'MOVE_ITEM',
        fromArea: raw.fromArea as InventoryArea,
        fromSlot: raw.fromSlot as number | EquipSlotKey,
        toArea: raw.toArea as InventoryArea,
        toSlot: raw.toSlot as number | EquipSlotKey,
      };
    case 'ATTACH_MOD':
      if (!validateAreaSlot(raw.weaponArea, raw.weaponSlot) || !validateAreaSlot(raw.modArea, raw.modSlot) || raw.modArea === 'equip') {
        return null;
      }
      return {
        t: 'action',
        action: 'ATTACH_MOD',
        weaponArea: raw.weaponArea as InventoryArea,
        weaponSlot: raw.weaponSlot as number | EquipSlotKey,
        modArea: raw.modArea as InventoryArea,
        modSlot: raw.modSlot as number,
      };
    case 'DETACH_MOD':
      if (
        !validateAreaSlot(raw.weaponArea, raw.weaponSlot) ||
        typeof raw.modSlot !== 'string' ||
        !VALID_ATT_SLOTS.includes(raw.modSlot as AttachmentSlot)
      ) {
        return null;
      }
      return {
        t: 'action',
        action: 'DETACH_MOD',
        weaponArea: raw.weaponArea as InventoryArea,
        weaponSlot: raw.weaponSlot as number | EquipSlotKey,
        modSlot: raw.modSlot as AttachmentSlot,
      };
    case 'REPAIR_ITEM':
      if (!validateAreaSlot(raw.area, raw.slot)) return null;
      return { t: 'action', action: 'REPAIR_ITEM', area: raw.area as InventoryArea, slot: raw.slot as number | EquipSlotKey };
    case 'USE_BASE_ITEM':
      if (!validateAreaSlot(raw.area, raw.slot) || raw.area === 'equip') return null;
      return { t: 'action', action: 'USE_BASE_ITEM', area: raw.area as InventoryArea, slot: raw.slot as number };
    case 'BUY_ITEM': {
      if (typeof raw.traderId !== 'string' || !(raw.traderId in TRADERS)) return null;
      const offerIdx = Number(raw.offerIndex);
      if (!Number.isInteger(offerIdx) || offerIdx < 0 || offerIdx >= TRADERS[raw.traderId as TraderId].offers.length) {
        return null;
      }
      return { t: 'action', action: 'BUY_ITEM', traderId: raw.traderId as TraderId, offerIndex: offerIdx };
    }
    case 'SELL_ITEM':
      if (typeof raw.traderId !== 'string' || !(raw.traderId in TRADERS)) return null;
      if (!validateAreaSlot(raw.area, raw.slot) || raw.area === 'equip') return null;
      return { t: 'action', action: 'SELL_ITEM', traderId: raw.traderId as TraderId, area: raw.area as InventoryArea, slot: raw.slot as number };
    case 'ACCEPT_QUEST':
      if (typeof raw.questId !== 'string' || !QUESTS.some((q) => q.id === raw.questId)) return null;
      return { t: 'action', action: 'ACCEPT_QUEST', questId: raw.questId };
    case 'CLAIM_QUEST':
      if (typeof raw.questId !== 'string' || !QUESTS.some((q) => q.id === raw.questId)) return null;
      return { t: 'action', action: 'CLAIM_QUEST', questId: raw.questId };
    case 'TRIGGER_PRESTIGE': {
      const totem =
        raw.totemId === null || (typeof raw.totemId === 'string' && PRESTIGE_RULES.totems.some((t) => t.id === raw.totemId))
          ? (raw.totemId as string | null)
          : null;
      return { t: 'action', action: 'TRIGGER_PRESTIGE', wipeBunker: Boolean(raw.wipeBunker), totemId: totem };
    }
    case 'CLAIM_PROFILE': {
      const tok = sanitizeToken(raw.oldToken);
      if (!tok) return null;
      return { t: 'action', action: 'CLAIM_PROFILE', oldToken: tok };
    }
    case 'LOOT_TAKE':
      if (
        typeof raw.containerId !== 'number' ||
        !Number.isInteger(raw.containerId) ||
        typeof raw.slotIndex !== 'number' ||
        !Number.isInteger(raw.slotIndex) ||
        raw.slotIndex < 0 ||
        raw.slotIndex >= 32
      ) {
        return null;
      }
      return { t: 'action', action: 'LOOT_TAKE', containerId: raw.containerId, slotIndex: raw.slotIndex };
    case 'LOOT_CLOSE':
      return { t: 'action', action: 'LOOT_CLOSE' };
    case 'DROP_BACKPACK_ITEM':
      if (
        typeof raw.slotIndex !== 'number' ||
        !Number.isInteger(raw.slotIndex) ||
        raw.slotIndex < 0 ||
        raw.slotIndex >= BACKPACK_MAX_SLOTS
      ) {
        return null;
      }
      return { t: 'action', action: 'DROP_BACKPACK_ITEM', slotIndex: raw.slotIndex };
    case 'USE_RAID_BELT':
      if (typeof raw.beltIndex !== 'number' || !Number.isInteger(raw.beltIndex) || raw.beltIndex < 0 || raw.beltIndex >= BELT_SLOTS) {
        return null;
      }
      return { t: 'action', action: 'USE_RAID_BELT', beltIndex: raw.beltIndex };
    case 'LOCKPICK_RESULT':
      if (typeof raw.containerId !== 'number' || !Number.isInteger(raw.containerId)) return null;
      return {
        t: 'action',
        action: 'LOCKPICK_RESULT',
        containerId: raw.containerId,
        success: Boolean(raw.success),
        picksUsed: clamp(Math.floor(Number(raw.picksUsed) || 0), 0, 5),
      };
    case 'SWITCH_SPECTATE':
      return { t: 'action', action: 'SWITCH_SPECTATE' };
    default:
      return null;
  }
}

export function sanitizeProfile(raw: unknown, fallbackToken: string): PlayerProfile | null {
  if (!isPlainObject(raw)) return null;
  const token = sanitizeToken(raw.token) ?? sanitizeToken(fallbackToken);
  if (!token) return null;

  const eqRaw = isPlainObject(raw.equipment) ? raw.equipment : {};
  const bpGear = sanitizeInventoryEntry(eqRaw.backpackGear);
  const bpSlots = bpGear ? (ITEMS[bpGear.itemId]?.backpackGear?.slots ?? BACKPACK_BASE_SLOTS) : BACKPACK_BASE_SLOTS;

  const trRaw = isPlainObject(raw.trauma) ? raw.trauma : {};
  const qRaw = isPlainObject(raw.quests) ? raw.quests : {};
  const activeQ: Record<string, number> = {};
  if (isPlainObject(qRaw.active)) {
    for (const [k, v] of Object.entries(qRaw.active)) {
      if (QUESTS.some((q) => q.id === k) && Number.isFinite(Number(v))) {
        activeQ[k] = Math.max(0, Math.floor(Number(v)));
      }
    }
  }
  const doneQ = Array.isArray(qRaw.completedIds)
    ? qRaw.completedIds.filter((x): x is string => typeof x === 'string' && QUESTS.some((q) => q.id === x))
    : [];

  const presRaw = isPlainObject(raw.prestige) ? raw.prestige : {};

  return {
    token,
    name: sanitizeName(raw.name),
    hp: clamp(Math.floor(Number(raw.hp) || 100), 1, 100),
    maxHp: 100,
    credits: Math.max(0, Math.floor(Number(raw.credits) || 0)),
    trauma: {
      bleed: trRaw.bleed === 2 ? 2 : trRaw.bleed === 1 ? 1 : 0,
      fracture: Boolean(trRaw.fracture),
      hunger: clamp(Math.floor(Number(trRaw.hunger ?? 90)), 0, 100),
      thirst: clamp(Math.floor(Number(trRaw.thirst ?? 90)), 0, 100),
      radiation: clamp(Math.floor(Number(trRaw.radiation ?? 0)), 0, 100),
    },
    equipment: {
      primary: sanitizeInventoryEntry(eqRaw.primary),
      secondary: sanitizeInventoryEntry(eqRaw.secondary),
      melee: sanitizeInventoryEntry(eqRaw.melee),
      armor: sanitizeInventoryEntry(eqRaw.armor),
      helmet: sanitizeInventoryEntry(eqRaw.helmet),
      mask: sanitizeInventoryEntry(eqRaw.mask),
      backpackGear: bpGear,
    },
    belt: sanitizeSaveSlots(raw.belt, BELT_SLOTS, BELT_SLOTS),
    backpack: sanitizeSaveSlots(raw.backpack, bpSlots, BACKPACK_MAX_SLOTS),
    safeBox: sanitizeSaveSlots(raw.safeBox, SAFEBOX_SLOTS, SAFEBOX_SLOTS),
    traderRep: sanitizeTraderRep(raw.traderRep),
    quests: { active: activeQ, completedIds: doneQ },
    killsByKind: isPlainObject(raw.killsByKind) ? (raw.killsByKind as PlayerProfile['killsByKind']) : {},
    prestige: {
      tier: Math.max(0, Math.floor(Number(presRaw.tier) || 0)),
      totalWipes: Math.max(0, Math.floor(Number(presRaw.totalWipes) || 0)),
      badges: Array.isArray(presRaw.badges) ? presRaw.badges.filter((b): b is string => typeof b === 'string').slice(0, 20) : [],
      totemId: typeof presRaw.totemId === 'string' ? presRaw.totemId : null,
    },
  };
}

export function validateSaveEnvelope(
  raw: unknown,
): { ok: true; save: SaveEnvelope } | { ok: false; reason: 'FUTURE_SCHEMA' | 'CORRUPT' } {
  if (!isPlainObject(raw) || typeof raw.schemaVersion !== 'number') {
    return { ok: false, reason: 'CORRUPT' };
  }
  if (raw.schemaVersion > SCHEMA_VERSION) {
    return { ok: false, reason: 'FUTURE_SCHEMA' };
  }
  if (raw.schemaVersion === 1) {
    const migrated = migrateSaveV1ToV2(raw);
    return migrated ? { ok: true, save: migrated } : { ok: false, reason: 'CORRUPT' };
  }
  if (raw.schemaVersion !== SCHEMA_VERSION || !isPlainObject(raw.baseState) || !isPlainObject(raw.profiles)) {
    return { ok: false, reason: 'CORRUPT' };
  }

  const bs = raw.baseState;
  const modRaw = isPlainObject(bs.modules) ? bs.modules : {};
  const modules = {} as Record<BaseModuleId, BaseModuleState>;
  for (const id of Object.keys(BASE_MODULES) as BaseModuleId[]) {
    modules[id] = ensureValidModuleState(id, modRaw[id]);
  }
  const vaultLvl = modules.stash_vault.level;
  const stashUnlocked = vaultLvl >= 5 ? 80 : vaultLvl === 4 ? 64 : vaultLvl === 3 ? 48 : vaultLvl === 2 ? 32 : 16;

  const pwrRaw = isPlainObject(bs.power) ? bs.power : {};
  const genLvl = modules.generator.level;
  const maxFuel = genLvl > 0 ? 20 + genLvl * 20 : 40;

  const statsRaw = isPlainObject(bs.stats) ? bs.stats : {};
  const profiles: Record<string, PlayerProfile> = {};
  for (const [k, v] of Object.entries(raw.profiles)) {
    const p = sanitizeProfile(v, k);
    if (p) profiles[p.token] = p;
  }

  let escrow: SaveEnvelope['activeRaidEscrow'] = null;
  if (isPlainObject(raw.activeRaidEscrow) && typeof raw.activeRaidEscrow.raidId === 'string') {
    const preRaw = isPlainObject(raw.activeRaidEscrow.preRaidProfiles) ? raw.activeRaidEscrow.preRaidProfiles : {};
    const pre: Record<string, PlayerProfile> = {};
    for (const [k, v] of Object.entries(preRaw)) {
      const p = sanitizeProfile(v, k);
      if (p) pre[p.token] = p;
    }
    const did = typeof raw.activeRaidEscrow.districtId === 'string' && raw.activeRaidEscrow.districtId in DISTRICTS
      ? (raw.activeRaidEscrow.districtId as DistrictId)
      : 'suburb_01';
    escrow = {
      raidId: raw.activeRaidEscrow.raidId,
      districtId: did,
      preRaidProfiles: pre,
      settledTokens: Array.isArray(raw.activeRaidEscrow.settledTokens)
        ? raw.activeRaidEscrow.settledTokens.filter((s): s is string => typeof s === 'string')
        : [],
    };
  }

  return {
    ok: true,
    save: {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: Number(raw.updatedAt) || Date.now(),
      baseState: {
        modules,
        rubbleCleared: sanitizeRubbleList(bs.rubbleCleared),
        power: {
          fuel: clamp(Number(pwrRaw.fuel) || 0, 0, maxFuel),
          maxFuel,
          running: genLvl > 0 && Boolean(pwrRaw.running) && Number(pwrRaw.fuel) > 0,
        },
        stashSlotsUnlocked: stashUnlocked,
        stash: sanitizeSaveSlots(bs.stash, STASH_MAX_SLOTS, STASH_MAX_SLOTS),
        baseThreat: Math.max(0, Math.min(100, Math.floor(Number(bs.baseThreat) || 0))),
        stats: {
          raidsPlayed: Math.max(0, Math.floor(Number(statsRaw.raidsPlayed) || 0)),
          extractions: Math.max(0, Math.floor(Number(statsRaw.extractions) || 0)),
          kills: Math.max(0, Math.floor(Number(statsRaw.kills) || 0)),
          bossKills: Math.max(0, Math.floor(Number(statsRaw.bossKills) || 0)),
        },
      },
      profiles,
      activeRaidEscrow: escrow,
    },
  };
}
