import {
  ITEMS,
  type ClientActionMsg,
  type SimSnapshot,
  type TelemetryStats,
} from '../../protocol';
import { itemIconImg } from '../render/icons';
import { esc } from './screens';

export interface ToastItem {
  text: string;
  tone: 'info' | 'warn' | 'danger' | 'ok';
  expiresAt: number;
}

export interface HudRenderOpts {
  snap: SimSnapshot;
  toasts: ToastItem[];
  showTelemetry: boolean;
  telemetry: TelemetryStats;
  muted: boolean;
  onToggleMute: () => void;
  onAction: (action: ClientActionMsg) => void;
}

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function renderRaidHud(root: HTMLElement, opts: HudRenderOpts): void {
  const { snap } = opts;
  const me = snap.players.find((p) => p.id === snap.myPlayerId);
  if (!me) return;

  const timeToSurge = Math.max(0, snap.surgeStartsSec - snap.raidTimeSec);
  const timerHtml = snap.surgeActive
    ? `<div class="timer-pill surge">НОЧНАЯ ВОЛНА · К ВЫХОДУ!</div>`
    : `<div class="timer-pill">До ночи: ${fmtClock(timeToSurge)}</div>`;

  let interactHtml = '';
  if (me.extractProgressSec > 0) {
    const pct = Math.min(100, Math.round((me.extractProgressSec / 5.0) * 100));
    interactHtml = `<div class="interact-bar">Эвакуация: ${me.extractProgressSec.toFixed(1)} / 5.0с<div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:var(--green);"></div></div></div>`;
  } else if (me.interactLabel) {
    const pct = Math.min(100, Math.round(me.interactProgress * 100));
    interactHtml = `<div class="interact-bar">${esc(me.interactLabel)}${
      pct > 0 ? `<div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>` : ''
    }</div>`;
  }

  let statusBanner = '';
  if (me.status === 'DOWNED') {
    statusBanner = `<div class="interact-bar" style="border-color:var(--danger);color:#f2b4b0;">ВЫ РАНЕНЫ! Кровотечение: ${me.bleedoutLeftSec}с · Ждите напарника</div>`;
  } else if (me.status === 'ECHO_PING') {
    statusBanner = `<div class="interact-bar" style="border-color:var(--cyan);color:#bceefa;">РЕЖИМ ЭХО · [Space] Приманка (${me.echoCooldownSec > 0 ? `${me.echoCooldownSec}с` : 'готово'}) · [Tab] Камера</div>`;
  } else if (me.status === 'EXTRACTED_SPECTATING') {
    statusBanner = `<div class="interact-bar" style="border-color:var(--green);">ВЫ ЭВАКУИРОВАЛИСЬ · Ожидание отряда · [Tab] Камера</div>`;
  }

  const primaryDef = me.primaryId ? ITEMS[me.primaryId] : null;
  const meleeDef = me.meleeId ? ITEMS[me.meleeId] : null;
  const healDef = me.quickHealId ? ITEMS[me.quickHealId] : null;
  const batPct = Math.round((me.battery / Math.max(1, me.maxBattery)) * 100);

  const bpHtml = Array.from({ length: 8 }, (_, idx) => {
    const item = me.backpack[idx];
    const def = item ? ITEMS[item.itemId] : null;
    if (!item || !def) {
      return `<button class="hud-bp-cell" data-drop="${idx}" title="Пусто"><span style="color:#4d5764;">—</span></button>`;
    }
    const badge = item.qty > 1 ? `×${item.qty}` : item.ammoInMag !== undefined ? `${item.ammoInMag}` : '';
    return `<button class="hud-bp-cell" data-drop="${idx}" title="${esc(def.name)} (клик — выбросить)">
      ${itemIconImg(item.itemId, def.shortName, 'item-icon-sm')}
      <span style="color:var(--amber);line-height:1;">${badge}</span>
    </button>`;
  }).join('');

  let lootPanelHtml = '';
  if (snap.openContainer && me.status === 'IN_RAID') {
    const itemsRows = snap.openContainer.items
      .map((entry, idx) => {
        if (!entry) return '';
        const def = ITEMS[entry.itemId];
        return `<button class="btn" style="display:flex;align-items:center;justify-content:space-between;width:100%;text-align:left;gap:8px;" data-loot-cid="${snap.openContainer!.containerId}" data-loot-slot="${idx}">
          <span class="row" style="gap:6px;min-width:0;">${itemIconImg(entry.itemId, def?.shortName ?? entry.itemId, 'item-icon-sm')}<span style="overflow:hidden;text-overflow:ellipsis;">${esc(def?.name ?? entry.itemId)}</span></span>
          <span style="color:var(--amber);">×${entry.qty}</span>
        </button>`;
      })
      .join('');
    lootPanelHtml = `<div class="hud-loot-side">
      <div class="row" style="justify-content:space-between;">
        <b style="font-size:12px;">Добыча (клик — взять)</b>
        <button class="btn" style="padding:2px 6px;" data-loot-close="1">×</button>
      </div>
      ${itemsRows || `<div style="color:var(--muted);font-size:11px;">Контейнер пуст</div>`}
    </div>`;
  }

  const toastsHtml = opts.toasts
    .map(
      (t) =>
        `<div class="banner ${t.tone === 'danger' ? 'banner-danger' : t.tone === 'warn' ? 'banner-warn' : t.tone === 'ok' ? 'banner-ok' : ''}" style="padding:5px 8px;font-size:11px;">${esc(t.text)}</div>`,
    )
    .join('');

  const teleHtml = opts.showTelemetry
    ? `<div class="telemetry-box" style="top:42px;">
        <div>MODE: ${esc(opts.telemetry.modeLabel)}</div>
        <div>FPS: ${opts.telemetry.fps} | SNAP: ${opts.telemetry.snapshotHz} Hz</div>
        <div>RTT: ${opts.telemetry.rttMs} ms | JIT: ${opts.telemetry.jitterMs} ms</div>
        <div>SIM: ${opts.telemetry.simStepMs} ms</div>
      </div>`
    : '';

  root.innerHTML = `
    <div class="toast-stack">${toastsHtml}</div>
    <button class="btn interactive" style="position:absolute;right:12px;top:12px;padding:4px 8px;" data-a="mute">${opts.muted ? 'Звук: ВЫКЛ' : 'Звук: ВКЛ'}</button>
    ${teleHtml}
    <div class="hud-top">${timerHtml}${statusBanner}${interactHtml}</div>
    <div class="hud-bottom-left">
      <div class="stat-bar">
        <span style="width:36px;">HP</span>
        <div class="bar-bg"><div class="bar-fg" style="width:${Math.round((me.hp / me.maxHp) * 100)}%;background:var(--danger);"></div></div>
        <span style="width:32px;text-align:right;">${me.hp}</span>
      </div>
      <div class="stat-bar">
        <span style="width:36px;">СТАМ</span>
        <div class="bar-bg"><div class="bar-fg" style="width:${me.stamina}%;background:#6b9bc3;"></div></div>
        <span style="width:32px;text-align:right;">${me.stamina}</span>
      </div>
      <div class="stat-bar">
        <span style="width:36px;">СВЕТ</span>
        <div class="bar-bg"><div class="bar-fg" style="width:${batPct}%;background:var(--amber);"></div></div>
        <span style="width:32px;text-align:right;">${me.flashlightOn ? `${batPct}%` : 'OFF'}</span>
      </div>
      <div style="font-size:10px;color:var(--muted);display:flex;justify-content:space-between;align-items:center;margin-top:2px;">
        <span>Броня: ${me.armorId ? `${me.armorDurability}` : 'нет'}</span>
        <span class="row" style="gap:4px;">${healDef ? itemIconImg(healDef.id, healDef.shortName, 'item-icon-sm') : ''}[Q] ${healDef ? `${esc(healDef.shortName)} ×${me.quickHealQty}` : 'нет'}</span>
      </div>
    </div>

    <div class="hud-bottom-center">
      <div class="hud-weapons-row">
        <div class="hud-weapon-pill ${me.activeSlot === 0 ? 'active' : ''}">
          ${primaryDef ? itemIconImg(primaryDef.id, primaryDef.shortName, 'item-icon') : ''}
          <span>[1] ${esc(primaryDef?.shortName ?? 'Нет')}: <b>${me.magAmmo}</b>/${me.reserveAmmo}${me.reloadLeftMs > 0 ? ' · ПЕРЕЗ.' : ''}</span>
        </div>
        <div class="hud-weapon-pill ${me.activeSlot === 1 ? 'active' : ''}">
          ${meleeDef ? itemIconImg(meleeDef.id, meleeDef.shortName, 'item-icon') : ''}
          <span>[2] ${esc(meleeDef?.shortName ?? 'Лом')}</span>
        </div>
        <div class="hud-weapon-pill">
          ${itemIconImg('flare', 'Фальшфейер', 'item-icon')}
          <span>[G] ×${me.flareCount}</span>
        </div>
      </div>
      <div class="hud-bp-row">${bpHtml}</div>
    </div>
    ${lootPanelHtml}
  `;

  root.querySelector('[data-a="mute"]')?.addEventListener('click', () => opts.onToggleMute());
  root.querySelector('[data-loot-close]')?.addEventListener('click', () => {
    opts.onAction({ t: 'action', action: 'LOOT_CLOSE' });
  });
  root.querySelectorAll<HTMLElement>('[data-loot-cid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      opts.onAction({
        t: 'action',
        action: 'LOOT_TAKE',
        containerId: Number(btn.dataset.lootCid),
        slotIndex: Number(btn.dataset.lootSlot),
      });
    });
  });
  root.querySelectorAll<HTMLElement>('[data-drop]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.drop);
      if (me.backpack[idx]) opts.onAction({ t: 'action', action: 'DROP_BACKPACK_ITEM', slotIndex: idx });
    });
  });
}
