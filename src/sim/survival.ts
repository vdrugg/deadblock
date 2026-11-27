import {
  BASE_SPRINT_SPEED,
  BASE_WALK_SPEED,
  ITEMS,
  PLAYER_DOWNED_SPEED,
  PLAYER_SNEAK_SPEED,
  PLAYER_SPRINT_SPEED,
  PLAYER_WALK_SPEED,
  StatusFlag,
  type InventoryEntry,
  type ItemDef,
  type PlayerProfile,
  type TraumaState,
} from '../protocol';

export function computeProfileWeightKg(profile: PlayerProfile): number {
  let kg = 0;
  const sumEntry = (e: InventoryEntry | null) => {
    if (!e) return;
    const def = ITEMS[e.itemId];
    if (!def) return;
    kg += def.weightKg * Math.max(1, e.qty);
    if (e.attachments) {
      for (const mid of Object.values(e.attachments)) {
        if (mid && ITEMS[mid]) kg += ITEMS[mid].weightKg;
      }
    }
  };
  sumEntry(profile.equipment.primary);
  sumEntry(profile.equipment.secondary);
  sumEntry(profile.equipment.melee);
  sumEntry(profile.equipment.armor);
  sumEntry(profile.equipment.helmet);
  sumEntry(profile.equipment.mask);
  sumEntry(profile.equipment.backpackGear);
  for (const e of profile.belt) sumEntry(e);
  for (const e of profile.backpack) sumEntry(e);
  return Math.round(kg * 10) / 10;
}

export function computeMaxCarryWeightKg(profile: PlayerProfile): number {
  const pack = profile.equipment.backpackGear ? ITEMS[profile.equipment.backpackGear.itemId]?.backpackGear : undefined;
  const bonus = pack?.maxWeightBonusKg ?? 0;
  const totemBonus = profile.prestige.totemId === 'totem_pack' ? 3 : 0;
  return 28 + bonus + totemBonus;
}

export function computeStatusFlags(
  trauma: TraumaState,
  painkillerSec: number,
  inGas: boolean,
  weightKg: number,
  maxWeightKg: number,
): number {
  let flags = 0;
  if (trauma.bleed === 1) flags |= StatusFlag.LIGHT_BLEED;
  if (trauma.bleed === 2) flags |= StatusFlag.HEAVY_BLEED;
  if (trauma.fracture) flags |= StatusFlag.FRACTURE;
  if (trauma.radiation >= 35) flags |= StatusFlag.RAD_SICK;
  if (inGas) flags |= StatusFlag.GAS_CHOKE;
  if (painkillerSec > 0) flags |= StatusFlag.PAINKILLER;
  if (weightKg >= maxWeightKg) flags |= StatusFlag.ENCUMBERED;
  else if (weightKg >= maxWeightKg * 0.75) flags |= StatusFlag.OVERWEIGHT;
  return flags;
}

/** Single shared movement speed calculator used by RaidEngine, BaseHubSim & WsClientTransport prediction. */
export function computePlayerMoveSpeed(opts: {
  baseMode: boolean;
  downed: boolean;
  sneaking: boolean;
  wantsSprint: boolean;
  stamina: number;
  staminaCooldownSec: number;
  statusFlags: number;
}): { speed: number; sprinting: boolean; moveSpeedMult: number } {
  if (opts.baseMode) {
    const canSprint = opts.wantsSprint;
    return {
      speed: canSprint ? BASE_SPRINT_SPEED : BASE_WALK_SPEED,
      sprinting: canSprint,
      moveSpeedMult: 1,
    };
  }
  if (opts.downed) {
    return { speed: PLAYER_DOWNED_SPEED, sprinting: false, moveSpeedMult: 0.32 };
  }

  let mult = 1.0;
  const fractured = Boolean(opts.statusFlags & StatusFlag.FRACTURE) && !(opts.statusFlags & StatusFlag.PAINKILLER);
  const encumbered = Boolean(opts.statusFlags & StatusFlag.ENCUMBERED);
  const overweight = Boolean(opts.statusFlags & StatusFlag.OVERWEIGHT);

  if (fractured) mult *= 0.56;
  if (encumbered) mult *= 0.58;
  else if (overweight) mult *= 0.84;

  const canSprint =
    opts.wantsSprint &&
    !opts.sneaking &&
    !fractured &&
    !encumbered &&
    opts.stamina > 2 &&
    opts.staminaCooldownSec <= 0;

  if (canSprint) {
    return { speed: Math.round(PLAYER_SPRINT_SPEED * mult), sprinting: true, moveSpeedMult: mult };
  }
  if (opts.sneaking) {
    return { speed: Math.round(PLAYER_SNEAK_SPEED * mult), sprinting: false, moveSpeedMult: mult };
  }
  return { speed: Math.round(PLAYER_WALK_SPEED * mult), sprinting: false, moveSpeedMult: mult };
}

export function applyMedicalOrConsumable(
  _profile: PlayerProfile,
  trauma: TraumaState,
  def: ItemDef,
  currentHp: number,
  currentMaxHp: number,
): { hp: number; painkillerSec: number; staminaBoost: number } {
  let hp = currentHp;
  let painkillerSec = 0;
  let staminaBoost = 0;

  if (def.heal) {
    hp = Math.min(currentMaxHp, hp + def.heal.healAmount);
    if (def.heal.curesBleed) {
      if (def.heal.curesBleed >= trauma.bleed) trauma.bleed = 0;
      else if (trauma.bleed === 2) trauma.bleed = 1;
    }
    if (def.heal.curesFracture) trauma.fracture = false;
    if (def.heal.curesRad) trauma.radiation = Math.max(0, trauma.radiation - def.heal.curesRad);
    if (def.heal.painkillerSec) painkillerSec = def.heal.painkillerSec;
  }

  if (def.consumable) {
    trauma.hunger = Math.min(100, trauma.hunger + def.consumable.hungerDelta);
    trauma.thirst = Math.min(100, trauma.thirst + def.consumable.thirstDelta);
    if (def.consumable.radDelta) {
      trauma.radiation = Math.max(0, Math.min(100, trauma.radiation + def.consumable.radDelta));
    }
    if (def.consumable.healAmount) hp = Math.min(currentMaxHp, hp + def.consumable.healAmount);
    staminaBoost = def.consumable.staminaBoost;
  }

  return { hp, painkillerSec, staminaBoost };
}

/** Smart triage priority when player presses [Q]: critical bleed -> light bleed -> fracture -> low HP med. */
export function pickSmartBeltTriageSlot(
  belt: (InventoryEntry | null)[],
  trauma: TraumaState,
  hp: number,
  maxHp: number,
): number {
  const findSlot = (pred: (def: ItemDef) => boolean): number => {
    for (let i = 0; i < belt.length; i++) {
      const e = belt[i];
      if (!e || e.qty <= 0) continue;
      const def = ITEMS[e.itemId];
      if (def && pred(def)) return i;
    }
    return -1;
  };

  if (trauma.bleed === 2) {
    // Prefer dedicated tourniquet first to avoid wasting full medkit unless HP critical
    if (hp >= maxHp * 0.45) {
      const tIdx = findSlot((d) => Boolean(d.heal?.curesBleed && d.heal.curesBleed >= 2 && d.heal.healAmount <= 20));
      if (tIdx >= 0) return tIdx;
    }
    const idx = findSlot((d) => Boolean(d.heal?.curesBleed && d.heal.curesBleed >= 2));
    if (idx >= 0) return idx;
  }
  if (trauma.bleed === 1) {
    // Prefer dedicated bandage over wasting tourniquet/medkit on light bleed
    const lightIdx = findSlot((d) => Boolean(d.heal?.curesBleed === 1 && d.heal.healAmount <= 30));
    if (lightIdx >= 0) return lightIdx;
  }
  if (trauma.bleed >= 1) {
    if (hp >= maxHp * 0.6) {
      const bIdx = findSlot((d) => Boolean(d.heal?.curesBleed && d.heal.healAmount <= 30));
      if (bIdx >= 0) return bIdx;
    }
    const idx = findSlot((d) => Boolean(d.heal?.curesBleed));
    if (idx >= 0) return idx;
  }
  if (trauma.fracture) {
    const idx = findSlot((d) => Boolean(d.heal?.curesFracture));
    if (idx >= 0) return idx;
  }
  if (trauma.radiation >= 35) {
    const idx = findSlot((d) => Boolean(d.heal?.curesRad));
    if (idx >= 0) return idx;
  }
  if (hp < maxHp) {
    const idx = findSlot((d) => Boolean(d.heal && d.heal.healAmount > 0));
    if (idx >= 0) return idx;
  }
  return -1;
}
