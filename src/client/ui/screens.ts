import {
  DISTRICTS,
  ITEMS,
  type BaseInteractId,
  type BaseModuleId,
  type ClientActionMsg,
  type LanBeaconGame,
  type LanInterfaceInfo,
  type SimSnapshot,
} from '../../protocol';
import type { AppRunMode } from '../env';
import {
  bindBunkerModulesModalEvents,
  renderBunkerModulesModalContent,
  type ModulesModalState,
} from './modals/bunkerModulesModal';
import { esc, type BaseModalKind } from './modals/common';
import {
  bindStashModalEvents,
  renderStashModalContent,
  type StashModalState,
} from './modals/stashModal';
import {
  bindTradersQuestsModalEvents,
  renderTradersQuestsModalContent,
  type TradersModalState,
} from './modals/tradersQuestsModal';
import { bindZoneMapModalEvents, renderZoneMapModalContent } from './modals/zoneMapModal';

export { esc, type BaseModalKind };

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
        <div style="color:var(--muted);font-size:12px;">Поднимает локальный сервер на этом ПК. Друзья в одном Wi-Fi или через раздачу телефона подключаются по браузеру или через .exe.</div>
        <button class="btn btn-primary" data-a="host-lan">Создать LAN-сервер (Хост)</button>
      </div>`
    : `<div class="box">
        <div class="box-title">Кооператив по локальной сети</div>
        <div style="color:var(--muted);font-size:12px;">Браузерная версия работает в одиночку. Чтобы играть отрядом до 4 человек по Wi-Fi или хотспоту, запустите <code>DEADBLOCK.exe</code>.</div>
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
      : `<div style="color:var(--muted);font-size:12px;padding:6px 0;">Игры в локальной сети не найдены автоматически — вставьте ссылку или IP друга.</div>`;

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
          <div class="brand-sub">Выживание и рейды в Зоне отчуждения · Zero-to-Hero · LAN Кооп 1–4</div>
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
          `<div class="box"><div class="box-title">Управление</div><div style="color:var(--muted);font-size:12px;line-height:1.55;">
            <b>База:</b> WASD — ходить · [E] — станция · [I] Схрон · [U] Модули · [N] Торговцы · [M] Карта<br/>
            <b>Рейд:</b> [1/2/3] Оружие · [ЛКМ] Огонь · [ПКМ] Оптика · [V] Удар · [R] Перезарядка / Клин<br/>
            [F] Фонарь · [T] ЛЦУ · [X] Патрон · [G/H] Гранаты · [Q / 4–7] Пояс · [E] Сейф / Дверь / Добыча
          </div></div>`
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

export interface BaseHubUiState {
  activeModal: BaseModalKind;
  stash: StashModalState;
  modules: ModulesModalState;
  traders: TradersModalState;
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
  firewallIsPublic: boolean;
  myToken: string;
  uiState: BaseHubUiState;
  toasts: { text: string; tone: 'info' | 'warn' | 'danger' | 'ok' }[];
  onAction: (action: ClientActionMsg) => void;
  onSelectNic: (ip: string) => void;
  onToggleVirtualNics: (show: boolean) => void;
  onCopyUrl: (url: string) => void;
  onOpenModal: (modal: BaseModalKind) => void;
  onLeave: () => void;
}

export function resolveStationModal(id: BaseInteractId, snap: SimSnapshot): BaseModalKind {
  const base = snap.lobby?.baseState;
  if (id === 'stash') return 'inventory';
  if (id === 'map_gate') return 'zone_map';
  if (id === 'radio') return 'traders';
  if (id === 'generator' || id === 'shooting_range' || id.startsWith('rubble_')) return 'modules';
  const modId = id as BaseModuleId;
  if (base && modId in base.modules && base.modules[modId].level === 0) return 'modules';
  if (id === 'gunsmith') return 'modding';
  return 'craft';
}

export function renderBaseHubHud(root: HTMLElement, opts: BaseScreenOpts): void {
  const { snap, uiState } = opts;
  const lobby = snap.lobby;
  const base = lobby?.baseState;
  const prof = snap.myProfile;
  if (!lobby || !base || !prof) return;

  const meLobby = lobby.players.find((p) => p.id === snap.myPlayerId);
  const curDist = DISTRICTS[lobby.districtId];
  const allReady = lobby.players.every((p) => p.ready || !p.connected);
  const genOn = base.power.running && base.modules.generator.level > 0 && !base.modules.generator.destroyed;

  const squadHtml = lobby.players
    .map((p) => {
      const col = p.ready ? 'var(--green)' : 'var(--amber)';
      const eqTag = p.heldWeaponId ? ` · ${ITEMS[p.heldWeaponId]?.shortName ?? ''}` : '';
      return `<span style="font-size:11px;padding:2px 6px;border:1px solid var(--border);background:#10141a;">
        <b style="color:${col};">${p.ready ? '[ГОТОВ]' : '[ПОДГ.]'}</b> ${esc(p.name)}${p.isHost ? ' (Хост)' : ''}${esc(eqTag)}
      </span>`;
    })
    .join('');

  const topLeftHtml = `<div class="base-squad-bar">
    <span style="font-weight:800;letter-spacing:0.08em;">БУНКЕР</span>
    ${squadHtml}
    <span style="font-size:11px;color:var(--amber);"><b>${prof.credits} ₽</b></span>
    <span style="font-size:11px;color:${genOn ? 'var(--green)' : 'var(--muted)'};">Свет: ${genOn ? 'ВКЛ' : 'ВЫКЛ'}</span>
    <span style="font-size:11px;color:var(--muted);">Престиж: ${prof.prestige.tier}</span>
  </div>`;

  const inviteUrl = `http://${opts.selectedNicIp}:${opts.hostPort}/?pin=${opts.hostPin}`;
  const lanMiniPill = opts.isLanHost
    ? `<button class="btn" data-open-modal="lan_settings">Сеть · PIN ${esc(opts.hostPin)}</button>
       <button class="btn btn-primary" data-a="copy-quick">Скопировать ссылку</button>`
    : '';

  const readyOrStartBtn = opts.isHost
    ? `<button class="btn btn-primary" ${allReady ? '' : 'disabled'} data-a="start-raid">${
        allReady ? `В рейд (${esc(curDist.name)})` : 'Ждём отряд'
      }</button>`
    : `<button class="btn ${meLobby?.ready ? 'btn-green' : 'btn-primary'}" data-a="toggle-ready">${
        meLobby?.ready ? 'Готов к рейду' : 'Я готов!'
      }</button>`;

  const nearSt = meLobby?.nearInteract ?? null;
  const nearLabels: Partial<Record<BaseInteractId, string>> = {
    stash: '[E] Открыть Схрон и Экипировку',
    workbench: '[E] Оружейный верстак',
    gunsmith: '[E] Стенд моддинга',
    tailor: '[E] Бронецех',
    campfire: '[E] Полевая кухня / Печь',
    medbay: '[E] Медблок / Химлаб',
    water_filter: '[E] Водоочиститель',
    greenhouse: '[E] Гидропонный парник',
    air_scrubber: '[E] Вентиляция и Фильтры',
    generator: '[E] Дизель-генератор',
    radio: '[E] Радиоузел и Торговцы',
    shooting_range: '[E] Стрелковый тир (огонь без расхода БП!)',
    map_gate: '[E] Карта Зоны и Выход',
    rubble_west_wing: '[E] Разобрать завал: Западный цех',
    rubble_east_wing: '[E] Разобрать завал: Восточный отсек',
    rubble_range_bay: '[E] Разобрать завал: Тир',
    rubble_vault_alcove: '[E] Разобрать завал: Хранилище',
  };

  const toastsHtml = opts.toasts
    .map((t) => `<div class="banner ${t.tone === 'danger' ? 'banner-danger' : t.tone === 'warn' ? 'banner-warn' : t.tone === 'ok' ? 'banner-ok' : ''}" style="padding:5px 8px;font-size:11px;">${esc(t.text)}</div>`)
    .join('');

  const summaryBanner =
    snap.lastRaidSummary && uiState.activeModal === 'none'
      ? `<div class="banner ${snap.lastRaidSummary.extracted ? 'banner-ok' : 'banner-danger'}" style="pointer-events:auto;">
          <b>${snap.lastRaidSummary.extracted ? 'ЭВАКУАЦИЯ УСПЕШНА' : 'ПОГИБ В РЕЙДЕ'}</b> · ${esc(snap.lastRaidSummary.reason)} · Убийств: ${snap.lastRaidSummary.kills}${
            snap.lastRaidSummary.bossKills > 0 ? ` (Боссов: ${snap.lastRaidSummary.bossKills})` : ''
          }
        </div>`
      : '';

  // Active Modal Overlay
  let modalHtml = '';
  if (uiState.activeModal !== 'none') {
    let title = '';
    let body = '';
    if (uiState.activeModal === 'inventory' || uiState.activeModal === 'craft' || uiState.activeModal === 'modding') {
      title = 'Верстак, Снаряжение и Моддинг';
      body = renderStashModalContent(uiState.activeModal, prof, base, uiState.stash);
    } else if (uiState.activeModal === 'modules') {
      title = 'База: 12 Модулей, Завалы, Генератор и Вайп';
      body = renderBunkerModulesModalContent(prof, base, opts.isHost, uiState.modules);
    } else if (uiState.activeModal === 'traders') {
      title = 'Торговцы Зоны и Контракты';
      body = renderTradersQuestsModalContent(prof, base, uiState.traders);
    } else if (uiState.activeModal === 'zone_map') {
      title = 'Тактическая Карта Зоны';
      body = renderZoneMapModalContent(snap, opts.isHost);
    } else if (uiState.activeModal === 'lan_settings') {
      title = 'Локальная сеть (Wi-Fi / Хотспот)';
      const visibleNics = opts.showVirtualNics ? opts.nics : opts.nics.filter((n) => n.kind !== 'virtual');
      const nicOpts = visibleNics
        .map((n) => `<option value="${esc(n.address)}" ${n.address === opts.selectedNicIp ? 'selected' : ''}>${esc(n.label)}</option>`)
        .join('');
      const claimHtml =
        lobby.claimableProfiles.length > 0
          ? `<div class="box"><div class="box-title">Восстановить прошлый профиль</div>${lobby.claimableProfiles
              .map(
                (cp) => `<div class="row" style="justify-content:space-between;"><span>${esc(cp.name)} (${cp.gearCount} предм.)</span><button class="btn" data-claim="${esc(cp.token)}">Забрать</button></div>`,
              )
              .join('')}</div>`
          : '';
      body = `${opts.firewallIsPublic ? `<div class="banner banner-warn">Сеть Windows отмечена как Публичная — разрешите DEADBLOCK в брандмауэре, если друзья не могут войти.</div>` : ''}
        <div class="box">
          <div class="box-title">Адрес для друзей в одном Wi-Fi</div>
          <select data-k="nic">${nicOpts}</select>
          <div class="row">
            <input class="grow" readonly value="${esc(inviteUrl)}" />
            <button class="btn btn-primary" data-a="copy-quick">Скопировать</button>
          </div>
          <label class="row" style="font-size:11px;color:var(--muted);cursor:pointer;"><input type="checkbox" data-k="virt-nic" ${opts.showVirtualNics ? 'checked' : ''} /> Показать VPN / виртуальные адаптеры</label>
        </div>
        ${claimHtml}`;
    }

    modalHtml = `<div class="modal-backdrop" data-a="modal-backdrop">
      <div class="modal-card">
        <div class="modal-header">
          <b style="font-size:15px;">${esc(title)}</b>
          <button class="btn" data-a="close-modal">Закрыть [Esc]</button>
        </div>
        ${body}
      </div>
    </div>`;
  }

  root.innerHTML = `
    <div class="toast-stack" style="top:54px;">${toastsHtml}${summaryBanner}</div>
    <div class="base-hud-top">
      ${topLeftHtml}
      <div class="base-right-tools">
        ${lanMiniPill}
        ${readyOrStartBtn}
        <button class="btn" data-a="leave">В меню</button>
      </div>
    </div>
    <div class="base-hud-bottom">
      ${nearSt ? `<button class="base-prompt-pill" data-a="near-open" data-st="${nearSt}">${esc(nearLabels[nearSt] ?? '[E] Открыть')}</button>` : ''}
      <div class="base-toolbar">
        <button class="btn ${uiState.activeModal === 'inventory' ? 'btn-primary' : ''}" data-open-modal="inventory">Схрон [I]</button>
        <button class="btn ${uiState.activeModal === 'craft' ? 'btn-primary' : ''}" data-open-modal="craft">Крафт</button>
        <button class="btn ${uiState.activeModal === 'modding' ? 'btn-primary' : ''}" data-open-modal="modding">Моддинг</button>
        <button class="btn ${uiState.activeModal === 'modules' ? 'btn-primary' : ''}" data-open-modal="modules">Модули и Вайп [U]</button>
        <button class="btn ${uiState.activeModal === 'traders' ? 'btn-primary' : ''}" data-open-modal="traders">Торговцы [N]</button>
        <button class="btn ${uiState.activeModal === 'zone_map' ? 'btn-primary' : ''}" data-open-modal="zone_map">Карта Зоны [M]</button>
      </div>
    </div>
    ${modalHtml}
  `;

  root.querySelector('[data-a="leave"]')?.addEventListener('click', () => opts.onLeave());
  root.querySelector('[data-a="copy-quick"]')?.addEventListener('click', () => opts.onCopyUrl(inviteUrl));
  root.querySelector('[data-a="toggle-ready"]')?.addEventListener('click', () => {
    opts.onAction({ t: 'action', action: 'SET_READY', ready: !(meLobby?.ready ?? false) });
  });
  root.querySelector('[data-a="start-raid"]')?.addEventListener('click', () => {
    opts.onAction({ t: 'action', action: 'START_RAID' });
  });
  root.querySelector('[data-a="near-open"]')?.addEventListener('click', () => {
    if (nearSt) opts.onOpenModal(resolveStationModal(nearSt, snap));
  });
  root.querySelectorAll<HTMLElement>('[data-open-modal]').forEach((b) => {
    b.addEventListener('click', () => {
      const m = b.dataset.openModal as BaseModalKind;
      opts.onOpenModal(uiState.activeModal === m && m === 'zone_map' ? 'none' : m);
    });
  });

  root.querySelector('[data-a="close-modal"]')?.addEventListener('click', () => opts.onOpenModal('none'));
  root.querySelector('[data-a="modal-backdrop"]')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) opts.onOpenModal('none');
  });

  const reRender = () => renderBaseHubHud(root, opts);
  if (uiState.activeModal === 'inventory' || uiState.activeModal === 'craft' || uiState.activeModal === 'modding') {
    bindStashModalEvents(root, prof, base, uiState.stash, opts.onAction, opts.onOpenModal, reRender);
  } else if (uiState.activeModal === 'modules') {
    bindBunkerModulesModalEvents(root, uiState.modules, opts.onAction, reRender);
  } else if (uiState.activeModal === 'traders') {
    bindTradersQuestsModalEvents(root, uiState.traders, opts.onAction, reRender);
  } else if (uiState.activeModal === 'zone_map') {
    bindZoneMapModalEvents(root, opts.isHost, opts.onAction, () => opts.onOpenModal('none'));
  } else if (uiState.activeModal === 'lan_settings') {
    root.querySelector<HTMLSelectElement>('[data-k="nic"]')?.addEventListener('change', (e) => {
      opts.onSelectNic((e.currentTarget as HTMLSelectElement).value);
    });
    root.querySelector<HTMLInputElement>('[data-k="virt-nic"]')?.addEventListener('change', (e) => {
      opts.onToggleVirtualNics((e.currentTarget as HTMLInputElement).checked);
    });
    root.querySelectorAll<HTMLElement>('[data-claim]').forEach((b) => {
      b.addEventListener('click', () => opts.onAction({ t: 'action', action: 'CLAIM_PROFILE', oldToken: b.dataset.claim! }));
    });
  }
}
