import { PROTOCOL_VERSION } from '../constants';
import type { BaseModuleId, DistrictId, EnemyKind, RubbleZoneId, TraderId } from '../types';
import { BASE_MODULES, RECIPES, RUBBLE_ZONES } from './baseModules';
import { ITEMS } from './items';
import { MOD_AND_AMMO_ITEMS } from './modsAndAmmo';
import { QUESTS, TRADERS } from './tradersAndQuests';
import { DISTRICTS, ENEMIES } from './world';

export { BASE_MODULES, DISTRICTS, ENEMIES, ITEMS, MOD_AND_AMMO_ITEMS, QUESTS, RECIPES, RUBBLE_ZONES, TRADERS };

export const PRESTIGE_RULES = {
  minModulesAtLevel3OrHigher: 4,
  minCreditsRequired: 3000,
  totems: [
    { id: 'totem_pack', name: 'Медальон «Тяжеловоз»', summary: '+3 кг к переносимому весу отряда' },
    { id: 'totem_rep', name: 'Жетон «Связной»', summary: '+15% к репутации у всех торговцев' },
    { id: 'totem_scav', name: 'Знак «Мародёр»', summary: 'Старт после вайпа с ПМ-9, фонарём и +600 ₽' },
  ],
};

export function computeContentHash(): string {
  const payload = JSON.stringify({
    v: PROTOCOL_VERSION,
    items: Object.keys(ITEMS).sort().map((k) => ITEMS[k]),
    modules: (Object.keys(BASE_MODULES) as BaseModuleId[]).sort().map((k) => BASE_MODULES[k]),
    rubble: (Object.keys(RUBBLE_ZONES) as RubbleZoneId[]).sort().map((k) => RUBBLE_ZONES[k]),
    recipes: RECIPES,
    traders: (Object.keys(TRADERS) as TraderId[]).sort().map((k) => TRADERS[k]),
    quests: QUESTS,
    enemies: (Object.keys(ENEMIES) as EnemyKind[]).sort().map((k) => ENEMIES[k]),
    districts: (Object.keys(DISTRICTS) as DistrictId[]).sort().map((k) => DISTRICTS[k]),
    prestige: PRESTIGE_RULES,
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export const CONTENT_HASH = computeContentHash();
