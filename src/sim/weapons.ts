import {
  ITEMS,
  WeaponVisualFlag,
  type AmmoStats,
  type InventoryEntry,
  type WeaponStats,
} from '../protocol';
import type { Rng } from './rng';

export interface EffectiveWeaponStats extends WeaponStats {
  armorPen: number;
  bleedMult: number;
  wearMult: number;
  opticPeekPx: number;
  hasSuppressor: boolean;
  hasOptic: boolean;
  hasLaser: boolean;
  hasTacLight: boolean;
  hasExtMag: boolean;
}

export function computeEffectiveWeaponStats(entry: InventoryEntry | null | undefined): EffectiveWeaponStats | null {
  if (!entry) return null;
  const def = ITEMS[entry.itemId];
  const w = def?.weapon;
  if (!w) return null;

  let noiseMult = 1.0;
  let spreadMult = 1.0;
  let magSizeMult = 1.0;
  let reloadMult = 1.0;
  let opticPeekPx = 90;
  let hasSuppressor = entry.itemId === 'silenced_pistol' || entry.itemId === 'as_val';
  let hasOptic = false;
  let hasLaser = false;
  let hasTacLight = false;
  let hasExtMag = false;
  let wearFromMods = 1.0;

  if (entry.attachments) {
    for (const modId of Object.values(entry.attachments)) {
      if (!modId) continue;
      const att = ITEMS[modId]?.attachment;
      if (!att) continue;
      if (att.noiseMult) noiseMult *= att.noiseMult;
      if (att.spreadMult) spreadMult *= att.spreadMult;
      if (att.magSizeMult) magSizeMult *= att.magSizeMult;
      if (att.reloadMult) reloadMult *= att.reloadMult;
      if (att.opticPeekPx && att.opticPeekPx > opticPeekPx) {
        opticPeekPx = att.opticPeekPx;
        hasOptic = true;
      }
      if (att.suppressor) {
        hasSuppressor = true;
        wearFromMods *= 1.15;
      }
      if (att.laserBeam) hasLaser = true;
      if (att.tacLight) hasTacLight = true;
      if (att.slot === 'mag') hasExtMag = true;
    }
  }

  const ammoId = entry.loadedAmmoId && ITEMS[entry.loadedAmmoId]?.ammo ? entry.loadedAmmoId : w.defaultAmmoId;
  const ammo: AmmoStats = ITEMS[ammoId]?.ammo ?? {
    caliber: w.caliber,
    variant: 'fmj',
    damageMult: 1.0,
    armorPen: 0.35,
    bleedMult: 1.0,
    wearMult: 1.0,
  };

  if (ammo.spreadMult) spreadMult *= ammo.spreadMult;

  return {
    ...w,
    defaultAmmoId: ammoId,
    damage: Math.round(w.damage * ammo.damageMult),
    pellets: ammo.pelletsOverride ?? w.pellets,
    magSize: Math.max(1, Math.round(w.magSize * magSizeMult)),
    reloadMs: Math.round(w.reloadMs * reloadMult),
    spreadDeg: Math.round(w.spreadDeg * spreadMult * 10) / 10,
    noisePx: Math.round(w.noisePx * noiseMult),
    armorPen: ammo.armorPen,
    bleedMult: ammo.bleedMult,
    wearMult: ammo.wearMult * wearFromMods,
    opticPeekPx,
    hasSuppressor,
    hasOptic,
    hasLaser,
    hasTacLight,
    hasExtMag,
  };
}

export function computeWeaponVisualFlags(
  entry: InventoryEntry | null | undefined,
  laserActive: boolean,
  tacLightOn: boolean,
): number {
  const eff = computeEffectiveWeaponStats(entry);
  if (!eff) return 0;
  let flags = 0;
  if (eff.hasSuppressor) flags |= WeaponVisualFlag.SUPPRESSED;
  if (eff.hasOptic) flags |= WeaponVisualFlag.OPTIC;
  if (eff.hasLaser && laserActive) flags |= WeaponVisualFlag.LASER_ON;
  if (eff.hasTacLight && tacLightOn) flags |= WeaponVisualFlag.TACLIGHT_ON;
  if (eff.hasExtMag) flags |= WeaponVisualFlag.EXT_MAG;
  if (entry?.jammed) flags |= WeaponVisualFlag.JAMMED;
  return flags;
}

export function applyShotWearAndCheckJam(
  entry: InventoryEntry,
  eff: EffectiveWeaponStats,
  rng: Rng,
  jamImmunityShots: number,
): boolean {
  const curDur = entry.durability ?? eff.maxDurability;
  const wear = eff.wearPerShot * eff.wearMult;
  entry.durability = Math.max(0, Math.round((curDur - wear) * 10) / 10);

  if (jamImmunityShots > 0) return false;
  const pct = entry.durability / Math.max(1, eff.maxDurability);
  if (pct >= 0.28) return false;

  // Progressive deterministic jam risk only below 28% durability
  const severity = (0.28 - pct) / 0.28;
  const chance = Math.min(0.45, eff.baseJamChance + severity * 0.28);
  if (rng.next() < chance) {
    entry.jammed = true;
    return true;
  }
  return false;
}

/** Tarkov-style penetration math: AP bypasses target armor mitigation cleanly. */
export function computeArmorPenetratedDamage(
  rawDmg: number,
  ammoPen: number, // 0..1
  targetMitigation: number, // 0..0.7
): { damage: number; blockedFrac: number } {
  if (targetMitigation <= 0) return { damage: rawDmg, blockedFrac: 0 };
  const effectiveMitigation = targetMitigation * Math.max(0.08, 1 - ammoPen * 0.9);
  const dmg = Math.max(1, Math.round(rawDmg * (1 - effectiveMitigation)));
  return { damage: dmg, blockedFrac: effectiveMitigation };
}
