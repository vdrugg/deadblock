import {
  BASE_MODULES,
  ITEMS,
  RECIPES,
  type AttachmentSlot,
  type ClientActionMsg,
  type EquipSlotKey,
  type InventoryArea,
  type InventoryEntry,
  type PlayerProfile,
  type SaveEnvelope,
} from '../../../protocol';
import {
  computeEffectiveWeaponStats,
  computeMaxCarryWeightKg,
  computeProfileWeightKg,
} from '../../../sim';
import { itemIconImg } from '../../render/icons';
import { esc, renderSlotBtn, type BaseModalKind, type SelectedSlotState } from './common';

export interface StashModalState {
  selectedSlot: SelectedSlotState | null;
  craftFilter: 'all' | 'meds' | 'ammo' | 'weapons' | 'mods_gear';
  modWeaponTarget: { area: InventoryArea; slot: number | EquipSlotKey } | null;
}

function getSlotEntry(prof: PlayerProfile, base: SaveEnvelope['baseState'], area: InventoryArea, slot: number | EquipSlotKey): InventoryEntry | null {
  if (area === 'equip') return prof.equipment[slot as EquipSlotKey] ?? null;
  if (area === 'stash') return base.stash[slot as number] ?? null;
  if (area === 'backpack') return prof.backpack[slot as number] ?? null;
  if (area === 'belt') return prof.belt[slot as number] ?? null;
  return prof.safeBox[slot as number] ?? null;
}

export function renderStashModalContent(
  tab: Extract<BaseModalKind, 'inventory' | 'craft' | 'modding'>,
  prof: PlayerProfile,
  base: SaveEnvelope['baseState'],
  state: StashModalState,
): string {
  const genOn = base.power.running && base.modules.generator.level > 0 && !base.modules.generator.destroyed;
  const headerTabs = `<div class="tab-strip">
    <button class="btn ${tab === 'inventory' ? 'btn-primary' : ''}" data-open-modal="inventory">Снаряжение и Схрон</button>
    <button class="btn ${tab === 'craft' ? 'btn-primary' : ''}" data-open-modal="craft">Крафт (${RECIPES.length})</button>
    <button class="btn ${tab === 'modding' ? 'btn-primary' : ''}" data-open-modal="modding">Моддинг оружия</button>
  </div>`;

  if (tab === 'inventory') {
    const wKg = computeProfileWeightKg(prof);
    const maxW = computeMaxCarryWeightKg(prof);
    const eq = prof.equipment;
    const eqHtml = `<div class="equip-grid">
      ${renderSlotBtn('equip', 'primary', 'Осн. оружие', eq.primary, state.selectedSlot)}
      ${renderSlotBtn('equip', 'secondary', 'Доп. ствол', eq.secondary, state.selectedSlot)}
      ${renderSlotBtn('equip', 'melee', 'Ближний бой', eq.melee, state.selectedSlot)}
      ${renderSlotBtn('equip', 'armor', 'Бронежилет', eq.armor, state.selectedSlot)}
      ${renderSlotBtn('equip', 'helmet', 'Шлем', eq.helmet, state.selectedSlot)}
      ${renderSlotBtn('equip', 'mask', 'Противогаз', eq.mask, state.selectedSlot)}
      ${renderSlotBtn('equip', 'backpackGear', 'Рюкзак', eq.backpackGear, state.selectedSlot)}
    </div>`;

    const beltHtml = `<div class="slot-grid">${prof.belt
      .map((e, i) => renderSlotBtn('belt', i, `Пояс [${i + 4}]`, e, state.selectedSlot))
      .join('')}</div>`;
    const safeHtml = `<div class="slot-grid">${prof.safeBox
      .map((e, i) => renderSlotBtn('safeBox', i, `Подсумок ${i + 1}`, e, state.selectedSlot))
      .join('')}</div>`;
    const packHtml = `<div class="slot-grid">${prof.backpack
      .map((e, i) => renderSlotBtn('backpack', i, `Рюкзак ${i + 1}`, e, state.selectedSlot))
      .join('')}</div>`;

    const unlocked = base.stashSlotsUnlocked;
    const stashHtml = `<div class="stash-grid">${Array.from({ length: unlocked }, (_, i) =>
      renderSlotBtn('stash', i, `Сейф ${i + 1}`, base.stash[i] ?? null, state.selectedSlot),
    ).join('')}</div>`;

    // Context action bar for selected item
    let selActionHtml = `<div style="color:var(--muted);font-size:12px;">Кликните по предмету и затем по целевой ячейке чтобы перенести, объединить или экипировать.</div>`;
    if (state.selectedSlot) {
      const selEntry = getSlotEntry(prof, base, state.selectedSlot.area, state.selectedSlot.slot);
      const selDef = selEntry ? ITEMS[selEntry.itemId] : null;
      if (selEntry && selDef) {
        const canUse =
          (selDef.category === 'med' || selDef.category === 'consumable') && state.selectedSlot.area !== 'equip';
        const canRepair = Boolean(selDef.weapon || selDef.armor || selDef.helmet || selDef.mask);
        const canMod = Boolean(selDef.weapon);
        selActionHtml = `<div class="banner row" style="justify-content:space-between;flex-wrap:wrap;">
          <div class="row">
            ${itemIconImg(selEntry.itemId, selDef.shortName, 'item-icon')}
            <div>
              <b>${esc(selDef.name)}</b> <span style="color:var(--muted);font-size:11px;">(${esc(selDef.description)})</span>
            </div>
          </div>
          <div class="row">
            ${canUse ? `<button class="btn btn-green" data-a="use-selected">Использовать / Выпить</button>` : ''}
            ${canRepair ? `<button class="btn" data-a="repair-selected">Починить</button>` : ''}
            ${canMod ? `<button class="btn btn-primary" data-a="mod-selected">Тюнинг</button>` : ''}
            <button class="btn" data-a="deselect-slot">Снять выделение</button>
          </div>
        </div>`;
      }
    }

    return `${headerTabs}
      ${selActionHtml}
      <div class="grid-2">
        <div class="box">
          <div class="row" style="justify-content:space-between;">
            <div class="box-title">Экипировка и Вес (${wKg.toFixed(1)} / ${maxW.toFixed(0)} кг)</div>
            <span style="font-size:11px;color:${wKg > maxW ? 'var(--danger)' : 'var(--green)'};">HP ${prof.hp}/${prof.maxHp}</span>
          </div>
          ${eqHtml}
          <div class="box-title">Быстрый пояс (клавиши 4–7)</div>
          ${beltHtml}
          <div class="box-title">Защищённый подсумок (сохраняется при смерти)</div>
          ${safeHtml}
          <div class="box-title">Рюкзак (${prof.backpack.length} ячеек)</div>
          ${packHtml}
        </div>
        <div class="box">
          <div class="row" style="justify-content:space-between;">
            <div class="box-title">Общий Сейф Бункера (${unlocked} / 80 ячеек)</div>
            <span style="font-size:11px;color:var(--amber);">Кредиты: ${prof.credits} ₽</span>
          </div>
          ${stashHtml}
        </div>
      </div>`;
  }

  if (tab === 'craft') {
    const countOwned = (itemId: string): number => {
      let tot = 0;
      for (const s of base.stash) if (s?.itemId === itemId) tot += s.qty;
      for (const s of prof.backpack) if (s?.itemId === itemId) tot += s.qty;
      for (const s of prof.belt) if (s?.itemId === itemId) tot += s.qty;
      return tot;
    };

    const filters = [
      { id: 'all', label: 'Все' },
      { id: 'meds', label: 'Медицина и Еда' },
      { id: 'ammo', label: 'Патроны и Гранаты' },
      { id: 'weapons', label: 'Оружие' },
      { id: 'mods_gear', label: 'Броня и Обвесы' },
    ];

    const visibleRecipes = RECIPES.filter((r) => {
      if (state.craftFilter === 'all') return true;
      const outCat = ITEMS[r.output.itemId]?.category;
      if (state.craftFilter === 'meds') return outCat === 'med' || outCat === 'consumable' || r.output.itemId === 'mask_filter';
      if (state.craftFilter === 'ammo') return outCat === 'ammo' || outCat === 'ordnance';
      if (state.craftFilter === 'weapons') return outCat === 'weapon' || outCat === 'melee';
      return outCat === 'armor' || outCat === 'helmet' || outCat === 'mask' || outCat === 'backpack_gear' || outCat === 'attachment' || outCat === 'tool';
    });

    const rows = visibleRecipes
      .map((r) => {
        const mod = base.modules[r.module];
        const modDef = BASE_MODULES[r.module];
        const outDef = ITEMS[r.output.itemId];
        const hasMod = !mod.destroyed && mod.level >= r.moduleLevel;
        const hasPower = !r.requiresPower || genOn;
        const hasIngs = r.ingredients.every((ing) => countOwned(ing.itemId) >= ing.qty);
        const canCraft = hasMod && hasPower && hasIngs;

        const ingText = r.ingredients
          .map((ing) => {
            const have = countOwned(ing.itemId);
            const col = have >= ing.qty ? 'var(--green)' : '#df7b75';
            return `<span style="color:${col};">${esc(ITEMS[ing.itemId]?.shortName ?? ing.itemId)} ${have}/${ing.qty}</span>`;
          })
          .join(' · ');

        const reqNote = !hasMod
          ? `Нужен: ${esc(modDef.name)} Ур.${r.moduleLevel}`
          : !hasPower
            ? 'Нужен включённый генератор'
            : `${esc(modDef.name)} Ур.${r.moduleLevel}`;

        return `<div class="row" style="justify-content:space-between;padding:8px;border:1px solid var(--border);background:#10141a;">
          <div class="row" style="gap:10px;min-width:0;">
            ${itemIconImg(r.output.itemId, outDef?.name ?? r.name, 'item-icon-lg')}
            <div style="min-width:0;">
              <div style="font-weight:700;">${esc(r.name)}</div>
              <div style="font-size:11px;color:${hasMod && hasPower ? 'var(--muted)' : 'var(--danger)'};">${reqNote}</div>
              <div style="font-size:11px;">${ingText}</div>
            </div>
          </div>
          <button class="btn ${canCraft ? 'btn-green' : ''}" ${canCraft ? '' : 'disabled'} data-craft-id="${esc(r.id)}">Создать</button>
        </div>`;
      })
      .join('');

    return `${headerTabs}
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;">
        <div class="tab-strip">${filters
          .map((f) => `<button class="btn ${state.craftFilter === f.id ? 'btn-primary' : ''}" data-craft-filter="${f.id}">${f.label}</button>`)
          .join('')}</div>
        <div style="font-size:11px;color:${genOn ? 'var(--green)' : 'var(--amber)'};">Генератор: ${genOn ? `ВКЛ (${Math.round(base.power.fuel)}л)` : 'ВЫКЛ'}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:54vh;overflow-y:auto;">${rows}</div>`;
  }

  // --- WEAPON MODDING TAB ---
  const gunBuilt = !base.modules.gunsmith.destroyed && base.modules.gunsmith.level > 0;
  const candidateGuns: { area: InventoryArea; slot: number | EquipSlotKey; entry: InventoryEntry }[] = [];
  if (prof.equipment.primary) candidateGuns.push({ area: 'equip', slot: 'primary', entry: prof.equipment.primary });
  if (prof.equipment.secondary) candidateGuns.push({ area: 'equip', slot: 'secondary', entry: prof.equipment.secondary });
  prof.backpack.forEach((e, i) => {
    if (e && ITEMS[e.itemId]?.weapon) candidateGuns.push({ area: 'backpack', slot: i, entry: e });
  });
  base.stash.forEach((e, i) => {
    if (e && ITEMS[e.itemId]?.weapon) candidateGuns.push({ area: 'stash', slot: i, entry: e });
  });

  if (candidateGuns.length === 0) {
    return `${headerTabs}<div class="banner banner-warn">У вас пока нет огнестрельного оружия для модификации.</div>`;
  }

  let target = state.modWeaponTarget;
  if (!target || !getSlotEntry(prof, base, target.area, target.slot)?.itemId) {
    target = { area: candidateGuns[0].area, slot: candidateGuns[0].slot };
    state.modWeaponTarget = target;
  }
  const gunEntry = getSlotEntry(prof, base, target.area, target.slot)!;
  const gunDef = ITEMS[gunEntry.itemId]!;
  const eff = computeEffectiveWeaponStats(gunEntry)!;

  const gunPickerHtml = candidateGuns
    .map((g) => {
      const def = ITEMS[g.entry.itemId]!;
      const active = g.area === target!.area && String(g.slot) === String(target!.slot);
      return `<button class="btn ${active ? 'btn-primary' : ''} row" style="gap:6px;" data-mod-pick-area="${g.area}" data-mod-pick-slot="${String(g.slot)}">
        ${itemIconImg(g.entry.itemId, def.shortName, 'item-icon-sm')}
        <span>${esc(def.shortName)}</span>
      </button>`;
    })
    .join('');

  const slotNames: { key: AttachmentSlot; label: string }[] = [
    { key: 'muzzle', label: 'Дуло (Глушитель)' },
    { key: 'optic', label: 'Прицел (Обзор)' },
    { key: 'rail', label: 'Планка (ЛЦУ / Фонарь)' },
    { key: 'mag', label: 'Магазин' },
  ];

  const gunSlotsHtml = slotNames
    .map((sn) => {
      const modId = gunEntry.attachments?.[sn.key];
      const modDef = modId ? ITEMS[modId] : null;
      return `<div class="box" style="padding:8px;">
        <div class="box-title">${sn.label}</div>
        ${
          modDef
            ? `<div class="row" style="justify-content:space-between;">
                <span class="row" style="gap:6px;">${itemIconImg(modDef.id, modDef.shortName, 'item-icon-sm')} <b>${esc(modDef.shortName)}</b></span>
                <button class="btn" style="padding:3px 8px;" data-detach-slot="${sn.key}">Снять</button>
              </div>`
            : `<div style="color:var(--muted);font-size:11px;">Свободный слот</div>`
        }
      </div>`;
    })
    .join('');

  // Loose attachments in backpack or stash
  const looseMods: { area: InventoryArea; slot: number; entry: InventoryEntry }[] = [];
  prof.backpack.forEach((e, i) => {
    if (e && ITEMS[e.itemId]?.attachment) looseMods.push({ area: 'backpack', slot: i, entry: e });
  });
  base.stash.forEach((e, i) => {
    if (e && ITEMS[e.itemId]?.attachment) looseMods.push({ area: 'stash', slot: i, entry: e });
  });

  const looseModsHtml =
    looseMods.length > 0
      ? looseMods
          .map((m) => {
            const def = ITEMS[m.entry.itemId]!;
            return `<div class="row" style="justify-content:space-between;padding:7px;border:1px solid var(--border);background:#10141a;">
              <div class="row" style="gap:8px;">
                ${itemIconImg(def.id, def.shortName, 'item-icon')}
                <div>
                  <div style="font-weight:700;">${esc(def.name)}</div>
                  <div style="font-size:11px;color:var(--muted);">${esc(def.description)}</div>
                </div>
              </div>
              <button class="btn btn-green" ${gunBuilt ? '' : 'disabled'} data-attach-area="${m.area}" data-attach-slot="${m.slot}">Установить</button>
            </div>`;
          })
          .join('')
      : `<div style="color:var(--muted);font-size:12px;">Нет свободных обвесов. Найдите в рейде, купите у Механика или скрафтите!</div>`;

  return `${headerTabs}
    ${!gunBuilt ? `<div class="banner banner-warn">Для тюнинга постройте модуль <b>Стенд моддинга (Ур. 1)</b> во вкладке «Модули и Завалы».</div>` : ''}
    <div class="row" style="flex-wrap:wrap;">${gunPickerHtml}</div>
    <div class="grid-2">
      <div class="box">
        <div class="row" style="gap:10px;">
          ${itemIconImg(gunDef.id, gunDef.name, 'item-icon-lg')}
          <div>
            <div style="font-weight:700;font-size:14px;">${esc(gunDef.name)}</div>
            <div style="font-size:11px;color:var(--muted);">Урон: ${eff.damage} · Разброс: ${eff.spreadDeg}° · Шум: ${eff.noisePx}px · Магазин: ${eff.magSize} · Обзор: +${eff.opticPeekPx}px</div>
          </div>
        </div>
        <div class="grid-2">${gunSlotsHtml}</div>
      </div>
      <div class="box">
        <div class="box-title">Доступные обвесы</div>
        <div style="display:flex;flex-direction:column;gap:6px;max-height:300px;overflow-y:auto;">${looseModsHtml}</div>
      </div>
    </div>`;
}

export function bindStashModalEvents(
  root: HTMLElement,
  prof: PlayerProfile,
  base: SaveEnvelope['baseState'],
  state: StashModalState,
  onAction: (action: ClientActionMsg) => void,
  onOpenModal: (kind: BaseModalKind) => void,
  onReRender: () => void,
): void {
  root.querySelectorAll<HTMLElement>('[data-open-modal]').forEach((b) => {
    b.addEventListener('click', () => onOpenModal(b.dataset.openModal as BaseModalKind));
  });

  root.querySelectorAll<HTMLElement>('[data-slot-area]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const area = btn.dataset.slotArea as InventoryArea;
      const rawKey = btn.dataset.slotKey!;
      const slot: number | EquipSlotKey = area === 'equip' ? (rawKey as EquipSlotKey) : Number(rawKey);
      if (!state.selectedSlot) {
        if (getSlotEntry(prof, base, area, slot)) {
          state.selectedSlot = { area, slot };
          onReRender();
        }
        return;
      }
      if (state.selectedSlot.area === area && String(state.selectedSlot.slot) === rawKey) {
        state.selectedSlot = null;
        onReRender();
        return;
      }
      const from = state.selectedSlot;
      state.selectedSlot = null;
      onAction({
        t: 'action',
        action: 'MOVE_ITEM',
        fromArea: from.area,
        fromSlot: from.slot,
        toArea: area,
        toSlot: slot,
      });
    });
  });

  root.querySelector('[data-a="deselect-slot"]')?.addEventListener('click', () => {
    state.selectedSlot = null;
    onReRender();
  });

  root.querySelector('[data-a="use-selected"]')?.addEventListener('click', () => {
    if (!state.selectedSlot || state.selectedSlot.area === 'equip') return;
    onAction({
      t: 'action',
      action: 'USE_BASE_ITEM',
      area: state.selectedSlot.area,
      slot: Number(state.selectedSlot.slot),
    });
    state.selectedSlot = null;
  });

  root.querySelector('[data-a="repair-selected"]')?.addEventListener('click', () => {
    if (!state.selectedSlot) return;
    onAction({
      t: 'action',
      action: 'REPAIR_ITEM',
      area: state.selectedSlot.area,
      slot: state.selectedSlot.slot,
    });
  });

  root.querySelector('[data-a="mod-selected"]')?.addEventListener('click', () => {
    if (!state.selectedSlot) return;
    state.modWeaponTarget = { area: state.selectedSlot.area, slot: state.selectedSlot.slot };
    onOpenModal('modding');
  });

  root.querySelectorAll<HTMLElement>('[data-craft-filter]').forEach((b) => {
    b.addEventListener('click', () => {
      state.craftFilter = b.dataset.craftFilter as StashModalState['craftFilter'];
      onReRender();
    });
  });

  root.querySelectorAll<HTMLElement>('[data-craft-id]').forEach((b) => {
    b.addEventListener('click', () => {
      onAction({ t: 'action', action: 'CRAFT', recipeId: b.dataset.craftId! });
    });
  });

  root.querySelectorAll<HTMLElement>('[data-mod-pick-area]').forEach((b) => {
    b.addEventListener('click', () => {
      const area = b.dataset.modPickArea as InventoryArea;
      const s = b.dataset.modPickSlot!;
      state.modWeaponTarget = { area, slot: area === 'equip' ? (s as EquipSlotKey) : Number(s) };
      onReRender();
    });
  });

  root.querySelectorAll<HTMLElement>('[data-detach-slot]').forEach((b) => {
    b.addEventListener('click', () => {
      if (!state.modWeaponTarget) return;
      onAction({
        t: 'action',
        action: 'DETACH_MOD',
        weaponArea: state.modWeaponTarget.area,
        weaponSlot: state.modWeaponTarget.slot,
        modSlot: b.dataset.detachSlot as AttachmentSlot,
      });
    });
  });

  root.querySelectorAll<HTMLElement>('[data-attach-area]').forEach((b) => {
    b.addEventListener('click', () => {
      if (!state.modWeaponTarget) return;
      onAction({
        t: 'action',
        action: 'ATTACH_MOD',
        weaponArea: state.modWeaponTarget.area,
        weaponSlot: state.modWeaponTarget.slot,
        modArea: b.dataset.attachArea as InventoryArea,
        modSlot: Number(b.dataset.attachSlot),
      });
    });
  });
}
