import {
  BASE_MODULES,
  ITEMS,
  PRESTIGE_RULES,
  QUESTS,
  RECIPES,
  RUBBLE_ZONES,
  TRADERS,
  type BaseModuleId,
  type ClientActionMsg,
  type EquipSlotKey,
  type InventoryArea,
  type InventoryEntry,
  type PlayerProfile,
  type SaveEnvelope,
  type TraderId,
} from '../../protocol';
import { applyMedicalOrConsumable } from '../survival';
import {
  addItemToSlots,
  canAcceptIntoEquip,
  cloneEntry,
  cloneProfile,
  consumeItemFromSlots,
  countItemInSlots,
  createStarterProfile,
  makeFreshEntry,
  syncBackpackCapacity,
} from './inventory';

export interface ActionFeedback {
  ok: boolean;
  message: string;
}

export function isPowerOnline(save: SaveEnvelope): boolean {
  const gen = save.baseState.modules.generator;
  return gen.level > 0 && !gen.destroyed && save.baseState.power.running && save.baseState.power.fuel > 0;
}

export function getTraderLevel(profile: PlayerProfile, traderId: TraderId): 1 | 2 | 3 | 4 {
  const rep = profile.traderRep[traderId] ?? 0;
  const th = TRADERS[traderId].repThresholds;
  if (rep >= th[3]) return 4;
  if (rep >= th[2]) return 3;
  if (rep >= th[1]) return 2;
  return 1;
}

function getSlot(
  save: SaveEnvelope,
  profile: PlayerProfile,
  area: InventoryArea,
  slot: number | EquipSlotKey,
): InventoryEntry | null {
  if (area === 'stash') return save.baseState.stash[slot as number] ?? null;
  if (area === 'backpack') return profile.backpack[slot as number] ?? null;
  if (area === 'belt') return profile.belt[slot as number] ?? null;
  if (area === 'safeBox') return profile.safeBox[slot as number] ?? null;
  return profile.equipment[slot as EquipSlotKey] ?? null;
}

function setSlot(
  save: SaveEnvelope,
  profile: PlayerProfile,
  area: InventoryArea,
  slot: number | EquipSlotKey,
  val: InventoryEntry | null,
): void {
  if (area === 'stash') save.baseState.stash[slot as number] = val;
  else if (area === 'backpack') profile.backpack[slot as number] = val;
  else if (area === 'belt') profile.belt[slot as number] = val;
  else if (area === 'safeBox') profile.safeBox[slot as number] = val;
  else profile.equipment[slot as EquipSlotKey] = val;
}

export function applyBaseAction(
  save: SaveEnvelope,
  actorToken: string,
  action: ClientActionMsg,
): ActionFeedback {
  const profile = save.profiles[actorToken];
  if (!profile) return { ok: false, message: 'Профиль игрока не найден.' };

  if (action.action === 'CLEAR_RUBBLE') {
    if (save.baseState.rubbleCleared.includes(action.zoneId)) {
      return { ok: false, message: 'Проход уже расчищен.' };
    }
    const z = RUBBLE_ZONES[action.zoneId];
    if (profile.credits < z.costRub) {
      return { ok: false, message: `Нужно ${z.costRub} ₽ для расчистки.` };
    }
    for (const c of z.cost) {
      if (countItemInSlots(save.baseState.stash, c.itemId, save.baseState.stashSlotsUnlocked) < c.qty) {
        return { ok: false, message: `В Сейфе не хватает: ${ITEMS[c.itemId]?.name ?? c.itemId}.` };
      }
    }
    profile.credits -= z.costRub;
    for (const c of z.cost) consumeItemFromSlots(save.baseState.stash, c.itemId, c.qty);
    save.baseState.rubbleCleared.push(action.zoneId);
    save.updatedAt = Date.now();
    return { ok: true, message: `Расчищено: ${z.name}` };
  }

  if (action.action === 'BUILD_MODULE') {
    const def = BASE_MODULES[action.moduleId];
    const mod = save.baseState.modules[action.moduleId];
    if (mod.destroyed) return { ok: false, message: `${def.name} повреждён — сначала почините его.` };
    if (mod.level >= def.maxLevel) return { ok: false, message: `${def.name} уже максимального уровня.` };

    const nextDef = def.levels.find((l) => l.level === mod.level + 1);
    if (!nextDef) return { ok: false, message: 'Уровень не найден.' };
    if (nextDef.requiresRubble && !save.baseState.rubbleCleared.includes(nextDef.requiresRubble)) {
      return { ok: false, message: `Сначала расчистите: ${RUBBLE_ZONES[nextDef.requiresRubble].name}.` };
    }
    if (nextDef.requiresPower && !isPowerOnline(save)) {
      return { ok: false, message: 'Требуется запущенный Дизель-генератор с топливом!' };
    }
    if (profile.credits < nextDef.costRub) {
      return { ok: false, message: `Не хватает ${nextDef.costRub} ₽.` };
    }
    for (const c of nextDef.cost) {
      if (countItemInSlots(save.baseState.stash, c.itemId, save.baseState.stashSlotsUnlocked) < c.qty) {
        return { ok: false, message: `Недостаточно: ${ITEMS[c.itemId]?.name ?? c.itemId}.` };
      }
    }
    profile.credits -= nextDef.costRub;
    for (const c of nextDef.cost) consumeItemFromSlots(save.baseState.stash, c.itemId, c.qty);
    mod.level += 1;
    mod.hp = mod.maxHp;
    mod.destroyed = false;

    if (action.moduleId === 'stash_vault') {
      save.baseState.stashSlotsUnlocked =
        mod.level >= 5 ? 80 : mod.level === 4 ? 64 : mod.level === 3 ? 48 : mod.level === 2 ? 32 : 16;
    } else if (action.moduleId === 'generator') {
      save.baseState.power.maxFuel = 20 + mod.level * 20;
    }

    save.updatedAt = Date.now();
    return { ok: true, message: `${def.name} → Ур. ${mod.level}` };
  }

  if (action.action === 'REPAIR_MODULE') {
    const def = BASE_MODULES[action.moduleId];
    const mod = save.baseState.modules[action.moduleId];
    if (mod.level <= 0 || (!mod.destroyed && mod.hp >= mod.maxHp)) {
      return { ok: false, message: 'Модуль не нуждается в ремонте.' };
    }
    if (countItemInSlots(save.baseState.stash, 'scrap', save.baseState.stashSlotsUnlocked) < 2) {
      return { ok: false, message: 'Нужно 2 Металла в Сейфе для ремонта.' };
    }
    consumeItemFromSlots(save.baseState.stash, 'scrap', 2);
    mod.hp = mod.maxHp;
    mod.destroyed = false;
    save.updatedAt = Date.now();
    return { ok: true, message: `${def.name} восстановлен.` };
  }

  if (action.action === 'TOGGLE_GENERATOR') {
    const gen = save.baseState.modules.generator;
    if (gen.level <= 0 || gen.destroyed) return { ok: false, message: 'Сначала постройте Дизель-генератор.' };
    if (action.running && save.baseState.power.fuel <= 0) {
      return { ok: false, message: 'Бак пуст! Залейте канистру солярки.' };
    }
    save.baseState.power.running = action.running;
    save.updatedAt = Date.now();
    return { ok: true, message: action.running ? 'Дизель-генератор запущен.' : 'Генератор заглушен.' };
  }

  if (action.action === 'REFUEL_GENERATOR') {
    const gen = save.baseState.modules.generator;
    if (gen.level <= 0) return { ok: false, message: 'Сначала постройте Дизель-генератор.' };
    const entry = getSlot(save, profile, action.area, action.slot);
    if (!entry || !ITEMS[entry.itemId]?.fuelAmount) {
      return { ok: false, message: 'Выберите канистру солярки.' };
    }
    const addFuel = ITEMS[entry.itemId].fuelAmount!;
    save.baseState.power.fuel = Math.min(save.baseState.power.maxFuel, save.baseState.power.fuel + addFuel);
    save.baseState.power.running = true;
    entry.qty -= 1;
    if (entry.qty <= 0) setSlot(save, profile, action.area, action.slot, null);
    save.updatedAt = Date.now();
    return { ok: true, message: `Генератор заправлен (+${addFuel} л.).` };
  }

  if (action.action === 'CRAFT') {
    const recipe = RECIPES.find((r) => r.id === action.recipeId);
    if (!recipe) return { ok: false, message: 'Неизвестный рецепт.' };
    const mod = save.baseState.modules[recipe.module];
    if (mod.destroyed || mod.level < recipe.moduleLevel) {
      return { ok: false, message: `Нужен ${BASE_MODULES[recipe.module].name} ур.${recipe.moduleLevel}.` };
    }
    if (recipe.requiresPower && !isPowerOnline(save)) {
      return { ok: false, message: 'Включите генератор для работы станка!' };
    }
    for (const ing of recipe.ingredients) {
      if (countItemInSlots(save.baseState.stash, ing.itemId, save.baseState.stashSlotsUnlocked) < ing.qty) {
        return { ok: false, message: `Недостаточно: ${ITEMS[ing.itemId]?.name ?? ing.itemId}.` };
      }
    }
    const testStash = save.baseState.stash.map(cloneEntry);
    for (const ing of recipe.ingredients) consumeItemFromSlots(testStash, ing.itemId, ing.qty);
    const out = makeFreshEntry(recipe.output.itemId, recipe.output.qty);
    if (addItemToSlots(testStash, out, save.baseState.stashSlotsUnlocked) > 0) {
      return { ok: false, message: 'Сейф переполнен! Расширьте Сейф-хранилище или продайте хлам.' };
    }
    save.baseState.stash = testStash;
    save.updatedAt = Date.now();
    return { ok: true, message: `Собрано: ${recipe.name}` };
  }

  if (action.action === 'MOVE_ITEM') {
    if (action.fromArea === 'stash' && (action.fromSlot as number) >= save.baseState.stashSlotsUnlocked) {
      return { ok: false, message: 'Ячейка Сейфа ещё заблокирована.' };
    }
    if (action.toArea === 'stash' && (action.toSlot as number) >= save.baseState.stashSlotsUnlocked) {
      return { ok: false, message: 'Улучшите Сейф-хранилище для доступа к этим ячейкам.' };
    }
    if (action.fromArea === action.toArea && action.fromSlot === action.toSlot) {
      return { ok: true, message: '' };
    }
    const fromVal = getSlot(save, profile, action.fromArea, action.fromSlot);
    if (!fromVal) return { ok: false, message: 'Исходный слот пуст.' };
    const toVal = getSlot(save, profile, action.toArea, action.toSlot);

    if (action.toArea === 'equip' && !canAcceptIntoEquip(action.toSlot as EquipSlotKey, fromVal)) {
      return { ok: false, message: 'Нельзя надеть этот предмет в данный слот.' };
    }
    if (action.fromArea === 'equip' && toVal && !canAcceptIntoEquip(action.fromSlot as EquipSlotKey, toVal)) {
      return { ok: false, message: 'Обмен в экипировке невозможен.' };
    }

    if (toVal && toVal.itemId === fromVal.itemId) {
      const def = ITEMS[toVal.itemId];
      if (def && def.maxStack > 1 && toVal.qty < def.maxStack) {
        const transfer = Math.min(fromVal.qty, def.maxStack - toVal.qty);
        toVal.qty += transfer;
        fromVal.qty -= transfer;
        if (fromVal.qty <= 0) setSlot(save, profile, action.fromArea, action.fromSlot, null);
        save.updatedAt = Date.now();
        return { ok: true, message: '' };
      }
    }

    setSlot(save, profile, action.toArea, action.toSlot, fromVal);
    setSlot(save, profile, action.fromArea, action.fromSlot, toVal);
    syncBackpackCapacity(save, profile);
    save.updatedAt = Date.now();
    return { ok: true, message: '' };
  }

  if (action.action === 'ATTACH_MOD') {
    const gunsmith = save.baseState.modules.gunsmith;
    if (gunsmith.level <= 0 || gunsmith.destroyed) {
      return { ok: false, message: 'Постройте Стенд моддинга (Западный цех) для установки обвесов.' };
    }
    const wEntry = getSlot(save, profile, action.weaponArea, action.weaponSlot);
    const modEntry = getSlot(save, profile, action.modArea, action.modSlot);
    if (!wEntry || !modEntry) return { ok: false, message: 'Выберите оружие и обвес.' };
    const wDef = ITEMS[wEntry.itemId]?.weapon;
    const modDef = ITEMS[modEntry.itemId]?.attachment;
    if (!wDef || !modDef) return { ok: false, message: 'Нужны оружие и подходящий модуль.' };
    if (!wDef.supportedModSlots.includes(modDef.slot)) {
      return { ok: false, message: `На ${ITEMS[wEntry.itemId].shortName} нет крепления под этот обвес.` };
    }
    if (modDef.compatibleCalibers && !modDef.compatibleCalibers.includes(wDef.caliber)) {
      return { ok: false, message: 'Калибр обвеса не совпадает со стволом.' };
    }

    if (!wEntry.attachments) wEntry.attachments = {};
    const prevModId = wEntry.attachments[modDef.slot];
    wEntry.attachments[modDef.slot] = modEntry.itemId;
    setSlot(save, profile, action.modArea, action.modSlot, prevModId ? { itemId: prevModId, qty: 1 } : null);
    save.updatedAt = Date.now();
    return { ok: true, message: `Установлен ${ITEMS[modEntry.itemId].shortName}` };
  }

  if (action.action === 'DETACH_MOD') {
    const wEntry = getSlot(save, profile, action.weaponArea, action.weaponSlot);
    if (!wEntry || !wEntry.attachments || !wEntry.attachments[action.modSlot]) {
      return { ok: false, message: 'Слот обвеса пуст.' };
    }
    const modId = wEntry.attachments[action.modSlot]!;
    if (addItemToSlots(save.baseState.stash, { itemId: modId, qty: 1 }, save.baseState.stashSlotsUnlocked) > 0) {
      return { ok: false, message: 'Освободите место в Сейфе для снятия обвеса.' };
    }
    delete wEntry.attachments[action.modSlot];
    save.updatedAt = Date.now();
    return { ok: true, message: `Снято в Сейф: ${ITEMS[modId]?.shortName ?? modId}` };
  }

  if (action.action === 'REPAIR_ITEM') {
    const target = getSlot(save, profile, action.area, action.slot);
    if (!target) return { ok: false, message: 'Слот пуст.' };
    const def = ITEMS[target.itemId];
    const maxDur = def?.weapon?.maxDurability ?? def?.armor?.maxDurability ?? def?.helmet?.maxDurability ?? 0;
    if (maxDur <= 0) return { ok: false, message: 'Этот предмет не чинится.' };
    if ((target.durability ?? maxDur) >= maxDur && !target.jammed) {
      return { ok: false, message: 'Предмет в идеальном состоянии.' };
    }
    if (!consumeItemFromSlots(save.baseState.stash, 'repair_kit', 1)) {
      return { ok: false, message: 'Нужен Оружейный ремкомплект в Сейфе!' };
    }
    const boost = save.baseState.modules.gunsmith.level >= 4 ? Math.round(maxDur * 0.65) : Math.round(maxDur * 0.45);
    target.durability = Math.min(maxDur, Math.round(((target.durability ?? 0) + boost) * 10) / 10);
    target.jammed = false;
    save.updatedAt = Date.now();
    return { ok: true, message: `Отремонтировано: ${def.shortName}` };
  }

  if (action.action === 'USE_BASE_ITEM') {
    const entry = getSlot(save, profile, action.area, action.slot);
    if (!entry) return { ok: false, message: 'Пусто.' };
    const def = ITEMS[entry.itemId];
    if (!def || (!def.heal && !def.consumable && entry.itemId !== 'mask_filter')) {
      return { ok: false, message: 'Нельзя применить здесь.' };
    }
    if (entry.itemId === 'mask_filter') {
      if (!profile.equipment.mask) return { ok: false, message: 'Сначала наденьте противогаз.' };
      profile.equipment.mask.durability = ITEMS[profile.equipment.mask.itemId]?.mask?.maxFilterSec ?? 240;
    } else {
      const res = applyMedicalOrConsumable(profile, profile.trauma, def, profile.hp, profile.maxHp);
      profile.hp = res.hp;
    }
    entry.qty -= 1;
    if (entry.qty <= 0) setSlot(save, profile, action.area, action.slot, null);
    save.updatedAt = Date.now();
    return { ok: true, message: `Использовано: ${def.shortName}` };
  }

  if (action.action === 'BUY_ITEM') {
    const trader = TRADERS[action.traderId];
    const offer = trader.offers[action.offerIndex];
    if (!offer) return { ok: false, message: 'Товар не найден.' };
    if (getTraderLevel(profile, action.traderId) < offer.minLevel) {
      return { ok: false, message: `Нужен Ур. ${offer.minLevel} лояльности у ${trader.name}.` };
    }
    if (offer.barter) {
      for (const b of offer.barter) {
        if (countItemInSlots(save.baseState.stash, b.itemId, save.baseState.stashSlotsUnlocked) < b.qty) {
          return { ok: false, message: `Для бартера нужен ${ITEMS[b.itemId]?.shortName ?? b.itemId} ×${b.qty}.` };
        }
      }
    } else if (profile.credits < offer.priceRub) {
      return { ok: false, message: `Не хватает ${offer.priceRub} ₽.` };
    }

    const testStash = save.baseState.stash.map(cloneEntry);
    if (offer.barter) {
      for (const b of offer.barter) consumeItemFromSlots(testStash, b.itemId, b.qty);
    }
    if (addItemToSlots(testStash, makeFreshEntry(offer.itemId, offer.qty), save.baseState.stashSlotsUnlocked) > 0) {
      return { ok: false, message: 'В Сейфе недостаточно места.' };
    }
    if (!offer.barter) profile.credits -= offer.priceRub;
    save.baseState.stash = testStash;
    const repGain = Math.max(2, Math.round(offer.priceRub / 180));
    const repMult = profile.prestige.totemId === 'totem_rep' ? 1.15 : 1.0;
    profile.traderRep[action.traderId] += Math.round(repGain * repMult);
    save.updatedAt = Date.now();
    return { ok: true, message: `Куплено: ${ITEMS[offer.itemId]?.shortName ?? offer.itemId}` };
  }

  if (action.action === 'SELL_ITEM') {
    const trader = TRADERS[action.traderId];
    const entry = getSlot(save, profile, action.area, action.slot);
    if (!entry) return { ok: false, message: 'Слот пуст.' };
    const def = ITEMS[entry.itemId];
    if (!def) return { ok: false, message: 'Неизвестный предмет.' };
    const unitVal = Math.max(10, Math.round(def.valueRub * trader.buyMultiplier));
    const total = unitVal * entry.qty;
    setSlot(save, profile, action.area, action.slot, null);
    profile.credits += total;
    const repMult = profile.prestige.totemId === 'totem_rep' ? 1.15 : 1.0;
    profile.traderRep[action.traderId] += Math.max(1, Math.round((total / 250) * repMult));
    save.updatedAt = Date.now();
    return { ok: true, message: `Продано за +${total} ₽` };
  }

  if (action.action === 'ACCEPT_QUEST') {
    const q = QUESTS.find((x) => x.id === action.questId);
    if (!q) return { ok: false, message: 'Задание не найдено.' };
    if (profile.quests.completedIds.includes(q.id) || q.id in profile.quests.active) {
      return { ok: false, message: 'Задание уже взято или выполнено.' };
    }
    if (q.prerequisiteId && !profile.quests.completedIds.includes(q.prerequisiteId)) {
      return { ok: false, message: 'Сначала выполните предыдущее поручение.' };
    }
    if (getTraderLevel(profile, q.trader) < q.minLevel) {
      return { ok: false, message: `Нужна репутация ур. ${q.minLevel}.` };
    }
    profile.quests.active[q.id] = 0;
    save.updatedAt = Date.now();
    return { ok: true, message: `Взят контракт: ${q.title}` };
  }

  if (action.action === 'CLAIM_QUEST') {
    const q = QUESTS.find((x) => x.id === action.questId);
    if (!q || !(q.id in profile.quests.active)) return { ok: false, message: 'Задание не активно.' };
    const cur = profile.quests.active[q.id] ?? 0;
    if (cur < q.targetCount) return { ok: false, message: `Прогресс: ${cur}/${q.targetCount}.` };

    const testStash = save.baseState.stash.map(cloneEntry);
    for (const r of q.rewardItems) {
      if (addItemToSlots(testStash, makeFreshEntry(r.itemId, r.qty), save.baseState.stashSlotsUnlocked) > 0) {
        return { ok: false, message: 'Освободите место в Сейфе для награды.' };
      }
    }
    save.baseState.stash = testStash;
    profile.credits += q.rewardRub;
    const repMult = profile.prestige.totemId === 'totem_rep' ? 1.15 : 1.0;
    profile.traderRep[q.trader] += Math.round(q.rewardRep * repMult);
    delete profile.quests.active[q.id];
    profile.quests.completedIds.push(q.id);
    save.updatedAt = Date.now();
    return { ok: true, message: `Контракт сдан! +${q.rewardRub} ₽` };
  }

  if (action.action === 'TRIGGER_PRESTIGE') {
    const highMods = (Object.keys(save.baseState.modules) as BaseModuleId[]).filter(
      (id) => save.baseState.modules[id].level >= 3,
    ).length;
    if (highMods < PRESTIGE_RULES.minModulesAtLevel3OrHigher || profile.credits < PRESTIGE_RULES.minCreditsRequired) {
      return {
        ok: false,
        message: `Нужно минимум ${PRESTIGE_RULES.minModulesAtLevel3OrHigher} модуля Ур.3+ и ${PRESTIGE_RULES.minCreditsRequired} ₽.`,
      };
    }

    const nextTier = profile.prestige.tier + 1;
    const nextWipes = profile.prestige.totalWipes + 1;
    const badges = [...new Set([...profile.prestige.badges, `prestige_s${nextTier}`])];
    const totemId = action.totemId ?? profile.prestige.totemId;

    const resetProfile = createStarterProfile(profile.token, profile.name, totemId);
    resetProfile.prestige = { tier: nextTier, totalWipes: nextWipes, badges, totemId };
    save.profiles[profile.token] = resetProfile;

    if (action.wipeBunker) {
      const fresh = createStarterProfile(profile.token, profile.name, totemId);
      const freshBase = save.baseState;
      const cleanSaveBase = {
        ...freshBase,
        rubbleCleared: [] as SaveEnvelope['baseState']['rubbleCleared'],
        power: { fuel: 0, maxFuel: 40, running: false },
        stashSlotsUnlocked: 16,
        baseThreat: 0,
      };
      for (const id of Object.keys(cleanSaveBase.modules) as BaseModuleId[]) {
        const startLvl = id === 'stash_vault' || id === 'radio' ? 1 : 0;
        const maxHp = BASE_MODULES[id].maxHp;
        cleanSaveBase.modules[id] = { level: startLvl, hp: startLvl > 0 ? maxHp : 0, maxHp, destroyed: false };
      }
      cleanSaveBase.stash = Array(80).fill(null);
      cleanSaveBase.stash[0] = { itemId: 'scrap', qty: 2 };
      cleanSaveBase.stash[1] = { itemId: 'wood_planks', qty: 2 };
      cleanSaveBase.stash[2] = { itemId: 'canned_food', qty: 1 };
      cleanSaveBase.stash[3] = { itemId: 'water_flask', qty: 1 };
      save.baseState = cleanSaveBase;
      save.profiles[profile.token] = { ...fresh, prestige: resetProfile.prestige };
    }

    save.updatedAt = Date.now();
    return { ok: true, message: `ВАЙП СЕЗОНА: Престиж Ур. ${nextTier} получен!` };
  }

  if (action.action === 'CLAIM_PROFILE') {
    if (action.oldToken === actorToken) return { ok: false, message: 'Это уже ваш активный профиль.' };
    const oldProf = save.profiles[action.oldToken];
    if (!oldProf) return { ok: false, message: 'Старый профиль не найден.' };
    const merged = cloneProfile(oldProf);
    merged.token = actorToken;
    merged.name = profile.name;
    save.profiles[actorToken] = merged;
    delete save.profiles[action.oldToken];
    save.updatedAt = Date.now();
    return { ok: true, message: 'Старое снаряжение и квесты привязаны!' };
  }

  return { ok: false, message: 'Действие недоступно на базе.' };
}
