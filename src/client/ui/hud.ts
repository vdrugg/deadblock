import {
  ENEMIES,
  ITEMS,
  StatusFlag,
  WeaponVisualFlag,
  type ClientActionMsg,
  type SimSnapshot,
  type TelemetryStats,
} from '../../protocol';
import { getStatusBadgeSvg, itemIconImg } from '../render/icons';
import { esc } from './modals/common';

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
  onSwitchSlot?: (slot: 0 | 1 | 2) => void;
  onLockpickSound?: (success: boolean) => void;
}

// Persistent Safe Lockpick mini-game state across 20Hz snapshot renders
interface LockpickSession {
  key: string;
  containerId: number;
  level: number;
  tumbler: number;
  totalTumblers: number;
  picksLeft: number;
  picksUsed: number;
  dialDeg: number;
  targetDeg: number;
  zoneWidth: number;
  speedDegPerSec: number;
}

let activeLockpick: LockpickSession | null = null;
let lockpickRaf = 0;
let lastLockTick = 0;

function stopLockpickLoop(): void {
  if (lockpickRaf) {
    cancelAnimationFrame(lockpickRaf);
    lockpickRaf = 0;
  }
}

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

const WEATHER_LABELS: Record<SimSnapshot['weather'], string> = {
  clear: 'ЯСНО',
  fog: 'ТУМАН',
  rain: 'ДОЖДЬ',
  storm: 'ГРОЗА',
};

let lastHudSig = '';

export function resetRaidHudCache(): void {
  lastHudSig = '';
  activeLockpick = null;
  stopLockpickLoop();
}

export function renderRaidHud(root: HTMLElement, opts: HudRenderOpts): void {
  const { snap } = opts;
  const me = snap.players.find((p) => p.id === snap.myPlayerId);
  if (!me) return;

  const boss = snap.enemies.find(
    (e) =>
      (e.kind === 'boss_chemist' || e.kind === 'boss_warden') &&
      (e.hp < e.maxHp || e.alert === 'chase' || Math.hypot(e.x - me.x, e.y - me.y) < 520),
  );
  const lpKey = snap.lockpickPrompt
    ? `${snap.lockpickPrompt.containerId}:${snap.lockpickPrompt.seed}`
    : '';

  if (snap.lockpickPrompt) {
    if (!activeLockpick || activeLockpick.key !== lpKey) {
      const lv = snap.lockpickPrompt.level;
      const seed = snap.lockpickPrompt.seed;
      activeLockpick = {
        key: lpKey,
        containerId: snap.lockpickPrompt.containerId,
        level: lv,
        tumbler: 1,
        totalTumblers: lv >= 3 ? 3 : 2,
        picksLeft: 3,
        picksUsed: 0,
        dialDeg: 0,
        targetDeg: (seed * 73) % 300 + 30,
        zoneWidth: lv === 1 ? 52 : lv === 2 ? 38 : 28,
        speedDegPerSec: lv === 1 ? 150 : lv === 2 ? 205 : 255,
      };
    }
  } else if (activeLockpick) {
    activeLockpick = null;
    stopLockpickLoop();
  }

  // Throttle heavy innerHTML updates cleanly: only rebuild DOM when visible HUD numbers/state change
  const sig = JSON.stringify([
    Math.floor(snap.raidTimeSec),
    snap.surgeActive,
    snap.weather,
    snap.airdropEtaSec > 0 ? Math.floor(snap.airdropEtaSec) : 0,
    me.hp,
    me.maxHp,
    Math.round(me.stamina),
    Math.round(me.battery),
    me.flashlightOn,
    me.status,
    me.activeSlot,
    me.wFlags,
    me.loadedAmmoId,
    me.weaponDurability,
    me.ordnanceId,
    me.ordnanceCount,
    me.magAmmo,
    me.reserveAmmo,
    me.reloadLeftMs > 0,
    me.statusFlags,
    Math.round(me.radiation),
    Math.round(me.hunger),
    Math.round(me.thirst),
    me.weightKg,
    me.armorId,
    me.armorDurability,
    me.helmetId,
    me.maskId,
    me.maskFilterSec,
    Math.round(me.extractProgressSec * 10),
    me.interactLabel,
    Math.round(me.interactProgress * 20),
    boss ? `${boss.id}:${boss.hp}` : '',
    snap.openContainer ? `${snap.openContainer.containerId}:${snap.openContainer.items.map((i) => i?.itemId + ':' + i?.qty).join(',')}` : '',
    lpKey,
    activeLockpick ? `${activeLockpick.tumbler}:${activeLockpick.picksLeft}` : '',
    snap.myProfile?.belt.map((b) => (b ? b.itemId + b.qty : '')).join('|') ?? '',
    snap.myProfile?.backpack.map((b) => (b ? b.itemId + b.qty : '')).join('|') ?? '',
    opts.toasts.map((t) => t.text).join('|'),
    opts.muted,
    opts.showTelemetry ? `${opts.telemetry.fps}:${opts.telemetry.rttMs}` : '',
  ]);

  if (sig === lastHudSig) return;
  lastHudSig = sig;

  const timeToSurge = Math.max(0, snap.surgeStartsSec - snap.raidTimeSec);
  const timerHtml = snap.surgeActive
    ? `<div class="timer-pill surge">ВЫБРОС АКТИВЕН · БЕГОМ К ВЫХОДУ! · ${WEATHER_LABELS[snap.weather]}</div>`
    : `<div class="timer-pill">До выброса: ${fmtClock(timeToSurge)} · ${WEATHER_LABELS[snap.weather]}${
        snap.airdropEtaSec > 0 ? ` · Груз: ${fmtClock(snap.airdropEtaSec)}` : ''
      }</div>`;

  const bossHtml = boss
    ? `<div class="boss-bar-wrap">
        <div class="row" style="justify-content:space-between;font-size:11px;margin-bottom:3px;">
          <b style="color:#ffbc6b;">${esc(ENEMIES[boss.kind].name)}</b>
          <span>${boss.hp} / ${boss.maxHp}</span>
        </div>
        <div class="bar-bg"><div class="bar-fg" style="width:${Math.round((boss.hp / Math.max(1, boss.maxHp)) * 100)}%;background:#d9a441;"></div></div>
      </div>`
    : '';

  let interactHtml = '';
  if (me.extractProgressSec > 0) {
    const pct = Math.min(100, Math.round((me.extractProgressSec / 3.0) * 100));
    interactHtml = `<div class="interact-bar">Эвакуация: ${me.extractProgressSec.toFixed(1)} / 3.0с<div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:var(--green);"></div></div></div>`;
  } else if (me.interactLabel) {
    const pct = Math.min(100, Math.round(me.interactProgress * 100));
    interactHtml = `<div class="interact-bar">${esc(me.interactLabel)}${
      pct > 0 ? `<div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>` : ''
    }</div>`;
  }

  let statusBanner = '';
  if (me.status === 'DOWNED') {
    statusBanner = `<div class="interact-bar" style="border-color:var(--danger);color:#f2b4b0;">КРИТИЧЕСКОЕ РАНЕНИЕ · ${me.bleedoutLeftSec}с · [B] Эхо-сигнал</div>`;
  } else if (me.status === 'ECHO_PING') {
    statusBanner = `<div class="interact-bar" style="border-color:var(--cyan);color:#bceefa;">РЕЖИМ ЭХО · [B] Приманка (${me.echoCooldownSec > 0 ? `${me.echoCooldownSec}с` : 'готово'}) · [V/Клик] Камера</div>`;
  } else if (me.status === 'EXTRACTED_SPECTATING') {
    statusBanner = `<div class="interact-bar" style="border-color:var(--green);">ВЫ ЭВАКУИРОВАЛИСЬ · Ожидание отряда</div>`;
  }

  // Status badges row (using vector SVG badges, zero emojis)
  const badges: string[] = [];
  if (me.statusFlags & StatusFlag.HEAVY_BLEED) badges.push(`<span class="status-badge" style="border-color:var(--danger);color:#ff9e96;">${getStatusBadgeSvg('bleed2')} ТЯЖ. КРОВЬ</span>`);
  else if (me.statusFlags & StatusFlag.LIGHT_BLEED) badges.push(`<span class="status-badge" style="border-color:#c96e38;">${getStatusBadgeSvg('bleed1')} КРОВОТЕЧ.</span>`);
  if (me.statusFlags & StatusFlag.FRACTURE) badges.push(`<span class="status-badge" style="border-color:var(--amber);">${getStatusBadgeSvg('fracture')} ПЕРЕЛОМ</span>`);
  if (me.statusFlags & StatusFlag.RAD_SICK) badges.push(`<span class="status-badge" style="border-color:#75b858;color:#a8e68c;">${getStatusBadgeSvg('rad')} РАДИАЦИЯ</span>`);
  if (me.statusFlags & StatusFlag.PAINKILLER) badges.push(`<span class="status-badge" style="border-color:var(--cyan);">${getStatusBadgeSvg('painkiller')} ОБЕЗБОЛ</span>`);
  if (me.statusFlags & StatusFlag.ENCUMBERED || me.statusFlags & StatusFlag.OVERWEIGHT) {
    badges.push(`<span class="status-badge" style="border-color:var(--amber);">${getStatusBadgeSvg('weight')} ПЕРЕГРУЗ</span>`);
  }

  const batPct = Math.round((me.battery / Math.max(1, me.maxBattery)) * 100);
  const prof = snap.myProfile;

  // Quick belt [4..7]
  const beltHtml = Array.from({ length: 4 }, (_, idx) => {
    const item = prof?.belt[idx] ?? null;
    const def = item ? ITEMS[item.itemId] : null;
    if (!item || !def) {
      return `<button class="hud-bp-cell belt" data-use-belt="${idx}" title="Пояс [${idx + 4}]"><span style="color:#4d5764;">[${idx + 4}]</span></button>`;
    }
    return `<button class="hud-bp-cell belt" data-use-belt="${idx}" title="[${idx + 4}] ${esc(def.name)}">
      ${itemIconImg(item.itemId, def.shortName, 'item-icon-sm')}
      <span style="color:var(--green);line-height:1;">[${idx + 4}]×${item.qty}</span>
    </button>`;
  }).join('');

  // Dynamic Backpack slots
  const bpLen = prof?.backpack.length ?? 8;
  const bpHtml = Array.from({ length: bpLen }, (_, idx) => {
    const item = prof?.backpack[idx] ?? null;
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

  // Weapon Pills [1], [2], [3], [G/H]
  const primDef = me.primaryId ? ITEMS[me.primaryId] : null;
  const secDef = me.secondaryId ? ITEMS[me.secondaryId] : null;
  const melDef = me.meleeId ? ITEMS[me.meleeId] : ITEMS.shiv;
  const ordDef = me.ordnanceId ? ITEMS[me.ordnanceId] : ITEMS.flare;
  const loadedDef = me.loadedAmmoId ? ITEMS[me.loadedAmmoId] : null;
  const isJammed = Boolean(me.wFlags & WeaponVisualFlag.JAMMED);
  const hasLaser = Boolean(me.wFlags & WeaponVisualFlag.LASER_ON);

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

  let lockpickHtml = '';
  if (activeLockpick && snap.lockpickPrompt) {
    const s = activeLockpick;
    lockpickHtml = `<div class="lockpick-box">
      <div class="row" style="justify-content:space-between;width:100%;">
        <b>Взлом сейфа (Ур. ${s.level})</b>
        <span style="font-size:11px;color:var(--amber);">Штифт ${s.tumbler}/${s.totalTumblers} · Попыток: ${s.picksLeft}</span>
      </div>
      <div style="position:relative;width:160px;height:160px;">
        <svg viewBox="0 0 160 160" width="160" height="160">
          <circle cx="80" cy="80" r="64" fill="#10141a" stroke="#3c4755" stroke-width="10"/>
          <circle cx="80" cy="80" r="64" fill="none" stroke="#d9a441" stroke-width="10"
            stroke-dasharray="${Math.round((s.zoneWidth / 360) * 402)} 402"
            transform="rotate(${s.targetDeg - 90} 80 80)"/>
          <g id="lp-needle" transform="rotate(${s.dialDeg} 80 80)">
            <line x1="80" y1="80" x2="80" y2="14" stroke="#eae2cf" stroke-width="4"/>
            <circle cx="80" cy="18" r="5" fill="#cc4c44"/>
          </g>
          <circle cx="80" cy="80" r="10" fill="#4f5861"/>
        </svg>
      </div>
      <div class="row" style="width:100%;">
        <button class="btn btn-primary grow" data-lp-strike="1">Повернуть отмычку!</button>
        <button class="btn" data-loot-close="1">Отмена</button>
      </div>
    </div>`;
  }

  const toastsHtml = opts.toasts
    .map((t) => `<div class="banner ${t.tone === 'danger' ? 'banner-danger' : t.tone === 'warn' ? 'banner-warn' : t.tone === 'ok' ? 'banner-ok' : ''}" style="padding:5px 8px;font-size:11px;">${esc(t.text)}</div>`)
    .join('');

  const teleHtml = opts.showTelemetry
    ? `<div class="telemetry-box">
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
    <div class="hud-top">${timerHtml}${bossHtml}${statusBanner}${interactHtml}</div>

    <div class="hud-bottom-left">
      ${badges.length > 0 ? `<div class="status-badges-row">${badges.join('')}</div>` : ''}
      <div class="stat-bar">
        <span style="width:38px;">HP</span>
        <div class="bar-bg"><div class="bar-fg" style="width:${Math.round((me.hp / Math.max(1, me.maxHp)) * 100)}%;background:var(--danger);"></div></div>
        <span style="width:32px;text-align:right;">${me.hp}</span>
      </div>
      <div class="stat-bar">
        <span style="width:38px;">СТАМ</span>
        <div class="bar-bg"><div class="bar-fg" style="width:${me.stamina}%;background:#6b9bc3;"></div></div>
        <span style="width:32px;text-align:right;">${me.stamina}</span>
      </div>
      <div class="stat-bar">
        <span style="width:38px;">СВЕТ</span>
        <div class="bar-bg"><div class="bar-fg" style="width:${batPct}%;background:var(--amber);"></div></div>
        <span style="width:32px;text-align:right;">${me.flashlightOn ? `${batPct}%` : 'OFF'}</span>
      </div>
      <div style="display:flex;gap:8px;font-size:10px;color:var(--muted);margin-top:2px;">
        <span>Еда: ${Math.round(me.hunger)}%</span>
        <span>Вода: ${Math.round(me.thirst)}%</span>
        <span style="color:${me.radiation > 30 ? '#a8e68c' : 'var(--muted)'};">Рад: ${Math.round(me.radiation)}%</span>
      </div>
      <div style="font-size:10px;color:var(--muted);display:flex;justify-content:space-between;margin-top:1px;">
        <span>Броня: ${me.armorId ? me.armorDurability : 'нет'}${me.maskId ? ` · Фильтр: ${me.maskFilterSec}с` : ''}</span>
        <span>${me.weightKg.toFixed(1)} кг</span>
      </div>
    </div>

    <div class="hud-bottom-center">
      ${
        isJammed
          ? `<div class="banner banner-danger" style="padding:3px 10px;font-size:11px;width:100%;text-align:center;"><b>ЗАКЛИНИЛО ЗАТВОР!</b> Нажмите [R] чтобы передёрнуть</div>`
          : ''
      }
      <div class="hud-weapons-row">
        <button class="hud-weapon-pill interactive ${me.activeSlot === 0 ? 'active' : ''}" data-slot-pick="0">
          ${primDef ? itemIconImg(primDef.id, primDef.shortName, 'item-icon-sm') : ''}
          <span>[1] ${esc(primDef?.shortName ?? 'Нет')}${me.activeSlot === 0 ? `: <b>${me.magAmmo}</b>/${me.reserveAmmo}` : ''}</span>
        </button>
        <button class="hud-weapon-pill interactive ${me.activeSlot === 1 ? 'active' : ''}" data-slot-pick="1">
          ${secDef ? itemIconImg(secDef.id, secDef.shortName, 'item-icon-sm') : ''}
          <span>[2] ${esc(secDef?.shortName ?? 'Пистолет')}${me.activeSlot === 1 ? `: <b>${me.magAmmo}</b>/${me.reserveAmmo}` : ''}</span>
        </button>
        <button class="hud-weapon-pill interactive ${me.activeSlot === 2 ? 'active' : ''}" data-slot-pick="2">
          ${itemIconImg(melDef.id, melDef.shortName, 'item-icon-sm')}
          <span>[3] ${esc(melDef.shortName)}</span>
        </button>
        <div class="hud-weapon-pill">
          ${itemIconImg(ordDef.id, ordDef.shortName, 'item-icon-sm')}
          <span>[G/H] ${esc(ordDef.shortName)} ×${me.ordnanceCount}</span>
        </div>
        ${
          me.activeSlot !== 2 && loadedDef
            ? `<div style="font-size:10px;color:var(--muted);">[X] ${esc(loadedDef.shortName)} · Прочн: ${me.weaponDurability}% · ${hasLaser ? 'ЛЦУ ВКЛ [T]' : 'ЛЦУ [T]'}${me.reloadLeftMs > 0 ? ' · ПЕРЕЗАР.' : ''}</div>`
            : ''
        }
      </div>
      <div class="hud-bp-row">${beltHtml}${bpHtml}</div>
    </div>

    ${lootPanelHtml}
    ${lockpickHtml}
  `;

  root.querySelector('[data-a="mute"]')?.addEventListener('click', () => opts.onToggleMute());
  root.querySelectorAll<HTMLElement>('[data-slot-pick]').forEach((b) => {
    b.addEventListener('click', () => opts.onSwitchSlot?.(Number(b.dataset.slotPick) as 0 | 1 | 2));
  });
  root.querySelectorAll<HTMLElement>('[data-use-belt]').forEach((b) => {
    b.addEventListener('click', () => opts.onAction({ t: 'action', action: 'USE_RAID_BELT', beltIndex: Number(b.dataset.useBelt) }));
  });
  root.querySelectorAll<HTMLElement>('[data-loot-close]').forEach((b) => {
    b.addEventListener('click', () => {
      activeLockpick = null;
      stopLockpickLoop();
      opts.onAction({ t: 'action', action: 'LOOT_CLOSE' });
    });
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
      if (prof?.backpack[idx]) opts.onAction({ t: 'action', action: 'DROP_BACKPACK_ITEM', slotIndex: idx });
    });
  });

  if (activeLockpick) {
    const s = activeLockpick;
    root.querySelector('[data-lp-strike]')?.addEventListener('click', () => {
      const norm = ((s.dialDeg % 360) + 360) % 360;
      const d = Math.min(Math.abs(norm - s.targetDeg), 360 - Math.abs(norm - s.targetDeg));
      const hit = d <= s.zoneWidth * 0.55;
      opts.onLockpickSound?.(hit);
      if (hit) {
        if (s.tumbler >= s.totalTumblers) {
          const used = s.picksUsed;
          const cid = s.containerId;
          activeLockpick = null;
          stopLockpickLoop();
          opts.onAction({ t: 'action', action: 'LOCKPICK_RESULT', containerId: cid, success: true, picksUsed: used });
        } else {
          s.tumbler += 1;
          s.targetDeg = ((s.targetDeg + 137) % 300) + 30;
          lastHudSig = '';
          renderRaidHud(root, opts);
        }
      } else {
        s.picksLeft -= 1;
        s.picksUsed += 1;
        if (s.picksLeft <= 0) {
          const used = s.picksUsed;
          const cid = s.containerId;
          activeLockpick = null;
          stopLockpickLoop();
          opts.onAction({ t: 'action', action: 'LOCKPICK_RESULT', containerId: cid, success: false, picksUsed: used });
        } else {
          lastHudSig = '';
          renderRaidHud(root, opts);
        }
      }
    });

    stopLockpickLoop();
    lastLockTick = performance.now();
    const spin = (now: number) => {
      if (!activeLockpick) return;
      const dt = Math.min(0.1, (now - lastLockTick) / 1000);
      lastLockTick = now;
      activeLockpick.dialDeg = (activeLockpick.dialDeg + activeLockpick.speedDegPerSec * dt) % 360;
      const needle = document.getElementById('lp-needle');
      if (needle) needle.setAttribute('transform', `rotate(${activeLockpick.dialDeg.toFixed(1)} 80 80)`);
      lockpickRaf = requestAnimationFrame(spin);
    };
    lockpickRaf = requestAnimationFrame(spin);
  }
}
