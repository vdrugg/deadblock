import {
  BASE_MODULES,
  PRESTIGE_RULES,
  RUBBLE_ZONES,
  type BaseModuleId,
  type ClientActionMsg,
  type PlayerProfile,
  type RubbleZoneId,
  type SaveEnvelope,
} from '../../../protocol';
import { itemIconImg } from '../../render/icons';
import { esc, formatCostList } from './common';

export interface ModulesModalState {
  wipeBunker: boolean;
  selectedTotemId: string;
}

export function renderBunkerModulesModalContent(
  prof: PlayerProfile,
  base: SaveEnvelope['baseState'],
  isHost: boolean,
  state: ModulesModalState,
): string {
  const gen = base.modules.generator;
  const genOn = base.power.running && gen.level > 0 && !gen.destroyed;

  // Find fuel can for instant 1-click refuel
  let fuelSource: { area: 'backpack' | 'stash'; slot: number } | null = null;
  const bpFuel = prof.backpack.findIndex((s) => s?.itemId === 'fuel_can');
  if (bpFuel >= 0) fuelSource = { area: 'backpack', slot: bpFuel };
  else {
    const stFuel = base.stash.findIndex((s) => s?.itemId === 'fuel_can');
    if (stFuel >= 0) fuelSource = { area: 'stash', slot: stFuel };
  }

  const powerBar = `<div class="banner ${genOn ? 'banner-ok' : 'banner-warn'} row" style="justify-content:space-between;flex-wrap:wrap;">
    <div>
      <b>Дизель-генератор (Ур. ${gen.level}/${BASE_MODULES.generator.maxLevel})</b> · Топливо: <b>${Math.round(base.power.fuel)} / ${base.power.maxFuel}л</b> · Статус: <b>${genOn ? 'РАБОТАЕТ' : 'ОСТАНОВЛЕН'}</b>
    </div>
    <div class="row">
      <button class="btn" ${gen.level > 0 && !gen.destroyed ? '' : 'disabled'} data-a="toggle-gen" data-run="${genOn ? '0' : '1'}">${genOn ? 'Заглушить' : 'Запустить'}</button>
      <button class="btn btn-primary" ${fuelSource ? '' : 'disabled'} data-a="refuel-gen" data-farea="${fuelSource?.area ?? 'stash'}" data-fslot="${fuelSource?.slot ?? 0}">Заправить (+20л)</button>
    </div>
  </div>`;

  // 4 Clearable Rubble Zones
  const rubbleCards = (Object.keys(RUBBLE_ZONES) as RubbleZoneId[])
    .map((zId) => {
      const rz = RUBBLE_ZONES[zId];
      const cleared = base.rubbleCleared.includes(zId);
      return `<div class="module-card ${cleared ? 'built' : ''}">
        <div>
          <div style="font-weight:700;">${esc(rz.name)}</div>
          <div style="font-size:11px;color:var(--muted);">${esc(rz.description)}</div>
        </div>
        <div class="row" style="justify-content:space-between;">
          <span style="font-size:11px;color:var(--amber);">${cleared ? 'Расчищено' : esc(formatCostList(rz.cost, rz.costRub))}</span>
          <button class="btn ${cleared ? '' : 'btn-green'}" ${cleared ? 'disabled' : ''} data-clear-rubble="${zId}">${cleared ? 'Открыто' : 'Разобрать'}</button>
        </div>
      </div>`;
    })
    .join('');

  // 12 Base Modules (0->5)
  const moduleCards = (Object.keys(BASE_MODULES) as BaseModuleId[])
    .map((mId) => {
      const def = BASE_MODULES[mId];
      const st = base.modules[mId];
      const nextDef = def.levels.find((l) => l.level === st.level + 1);
      const needsRubble = nextDef?.requiresRubble && !base.rubbleCleared.includes(nextDef.requiresRubble);

      const pips = Array.from({ length: def.maxLevel }, (_, i) =>
        `<span style="display:inline-block;width:10px;height:6px;background:${i < st.level ? (st.destroyed ? 'var(--danger)' : 'var(--green)') : '#28303b'};margin-right:2px;"></span>`,
      ).join('');

      let actionHtml = `<span style="font-size:11px;color:var(--green);">МАКС. УРОВЕНЬ</span>`;
      if (st.destroyed) {
        actionHtml = `<button class="btn btn-danger" data-repair-mod="${mId}">Починить (${mId})</button>`;
      } else if (nextDef) {
        const lbl = st.level === 0 ? 'Построить' : `Улучшить -> Ур.${nextDef.level}`;
        actionHtml = `<button class="btn btn-primary" ${needsRubble ? 'disabled' : ''} data-build-mod="${mId}">${lbl}</button>`;
      }

      return `<div class="module-card ${st.destroyed ? 'destroyed' : st.level > 0 ? 'built' : ''}">
        <div>
          <div class="row" style="justify-content:space-between;">
            <b style="font-size:13px;">${esc(def.name)}</b>
            <span style="font-size:11px;color:var(--muted);">Ур. ${st.level}/${def.maxLevel}</span>
          </div>
          <div style="margin:3px 0;">${pips}</div>
          <div style="font-size:11px;color:var(--muted);">${esc(def.role)}</div>
          ${
            nextDef
              ? `<div style="font-size:11px;margin-top:4px;color:#cbd4dc;">След.: ${esc(nextDef.summary)}<br/><span style="color:var(--amber);">${esc(formatCostList(nextDef.cost, nextDef.costRub))}</span>${
                  needsRubble ? `<br/><span style="color:var(--danger);">Сначала расчистите завал!</span>` : ''
                }</div>`
              : ''
          }
        </div>
        <div class="row" style="justify-content:space-between;margin-top:4px;">
          <span style="font-size:10px;color:var(--muted);">Прочность: ${st.hp}/${st.maxHp}</span>
          ${actionHtml}
        </div>
      </div>`;
    })
    .join('');

  // Prestige & Season Wipe System
  const totemsHtml = PRESTIGE_RULES.totems
    .map((t) => {
      const sel = state.selectedTotemId === t.id;
      return `<button class="btn ${sel ? 'btn-primary' : ''}" data-pick-totem="${t.id}" title="${esc(t.summary)}">${esc(t.name)} (${esc(t.summary)})</button>`;
    })
    .join('');

  const modsLv3 = Object.values(base.modules).filter((m) => m.level >= 3).length;
  const prestigeReady =
    modsLv3 >= PRESTIGE_RULES.minModulesAtLevel3OrHigher && prof.credits >= PRESTIGE_RULES.minCreditsRequired;

  return `${powerBar}
    <div class="box">
      <div class="box-title">Завалы Бункера (расширение отсеков)</div>
      <div class="grid-2">${rubbleCards}</div>
    </div>
    <div class="box">
      <div class="row" style="justify-content:space-between;">
        <div class="box-title">Модули Базы (12 систем · Ресурсы берутся со склада и рюкзака)</div>
        <div class="row" style="font-size:11px;">${itemIconImg('scrap', 'Металлолом', 'item-icon-sm')} <span>Кредиты: <b style="color:var(--amber);">${prof.credits} ₽</b></span></div>
      </div>
      <div class="grid-3">${moduleCards}</div>
    </div>
    <div class="box" style="border-color:#694b30;">
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;">
        <div>
          <div class="box-title" style="color:var(--amber);">Система Вайпа и Престижа (Сезон ${prof.prestige.tier})</div>
          <div style="font-size:11px;color:var(--muted);">Сбрасывает снаряжение, схрон и бункер в «Zero to Hero», но навсегда повышает ранг Престижа и активирует выбранный Тотем.</div>
        </div>
        <div style="font-size:11px;color:${prestigeReady ? 'var(--green)' : 'var(--muted)'};">Требование: ${modsLv3}/${PRESTIGE_RULES.minModulesAtLevel3OrHigher} мод. Ур.3+ и ${PRESTIGE_RULES.minCreditsRequired} ₽</div>
      </div>
      <div class="row" style="flex-wrap:wrap;">${totemsHtml}</div>
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;">
        ${
          isHost
            ? `<label class="row" style="font-size:12px;cursor:pointer;"><input type="checkbox" data-k="wipe-bunker" ${state.wipeBunker ? 'checked' : ''} /> Также вайпнуть общий Бункер и Сейф (Полный Вайп Хоста)</label>`
            : `<span style="font-size:11px;color:var(--muted);">Сброс личного профиля выжившего</span>`
        }
        <button class="btn btn-danger" ${prestigeReady ? '' : 'disabled'} data-a="trigger-prestige">Начать новый цикл (Престиж ${prof.prestige.tier + 1})</button>
      </div>
    </div>`;
}

export function bindBunkerModulesModalEvents(
  root: HTMLElement,
  state: ModulesModalState,
  onAction: (action: ClientActionMsg) => void,
  onReRender: () => void,
): void {
  root.querySelector('[data-a="toggle-gen"]')?.addEventListener('click', (e) => {
    const running = (e.currentTarget as HTMLElement).dataset.run === '1';
    onAction({ t: 'action', action: 'TOGGLE_GENERATOR', running });
  });
  root.querySelector('[data-a="refuel-gen"]')?.addEventListener('click', (e) => {
    const el = e.currentTarget as HTMLElement;
    onAction({
      t: 'action',
      action: 'REFUEL_GENERATOR',
      area: el.dataset.farea as 'backpack' | 'stash',
      slot: Number(el.dataset.fslot),
    });
  });
  root.querySelectorAll<HTMLElement>('[data-clear-rubble]').forEach((b) => {
    b.addEventListener('click', () => {
      onAction({ t: 'action', action: 'CLEAR_RUBBLE', zoneId: b.dataset.clearRubble as RubbleZoneId });
    });
  });
  root.querySelectorAll<HTMLElement>('[data-build-mod]').forEach((b) => {
    b.addEventListener('click', () => {
      onAction({ t: 'action', action: 'BUILD_MODULE', moduleId: b.dataset.buildMod as BaseModuleId });
    });
  });
  root.querySelectorAll<HTMLElement>('[data-repair-mod]').forEach((b) => {
    b.addEventListener('click', () => {
      onAction({ t: 'action', action: 'REPAIR_MODULE', moduleId: b.dataset.repairMod as BaseModuleId });
    });
  });
  root.querySelectorAll<HTMLElement>('[data-pick-totem]').forEach((b) => {
    b.addEventListener('click', () => {
      state.selectedTotemId = b.dataset.pickTotem!;
      onReRender();
    });
  });
  root.querySelector<HTMLInputElement>('[data-k="wipe-bunker"]')?.addEventListener('change', (e) => {
    state.wipeBunker = (e.currentTarget as HTMLInputElement).checked;
  });
  root.querySelector('[data-a="trigger-prestige"]')?.addEventListener('click', () => {
    onAction({
      t: 'action',
      action: 'TRIGGER_PRESTIGE',
      wipeBunker: state.wipeBunker,
      totemId: state.selectedTotemId,
    });
  });
}
