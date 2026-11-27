import type { ContainerArchetype, InventoryEntry } from '../../protocol';
import type { Rng } from '../rng';

interface LootWeight {
  itemId: string;
  min: number;
  max: number;
  weight: number;
}

export const LOOT_TABLES: Record<ContainerArchetype, LootWeight[]> = {
  kitchen: [
    { itemId: 'scrap', min: 1, max: 3, weight: 22 },
    { itemId: 'wood_planks', min: 1, max: 3, weight: 22 },
    { itemId: 'canned_food', min: 1, max: 1, weight: 16 },
    { itemId: 'water_flask', min: 1, max: 1, weight: 16 },
    { itemId: 'bandage', min: 1, max: 2, weight: 12 },
    { itemId: 'lockpick', min: 1, max: 2, weight: 10 },
    { itemId: 'ammo_9x18_fmj', min: 5, max: 12, weight: 8 },
    { itemId: 'flare', min: 1, max: 2, weight: 8 },
  ],
  med: [
    { itemId: 'med_parts', min: 2, max: 4, weight: 28 },
    { itemId: 'herbs', min: 1, max: 3, weight: 18 },
    { itemId: 'bandage', min: 1, max: 2, weight: 18 },
    { itemId: 'tourniquet', min: 1, max: 1, weight: 12 },
    { itemId: 'splint', min: 1, max: 1, weight: 10 },
    { itemId: 'medkit', min: 1, max: 1, weight: 10 },
    { itemId: 'antirad', min: 1, max: 1, weight: 9 },
    { itemId: 'stim', min: 1, max: 1, weight: 6 },
    { itemId: 'mask_filter', min: 1, max: 1, weight: 6 },
  ],
  armory: [
    { itemId: 'ammo_9x18_fmj', min: 8, max: 18, weight: 18 },
    { itemId: 'ammo_12_buck', min: 4, max: 8, weight: 15 },
    { itemId: 'ammo_545_fmj', min: 10, max: 20, weight: 14 },
    { itemId: 'ammo_762x39_fmj', min: 8, max: 16, weight: 10 },
    { itemId: 'weapon_parts', min: 1, max: 3, weight: 20 },
    { itemId: 'pistol', min: 1, max: 1, weight: 6 },
    { itemId: 'sawed_off', min: 1, max: 1, weight: 5 },
    { itemId: 'pp_kedr', min: 1, max: 1, weight: 5 },
    { itemId: 'silenced_pistol', min: 1, max: 1, weight: 4 },
    { itemId: 'mod_red_dot', min: 1, max: 1, weight: 4 },
    { itemId: 'mod_laser_red', min: 1, max: 1, weight: 3 },
    { itemId: 'grenade_frag', min: 1, max: 1, weight: 4 },
    { itemId: 'vest', min: 1, max: 1, weight: 4 },
  ],
  industrial: [
    { itemId: 'scrap', min: 2, max: 5, weight: 28 },
    { itemId: 'wood_planks', min: 2, max: 4, weight: 20 },
    { itemId: 'electronics', min: 1, max: 3, weight: 22 },
    { itemId: 'weapon_parts', min: 1, max: 3, weight: 14 },
    { itemId: 'fuel_can', min: 1, max: 1, weight: 12 },
    { itemId: 'battery_cell', min: 1, max: 1, weight: 10 },
    { itemId: 'repair_kit', min: 1, max: 1, weight: 8 },
    { itemId: 'lockpick', min: 1, max: 2, weight: 8 },
  ],
  safe: [
    { itemId: 'intel_folder', min: 1, max: 2, weight: 22 },
    { itemId: 'electronics', min: 2, max: 4, weight: 18 },
    { itemId: 'mod_scope_4x', min: 1, max: 1, weight: 12 },
    { itemId: 'mod_suppressor_rifle', min: 1, max: 1, weight: 12 },
    { itemId: 'keycard_clinic', min: 1, max: 1, weight: 10 },
    { itemId: 'keycard_depot', min: 1, max: 1, weight: 9 },
    { itemId: 'aksu', min: 1, max: 1, weight: 9 },
    { itemId: 'stim', min: 1, max: 2, weight: 12 },
    { itemId: 'ammo_545_ap', min: 12, max: 24, weight: 12 },
  ],
  airdrop: [
    { itemId: 'akm', min: 1, max: 1, weight: 14 },
    { itemId: 'm4a1', min: 1, max: 1, weight: 10 },
    { itemId: 'saiga12', min: 1, max: 1, weight: 12 },
    { itemId: 'plate_carrier', min: 1, max: 1, weight: 14 },
    { itemId: 'pack_raid', min: 1, max: 1, weight: 10 },
    { itemId: 'ammo_545_ap', min: 18, max: 30, weight: 14 },
    { itemId: 'ammo_762x39_bp', min: 15, max: 30, weight: 12 },
    { itemId: 'grenade_frag', min: 1, max: 2, weight: 12 },
    { itemId: 'stim', min: 1, max: 2, weight: 12 },
  ],
  boss_chest: [
    { itemId: 'as_val', min: 1, max: 1, weight: 14 },
    { itemId: 'svd', min: 1, max: 1, weight: 12 },
    { itemId: 'exo_rig', min: 1, max: 1, weight: 14 },
    { itemId: 'helmet_altyn', min: 1, max: 1, weight: 14 },
    { itemId: 'pack_heavy', min: 1, max: 1, weight: 12 },
    { itemId: 'intel_folder', min: 1, max: 2, weight: 18 },
    { itemId: 'ammo_9x39_sp6', min: 15, max: 25, weight: 14 },
    { itemId: 'mod_scope_4x', min: 1, max: 1, weight: 10 },
  ],
  death_bag: [],
};

export function rollLootItem(kind: ContainerArchetype, rng: Rng): InventoryEntry {
  const table = LOOT_TABLES[kind];
  if (!table || table.length === 0) return { itemId: 'scrap', qty: 2 };
  let total = 0;
  for (const row of table) total += row.weight;
  let roll = rng.next() * total;
  for (const row of table) {
    roll -= row.weight;
    if (roll <= 0) {
      const entry: InventoryEntry = { itemId: row.itemId, qty: rng.int(row.min, row.max) };
      if (row.itemId === 'pistol' || row.itemId === 'silenced_pistol') {
        entry.ammoInMag = 6;
        entry.durability = rng.int(65, 95);
      } else if (row.itemId === 'sawed_off') {
        entry.ammoInMag = 2;
        entry.durability = rng.int(55, 88);
      } else if (row.itemId === 'pp_kedr') {
        entry.ammoInMag = 14;
        entry.durability = rng.int(68, 95);
      } else if (['aksu', 'akm', 'm4a1', 'saiga12', 'as_val', 'svd'].includes(row.itemId)) {
        entry.ammoInMag = row.itemId === 'svd' ? 7 : row.itemId === 'saiga12' ? 6 : 20;
        entry.durability = rng.int(72, 98);
      } else if (['jacket', 'vest', 'plate_carrier', 'exo_rig', 'helmet_altyn'].includes(row.itemId)) {
        entry.durability = rng.int(55, 110);
      } else if (row.itemId === 'keycard_clinic' || row.itemId === 'keycard_depot') {
        entry.durability = 3;
      }
      return entry;
    }
  }
  return { itemId: 'scrap', qty: 2 };
}
