import { DISTRICTS, ITEMS, RECIPES, STATIONS } from './catalog';
import {
  BACKPACK_SLOTS,
  PROTOCOL_VERSION,
  SCHEMA_VERSION,
  STASH_SLOTS,
  type ClientActionMsg,
  type ClientHelloMsg,
  type ClientInputCmd,
  type EquipSlotKey,
  type InventoryArea,
  type InventoryEntry,
  type PlayerProfile,
  type SaveEnvelope,
  type StationId,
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
    (activeSlot !== 0 && activeSlot !== 1) ||
    typeof mask !== 'number' ||
    !Number.isInteger(mask)
  ) {
    return null;
  }

  let mx = clamp(moveX, -1, 1);
  let my = clamp(moveY, -1, 1);
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }

  return {
    t: 'input',
    inputSeq,
    viewTick,
    sentAt,
    moveX: mx,
    moveY: my,
    aimAngle: ((aimAngle % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI,
    activeSlot,
    mask: mask & 0x7ff,
  };
}

const VALID_AREAS = new Set<InventoryArea>(['stash', 'backpack', 'equip']);
const VALID_EQUIP_KEYS = new Set<EquipSlotKey>(['primary', 'melee', 'armor', 'quickHeal']);

export function validateActionMsg(raw: unknown): ClientActionMsg | null {
  if (!isPlainObject(raw) || raw.t !== 'action' || typeof raw.action !== 'string') return null;
  switch (raw.action) {
    case 'SET_NAME':
      return { t: 'action', action: 'SET_NAME', name: sanitizeName(raw.name) };
    case 'SELECT_DISTRICT':
      if (typeof raw.districtId === 'string' && raw.districtId in DISTRICTS) {
        return { t: 'action', action: 'SELECT_DISTRICT', districtId: raw.districtId as keyof typeof DISTRICTS };
      }
      return null;
    case 'SET_READY':
      return { t: 'action', action: 'SET_READY', ready: Boolean(raw.ready) };
    case 'START_RAID':
      return { t: 'action', action: 'START_RAID' };
    case 'CRAFT':
      if (typeof raw.recipeId === 'string' && RECIPES.some((r) => r.id === raw.recipeId)) {
        return { t: 'action', action: 'CRAFT', recipeId: raw.recipeId };
      }
      return null;
    case 'UPGRADE_STATION':
      if (typeof raw.stationId === 'string' && raw.stationId in STATIONS) {
        return { t: 'action', action: 'UPGRADE_STATION', stationId: raw.stationId as StationId };
      }
      return null;
    case 'MOVE_ITEM': {
      const { fromArea, fromSlot, toArea, toSlot } = raw;
      if (
        typeof fromArea !== 'string' ||
        typeof toArea !== 'string' ||
        !VALID_AREAS.has(fromArea as InventoryArea) ||
        !VALID_AREAS.has(toArea as InventoryArea)
      ) {
        return null;
      }
      const validSlot = (area: InventoryArea, slot: unknown): boolean => {
        if (area === 'equip') return typeof slot === 'string' && VALID_EQUIP_KEYS.has(slot as EquipSlotKey);
        if (typeof slot !== 'number' || !Number.isInteger(slot)) return false;
        return area === 'stash' ? slot >= 0 && slot < STASH_SLOTS : slot >= 0 && slot < BACKPACK_SLOTS;
      };
      if (!validSlot(fromArea as InventoryArea, fromSlot) || !validSlot(toArea as InventoryArea, toSlot)) {
        return null;
      }
      return {
        t: 'action',
        action: 'MOVE_ITEM',
        fromArea: fromArea as InventoryArea,
        fromSlot: fromSlot as number | EquipSlotKey,
        toArea: toArea as InventoryArea,
        toSlot: toSlot as number | EquipSlotKey,
      };
    }
    case 'CLAIM_PROFILE': {
      const oldToken = sanitizeToken(raw.oldToken);
      if (!oldToken) return null;
      return { t: 'action', action: 'CLAIM_PROFILE', oldToken };
    }
    case 'LOOT_TAKE':
      if (
        typeof raw.containerId === 'number' &&
        Number.isInteger(raw.containerId) &&
        raw.containerId >= 0 &&
        typeof raw.slotIndex === 'number' &&
        Number.isInteger(raw.slotIndex) &&
        raw.slotIndex >= 0 &&
        raw.slotIndex < 16
      ) {
        return { t: 'action', action: 'LOOT_TAKE', containerId: raw.containerId, slotIndex: raw.slotIndex };
      }
      return null;
    case 'LOOT_CLOSE':
      return { t: 'action', action: 'LOOT_CLOSE' };
    case 'DROP_BACKPACK_ITEM':
      if (
        typeof raw.slotIndex === 'number' &&
        Number.isInteger(raw.slotIndex) &&
        raw.slotIndex >= 0 &&
        raw.slotIndex < BACKPACK_SLOTS
      ) {
        return { t: 'action', action: 'DROP_BACKPACK_ITEM', slotIndex: raw.slotIndex };
      }
      return null;
    case 'SWITCH_SPECTATE':
      return { t: 'action', action: 'SWITCH_SPECTATE' };
    default:
      return null;
  }
}

function sanitizeEntry(raw: unknown): InventoryEntry | null {
  if (!isPlainObject(raw) || typeof raw.itemId !== 'string') return null;
  const def = ITEMS[raw.itemId];
  if (!def) return null;
  const qty = typeof raw.qty === 'number' && Number.isInteger(raw.qty) ? clamp(raw.qty, 1, def.maxStack) : 1;
  const entry: InventoryEntry = { itemId: def.id, qty };
  if (def.weapon && typeof raw.ammoInMag === 'number' && Number.isInteger(raw.ammoInMag)) {
    entry.ammoInMag = clamp(raw.ammoInMag, 0, def.weapon.magSize);
  }
  if (def.armor && typeof raw.durability === 'number' && Number.isFinite(raw.durability)) {
    entry.durability = clamp(Math.round(raw.durability), 0, def.armor.maxDurability);
  }
  return entry;
}

function sanitizeProfile(token: string, raw: unknown): PlayerProfile | null {
  if (!isPlainObject(raw)) return null;
  const eqRaw = isPlainObject(raw.equipment) ? raw.equipment : {};
  const primary = sanitizeEntry(eqRaw.primary);
  const melee = sanitizeEntry(eqRaw.melee);
  const armor = sanitizeEntry(eqRaw.armor);
  const quickHeal = sanitizeEntry(eqRaw.quickHeal);
  const bpRaw = Array.isArray(raw.backpack) ? raw.backpack : [];
  const backpack: (InventoryEntry | null)[] = Array.from({ length: BACKPACK_SLOTS }, (_, i) =>
    sanitizeEntry(bpRaw[i]),
  );
  const maxHp = 100;
  const hp = typeof raw.hp === 'number' && Number.isFinite(raw.hp) ? clamp(Math.round(raw.hp), 1, maxHp) : maxHp;
  return {
    token,
    name: sanitizeName(raw.name),
    hp,
    maxHp,
    equipment: {
      primary: primary && ITEMS[primary.itemId]?.weapon ? primary : null,
      melee: melee && ITEMS[melee.itemId]?.melee ? melee : null,
      armor: armor && ITEMS[armor.itemId]?.armor ? armor : null,
      quickHeal: quickHeal && ITEMS[quickHeal.itemId]?.heal ? quickHeal : null,
    },
    backpack,
  };
}

export type SaveValidationResult =
  | { ok: true; save: SaveEnvelope }
  | { ok: false; reason: 'FUTURE_SCHEMA' | 'CORRUPT'; message: string };

export function validateSaveEnvelope(raw: unknown): SaveValidationResult {
  if (!isPlainObject(raw) || typeof raw.schemaVersion !== 'number' || !Number.isInteger(raw.schemaVersion)) {
    return { ok: false, reason: 'CORRUPT', message: 'Повреждённый формат файла сохранения.' };
  }
  if (raw.schemaVersion > SCHEMA_VERSION) {
    return {
      ok: false,
      reason: 'FUTURE_SCHEMA',
      message: `Файл сохранения версии v${raw.schemaVersion} новее поддерживаемой v${SCHEMA_VERSION}. Обновите DEADBLOCK.`,
    };
  }
  if (raw.schemaVersion !== SCHEMA_VERSION || !isPlainObject(raw.baseState) || !isPlainObject(raw.profiles)) {
    return { ok: false, reason: 'CORRUPT', message: 'Отсутствуют обязательные разделы сохранения.' };
  }
  const stRaw = isPlainObject(raw.baseState.stations) ? raw.baseState.stations : {};
  const stations: Record<StationId, number> = {
    workbench: clamp(typeof stRaw.workbench === 'number' ? Math.round(stRaw.workbench) : 1, 1, 3),
    medbay: clamp(typeof stRaw.medbay === 'number' ? Math.round(stRaw.medbay) : 1, 1, 3),
    generator: clamp(typeof stRaw.generator === 'number' ? Math.round(stRaw.generator) : 1, 1, 3),
    radio: clamp(typeof stRaw.radio === 'number' ? Math.round(stRaw.radio) : 1, 1, 3),
  };
  const stashRaw = Array.isArray(raw.baseState.stash) ? raw.baseState.stash : [];
  const stash = Array.from({ length: STASH_SLOTS }, (_, i) => sanitizeEntry(stashRaw[i]));
  const statsRaw = isPlainObject(raw.baseState.stats) ? raw.baseState.stats : {};
  const profiles: Record<string, PlayerProfile> = {};
  for (const [k, v] of Object.entries(raw.profiles)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    const tok = sanitizeToken(k);
    if (!tok) continue;
    const p = sanitizeProfile(tok, v);
    if (p) profiles[tok] = p;
  }
  const activeRaidEscrow =
    isPlainObject(raw.activeRaidEscrow) &&
    typeof raw.activeRaidEscrow.raidId === 'string' &&
    typeof raw.activeRaidEscrow.districtId === 'string' &&
    raw.activeRaidEscrow.districtId in DISTRICTS &&
    isPlainObject(raw.activeRaidEscrow.preRaidProfiles)
      ? {
          raidId: raw.activeRaidEscrow.raidId,
          districtId: raw.activeRaidEscrow.districtId as keyof typeof DISTRICTS,
          preRaidProfiles: Object.fromEntries(
            Object.entries(raw.activeRaidEscrow.preRaidProfiles)
              .map(([k, v]) => {
                const tok = sanitizeToken(k);
                const prof = tok ? sanitizeProfile(tok, v) : null;
                return tok && prof ? [tok, prof] : null;
              })
              .filter((x): x is [string, PlayerProfile] => x !== null),
          ),
          settledTokens: Array.isArray(raw.activeRaidEscrow.settledTokens)
            ? raw.activeRaidEscrow.settledTokens.filter((t): t is string => sanitizeToken(t) !== null)
            : [],
        }
      : null;

  return {
    ok: true,
    save: {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
      baseState: {
        stations,
        stash,
        stats: {
          raidsPlayed: typeof statsRaw.raidsPlayed === 'number' ? Math.max(0, Math.round(statsRaw.raidsPlayed)) : 0,
          extractions: typeof statsRaw.extractions === 'number' ? Math.max(0, Math.round(statsRaw.extractions)) : 0,
          kills: typeof statsRaw.kills === 'number' ? Math.max(0, Math.round(statsRaw.kills)) : 0,
        },
      },
      profiles,
      activeRaidEscrow,
    },
  };
}

export { PROTOCOL_VERSION };
