import './ui/styles.css';
import {
  StatusFlag,
  TICK_MS,
  TileKind,
  type LanBeaconGame,
  type LanInterfaceInfo,
  type SessionTransport,
  type SimSnapshot,
  type TelemetryStats,
} from '../protocol';
import { SoundEngine } from './audio/sfx';
import {
  detectRunMode,
  getPlayerToken,
  getStoredPlayerName,
  nativeBridge,
  setStoredPlayerName,
} from './env';
import { InputController } from './input/controls';
import { SoloWebTransport, WsClientTransport } from './net/transport';
import { GameRenderer } from './render/renderer';
import { renderRaidHud, resetRaidHudCache, type ToastItem } from './ui/hud';
import {
  renderBaseHubHud,
  renderStartScreen,
  resolveStationModal,
  type BaseHubUiState,
  type BaseModalKind,
} from './ui/screens';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

const appMode = detectRunMode();
const playerToken = getPlayerToken();
let playerName = getStoredPlayerName();

const sfx = new SoundEngine();
const renderer = new GameRenderer(canvas);
const controls = new InputController(canvas, {
  onToggleInventory: () => {
    if (latestSnap?.phase === 'LOBBY_BASE') {
      toggleBaseModal(baseUiState.activeModal === 'inventory' ? 'none' : 'inventory');
    }
  },
  onToggleMap: () => {
    if (latestSnap?.phase === 'LOBBY_BASE') {
      toggleBaseModal(baseUiState.activeModal === 'zone_map' ? 'none' : 'zone_map');
    }
  },
  onToggleTraders: () => {
    if (latestSnap?.phase === 'LOBBY_BASE') {
      toggleBaseModal(baseUiState.activeModal === 'traders' ? 'none' : 'traders');
    }
  },
  onToggleModules: () => {
    if (latestSnap?.phase === 'LOBBY_BASE') {
      toggleBaseModal(baseUiState.activeModal === 'modules' ? 'none' : 'modules');
    }
  },
  onEscape: () => {
    if (latestSnap?.phase === 'LOBBY_BASE' && baseUiState.activeModal !== 'none') {
      toggleBaseModal('none');
    } else if (latestSnap?.phase === 'RAID_ACTIVE' && (latestSnap.openContainer || latestSnap.lockpickPrompt)) {
      transport?.sendAction({ t: 'action', action: 'LOOT_CLOSE' });
    }
  },
  onBaseInteract: () => {
    if (latestSnap?.phase !== 'LOBBY_BASE' || baseUiState.activeModal !== 'none') return;
    const me = latestSnap.lobby?.players.find((p) => p.id === latestSnap!.myPlayerId);
    if (me?.nearInteract) {
      toggleBaseModal(resolveStationModal(me.nearInteract, latestSnap));
    }
  },
  onUseBeltSlot: (idx) => {
    if (latestSnap?.phase === 'RAID_ACTIVE') {
      transport?.sendAction({ t: 'action', action: 'USE_RAID_BELT', beltIndex: idx });
    }
  },
});

controls.setBlockingChecker(() => {
  if (!latestSnap) return true;
  if (latestSnap.phase === 'LOBBY_BASE' && baseUiState.activeModal !== 'none') return true;
  if (latestSnap.phase === 'RAID_ACTIVE' && (latestSnap.openContainer !== null || latestSnap.lockpickPrompt !== null)) {
    return true;
  }
  return false;
});

let transport: SessionTransport | null = null;
let latestSnap: SimSnapshot | null = null;
let unsubFns: (() => void)[] = [];
let seqCounter = 1;
let inputTimer: ReturnType<typeof setInterval> | null = null;

// Start-screen & LAN state
let lanGames: LanBeaconGame[] = [];
let startStatus = '';
let startIsError = false;
let isLanHost = false;
let isHost = false;
let hostPort = 7777;
let hostPin = '';
let localNics: LanInterfaceInfo[] = [];
let selectedNicIp = '127.0.0.1';
let showVirtualNics = false;
let firewallIsPublic = false;

// Walkable Base Hub UI state (must not reset at 20Hz while walking!)
const baseUiState: BaseHubUiState = {
  activeModal: 'none',
  stash: { selectedSlot: null, craftFilter: 'all', modWeaponTarget: null },
  modules: { wipeBunker: true, selectedTotemId: 'totem_pack' },
  traders: { activeTraderId: 'prapor', subTab: 'buy' },
};
let lastBaseUiKey = '';

// Raid toasts & telemetry
let toasts: ToastItem[] = [];
let showTelemetry = false;
let fps = 60;
let fpsFrames = 0;
let fpsLastTime = performance.now();
let prevTickMouseAim = 0;

function toggleBaseModal(next: BaseModalKind): void {
  baseUiState.activeModal = next;
  if (next === 'none') baseUiState.stash.selectedSlot = null;
  sfx.playUiClick();
  lastBaseUiKey = '';
  if (latestSnap?.phase === 'LOBBY_BASE') drawBaseUi();
}

function pushToast(text: string, tone: ToastItem['tone'] = 'info'): void {
  toasts.push({ text, tone, expiresAt: Date.now() + 3400 });
  if (toasts.length > 4) toasts.shift();
}

function resizeCanvas(): void {
  renderer.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

window.addEventListener('keydown', (e) => {
  if (e.code === 'F3') {
    e.preventDefault();
    showTelemetry = !showTelemetry;
  } else if (e.code === 'Space' && latestSnap?.phase === 'RAID_ACTIVE' && latestSnap.lockpickPrompt) {
    e.preventDefault();
    document.querySelector<HTMLElement>('[data-lp-strike]')?.click();
  }
});

window.addEventListener('mousedown', () => sfx.unlock(), { once: false });
window.addEventListener('keydown', () => sfx.unlock(), { once: false });

if (nativeBridge) {
  nativeBridge.onLanGames((games) => {
    lanGames = games;
    if (!transport) drawStart();
  });
  void nativeBridge.discoverLan(true);
}

function drawStart(): void {
  renderStartScreen(uiRoot, {
    mode: appMode,
    playerName,
    lanGames,
    statusMessage: startStatus,
    isError: startIsError,
    onNameChange: (n) => {
      playerName = n.trim().slice(0, 18) || 'Выживший';
      setStoredPlayerName(playerName);
    },
    onStartSolo: () => void connectSolo(),
    onHostLan: () => void hostAndConnectLan(),
    onJoinLan: (addr, port, pin) => void connectWs('ELECTRON_CLIENT', addr, port, pin),
    onQuit: () => void nativeBridge?.quit(),
  });
}

function computeBaseUiKey(snap: SimSnapshot): string {
  const lobby = snap.lobby;
  const prof = snap.myProfile;
  if (!lobby || !prof) return '';
  const me = lobby.players.find((p) => p.id === snap.myPlayerId);
  const pSig = lobby.players.map((p) => `${p.id}:${p.ready ? 1 : 0}:${p.heldWeaponId ?? ''}`).join(',');
  return [
    lobby.baseRev,
    snap.profileRev,
    lobby.districtId,
    me?.nearInteract ?? '',
    pSig,
    baseUiState.activeModal,
    selectedNicIp,
    showVirtualNics,
    toasts.map((t) => t.text).join('|'),
  ].join('|');
}

function drawBaseUi(force = false): void {
  if (!latestSnap || latestSnap.phase !== 'LOBBY_BASE') return;
  const key = computeBaseUiKey(latestSnap);
  if (!force && key === lastBaseUiKey) return;
  lastBaseUiKey = key;

  renderBaseHubHud(uiRoot, {
    snap: latestSnap,
    isHost,
    isLanHost,
    hostPort,
    hostPin,
    nics: localNics,
    selectedNicIp,
    showVirtualNics,
    firewallIsPublic,
    myToken: playerToken,
    uiState: baseUiState,
    toasts,
    onAction: (action) => transport?.sendAction(action),
    onSelectNic: (ip) => {
      selectedNicIp = ip;
      drawBaseUi(true);
    },
    onToggleVirtualNics: (show) => {
      showVirtualNics = show;
      drawBaseUi(true);
    },
    onCopyUrl: (url) => {
      void navigator.clipboard?.writeText(url);
      pushToast('Ссылка скопирована! Отправьте другу по Wi-Fi.', 'ok');
      drawBaseUi(true);
    },
    onOpenModal: (m) => toggleBaseModal(m),
    onLeave: () => leaveSession(),
  });
}

async function connectSolo(): Promise<void> {
  cleanupSession();
  isHost = true;
  isLanHost = false;
  const t = new SoloWebTransport(playerToken, playerName);
  await attachTransport(t);
}

async function hostAndConnectLan(): Promise<void> {
  if (!nativeBridge) return;
  cleanupSession();
  startStatus = 'Запуск LAN-сервера...';
  startIsError = false;
  drawStart();

  const res = await nativeBridge.startHost({ lan: true, hostName: playerName });
  if (!res.ok || !res.port || !res.pin) {
    startStatus = res.error || 'Не удалось запустить LAN-сервер.';
    startIsError = true;
    drawStart();
    return;
  }

  localNics = await nativeBridge.getLocalIps();
  const fw = await nativeBridge.checkFirewallProfile();
  firewallIsPublic = fw.isPublic;
  const nonVirt = localNics.find((n) => n.kind !== 'virtual');
  selectedNicIp = nonVirt?.address || localNics[0]?.address || '127.0.0.1';
  hostPort = res.port;
  hostPin = res.pin;
  isLanHost = true;
  isHost = true;

  await connectWs('ELECTRON_HOST', '127.0.0.1', res.port, res.pin, res.hostToken || playerToken);
}

async function connectWs(
  mode: 'LAN_WEB' | 'ELECTRON_HOST' | 'ELECTRON_CLIENT',
  addr: string,
  port: number,
  pin: string,
  overrideToken?: string,
): Promise<void> {
  cleanupSession();
  if (mode !== 'ELECTRON_HOST') {
    isLanHost = false;
    isHost = false;
  }
  startStatus = `Подключение к ${addr}:${port}...`;
  startIsError = false;
  drawStart();

  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const wsUrl = `${proto}://${addr}:${port}`;
  const t = new WsClientTransport(mode, wsUrl, pin, overrideToken || playerToken, playerName);
  try {
    await attachTransport(t);
    nativeBridge?.discoverLan(false);
  } catch (err) {
    startStatus = err instanceof Error ? err.message : 'Ошибка подключения';
    startIsError = true;
    drawStart();
  }
}

async function attachTransport(t: SessionTransport): Promise<void> {
  transport = t;
  lastBaseUiKey = '';
  resetRaidHudCache();

  unsubFns.push(
    t.onSnapshot((snap) => {
      const prevPhase = latestSnap?.phase;
      latestSnap = snap;
      if (snap.phase === 'LOBBY_BASE') {
        if (prevPhase !== 'LOBBY_BASE') {
          resetRaidHudCache();
          baseUiState.activeModal = 'none';
          lastBaseUiKey = '';
        }
        drawBaseUi();
      } else {
        if (prevPhase !== 'RAID_ACTIVE' && snap.myProfile) {
          const eq = snap.myProfile.equipment;
          controls.setActiveSlot(eq.primary ? 0 : eq.secondary ? 1 : 2);
        }
        const lp = t.getTelemetry();
        const tele: TelemetryStats = {
          fps,
          rttMs: lp.rttMs ?? 0,
          jitterMs: lp.jitterMs ?? 0,
          snapshotHz: lp.snapshotHz ?? 20,
          simStepMs: lp.simStepMs ?? 0,
          modeLabel: lp.modeLabel ?? 'RAID',
        };
        const me = snap.players.find((p) => p.id === snap.myPlayerId);
        if (me && me.statusFlags & StatusFlag.RAD_SICK) sfx.playGeigerTick();
        renderRaidHud(uiRoot, {
          snap,
          toasts,
          showTelemetry,
          telemetry: tele,
          muted: sfx.isMuted(),
          onToggleMute: () => sfx.setMuted(!sfx.isMuted()),
          onAction: (act) => transport?.sendAction(act),
          onSwitchSlot: (slot) => controls.setActiveSlot(slot),
          onLockpickSound: (ok) => sfx.playLockpick(ok),
        });
      }
    }),
  );

  unsubFns.push(
    t.onEvents((events) => {
      if (latestSnap) renderer.onSimEvents(events, latestSnap.myPlayerId);
      const myP =
        latestSnap?.phase === 'LOBBY_BASE'
          ? latestSnap.lobby?.players.find((p) => p.id === latestSnap!.myPlayerId)
          : latestSnap?.players.find((p) => p.id === latestSnap!.myPlayerId);
      const lx = myP?.x ?? 900;
      const ly = myP?.y ?? 900;

      for (const ev of events) {
        if (ev.type === 'SHOT_FIRED') sfx.playShot(ev.weaponId, ev.x1, ev.y1, lx, ly, ev.suppressed);
        else if (ev.type === 'MELEE_SWING') sfx.playMelee(ev.x, ev.y, lx, ly);
        else if (ev.type === 'DOOR_TOGGLED') sfx.playDoor(ev.tx * 48 + 24, ev.ty * 48 + 24, lx, ly, ev.tile === TileKind.WINDOW_BROKEN);
        else if (ev.type === 'HIT') sfx.playHit(ev.targetType === 'player', ev.x, ev.y, lx, ly, ev.armored);
        else if (ev.type === 'EXPLOSION') sfx.playExplosion(ev.x, ev.y, lx, ly, ev.kind);
        else if (ev.type === 'WEAPON_JAMMED') sfx.playJamClick(lx, ly, lx, ly);
        else if (ev.type === 'NOISE') {
          if (ev.source === 'decoy') sfx.playDecoyPing(ev.x, ev.y, lx, ly);
          else if (ev.playerId !== latestSnap?.myPlayerId) sfx.playFootstep(ev.x, ev.y, lx, ly, ev.radius);
        } else if (ev.type === 'LOOT_TAKEN') {
          if (ev.playerId === latestSnap?.myPlayerId) sfx.playLoot();
        } else if (ev.type === 'SURGE_STARTED') {
          sfx.playSurgeAlarm();
          pushToast('ВНИМАНИЕ! Начался ночной выброс! Бегите к эвакуации!', 'danger');
        } else if (ev.type === 'TOAST') {
          pushToast(ev.text, ev.tone);
        }
      }
      if (latestSnap?.phase === 'LOBBY_BASE') drawBaseUi(true);
    }),
  );

  unsubFns.push(
    t.onStatus((state, detail) => {
      if (state === 'disconnected' || state === 'error') {
        if (detail) {
          startStatus = detail;
          startIsError = state === 'error';
        }
        leaveSession();
      }
    }),
  );

  await t.connect();
  if (inputTimer) clearInterval(inputTimer);
  inputTimer = setInterval(() => {
    if (!transport || !latestSnap) return;
    const cmd = controls.sampleCommand(prevTickMouseAim, seqCounter++, latestSnap.tick);
    transport.sendInput(cmd);
  }, TICK_MS);
}

function cleanupSession(): void {
  if (inputTimer) {
    clearInterval(inputTimer);
    inputTimer = null;
  }
  for (const fn of unsubFns) fn();
  unsubFns = [];
  transport?.disconnect();
  transport = null;
  latestSnap = null;
}

function leaveSession(): void {
  cleanupSession();
  if (isLanHost) {
    void nativeBridge?.stopHost();
    isLanHost = false;
  }
  if (nativeBridge) void nativeBridge.discoverLan(true);
  drawStart();
}

// Handle direct LAN browser join URL (?pin=xxxx)
if (appMode === 'LAN_WEB') {
  const params = new URLSearchParams(window.location.search);
  const autoPin = params.get('pin');
  if (autoPin && autoPin.length >= 4) {
    void connectWs('LAN_WEB', window.location.hostname, Number(window.location.port || '80'), autoPin);
  } else {
    drawStart();
  }
} else {
  drawStart();
}

// Main 60 FPS Render Loop
let prevFrameMs = performance.now();
function frame(now: number): void {
  const dtSec = Math.min(0.05, (now - prevFrameMs) / 1000);
  prevFrameMs = now;

  fpsFrames++;
  if (now - fpsLastTime >= 500) {
    fps = Math.round((fpsFrames * 1000) / (now - fpsLastTime));
    fpsFrames = 0;
    fpsLastTime = now;
  }

  // Expire old toasts cleanly
  const nowEpoch = Date.now();
  if (toasts.length > 0 && toasts[0].expiresAt <= nowEpoch) {
    toasts = toasts.filter((t) => t.expiresAt > nowEpoch);
    if (latestSnap?.phase === 'LOBBY_BASE') drawBaseUi(true);
  }

  if (latestSnap) {
    const worldCursor = renderer.screenToWorld(controls.mouseScreenX, controls.mouseScreenY);
    const pred = transport instanceof WsClientTransport ? transport.getPredictedPosition() : null;
    const me =
      latestSnap.phase === 'LOBBY_BASE'
        ? latestSnap.lobby?.players.find((p) => p.id === latestSnap!.myPlayerId)
        : latestSnap.players.find((p) => p.id === latestSnap!.myPlayerId);
    const px = pred?.x ?? me?.x ?? 0;
    const py = pred?.y ?? me?.y ?? 0;
    prevTickMouseAim = Math.atan2(worldCursor.y - py, worldCursor.x - px);
    renderer.render(latestSnap, dtSec, pred, prevTickMouseAim);
  }

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
