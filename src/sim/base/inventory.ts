import {
  BACKPACK_BASE_SLOTS,
  ITEMS,
  PRESTIGE_RULES,
  createZeroToHeroBaseState,
  createZeroToHeroProfile,
  type EquipSlotKey,
  type InventoryEntry,
  type PlayerProfile,
  type SaveEnvelope,
} from '../../protocol';

export function cloneEntry(e: InventoryEntry | null): InventoryEntry | null {
  if (!e) return null;
  return {
    ...e,
    attachments: e.attachments ? { ...e.attachments } : undefined,
  };
}

export function cloneProfile(p: PlayerProfile): PlayerProfile {
  return {
    ...p,
    trauma: { ...p.trauma },
    equipment: {
      primary: cloneEntry(p.equipment.primary),
      secondary: cloneEntry(p.equipment.secondary),
      melee: cloneEntry(p.equipment.melee),
      armor: cloneEntry(p.equipment.armor),
      helmet: cloneEntry(p.equipment.helmet),
      mask: cloneEntry(p.equipment.mask),
      backpackGear: cloneEntry(p.equipment.backpackGear),
    },
    belt: p.belt.map(cloneEntry),
    backpack: p.backpack.map(cloneEntry),
    safeBox: p.safeBox.map(cloneEntry),
    traderRep: { ...p.traderRep },
    quests: {
      active: { ...p.quests.active },
      completedIds: [...p.quests.completedIds],
    },
    killsByKind: { ...p.killsByKind },
    prestige: { ...p.prestige, badges: [...p.prestige.badges] },
  };
}

export function makeFreshEntry(itemId: string, qty: number): InventoryEntry {
  const def = ITEMS[itemId];
  const entry: InventoryEntry = { itemId, qty };
  if (def?.weapon) {
    entry.ammoInMag = def.weapon.magSize;
    entry.durability = def.weapon.maxDurability;
    entry.loadedAmmoId = def.weapon.defaultAmmoId;
  } else if (def?.armor) {
    entry.durability = def.armor.maxDurability;
  } else if (def?.helmet) {
    entry.durability = def.helmet.maxDurability;
  } else if (def?.mask) {
    entry.durability = def.mask.maxFilterSec;
  } else if (def?.category === 'keycard') {
    entry.durability = 3;
  }
  return entry;
}

export function createStarterProfile(token: string, name: string, totemId?: string | null): PlayerProfile {
  const p = createZeroToHeroProfile(token, name);
  if (totemId && PRESTIGE_RULES.totems.some((t) => t.id === totemId)) {
    p.prestige.totemId = totemId;
    if (totemId === 'totem_scav') {
      p.credits = 600;
      p.equipment.secondary = makeFreshEntry('pistol', 1);
      p.backpack[0] = makeFreshEntry('ammo_9x18_fmj', 16);
    }
  }
  return p;
}

export function ensureStarterKit(profile: PlayerProfile): void {
  if (!profile.equipment.melee) {
    profile.equipment.melee = makeFreshEntry('shiv', 1);
  }
  if (!profile.belt.some(Boolean)) {
    profile.belt[0] = makeFreshEntry('bandage', 1);
  }
}

export function createDefaultSave(hostToken: string, hostName: string): SaveEnvelope {
  const baseState = createZeroToHeroBaseState();
  const hostProfile = createStarterProfile(hostToken, hostName);
  return {
    schemaVersion: 2,
    updatedAt: Date.now(),
    baseState,
    profiles: { [hostToken]: hostProfile },
    activeRaidEscrow: null,
  };
}

export function getOrCreateProfile(save: SaveEnvelope, token: string, name: string): PlayerProfile {
  const existing = save.profiles[token];
  if (existing) {
    existing.name = name;
    syncBackpackCapacity(save, existing);
    return existing;
  }
  const fresh = createStarterProfile(token, name);
  save.profiles[token] = fresh;
  return fresh;
}

export function syncBackpackCapacity(save: SaveEnvelope, profile: PlayerProfile): void {
  const gear = profile.equipment.backpackGear;
  const targetSlots = gear ? (ITEMS[gear.itemId]?.backpackGear?.slots ?? BACKPACK_BASE_SLOTS) : BACKPACK_BASE_SLOTS;
  if (profile.backpack.length === targetSlots) return;

  if (profile.backpack.length < targetSlots) {
    while (profile.backpack.length < targetSlots) profile.backpack.push(null);
    return;
  }
  // Shrinking: spill items smoothly into base stash before truncating
  while (profile.backpack.length > targetSlots) {
    const popped = profile.backpack.pop();
    if (popped) {
      addItemToSlots(save.baseState.stash, popped, save.baseState.stashSlotsUnlocked);
    }
  }
}

export function countItemInSlots(slots: readonly (InventoryEntry | null)[], itemId: string, limit = slots.length): number {
  let total = 0;
  const max = Math.min(limit, slots.length);
  for (let i = 0; i < max; i++) {
    const s = slots[i];
    if (s && s.itemId === itemId) total += s.qty;
  }
  return total;
}

export function consumeItemFromSlots(slots: (InventoryEntry | null)[], itemId: string, qtyNeeded: number): boolean {
  if (countItemInSlots(slots, itemId) < qtyNeeded) return false;
  let rem = qtyNeeded;
  for (let i = 0; i < slots.length && rem > 0; i++) {
    const s = slots[i];
    if (!s || s.itemId !== itemId) continue;
    const take = Math.min(rem, s.qty);
    s.qty -= take;
    rem -= take;
    if (s.qty <= 0) slots[i] = null;
  }
  return true;
}

export function addItemToSlots(
  slots: (InventoryEntry | null)[],
  incoming: InventoryEntry,
  maxSlotLimit = slots.length,
): number {
  const def = ITEMS[incoming.itemId];
  if (!def) return incoming.qty;
  let rem = incoming.qty;
  const cap = Math.min(maxSlotLimit, slots.length);

  if (def.maxStack > 1) {
    for (let i = 0; i < cap && rem > 0; i++) {
      const s = slots[i];
      if (!s || s.itemId !== incoming.itemId || s.qty >= def.maxStack) continue;
      const add = Math.min(rem, def.maxStack - s.qty);
      s.qty += add;
      rem -= add;
    }
  }

  for (let i = 0; i < cap && rem > 0; i++) {
    if (slots[i] !== null) continue;
    const add = Math.min(rem, def.maxStack);
    const copy = cloneEntry({ ...incoming, qty: add })!;
    slots[i] = copy;
    rem -= add;
  }

  return rem;
}

export function canAcceptIntoEquip(slot: EquipSlotKey, entry: InventoryEntry): boolean {
  const def = ITEMS[entry.itemId];
  if (!def) return false;
  if (slot === 'primary') return def.category === 'weapon';
  if (slot === 'secondary') return def.category === 'weapon' && def.weapon!.tier <= 2 && def.weapon!.caliber !== '12ga';
  if (slot === 'melee') return def.category === 'melee';
  if (slot === 'armor') return def.category === 'armor';
  if (slot === 'helmet') return def.category === 'helmet';
  if (slot === 'mask') return def.category === 'mask';
  if (slot === 'backpackGear') return def.category === 'backpack_gear';
  return false;
}
