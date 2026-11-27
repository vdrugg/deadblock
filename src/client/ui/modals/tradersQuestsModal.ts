import {
  ITEMS,
  QUESTS,
  TRADERS,
  type ClientActionMsg,
  type InventoryEntry,
  type PlayerProfile,
  type SaveEnvelope,
  type TraderId,
} from '../../../protocol';
import { itemIconImg } from '../../render/icons';
import { esc, formatCostList } from './common';

export interface TradersModalState {
  activeTraderId: TraderId;
  subTab: 'buy' | 'sell' | 'quests';
}

function getTraderLevel(rep: number, thresholds: [number, number, number, number]): 1 | 2 | 3 | 4 {
  if (rep >= thresholds[3]) return 4;
  if (rep >= thresholds[2]) return 3;
  if (rep >= thresholds[1]) return 2;
  return 1;
}

export function renderTradersQuestsModalContent(
  prof: PlayerProfile,
  base: SaveEnvelope['baseState'],
  state: TradersModalState,
): string {
  const radioBuilt = !base.modules.radio.destroyed && base.modules.radio.level > 0;
  const traderIds = Object.keys(TRADERS) as TraderId[];
  const trader = TRADERS[state.activeTraderId];
  const rep = prof.traderRep[trader.id] ?? 0;
  const lvl = getTraderLevel(rep, trader.repThresholds);

  const traderTabs = traderIds
    .map((tid) => {
      const td = TRADERS[tid];
      const tRep = prof.traderRep[tid] ?? 0;
      const tLvl = getTraderLevel(tRep, td.repThresholds);
      return `<button class="btn ${tid === state.activeTraderId ? 'btn-primary' : ''}" data-pick-trader="${tid}">${esc(td.name)} (Ур.${tLvl})</button>`;
    })
    .join('');

  const subTabs = `<div class="row" style="justify-content:space-between;flex-wrap:wrap;">
    <div class="tab-strip">
      <button class="btn ${state.subTab === 'buy' ? 'btn-primary' : ''}" data-trader-tab="buy">Покупка и Бартер</button>
      <button class="btn ${state.subTab === 'sell' ? 'btn-primary' : ''}" data-trader-tab="sell">Продать трофеи</button>
      <button class="btn ${state.subTab === 'quests' ? 'btn-primary' : ''}" data-trader-tab="quests">Контракты (${Object.keys(prof.quests.active).length})</button>
    </div>
    <div style="font-size:12px;">Баланс: <b style="color:var(--amber);">${prof.credits} ₽</b> · Репутация: <b>${rep}</b></div>
  </div>`;

  let bodyHtml = '';
  if (state.subTab === 'buy') {
    bodyHtml = trader.offers
      .map((off, idx) => {
        const def = ITEMS[off.itemId];
        if (!def) return '';
        const locked = lvl < off.minLevel;
        const costStr = off.barter
          ? formatCostList(off.barter, off.priceRub)
          : `${off.priceRub} ₽`;
        return `<div class="row" style="justify-content:space-between;padding:8px;border:1px solid var(--border);background:#10141a;">
          <div class="row" style="gap:9px;min-width:0;">
            ${itemIconImg(def.id, def.shortName, 'item-icon-lg')}
            <div>
              <div style="font-weight:700;">${esc(def.name)} ${off.qty > 1 ? `×${off.qty}` : ''}</div>
              <div style="font-size:11px;color:var(--muted);">${esc(def.description)}</div>
              <div style="font-size:11px;color:${locked ? 'var(--danger)' : 'var(--amber)'};">${locked ? `Нужен Ур. ${off.minLevel} торговца` : esc(costStr)}</div>
            </div>
          </div>
          <button class="btn btn-green" ${locked || !radioBuilt ? 'disabled' : ''} data-buy-idx="${idx}">Купить</button>
        </div>`;
      })
      .join('');
  } else if (state.subTab === 'sell') {
    const sellables: { area: 'backpack' | 'stash'; slot: number; entry: InventoryEntry }[] = [];
    prof.backpack.forEach((e, i) => e && sellables.push({ area: 'backpack', slot: i, entry: e }));
    base.stash.forEach((e, i) => e && sellables.push({ area: 'stash', slot: i, entry: e }));

    bodyHtml =
      sellables.length > 0
        ? sellables
            .map((s) => {
              const def = ITEMS[s.entry.itemId];
              if (!def || def.valueRub <= 0) return '';
              const price = Math.max(1, Math.floor(def.valueRub * s.entry.qty * trader.buyMultiplier));
              return `<div class="row" style="justify-content:space-between;padding:7px;border:1px solid var(--border);background:#10141a;">
                <div class="row" style="gap:8px;">
                  ${itemIconImg(def.id, def.shortName, 'item-icon')}
                  <span><b>${esc(def.name)}</b> ${s.entry.qty > 1 ? `×${s.entry.qty}` : ''} <span style="color:var(--muted);font-size:11px;">(${s.area === 'backpack' ? 'Рюкзак' : 'Схрон'})</span></span>
                </div>
                <button class="btn btn-primary" ${radioBuilt ? '' : 'disabled'} data-sell-area="${s.area}" data-sell-slot="${s.slot}">Продать +${price} ₽</button>
              </div>`;
            })
            .join('')
        : `<div style="color:var(--muted);">В рюкзаке и сейфе пусто.</div>`;
  } else {
    const traderQuests = QUESTS.filter((q) => q.trader === state.activeTraderId);
    bodyHtml = traderQuests
      .map((q) => {
        const done = prof.quests.completedIds.includes(q.id);
        const cur = prof.quests.active[q.id];
        const canClaim = !done && cur !== undefined && cur >= q.targetCount;
        const canAccept = !done && cur === undefined && (!q.prerequisiteId || prof.quests.completedIds.includes(q.prerequisiteId));

        return `<div class="module-card ${done ? 'built' : ''}">
          <div class="row" style="justify-content:space-between;">
            <b>${esc(q.title)}</b>
            <span style="font-size:11px;color:${done ? 'var(--green)' : 'var(--amber)'};">${done ? 'Выполнен' : cur !== undefined ? `Прогресс: ${cur}/${q.targetCount}` : 'Доступен'}</span>
          </div>
          <div style="font-size:12px;color:var(--muted);">${esc(q.description)}</div>
          <div class="row" style="justify-content:space-between;">
            <span style="font-size:11px;color:#a9e0bc;">Награда: +${q.rewardRub} ₽ · +${q.rewardRep} реп.${q.rewardItems.length ? ` · ${q.rewardItems.map((ri) => `${ITEMS[ri.itemId]?.shortName ?? ri.itemId} ×${ri.qty}`).join(', ')}` : ''}</span>
            ${
              canClaim
                ? `<button class="btn btn-green" data-claim-quest="${q.id}">Забрать награду</button>`
                : canAccept
                  ? `<button class="btn btn-primary" data-accept-quest="${q.id}">Взять контракт</button>`
                  : `<span style="font-size:11px;color:var(--muted);">${done ? 'Завершено' : cur !== undefined ? 'В процессе' : 'Закрыто'}</span>`
            }
          </div>
        </div>`;
      })
      .join('');
  }

  return `${!radioBuilt ? `<div class="banner banner-danger">Радиоузел уничтожен — почините его для связи с торговцами.</div>` : ''}
    <div class="tab-strip">${traderTabs}</div>
    <div class="banner" style="padding:7px 10px;">
      <b>${esc(trader.name)} — ${esc(trader.title)}</b> · <span style="color:var(--muted);">${esc(trader.description)}</span>
    </div>
    ${subTabs}
    <div style="display:flex;flex-direction:column;gap:6px;max-height:46vh;overflow-y:auto;">${bodyHtml}</div>`;
}

export function bindTradersQuestsModalEvents(
  root: HTMLElement,
  state: TradersModalState,
  onAction: (action: ClientActionMsg) => void,
  onReRender: () => void,
): void {
  root.querySelectorAll<HTMLElement>('[data-pick-trader]').forEach((b) => {
    b.addEventListener('click', () => {
      state.activeTraderId = b.dataset.pickTrader as TraderId;
      onReRender();
    });
  });
  root.querySelectorAll<HTMLElement>('[data-trader-tab]').forEach((b) => {
    b.addEventListener('click', () => {
      state.subTab = b.dataset.traderTab as TradersModalState['subTab'];
      onReRender();
    });
  });
  root.querySelectorAll<HTMLElement>('[data-buy-idx]').forEach((b) => {
    b.addEventListener('click', () => {
      onAction({ t: 'action', action: 'BUY_ITEM', traderId: state.activeTraderId, offerIndex: Number(b.dataset.buyIdx) });
    });
  });
  root.querySelectorAll<HTMLElement>('[data-sell-area]').forEach((b) => {
    b.addEventListener('click', () => {
      onAction({
        t: 'action',
        action: 'SELL_ITEM',
        traderId: state.activeTraderId,
        area: b.dataset.sellArea as 'backpack' | 'stash',
        slot: Number(b.dataset.sellSlot),
      });
    });
  });
  root.querySelectorAll<HTMLElement>('[data-accept-quest]').forEach((b) => {
    b.addEventListener('click', () => {
      onAction({ t: 'action', action: 'ACCEPT_QUEST', questId: b.dataset.acceptQuest! });
    });
  });
  root.querySelectorAll<HTMLElement>('[data-claim-quest]').forEach((b) => {
    b.addEventListener('click', () => {
      onAction({ t: 'action', action: 'CLAIM_QUEST', questId: b.dataset.claimQuest! });
    });
  });
}
