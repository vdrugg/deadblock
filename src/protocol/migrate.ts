import { BASE_MODULES, ITEMS, TRADERS } from './catalog';
import {
  BACKPACK_BASE_SLOTS,
  BACKPACK_MAX_SLOTS,
  BELT_SLOTS,
  SAFEBOX_SLOTS,
  SCHEMA_VERSION,
  STASH_BASE_SLOTS,
  STASH_MAX_SLOTS,
} from './constants';
import type {
  AttachmentSlot,
  BaseModuleId,
  BaseModuleState,
  BaseState,
  InventoryEntry,
  PlayerProfile,
  RubbleZoneId,
  SaveEnvelope,
  TraderId,
} from './types';

function isPlain(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const VALID_ATT_SLOTS: readonly AttachmentSlot[] = ['muzzle', 'optic', 'rail', 'mag'];
const ALL_MODULE_IDS = Object.keys(BASE_MODULES) as BaseModuleId[];
const ALL_TRADER_IDS = Object.keys(TRADERS) as TraderId[];

export function sanitizeInventoryEntry(raw: unknown): InventoryEntry | null {
  if (!isPlain(raw) || typeof raw.itemId !== 'string') return null;
  const def = ITEMS[raw.itemId];
  if (!def) return null;
  const rawQty = Number(raw.qty);
  if (!Number.isFinite(rawQty) || rawQty < 1) return null;
  const qty = Math.min(def.maxStack, Math.floor(rawQty));

  const out: InventoryEntry = { itemId: raw.itemId, qty };

  if (def.weapon) {
    const rawAmmo = Number(raw.ammoInMag);
    out.ammoInMag = Number.isFinite(rawAmmo)
      ? Math.max(0, Math.min(def.weapon.magSize * 2, Math.floor(rawAmmo)))
      : 0;
    const rawDur = Number(raw.durability);
    out.durability = Number.isFinite(rawDur)
      ? Math.max(0, Math.min(def.weapon.maxDurability, Math.round(rawDur * 10) / 10))
      : def.weapon.maxDurability;
    out.loadedAmmoId =
      typeof raw.loadedAmmoId === 'string' && ITEMS[raw.loadedAmmoId]?.ammo?.caliber === def.weapon.caliber
        ? raw.loadedAmmoId
        : def.weapon.defaultAmmoId;
    if (raw.jammed === true) out.jammed = true;
    if (isPlain(raw.attachments)) {
      const cleanAtt: Partial<Record<AttachmentSlot, string>> = {};
      for (const slot of VALID_ATT_SLOTS) {
        const modId = raw.attachments[slot];
        if (typeof modId === 'string' && ITEMS[modId]?.attachment?.slot === slot) {
          cleanAtt[slot] = modId;
        }
      }
      if (Object.keys(cleanAtt).length > 0) out.attachments = cleanAtt;
    }
  } else if (def.armor && typeof raw.durability === 'number' && Number.isFinite(raw.durability)) {
    out.durability = Math.max(0, Math.min(def.armor.maxDurability, Math.floor(raw.durability)));
  } else if (def.helmet && typeof raw.durability === 'number' && Number.isFinite(raw.durability)) {
    out.durability = Math.max(0, Math.min(def.helmet.maxDurability, Math.floor(raw.durability)));
  } else if (def.mask && typeof raw.durability === 'number' && Number.isFinite(raw.durability)) {
    out.durability = Math.max(0, Math.min(def.mask.maxFilterSec, Math.floor(raw.durability)));
  } else if (def.category === 'keycard' && typeof raw.durability === 'number' && Number.isFinite(raw.durability)) {
    out.durability = Math.max(1, Math.min(3, Math.floor(raw.durability)));
  }

  return out;
}

export function createZeroToHeroProfile(token: string, name: string, starterBadge?: string): PlayerProfile {
  const backpack: (InventoryEntry | null)[] = Array(BACKPACK_BASE_SLOTS).fill(null);
  const belt: (InventoryEntry | null)[] = Array(BELT_SLOTS).fill(null);
  belt[0] = { itemId: 'bandage', qty: 1 };
  belt[1] = { itemId: 'flare', qty: 1 };

  const traderRep: Record<TraderId, number> = { fence: 0, medic: 0, mechanic: 0, prapor: 0 };

  return {
    token,
    name,
    hp: 100,
    maxHp: 100,
    credits: 250,
    trauma: { bleed: 0, fracture: false, hunger: 92, thirst: 92, radiation: 0 },
    equipment: {
      primary: null,
      secondary: null,
      melee: { itemId: 'shiv', qty: 1 },
      armor: null,
      helmet: null,
      mask: null,
      backpackGear: null,
    },
    belt,
    backpack,
    safeBox: Array(SAFEBOX_SLOTS).fill(null),
    traderRep,
    quests: { active: { q_fence_start: 0 }, completedIds: [] },
    killsByKind: {},
    prestige: {
      tier: 0,
      totalWipes: 0,
      badges: starterBadge ? [starterBadge] : [],
      totemId: null,
    },
  };
}

export function createZeroToHeroBaseState(): BaseState {
  const modules = {} as Record<BaseModuleId, BaseModuleState>;
  for (const id of ALL_MODULE_IDS) {
    const def = BASE_MODULES[id];
    const startLvl = id === 'stash_vault' || id === 'radio' ? 1 : 0;
    modules[id] = {
      level: startLvl,
      hp: startLvl > 0 ? def.maxHp : 0,
      maxHp: def.maxHp,
      destroyed: false,
    };
  }

  const stash: (InventoryEntry | null)[] = Array(STASH_MAX_SLOTS).fill(null);
  stash[0] = { itemId: 'scrap', qty: 2 };
  stash[1] = { itemId: 'wood_planks', qty: 2 };
  stash[2] = { itemId: 'canned_food', qty: 1 };
  stash[3] = { itemId: 'water_flask', qty: 1 };

  return {
    modules,
    rubbleCleared: [],
    power: { fuel: 0, maxFuel: 40, running: false },
    stashSlotsUnlocked: STASH_BASE_SLOTS,
    stash,
    baseThreat: 0,
    stats: { raidsPlayed: 0, extractions: 0, kills: 0, bossKills: 0 },
  };
}

/** Non-destructive upgrade from legacy schemaVersion 1 saves into Zero-to-Hero v2 with a Pioneer badge. */
export function migrateSaveV1ToV2(rawV1: Record<string, unknown>): SaveEnvelope | null {
  if (rawV1.schemaVersion !== 1 || !isPlain(rawV1.baseState) || !isPlain(rawV1.profiles)) return null;

  const baseState = createZeroToHeroBaseState();
  const legacyStash = Array.isArray(rawV1.baseState.stash) ? rawV1.baseState.stash : [];
  let dstIdx = 4;
  for (let i = 0; i < legacyStash.length && dstIdx < STASH_BASE_SLOTS; i++) {
    const clean = sanitizeInventoryEntry(legacyStash[i]);
    if (clean) {
      baseState.stash[dstIdx++] = clean;
    }
  }

  const profiles: Record<string, PlayerProfile> = {};
  for (const [token, rp] of Object.entries(rawV1.profiles)) {
    if (!isPlain(rp) || typeof rp.name !== 'string') continue;
    const p = createZeroToHeroProfile(token, rp.name.slice(0, 18) || 'Выживший', 'badge_v1_pioneer');
    p.credits = 600;
    profiles[token] = p;
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: Date.now(),
    baseState,
    profiles,
    activeRaidEscrow: null,
  };
}

export function sanitizeSaveSlots(
  rawArr: unknown,
  len: number,
  maxAllowed = BACKPACK_MAX_SLOTS,
): (InventoryEntry | null)[] {
  const arr = Array.isArray(rawArr) ? rawArr : [];
  const cap = Math.min(len, maxAllowed);
  const out: (InventoryEntry | null)[] = Array(cap).fill(null);
  for (let i = 0; i < cap; i++) {
    out[i] = sanitizeInventoryEntry(arr[i]);
  }
  return out;
}

export function ensureValidModuleState(id: BaseModuleId, raw: unknown): BaseModuleState {
  const def = BASE_MODULES[id];
  const minLvl = id === 'stash_vault' || id === 'radio' ? 1 : 0;
  if (!isPlain(raw)) {
    return { level: minLvl, hp: minLvl > 0 ? def.maxHp : 0, maxHp: def.maxHp, destroyed: false };
  }
  const level = Math.max(minLvl, Math.min(def.maxLevel, Math.floor(Number(raw.level) || 0)));
  const maxHp = def.maxHp;
  const hp = Math.max(0, Math.min(maxHp, Math.floor(Number(raw.hp) || (level > 0 ? maxHp : 0))));
  return {
    level,
    hp,
    maxHp,
    destroyed: level > 0 && hp === 0 ? true : Boolean(raw.destroyed && level > 0),
  };
}

export function sanitizeRubbleList(raw: unknown): RubbleZoneId[] {
  const valid: readonly RubbleZoneId[] = ['west_wing', 'east_wing', 'range_bay', 'vault_alcove'];
  if (!Array.isArray(raw)) return [];
  const set = new Set<RubbleZoneId>();
  for (const item of raw) {
    if (typeof item === 'string' && valid.includes(item as RubbleZoneId)) {
      set.add(item as RubbleZoneId);
    }
  }
  return [...set];
}

export function sanitizeTraderRep(raw: unknown): Record<TraderId, number> {
  const rep: Record<TraderId, number> = { fence: 0, medic: 0, mechanic: 0, prapor: 0 };
  if (!isPlain(raw)) return rep;
  for (const id of ALL_TRADER_IDS) {
    const val = Number(raw[id]);
    if (Number.isFinite(val) && val >= 0) rep[id] = Math.floor(val);
  }
  return rep;
}
