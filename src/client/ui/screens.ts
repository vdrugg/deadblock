import {
  DISTRICTS,
  ENEMIES,
  ITEMS,
  RECIPES,
  STATIONS,
  type BaseInteractId,
  type ClientActionMsg,
  type DistrictId,
  type EnemyKind,
  type EquipSlotKey,
  type InventoryArea,
  type InventoryEntry,
  type LanBeaconGame,
  type LanInterfaceInfo,
  type SimSnapshot,
  type StationId,
} from '../../protocol';
import type { AppRunMode } from '../env';
import { itemIconImg } from '../render/icons';

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export interface StartScreenCallbacks {
  mode: AppRunMode;
  playerName: string;
  lanGames: LanBeaconGame[];
  statusMessage: string;
  isError: boolean;
  onNameChange: (name: string) => void;
  onStartSolo: () => void;
  onHostLan: () => void;
  onJoinLan: (addr: string, port: number, pin: string) => void;
  onQuit?: () => void;
}

export function renderStartScreen(root: HTMLElement, cb: StartScreenCallbacks): void {
  const params = new URLSearchParams(window.location.search);
  const defaultPin = params.get('pin') || '';
  const defaultHost = window.location.hostname || '192.168.137.1';
  const defaultPort = window.location.port || '7777';

  const statusBanner = cb.statusMessage
    ? `<div class="banner ${cb.isError ? 'banner-danger' : 'banner-warn'}">${esc(cb.statusMessage)}</div>`
    : '';

  const isElectron = cb.mode === 'ELECTRON';
  const isLanWeb = cb.mode === 'LAN_WEB';

  const hostSection = isElectron
    ? `<div class="box">
        <div class="box-title">Создать кооп по Wi-Fi / Хотспоту</div>
        <div style="color:var(--muted);font-size:12px;">Поднимает локальный сервер на этом ПК. Друзья в одном Wi-Fi или с раздачи телефона подключаются через браузер или .exe.</div>
        <button class="btn btn-primary" data-a="host-lan">Создать LAN-сервер (Хост)</button>
      </div>`
    : `<div class="box">
        <div class="box-title">Кооператив по локальной сети</div>
        <div style="color:var(--muted);font-size:12px;">Веб-версия на GitHub Pages работает в одиночку. Чтобы играть отрядом до 4 человек по Wi-Fi или хотспоту, скачайте Windows-лоадер <code>DEADBLOCK.exe</code>.</div>
        <a class="btn" style="text-align:center;text-decoration:none;" href="https://github.com/vdrugg/deadblock/releases" target="_blank" rel="noreferrer">Скачать .exe с GitHub Releases</a>
      </div>`;

  const gamesListHtml =
    cb.lanGames.length > 0
      ? cb.lanGames
          .map(
            (g) => `<div class="row" style="justify-content:space-between;padding:6px;border:1px solid var(--border);background:#0f1318;">
              <div>
                <div style="font-weight:700;">${esc(g.hostName)} · ${esc(DISTRICTS[g.districtId]?.name ?? g.districtId)}</div>
                <div style="color:var(--muted);font-size:11px;">${esc(g.address)}:${g.port} · Игроков: ${g.players}/${g.maxPlayers}</div>
              </div>
              <button class="btn btn-green" data-a="join-discovered" data-addr="${esc(g.address)}" data-port="${g.port}">Войти</button>
            </div>`,
          )
          .join('')
      : `<div style="color:var(--muted);font-size:12px;padding:6px 0;">Игры по Wi-Fi не найдены автоматически — вставьте ссылку или IP друга.</div>`;

  const joinSection = isElectron
    ? `<div class="box">
        <div class="box-title">Подключиться к другу (LAN)</div>
        ${gamesListHtml}
        <div class="row" style="margin-top:4px;">
          <input class="grow" data-k="join-addr" placeholder="IP или ссылка хоста (192.168.137.1:7777)" value="" />
          <input style="width:82px;" data-k="join-pin" placeholder="PIN" maxlength="6" value="${esc(defaultPin)}" />
          <button class="btn btn-primary" data-a="join-manual">Войти</button>
        </div>
      </div>`
    : isLanWeb
      ? `<div class="box">
          <div class="box-title">Подключение к LAN-хосту (${esc(defaultHost)}:${esc(defaultPort)})</div>
          <div class="row">
            <input class="grow" data-k="join-pin" placeholder="4-значный PIN из лобби хоста" maxlength="6" value="${esc(defaultPin)}" />
            <button class="btn btn-primary" data-a="join-web">Подключиться</button>
          </div>
        </div>`
      : '';

  root.innerHTML = `<div class="screen-wrap">
    <div class="shell shell-narrow">
      <div class="header-row">
        <div>
          <div class="brand">DEADBLOCK</div>
          <div class="brand-sub">Вылазки по зоне отчуждения · Стелс по свету и звуку · Кооп 1–4 по одной сети</div>
        </div>
        ${isElectron ? `<button class="btn" data-a="quit">Выход</button>` : ''}
      </div>
      ${statusBanner}
      <div class="row">
        <span style="color:var(--muted);">Позывной:</span>
        <input class="grow" data-k="name" maxlength="18" value="${esc(cb.playerName)}" />
        <button class="btn btn-green" data-a="start-solo">Войти в Бункер (Соло)</button>
      </div>
      <div class="grid-2">
        ${hostSection}
        ${
          joinSection ||
          `<div class="box"><div class="box-title">Управление</div><div style="color:var(--muted);font-size:12px;line-height:1.55;"><b>База:</b> WASD — ходить · [E] — станция · [I/K/M/L] — быстрые окна<br/><b>Рейд:</b> Shift — бег · C — тихий шаг · ЛКМ — огонь · ПКМ — ближний бой<br/>[F] Фонарь · [G] Фальшфейер · [R] Перезарядка · [Q] Хил · [E] Обыск / дверь · [Tab] Карта</div></div>`
        }
      </div>
    </div>
  </div>`;

  const nameIn = root.querySelector<HTMLInputElement>('[data-k="name"]');
  nameIn?.addEventListener('change', () => cb.onNameChange(nameIn.value));

  root.querySelector('[data-a="start-solo"]')?.addEventListener('click', () => {
    if (nameIn) cb.onNameChange(nameIn.value);
    cb.onStartSolo();
  });

  root.querySelector('[data-a="host-lan"]')?.addEventListener('click', () => {
    if (nameIn) cb.onNameChange(nameIn.value);
    cb.onHostLan();
  });

  root.querySelector('[data-a="quit"]')?.addEventListener('click', () => cb.onQuit?.());

  root.querySelectorAll<HTMLElement>('[data-a="join-discovered"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (nameIn) cb.onNameChange(nameIn.value);
      const addr = btn.dataset.addr || '';
      const port = Number(btn.dataset.port || '7777');
      const pin = root.querySelector<HTMLInputElement>('[data-k="join-pin"]')?.value.trim() || '';
      cb.onJoinLan(addr, port, pin);
    });
  });

  root.querySelector('[data-a="join-manual"]')?.addEventListener('click', () => {
    if (nameIn) cb.onNameChange(nameIn.value);
    const raw = root.querySelector<HTMLInputElement>('[data-k="join-addr"]')?.value.trim() || '';
    let pin = root.querySelector<HTMLInputElement>('[data-k="join-pin"]')?.value.trim() || '';
    let addr = raw;
    let port = 7777;
    try {
      if (raw.startsWith('http://') || raw.startsWith('https://')) {
        const u = new URL(raw);
        addr = u.hostname;
        port = Number(u.port || '7777');
        if (!pin) pin = u.searchParams.get('pin') || '';
      } else if (raw.includes(':')) {
        const [h, p] = raw.split(':');
        addr = h;
        port = Number(p || '7777');
      }
    } catch {}
    if (addr) cb.onJoinLan(addr, port, pin);
  });

  root.querySelector('[data-a="join-web"]')?.addEventListener('click', () => {
    if (nameIn) cb.onNameChange(nameIn.value);
    const pin = root.querySelector<HTMLInputElement>('[data-k="join-pin"]')?.value.trim() || '';
    cb.onJoinLan(defaultHost, Number(defaultPort), pin);
  });
}

export interface SelectedSlotState {
  area: InventoryArea;
  slot: number | EquipSlotKey;
}

export interface BaseScreenOpts {
  snap: SimSnapshot;
  isHost: boolean;
  isLanHost: boolean;
  hostPort: number;
  hostPin: string;
  nics: LanInterfaceInfo[];
  selectedNicIp: string;
  showVirtualNics: boolean;
  firewallPublic: boolean;
  selectedSlot: SelectedSlotState | null;
  activeModal: BaseInteractId | null;
  previewDistrictId: DistrictId | null;
  summaryDismissed: boolean;
  copiedToast: boolean;
  onOpenModal: (modal: BaseInteractId | null) => void;
  onPreviewDistrict: (did: DistrictId) => void;
  onDismissSummary: () => void;
  onSelectNic: (ip: string) => void;
  onToggleVirtualNics: () => void;
  onCopyInvite: (url: string) => void;
  onSelectSlot: (sel: SelectedSlotState | null) => void;
  onAction: (action: ClientActionMsg) => void;
  onLeave: () => void;
}

const STATION_LABELS: Record<BaseInteractId, string> = {
  stash: 'Сейф и Снаряжение',
  workbench: 'Оружейный верстак',
  medbay: 'Медблок и Генератор',
  generator: 'Медблок и Генератор',
  radio: 'Радиостол и LAN-сеть',
  map_gate: 'Карта Зоны и Выход',
};

function renderEntrySlot(
  entry: InventoryEntry | null,
  area: InventoryArea,
  slot: number | EquipSlotKey,
  emptyLabel: string,
  selected: SelectedSlotState | null,
): string {
  const isSel = selected && selected.area === area && selected.slot === slot;
  const def = entry ? ITEMS[entry.itemId] : null;
  const qtyText = entry
    ? def?.weapon
      ? `${entry.ammoInMag ?? 0}/${def.weapon.magSize}`
      : def?.armor
        ? `${entry.durability ?? 0}`
        : entry.qty > 1
          ? `×${entry.qty}`
          : ''
    : '';
  return `<button class="slot-btn ${isSel ? 'selected' : ''}" data-area="${area}" data-slot="${slot}" title="${esc(def?.description || emptyLabel)}">
    <div class="slot-top">
      ${def ? itemIconImg(def.id, def.shortName, 'item-icon') : ''}
      <span class="slot-name" style="color:${def ? 'var(--text)' : '#5e6a78'};">${esc(def ? def.shortName : emptyLabel)}</span>
    </div>
    <span class="slot-qty">${qtyText}</span>
  </button>`;
}

function renderStationCard(
  sid: StationId,
  lvl: number,
  stashCounts: Map<string, number>,
): string {
  const def = STATIONS[sid];
  const curInfo = def.levels.find((l) => l.level === lvl)!;
  const nextInfo = def.levels.find((l) => l.level === lvl + 1);
  const canAfford = nextInfo ? nextInfo.cost.every((c) => (stashCounts.get(c.itemId) ?? 0) >= c.qty) : false;
  const costBadges = nextInfo
    ? nextInfo.cost
        .map((c) => {
          const have = stashCounts.get(c.itemId) ?? 0;
          const ok = have >= c.qty;
          return `<span class="row" style="gap:4px;font-size:11px;color:${ok ? 'var(--text)' : 'var(--danger)'};">${itemIconImg(c.itemId, '', 'item-icon-sm')}${esc(ITEMS[c.itemId]?.shortName ?? c.itemId)} ${have}/${c.qty}</span>`;
        })
        .join('')
    : '';

  return `<div class="box" style="padding:10px;gap:6px;">
    <div class="row" style="justify-content:space-between;flex-wrap:wrap;">
      <div>
        <b style="font-size:13px;">${esc(def.name)}</b>
        <span style="color:var(--amber);margin-left:6px;font-weight:700;">Ур. ${lvl}/3</span>
      </div>
      ${
        nextInfo
          ? `<button class="btn btn-primary" data-a="upgrade" data-st="${sid}" ${canAfford ? '' : 'disabled'}>Улучшить до ур. ${lvl + 1}</button>`
          : `<span style="color:var(--green);font-weight:700;font-size:11px;">Максимум</span>`
      }
    </div>
    <div style="color:var(--muted);font-size:12px;">${esc(curInfo.summary)}</div>
    ${nextInfo ? `<div class="row" style="gap:10px;flex-wrap:wrap;padding-top:2px;"><span style="font-size:11px;color:#9eb3c7;">След: ${esc(nextInfo.summary)}</span></div><div class="row" style="gap:10px;flex-wrap:wrap;">${costBadges}</div>` : ''}
  </div>`;
}

export function renderBaseScreen(root: HTMLElement, opts: BaseScreenOpts): void {
  const { snap, isHost } = opts;
  const lobby = snap.lobby;
  const prof = snap.myProfile;
  if (!lobby || !prof) return;

  const base = lobby.baseState;
  const visibleNics = opts.showVirtualNics ? opts.nics : opts.nics.filter((n) => n.kind !== 'virtual');
  const activeIp = opts.selectedNicIp || visibleNics[0]?.address || '127.0.0.1';
  const inviteUrl = `http://${activeIp}:${opts.hostPort}/?pin=${opts.hostPin}`;

  const meSummary = lobby.players.find((p) => p.token === prof.token);
  const myReady = meSummary?.ready ?? false;
  const allReady = lobby.players.every((p) => p.ready);
  const nearId = meSummary?.nearInteract ?? null;

  const stashCounts = new Map<string, number>();
  for (const s of base.stash) {
    if (s) stashCounts.set(s.itemId, (stashCounts.get(s.itemId) ?? 0) + s.qty);
  }

  const playersChips = lobby.players
    .map(
      (p) =>
        `<span style="padding:3px 7px;border:1px solid ${p.ready ? 'var(--green)' : 'var(--border)'};background:#10141a;font-size:11px;">
          ${esc(p.name)}${p.isHost ? ' [Хост]' : ''} · ${p.hp}HP · ${p.ready ? 'Готов' : 'На базе'}
        </span>`,
    )
    .join('');

  const summaryHtml =
    snap.lastRaidSummary && !opts.summaryDismissed
      ? `<div class="banner ${snap.lastRaidSummary.extracted ? 'banner-ok' : 'banner-danger'} row" style="justify-content:space-between;">
          <span><b>${esc(snap.lastRaidSummary.reason)}</b> · Убито: ${snap.lastRaidSummary.kills} · Вынесено вещей: ${snap.lastRaidSummary.lootGained}</span>
          <button class="btn" style="padding:2px 7px;" data-a="dismiss-summary">×</button>
        </div>`
      : '';

  const claimBoxHtml =
    lobby.claimableProfiles.length > 0
      ? `<div class="box">
          <div class="box-title">Восстановление профиля с хоста</div>
          <div class="row" style="justify-content:space-between;">
            <span style="font-size:12px;color:var(--muted);">Если у друга сменился IP/браузер, можно привязать старое снаряжение:</span>
            <div class="row">
              <select data-k="claim-select">
                ${lobby.claimableProfiles.map((c) => `<option value="${esc(c.token)}">${esc(c.name)} (${c.gearCount} шт.)</option>`).join('')}
              </select>
              <button class="btn" data-a="claim-profile">Забрать</button>
            </div>
          </div>
        </div>`
      : '';

  const quickInviteStrip =
    opts.isLanHost && !opts.activeModal
      ? `<div class="row banner" style="justify-content:space-between;padding:5px 9px;background:rgba(16,20,26,0.92);">
          <span style="font-size:11px;color:var(--muted);">LAN-комната · PIN: <b style="color:var(--amber);">${esc(opts.hostPin)}</b> · <code>${esc(inviteUrl)}</code></span>
          <div class="row">
            <button class="btn" style="padding:3px 8px;font-size:11px;" data-a="copy-link">${opts.copiedToast ? 'Скопировано' : 'Копировать'}</button>
            <button class="btn" style="padding:3px 8px;font-size:11px;" data-a="open-modal" data-modal="radio">Сеть [L]</button>
          </div>
        </div>`
      : '';

  let modalBody = '';
  const modal = opts.activeModal;

  if (modal === 'stash') {
    modalBody = `<div class="grid-2">
      <div class="box">
        <div class="box-title">Экипировка (${esc(prof.name)} · ${prof.hp} HP)</div>
        <div class="slot-grid">
          ${renderEntrySlot(prof.equipment.primary, 'equip', 'primary', 'Основное', opts.selectedSlot)}
          ${renderEntrySlot(prof.equipment.melee, 'equip', 'melee', 'Холодное', opts.selectedSlot)}
          ${renderEntrySlot(prof.equipment.armor, 'equip', 'armor', 'Броня', opts.selectedSlot)}
          ${renderEntrySlot(prof.equipment.quickHeal, 'equip', 'quickHeal', 'Хил [Q]', opts.selectedSlot)}
        </div>
        <div class="box-title" style="margin-top:4px;">Полевой рюкзак (8 слотов)</div>
        <div class="slot-grid">
          ${prof.backpack.map((e, i) => renderEntrySlot(e, 'backpack', i, `Слот ${i + 1}`, opts.selectedSlot)).join('')}
        </div>
        <div style="font-size:11px;color:var(--muted);">Кликни по предмету, затем по нужному слоту для переноса или экипировки.</div>
      </div>
      <div class="box">
        <div class="box-title">Сейф базы (32 слота)</div>
        <div class="stash-grid">
          ${base.stash.map((e, i) => renderEntrySlot(e, 'stash', i, '—', opts.selectedSlot)).join('')}
        </div>
      </div>
    </div>`;
  } else if (modal === 'workbench') {
    const recipesHtml = RECIPES.map((r) => {
      const unlocked = base.stations[r.station] >= r.stationLevel;
      const canAfford = unlocked && r.ingredients.every((i) => (stashCounts.get(i.itemId) ?? 0) >= i.qty);
      const outItem = ITEMS[r.output.itemId];
      const ingsHtml = r.ingredients
        .map((i) => {
          const have = stashCounts.get(i.itemId) ?? 0;
          return `<span class="row" style="gap:3px;font-size:11px;color:${have >= i.qty ? 'var(--muted)' : 'var(--danger)'};">${itemIconImg(i.itemId, '', 'item-icon-sm')}${esc(ITEMS[i.itemId]?.shortName ?? i.itemId)} ${have}/${i.qty}</span>`;
        })
        .join('');
      return `<div class="row" style="justify-content:space-between;padding:6px 8px;border:1px solid var(--border);background:#10141a;opacity:${unlocked ? 1 : 0.52};gap:8px;">
        <div class="row" style="gap:8px;min-width:0;">
          ${itemIconImg(r.output.itemId, outItem?.shortName ?? r.name, 'item-icon')}
          <div>
            <div style="font-size:12px;font-weight:700;">${esc(r.name)}</div>
            <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:2px;">${ingsHtml} · <span style="font-size:10px;color:#8c9dad;">${esc(STATIONS[r.station].name)} ур.${r.stationLevel}</span></div>
          </div>
        </div>
        <button class="btn ${canAfford ? 'btn-primary' : ''}" data-a="craft" data-rec="${r.id}" ${canAfford ? '' : 'disabled'}>Крафт</button>
      </div>`;
    }).join('');

    modalBody = `<div class="col">
      ${renderStationCard('workbench', base.stations.workbench, stashCounts)}
      <div class="box" style="max-height:330px;overflow-y:auto;">
        <div class="box-title">Чертежи верстака и медотсека</div>
        <div class="col">${recipesHtml}</div>
      </div>
    </div>`;
  } else if (modal === 'medbay' || modal === 'generator') {
    modalBody = `<div class="grid-2">
      ${renderStationCard('medbay', base.stations.medbay, stashCounts)}
      ${renderStationCard('generator', base.stations.generator, stashCounts)}
    </div>`;
  } else if (modal === 'radio') {
    const netBox = opts.isLanHost
      ? `<div class="box">
          <div class="row" style="justify-content:space-between;">
            <div class="box-title">Кооператив по Wi-Fi / Хотспоту</div>
            <label style="font-size:11px;color:var(--muted);cursor:pointer;">
              <input type="checkbox" data-a="toggle-virt" ${opts.showVirtualNics ? 'checked' : ''} style="vertical-align:middle;" />
              Виртуальные адаптеры (VPN/WSL)
            </label>
          </div>
          <div class="row" style="flex-wrap:wrap;">
            <select data-k="nic-select" style="min-width:220px;">
              ${visibleNics.map((n) => `<option value="${esc(n.address)}" ${n.address === activeIp ? 'selected' : ''}>${esc(n.label)}</option>`).join('')}
            </select>
            <input class="grow" readonly value="${esc(inviteUrl)}" style="font-family:Consolas,monospace;" />
            <button class="btn btn-primary" data-a="copy-link">${opts.copiedToast ? 'Скопировано' : 'Копировать'}</button>
          </div>
          <div style="font-size:11px;color:var(--muted);">Друг в одном Wi-Fi или хотспоте открывает ссылку в браузере (или вводит IP + PIN <b>${esc(opts.hostPin)}</b> в .exe).</div>
          ${
            opts.firewallPublic
              ? `<div class="banner banner-warn">Windows сеть помечена как <b>Public</b>: разрешите <code>DEADBLOCK.exe</code> в брандмауэре или переключите профиль Wi-Fi на «Частная сеть».</div>`
              : ''
          }
        </div>`
      : `<div class="box">
          <div class="box-title">Состояние сети</div>
          <div style="font-size:12px;color:var(--muted);">Режим: ${lobby.pin === 'SOLO' ? 'Одиночная игра' : `Подключено к LAN-хосту (PIN ${esc(lobby.pin)})`}.</div>
        </div>`;

    modalBody = `<div class="col">
      ${renderStationCard('radio', base.stations.radio, stashCounts)}
      ${netBox}
      ${claimBoxHtml}
    </div>`;
  } else if (modal === 'map_gate') {
    const focusDid = opts.previewDistrictId ?? lobby.districtId;
    const dDef = DISTRICTS[focusDid];
    const stars = '★'.repeat(dDef.threatStars) + '☆'.repeat(Math.max(0, 5 - dDef.threatStars));
    const enemiesList = (Object.keys(dDef.enemyCounts) as EnemyKind[])
      .filter((k) => dDef.enemyCounts[k] > 0)
      .map((k) => `${ENEMIES[k].name} ×${dDef.enemyCounts[k]}`)
      .join(' · ');
    const lootList = dDef.lootTags
      .map((id) => {
        const it = ITEMS[id];
        return `<span class="row" style="gap:4px;padding:3px 7px;border:1px solid var(--border);background:#10141a;font-size:11px;">
          ${itemIconImg(id, it?.shortName ?? id, 'item-icon-sm')}${esc(it?.name ?? id)}
        </span>`;
      })
      .join('');

    const pinsHtml = (Object.keys(DISTRICTS) as DistrictId[])
      .map((did) => {
        const d = DISTRICTS[did];
        const isCurrent = lobby.districtId === did;
        const isFocus = focusDid === did;
        return `<button class="zone-pin ${isFocus ? 'active' : ''}" style="left:${d.mapX}%;top:${d.mapY}%;" data-a="pick-district" data-dist="${did}">
          <span class="pin-dot" style="background:${isCurrent ? 'var(--green)' : 'var(--amber)'};"></span>
          <span>${esc(d.name)}</span>
        </button>`;
      })
      .join('');

    modalBody = `<div class="zone-map-grid">
      <div class="zone-map-board">
        <svg viewBox="0 0 460 288" style="width:100%;height:100%;display:block;" aria-label="Карта Зоны">
          <rect width="460" height="288" fill="#17231a" />
          <!-- Forest clusters -->
          <circle cx="54" cy="48" r="34" fill="#1e3021" />
          <circle cx="92" cy="40" r="24" fill="#233826" />
          <circle cx="170" cy="240" r="40" fill="#1c2d1f" />
          <circle cx="408" cy="238" r="38" fill="#1e3121" />
          <circle cx="414" cy="70" r="28" fill="#1b2c1e" />
          <!-- Winding river -->
          <path d="M 0 110 C 120 135, 220 75, 310 120 C 370 150, 415 110, 460 125" fill="none" stroke="#244457" stroke-width="18" />
          <path d="M 0 110 C 120 135, 220 75, 310 120 C 370 150, 415 110, 460 125" fill="none" stroke="#2d5770" stroke-width="6" opacity="0.6" />
          <!-- Roads connecting districts -->
          <path d="M 48 242 L 110 190 L 212 104 L 322 64" fill="none" stroke="#424a54" stroke-width="6" />
          <path d="M 110 190 L 340 168 L 395 145" fill="none" stroke="#424a54" stroke-width="5" />
          <path d="M 212 104 L 340 168" fill="none" stroke="#363d45" stroke-width="3" stroke-dasharray="6 4" />
          <!-- Quarantined perimeter -->
          <rect x="14" y="14" width="432" height="260" fill="none" stroke="#7d4a3a" stroke-width="1.5" stroke-dasharray="8 6" opacity="0.7" />
          <!-- Bunker marker -->
          <rect x="42" y="236" width="12" height="12" fill="#3a454f" stroke="#d9a441" stroke-width="1.5" />
          <text x="58" y="246" fill="#d9a441" font-family="monospace" font-size="10" font-weight="bold">БУНКЕР</text>
        </svg>
        ${pinsHtml}
      </div>

      <div class="box" style="justify-content:space-between;">
        <div class="col">
          <div class="row" style="justify-content:space-between;">
            <b style="font-size:15px;">${esc(dDef.name)}</b>
            <span style="color:var(--amber);font-family:Consolas,monospace;">${stars}</span>
          </div>
          <div style="font-size:11px;color:${dDef.threatStars >= 4 ? 'var(--danger)' : 'var(--amber)'};font-weight:700;">${esc(dDef.threatLabel)} · Волна через ${dDef.surgeTimeBaseSec}с</div>
          <div style="color:var(--muted);font-size:12px;line-height:1.45;">${esc(dDef.description)}</div>
          <div class="box-title" style="margin-top:4px;">Угрозы в районе</div>
          <div style="font-size:11px;color:#d6d0c0;">${esc(enemiesList)}</div>
          <div class="box-title" style="margin-top:4px;">Частый лут</div>
          <div class="row" style="flex-wrap:wrap;gap:6px;">${lootList}</div>
        </div>
        <div class="col" style="padding-top:8px;border-top:1px solid var(--border);">
          ${
            !isHost
              ? `<div style="font-size:11px;color:var(--muted);">Активный район задаёт хост: <b>${esc(DISTRICTS[lobby.districtId].name)}</b></div>`
              : lobby.districtId !== focusDid
                ? `<button class="btn" data-a="confirm-district" data-dist="${focusDid}">Выбрать этот район для рейда</button>`
                : ''
          }
          ${
            lobby.players.length > 1 && !isHost
              ? `<button class="btn ${myReady ? 'btn-green' : 'btn-primary'}" style="padding:10px;font-size:13px;" data-a="toggle-ready">${myReady ? 'Готов к выходу (отмена)' : 'Готов к выходу в Зону'}</button>`
              : `<button class="btn btn-primary" style="padding:10px;font-size:13px;" data-a="start-raid" ${allReady ? '' : 'disabled'}>${allReady ? `Начать вылазку: ${esc(DISTRICTS[lobby.districtId].name)}` : 'Ждём готовности отряда...'}</button>`
          }
        </div>
      </div>
    </div>`;
  }

  const modalHtml = modal
    ? `<div class="modal-backdrop" data-a="close-backdrop">
        <div class="modal-card">
          <div class="modal-header">
            <div class="row" style="flex-wrap:wrap;gap:6px;">
              <b style="font-size:15px;margin-right:8px;">${esc(STATION_LABELS[modal])}</b>
              <button class="btn ${modal === 'stash' ? 'btn-primary' : ''}" data-a="open-modal" data-modal="stash">[I] Сейф</button>
              <button class="btn ${modal === 'workbench' ? 'btn-primary' : ''}" data-a="open-modal" data-modal="workbench">[K] Верстак</button>
              <button class="btn ${modal === 'medbay' || modal === 'generator' ? 'btn-primary' : ''}" data-a="open-modal" data-modal="medbay">Медблок и Дизель</button>
              <button class="btn ${modal === 'radio' ? 'btn-primary' : ''}" data-a="open-modal" data-modal="radio">[L] Связь и LAN</button>
              <button class="btn ${modal === 'map_gate' ? 'btn-primary' : ''}" data-a="open-modal" data-modal="map_gate">[M] Карта Зоны</button>
            </div>
            <button class="btn" data-a="close-modal">× [Esc]</button>
          </div>
          ${modalBody}
        </div>
      </div>`
    : '';

  const promptHtml = nearId
    ? `<button class="base-prompt-pill" data-a="open-modal" data-modal="${nearId}">[E] Открыть: ${esc(STATION_LABELS[nearId])}</button>`
    : `<div class="base-prompt-pill" style="border-color:var(--border);color:var(--muted);font-weight:500;cursor:default;">WASD — ходить по базе · Shift — бег · Подойди к станции и нажми [E]</div>`;

  root.innerHTML = `
    <div class="base-hud-top">
      <div class="base-squad-bar">
        <b style="font-family:Consolas,monospace;color:var(--amber);">БУНКЕР</b>
        ${playersChips}
        <span style="color:var(--muted);font-size:11px;">Вылазок: ${base.stats.raidsPlayed} · Выходов: ${base.stats.extractions} · Убито: ${base.stats.kills}</span>
      </div>
      <div class="base-right-tools">
        <button class="btn" style="background:rgba(18,24,30,0.92);" data-a="open-modal" data-modal="map_gate">Район: <b>${esc(DISTRICTS[lobby.districtId].name)}</b></button>
        ${
          lobby.players.length > 1 && !isHost
            ? `<button class="btn ${myReady ? 'btn-green' : 'btn-primary'}" data-a="toggle-ready">${myReady ? 'Готов (отмена)' : 'Готов в рейд'}</button>`
            : `<button class="btn btn-primary" data-a="start-raid" ${allReady ? '' : 'disabled'}>${allReady ? 'В рейд!' : 'Ждём отряд'}</button>`
        }
        <button class="btn" style="background:rgba(18,24,30,0.92);" data-a="leave">В меню</button>
      </div>
    </div>

    <div style="position:absolute;top:56px;left:12px;right:12px;max-width:660px;display:flex;flex-direction:column;gap:6px;pointer-events:auto;">
      ${quickInviteStrip}
      ${summaryHtml}
    </div>

    ${
      !modal
        ? `<div class="base-hud-bottom">
            ${promptHtml}
            <div class="base-toolbar">
              <button class="btn" data-a="open-modal" data-modal="stash">[I] Сейф и Снаряга</button>
              <button class="btn" data-a="open-modal" data-modal="workbench">[K] Верстак</button>
              <button class="btn" data-a="open-modal" data-modal="medbay">Медблок и Дизель</button>
              <button class="btn" data-a="open-modal" data-modal="radio">[L] Радио и LAN</button>
              <button class="btn btn-primary" data-a="open-modal" data-modal="map_gate">[M] Карта Зоны</button>
            </div>
          </div>`
        : ''
    }

    ${modalHtml}
  `;

  root.querySelector('[data-a="leave"]')?.addEventListener('click', () => opts.onLeave());
  root.querySelector('[data-a="dismiss-summary"]')?.addEventListener('click', () => opts.onDismissSummary());
  root.querySelector('[data-a="close-modal"]')?.addEventListener('click', () => opts.onOpenModal(null));
  root.querySelector('[data-a="close-backdrop"]')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) opts.onOpenModal(null);
  });

  root.querySelectorAll<HTMLElement>('[data-a="open-modal"]').forEach((btn) => {
    btn.addEventListener('click', () => opts.onOpenModal(btn.dataset.modal as BaseInteractId));
  });

  root.querySelector('[data-a="toggle-virt"]')?.addEventListener('change', () => opts.onToggleVirtualNics());
  root.querySelector<HTMLSelectElement>('[data-k="nic-select"]')?.addEventListener('change', (e) => {
    opts.onSelectNic((e.target as HTMLSelectElement).value);
  });
  root.querySelector('[data-a="copy-link"]')?.addEventListener('click', () => opts.onCopyInvite(inviteUrl));

  root.querySelector('[data-a="claim-profile"]')?.addEventListener('click', () => {
    const oldToken = root.querySelector<HTMLSelectElement>('[data-k="claim-select"]')?.value;
    if (oldToken) opts.onAction({ t: 'action', action: 'CLAIM_PROFILE', oldToken });
  });

  root.querySelectorAll<HTMLElement>('[data-area]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const area = btn.dataset.area as InventoryArea;
      const rawSlot = btn.dataset.slot!;
      const slot = area === 'equip' ? (rawSlot as EquipSlotKey) : Number(rawSlot);
      if (!opts.selectedSlot) {
        opts.onSelectSlot({ area, slot });
        return;
      }
      if (opts.selectedSlot.area === area && opts.selectedSlot.slot === slot) {
        opts.onSelectSlot(null);
        return;
      }
      const from = opts.selectedSlot;
      opts.onSelectSlot(null);
      opts.onAction({
        t: 'action',
        action: 'MOVE_ITEM',
        fromArea: from.area,
        fromSlot: from.slot,
        toArea: area,
        toSlot: slot,
      });
    });
  });

  root.querySelectorAll<HTMLElement>('[data-a="upgrade"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      opts.onAction({ t: 'action', action: 'UPGRADE_STATION', stationId: btn.dataset.st as StationId });
    });
  });

  root.querySelectorAll<HTMLElement>('[data-a="craft"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      opts.onAction({ t: 'action', action: 'CRAFT', recipeId: btn.dataset.rec! });
    });
  });

  root.querySelectorAll<HTMLElement>('[data-a="pick-district"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const did = btn.dataset.dist as DistrictId;
      opts.onPreviewDistrict(did);
      if (isHost) {
        opts.onAction({ t: 'action', action: 'SELECT_DISTRICT', districtId: did });
      }
    });
  });

  root.querySelectorAll<HTMLElement>('[data-a="confirm-district"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      opts.onAction({ t: 'action', action: 'SELECT_DISTRICT', districtId: btn.dataset.dist as DistrictId });
    });
  });

  root.querySelector('[data-a="toggle-ready"]')?.addEventListener('click', () => {
    opts.onAction({ t: 'action', action: 'SET_READY', ready: !myReady });
  });

  root.querySelectorAll<HTMLElement>('[data-a="start-raid"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      opts.onAction({ t: 'action', action: 'START_RAID' });
    });
  });
}
