import {
  DISTRICTS,
  ENEMIES,
  ITEMS,
  type ClientActionMsg,
  type DistrictId,
  type EnemyKind,
  type SimSnapshot,
} from '../../../protocol';
import { esc } from './common';

export function renderZoneMapModalContent(snap: SimSnapshot, isHost: boolean): string {
  const curId = snap.lobby?.districtId ?? snap.districtId;
  const dist = DISTRICTS[curId];
  const allReady = snap.lobby ? snap.lobby.players.every((p) => p.ready || !p.connected) : true;

  const pinsHtml = (Object.keys(DISTRICTS) as DistrictId[])
    .map((id) => {
      const d = DISTRICTS[id];
      const stars = '★'.repeat(d.threatStars);
      return `<button class="zone-pin ${id === curId ? 'active' : ''}" style="left:${d.mapX}%;top:${d.mapY}%;" data-select-district="${id}">
        <span class="pin-dot" style="background:${d.threatStars >= 3 ? '#cc4c44' : '#d9a441'};"></span>
        <span>${esc(d.name)} · ${stars}</span>
      </button>`;
    })
    .join('');

  const enemyTags = Object.entries(dist.enemyCounts)
    .map(([kind, cnt]) => `${ENEMIES[kind as EnemyKind]?.name ?? kind}: ${cnt}`)
    .join(' · ');

  const lootNames = dist.lootTags.map((id) => ITEMS[id]?.shortName ?? id).join(' · ');

  return `<div class="zone-map-grid">
    <div class="zone-map-board">
      <svg viewBox="0 0 800 500" width="100%" height="100%" style="display:block;position:absolute;inset:0;">
        <rect width="800" height="500" fill="#111915"/>
        <path d="M0 120 Q260 150 420 260 T800 380" fill="none" stroke="#1e2d2e" stroke-width="26"/>
        <path d="M120 500 Q260 300 520 220 T760 40" fill="none" stroke="#2d333b" stroke-width="10"/>
        <line x1="60" y1="0" x2="640" y2="500" stroke="#363833" stroke-width="4" stroke-dasharray="10 8"/>
        <circle cx="520" cy="240" r="85" fill="rgba(117,184,88,0.08)" stroke="rgba(117,184,88,0.28)" stroke-dasharray="6 4"/>
        <circle cx="620" cy="145" r="70" fill="rgba(204,76,68,0.08)" stroke="rgba(204,76,68,0.28)" stroke-dasharray="6 4"/>
      </svg>
      ${pinsHtml}
    </div>
    <div class="box" style="justify-content:space-between;">
      <div>
        <div class="box-title">Сектор Зоны Отчуждения</div>
        <h3 style="margin:4px 0 6px;font-size:17px;">${esc(dist.name)}</h3>
        <div style="color:var(--amber);font-size:12px;font-weight:700;margin-bottom:6px;">${esc(dist.threatLabel)} (${'★'.repeat(dist.threatStars)})</div>
        <div style="font-size:12px;color:var(--muted);line-height:1.5;">${esc(dist.description)}</div>
        <hr style="border:none;border-top:1px solid var(--border);margin:10px 0;"/>
        <div style="font-size:11px;line-height:1.6;">
          <div><b>Карта:</b> 80×80 тайлов (3.8 × 3.8 км усл.) · Контейнеров: ${dist.containerCount}</div>
          <div><b>Радиация:</b> ${dist.radHazardLevel === 0 ? 'Низкая (безопасно)' : dist.radHazardLevel === 1 ? 'Очаговая (нужен противогаз)' : 'Высокая (ОБЯЗАТЕЛЕН ГП-5 + антирад!)'}</div>
          <div><b>Аэродроп:</b> ${dist.hasAirdrop ? 'Сбрасывается в середине рейда' : 'Нет'}</div>
          ${dist.bossKind ? `<div style="color:#df7b75;"><b>БОСС СЕКТОРА:</b> ${esc(ENEMIES[dist.bossKind]?.name ?? dist.bossKind)}</div>` : ''}
          <div style="color:var(--muted);"><b>Враги:</b> ${esc(enemyTags)}</div>
          <div style="color:#a9e0bc;"><b>Трофеи:</b> ${esc(lootNames)}</div>
        </div>
      </div>
      <div class="row" style="justify-content:flex-end;">
        ${
          isHost
            ? `<button class="btn btn-primary" style="width:100%;" ${allReady ? '' : 'disabled'} data-a="launch-raid">${
                allReady ? `Начать вылазку: ${esc(dist.name)}` : 'Ждём готовности отряда...'
              }</button>`
            : `<span style="font-size:12px;color:var(--muted);">Сектор выбирает хост. Отметьтесь «Готов» вверху.</span>`
        }
      </div>
    </div>
  </div>`;
}

export function bindZoneMapModalEvents(
  root: HTMLElement,
  isHost: boolean,
  onAction: (action: ClientActionMsg) => void,
  onClose: () => void,
): void {
  if (isHost) {
    root.querySelectorAll<HTMLElement>('[data-select-district]').forEach((b) => {
      b.addEventListener('click', () => {
        onAction({ t: 'action', action: 'SELECT_DISTRICT', districtId: b.dataset.selectDistrict as DistrictId });
      });
    });
    root.querySelector('[data-a="launch-raid"]')?.addEventListener('click', () => {
      onClose();
      onAction({ t: 'action', action: 'START_RAID' });
    });
  }
}
