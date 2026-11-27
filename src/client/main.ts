import './ui/styles.css';
import {
  TICK_MS,
  type BaseInteractId,
  type ClientActionMsg,
  type DistrictId,
  type LanBeaconGame,
  type LanInterfaceInfo,
  type SessionTransport,
  type SimEvent,
  type SimSnapshot,
} from '../protocol';
import { SoundEngine } from './audio/sfx';
import {
  detectRunMode,
  getStoredPlayerName,
  nativeBridge,
  setStoredPlayerName,
} from './env';
import { InputController } from './input/controls';
import { LocalLoopbackTransport, WsClientTransport } from './net/transport';
import { GameRenderer } from './render/renderer';
import { renderRaidHud, type ToastItem } from './ui/hud';
import { renderBaseScreen, renderStartScreen, type SelectedSlotState } from './ui/screens';

class DeadblockApp {
  private canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  private uiRoot = document.getElementById('ui-root') as HTMLElement;
  private renderer = new GameRenderer(this.canvas);
  private sfx = new SoundEngine();
  private controls = new InputController(this.canvas, (cx, cy) => this.renderer.screenToWorld(cx, cy));
  private mode = detectRunMode();

  private transport: SessionTransport | null = null;
  private latestSnap: SimSnapshot | null = null;
  private isHost = false;
  private isLanHost = false;
  private hostPort = 7777;
  private hostPin = '';
  private nics: LanInterfaceInfo[] = [];
  private selectedNicIp = '';
  private showVirtualNics = false;
  private firewallPublic = false;
  private lanGames: LanBeaconGame[] = [];

  private selectedSlot: SelectedSlotState | null = null;
  private activeBaseModal: BaseInteractId | null = null;
  private previewDistrictId: DistrictId | null = null;
  private summaryDismissed = false;
  private copiedToast = false;
  private startStatus = '';
  private startError = false;
  private toasts: ToastItem[] = [];

  private inputTimer: number | null = null;
  private lastFrameMs = performance.now();
  private fpsWindow = 0;
  private fpsClock = performance.now();
  private currentFps = 60;
  private lastUiRenderMs = 0;
  private lastPhaseRendered = '';
  private lastBaseUiKey = '';

  constructor() {
    this.controls.onUnlockAudio = () => this.sfx.unlock();
    this.controls.onSwitchSpectate = () => {
      if (this.latestSnap?.phase === 'RAID_ACTIVE') {
        const me = this.latestSnap.players.find((p) => p.id === this.latestSnap!.myPlayerId);
        if (me && me.status !== 'IN_RAID' && me.status !== 'DOWNED') {
          this.transport?.sendAction({ t: 'action', action: 'SWITCH_SPECTATE' });
        }
      }
    };
    this.controls.onBaseInteract = () => {
      if (this.latestSnap?.phase !== 'LOBBY_BASE' || !this.latestSnap.lobby) return;
      const me = this.latestSnap.lobby.players.find((p) => p.id === this.latestSnap!.myPlayerId);
      if (me?.nearInteract) {
        this.sfx.playUiClick();
        this.openBaseModal(me.nearInteract);
      }
    };
    this.controls.onBaseShortcut = (panel) => {
      if (this.latestSnap?.phase !== 'LOBBY_BASE') return;
      this.sfx.playUiClick();
      if (panel === 'escape') {
        this.openBaseModal(null);
      } else {
        this.openBaseModal(this.activeBaseModal === panel ? null : panel);
      }
    };

    window.addEventListener('resize', () => this.renderer.resize());

    if (nativeBridge) {
      nativeBridge.onLanGames((games) => {
        this.lanGames = games;
        if (!this.transport) this.renderStart();
      });
      void nativeBridge.discoverLan(true);
    }

    void this.boot();
  }

  private openBaseModal(modal: BaseInteractId | null): void {
    this.activeBaseModal = modal;
    this.selectedSlot = null;
    if (!modal) this.previewDistrictId = null;
    this.controls.setInputMode(
      this.latestSnap?.phase === 'RAID_ACTIVE'
        ? 'raid'
        : this.latestSnap?.phase === 'LOBBY_BASE'
          ? 'base'
          : 'none',
      this.activeBaseModal !== null,
    );
    this.renderLobby(true);
  }

  private async boot(): Promise<void> {
    if (nativeBridge) {
      const activeHost = await nativeBridge.getHostInfo();
      if (activeHost && activeHost.running) {
        this.isHost = true;
        this.isLanHost = activeHost.lan;
        this.hostPort = activeHost.port;
        this.hostPin = activeHost.pin;
        await this.refreshHostNetworkInfo();
        await this.connectWs('ELECTRON_HOST', '127.0.0.1', activeHost.port, activeHost.pin, activeHost.hostToken);
        requestAnimationFrame(this.frame);
        return;
      }
    }

    if (this.mode === 'LAN_WEB') {
      const params = new URLSearchParams(window.location.search);
      const pin = params.get('pin');
      if (pin) {
        await this.connectWs('LAN_WEB', window.location.hostname || '127.0.0.1', Number(window.location.port || '7777'), pin);
      } else {
        this.renderStart();
      }
    } else {
      this.renderStart();
    }

    requestAnimationFrame(this.frame);
  }

  private async refreshHostNetworkInfo(): Promise<void> {
    if (!nativeBridge) return;
    this.nics = await nativeBridge.getLocalIps();
    if (!this.selectedNicIp || !this.nics.some((n) => n.address === this.selectedNicIp)) {
      this.selectedNicIp = this.nics.find((n) => n.kind !== 'virtual')?.address ?? this.nics[0]?.address ?? '127.0.0.1';
    }
    const fw = await nativeBridge.checkFirewallProfile();
    this.firewallPublic = fw.isPublic;
  }

  private renderStart(): void {
    this.controls.setInputMode('none', false);
    this.activeBaseModal = null;
    this.lastBaseUiKey = '';
    const nb = nativeBridge;
    renderStartScreen(this.uiRoot, {
      mode: this.mode,
      playerName: getStoredPlayerName(),
      lanGames: this.lanGames,
      statusMessage: this.startStatus,
      isError: this.startError,
      onNameChange: (n) => setStoredPlayerName(n),
      onStartSolo: () => void this.startSolo(),
      onHostLan: () => void this.startLanHost(),
      onJoinLan: (addr, port, pin) =>
        void this.connectWs(this.mode === 'ELECTRON' ? 'ELECTRON_CLIENT' : 'LAN_WEB', addr, port, pin),
      onQuit: nb ? () => void nb.quit() : undefined,
    });
  }

  private async startSolo(): Promise<void> {
    this.sfx.unlock();
    this.sfx.playUiClick();
    this.startStatus = '';
    this.startError = false;

    if (nativeBridge) {
      const res = await nativeBridge.startHost({ lan: false, hostName: getStoredPlayerName() });
      if (!res.ok || !res.port || !res.pin) {
        this.startStatus = res.error || 'Не удалось запустить локальный сервер.';
        this.startError = true;
        this.renderStart();
        return;
      }
      this.isHost = true;
      this.isLanHost = false;
      this.hostPort = res.port;
      this.hostPin = res.pin;
      await this.connectWs('ELECTRON_HOST', '127.0.0.1', res.port, res.pin, res.hostToken);
      return;
    }

    this.isHost = true;
    this.isLanHost = false;
    const t = new LocalLoopbackTransport();
    this.bindTransport(t);
    await t.connect();
  }

  private async startLanHost(): Promise<void> {
    if (!nativeBridge) return;
    this.sfx.unlock();
    this.sfx.playUiClick();
    const res = await nativeBridge.startHost({ lan: true, hostName: getStoredPlayerName() });
    if (!res.ok || !res.port || !res.pin) {
      this.startStatus = res.error || 'Ошибка создания LAN-хоста.';
      this.startError = true;
      this.renderStart();
      return;
    }
    this.isHost = true;
    this.isLanHost = true;
    this.hostPort = res.port;
    this.hostPin = res.pin;
    await this.refreshHostNetworkInfo();
    await this.connectWs('ELECTRON_HOST', '127.0.0.1', res.port, res.pin, res.hostToken);
  }

  private async connectWs(
    mode: 'LAN_WEB' | 'ELECTRON_HOST' | 'ELECTRON_CLIENT',
    addr: string,
    port: number,
    pin: string,
    tokenOverride?: string,
  ): Promise<void> {
    this.sfx.unlock();
    this.startStatus = 'Подключение к серверу...';
    this.startError = false;
    if (mode !== 'ELECTRON_HOST') {
      this.isHost = false;
      this.isLanHost = false;
    }
    this.renderStart();

    const t = new WsClientTransport(mode, addr, port, pin, tokenOverride);
    this.bindTransport(t);
    try {
      await t.connect();
    } catch {
      if (this.transport === t) {
        t.disconnect();
        this.transport = null;
      }
      this.renderStart();
    }
  }

  private bindTransport(t: SessionTransport): void {
    this.cleanupTransport();
    this.transport = t;

    t.onStatus((st, detail) => {
      if (st === 'error') {
        this.startStatus = detail || 'Ошибка соединения';
        this.startError = true;
      } else if (st === 'connecting' && detail) {
        this.pushToast(detail, 'warn');
      } else if (st === 'disconnected') {
        this.latestSnap = null;
        this.renderStart();
      }
    });

    t.onEvents((events) => this.handleEvents(events));

    t.onSnapshot((snap) => {
      const prevPhase = this.latestSnap?.phase;
      this.latestSnap = snap;
      if (snap.phase === 'LOBBY_BASE') {
        if (prevPhase !== 'LOBBY_BASE') {
          this.activeBaseModal = null;
          this.summaryDismissed = false;
          this.previewDistrictId = null;
          this.selectedSlot = null;
          this.controls.setInputMode('base', false);
          if (this.isLanHost) void this.refreshHostNetworkInfo();
          this.renderLobby(true);
        } else {
          this.renderLobby(false);
        }
      } else if (snap.phase === 'RAID_ACTIVE') {
        if (prevPhase !== 'RAID_ACTIVE') {
          this.activeBaseModal = null;
          this.selectedSlot = null;
          this.controls.setInputMode('raid', false);
          this.renderHud(true);
        }
      }
    });

    if (this.inputTimer !== null) window.clearInterval(this.inputTimer);
    this.inputTimer = window.setInterval(() => {
      if (!this.transport || !this.latestSnap) return;
      const viewSnap =
        this.transport instanceof WsClientTransport
          ? this.transport.interpolateSnapshot(this.latestSnap)
          : this.latestSnap;

      if (viewSnap.phase === 'RAID_ACTIVE') {
        const me = viewSnap.players.find((p) => p.id === viewSnap.myPlayerId);
        if (!me) return;
        const cmd = this.controls.sampleCmd(me.x, me.y, this.latestSnap.tick);
        this.transport.sendInput(cmd);
      } else if (viewSnap.phase === 'LOBBY_BASE' && viewSnap.lobby) {
        const me = viewSnap.lobby.players.find((p) => p.id === viewSnap.myPlayerId);
        if (!me) return;
        const cmd = this.controls.sampleCmd(me.x, me.y, 0);
        this.transport.sendInput(cmd);
      }
    }, TICK_MS);
  }

  private cleanupTransport(): void {
    if (this.inputTimer !== null) {
      window.clearInterval(this.inputTimer);
      this.inputTimer = null;
    }
    this.transport?.disconnect();
    this.transport = null;
    this.latestSnap = null;
  }

  private leaveSession(): void {
    this.cleanupTransport();
    if (this.isHost && nativeBridge) {
      void nativeBridge.stopHost();
    }
    this.isHost = false;
    this.isLanHost = false;
    this.startStatus = '';
    this.startError = false;
    this.renderStart();
  }

  private handleEvents(events: SimEvent[]): void {
    if (!this.latestSnap) return;
    const me = this.latestSnap.players.find((p) => p.id === this.latestSnap!.myPlayerId);
    const lx = me?.x ?? 0;
    const ly = me?.y ?? 0;
    this.renderer.pushEvents(events, this.latestSnap.myPlayerId, this.latestSnap.players);

    for (const ev of events) {
      if (ev.type === 'SHOT_FIRED') {
        this.sfx.playShot(ev.weaponId, ev.x1, ev.y1, lx, ly);
      } else if (ev.type === 'MELEE_SWING') {
        this.sfx.playMelee(ev.x, ev.y, lx, ly);
      } else if (ev.type === 'NOISE') {
        if (ev.source === 'decoy') this.sfx.playDecoyPing(ev.x, ev.y, lx, ly);
        else if (ev.radius <= 120) this.sfx.playFootstep(ev.x, ev.y, lx, ly, ev.radius);
      } else if (ev.type === 'DOOR_TOGGLED') {
        this.sfx.playDoor(ev.tx * 16 + 8, ev.ty * 16 + 8, lx, ly, ev.tile === 4);
      } else if (ev.type === 'HIT') {
        this.sfx.playHit(ev.targetType === 'player', ev.x, ev.y, lx, ly);
      } else if (ev.type === 'LOOT_TAKEN' && ev.playerId === this.latestSnap.myPlayerId) {
        this.sfx.playLoot();
      } else if (ev.type === 'SURGE_STARTED') {
        this.sfx.playSurgeAlarm();
      } else if (ev.type === 'TOAST') {
        this.pushToast(ev.text, ev.tone);
      } else if (ev.type === 'PLAYER_STATUS' && ev.reason) {
        const who = this.latestSnap.players.find((p) => p.id === ev.playerId)?.name ?? 'Игрок';
        this.pushToast(`${who}: ${ev.reason}`, ev.status === 'DOWNED' || ev.status === 'DEAD_SPECTATING' ? 'danger' : 'info');
      }
    }
  }

  private pushToast(text: string, tone: ToastItem['tone']): void {
    this.toasts.push({ text, tone, expiresAt: performance.now() + 4000 });
    if (this.toasts.length > 4) this.toasts.shift();
  }

  private computeBaseUiKey(snap: SimSnapshot): string {
    const lobby = snap.lobby;
    if (!lobby) return '';
    const me = lobby.players.find((p) => p.id === snap.myPlayerId);
    const keyObj = {
      m: this.activeBaseModal,
      pd: this.previewDistrictId,
      sd: this.summaryDismissed,
      ss: this.selectedSlot,
      cp: this.copiedToast,
      nic: this.selectedNicIp,
      virt: this.showVirtualNics,
      fw: this.firewallPublic,
      near: me?.nearInteract ?? null,
      dist: lobby.districtId,
      upd: lobby.baseState.stats.raidsPlayed + lobby.baseState.stations.workbench + lobby.baseState.stations.medbay + lobby.baseState.stations.generator + lobby.baseState.stations.radio,
      pList: lobby.players.map((p) => `${p.id}:${p.name}:${p.ready}:${p.hp}:${p.connected}`),
      stash: lobby.baseState.stash.map((e) => (e ? `${e.itemId}x${e.qty}` : '_')),
      prof: snap.myProfile ? JSON.stringify(snap.myProfile) : '',
      claim: lobby.claimableProfiles.length,
    };
    return JSON.stringify(keyObj);
  }

  private renderLobby(force: boolean): void {
    if (!this.latestSnap || this.latestSnap.phase !== 'LOBBY_BASE') return;
    const key = this.computeBaseUiKey(this.latestSnap);
    if (!force && this.lastPhaseRendered === 'LOBBY_BASE' && key === this.lastBaseUiKey) {
      return;
    }
    this.lastPhaseRendered = 'LOBBY_BASE';
    this.lastBaseUiKey = key;

    renderBaseScreen(this.uiRoot, {
      snap: this.latestSnap,
      isHost: this.isHost,
      isLanHost: this.isLanHost,
      hostPort: this.hostPort,
      hostPin: this.hostPin,
      nics: this.nics,
      selectedNicIp: this.selectedNicIp,
      showVirtualNics: this.showVirtualNics,
      firewallPublic: this.firewallPublic,
      selectedSlot: this.selectedSlot,
      activeModal: this.activeBaseModal,
      previewDistrictId: this.previewDistrictId,
      summaryDismissed: this.summaryDismissed,
      copiedToast: this.copiedToast,
      onOpenModal: (m) => this.openBaseModal(m),
      onPreviewDistrict: (did) => {
        this.previewDistrictId = did;
        this.renderLobby(true);
      },
      onDismissSummary: () => {
        this.summaryDismissed = true;
        this.renderLobby(true);
      },
      onSelectNic: (ip) => {
        this.selectedNicIp = ip;
        this.renderLobby(true);
      },
      onToggleVirtualNics: () => {
        this.showVirtualNics = !this.showVirtualNics;
        this.renderLobby(true);
      },
      onCopyInvite: (url) => {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
        } catch {}
        document.body.removeChild(ta);
        this.copiedToast = true;
        this.renderLobby(true);
        window.setTimeout(() => {
          this.copiedToast = false;
          if (this.latestSnap?.phase === 'LOBBY_BASE') this.renderLobby(true);
        }, 1800);
      },
      onSelectSlot: (sel) => {
        this.selectedSlot = sel;
        this.renderLobby(true);
      },
      onAction: (act: ClientActionMsg) => {
        this.sfx.playUiClick();
        this.transport?.sendAction(act);
      },
      onLeave: () => this.leaveSession(),
    });
  }

  private renderHud(force = false): void {
    if (!this.latestSnap || !this.transport) return;
    const now = performance.now();
    if (!force && now - this.lastUiRenderMs < 100) return;
    this.lastUiRenderMs = now;
    this.lastPhaseRendered = 'RAID_ACTIVE';

    const nowMs = performance.now();
    this.toasts = this.toasts.filter((t) => t.expiresAt > nowMs);

    const tStats = this.transport.getTelemetry();
    renderRaidHud(this.uiRoot, {
      snap: this.latestSnap,
      toasts: this.toasts,
      showTelemetry: this.controls.showTelemetry,
      telemetry: {
        fps: this.currentFps,
        rttMs: tStats.rttMs ?? 0,
        jitterMs: tStats.jitterMs ?? 0,
        snapshotHz: tStats.snapshotHz ?? 20,
        simStepMs: tStats.simStepMs ?? 0,
        modeLabel: tStats.modeLabel ?? this.mode,
      },
      muted: this.sfx.isMuted(),
      onToggleMute: () => {
        this.sfx.setMuted(!this.sfx.isMuted());
        this.renderHud(true);
      },
      onAction: (act) => this.transport?.sendAction(act),
    });
  }

  private frame = (now: number): void => {
    const dtSec = Math.min(0.1, (now - this.lastFrameMs) / 1000);
    this.lastFrameMs = now;

    this.fpsWindow++;
    if (now - this.fpsClock >= 1000) {
      this.currentFps = this.fpsWindow;
      this.fpsWindow = 0;
      this.fpsClock = now;
    }

    if (this.latestSnap && this.transport) {
      const renderSnap =
        this.transport instanceof WsClientTransport
          ? this.transport.interpolateSnapshot(this.latestSnap)
          : this.latestSnap;

      if (renderSnap.phase === 'LOBBY_BASE' && renderSnap.lobby) {
        const me = renderSnap.lobby.players.find((p) => p.id === renderSnap.myPlayerId);
        const aim = me ? this.controls.computeAimAngle(me.x, me.y) : 0;
        this.renderer.renderBaseHub(renderSnap, dtSec, this.activeBaseModal ? undefined : aim);
      } else if (renderSnap.phase === 'RAID_ACTIVE') {
        const me = renderSnap.players.find((p) => p.id === renderSnap.myPlayerId);
        const aim = me ? this.controls.computeAimAngle(me.x, me.y) : 0;
        this.renderer.render(renderSnap, dtSec, this.controls.showMinimap, aim);
        this.renderHud(this.lastPhaseRendered !== 'RAID_ACTIVE');
      }
    }

    requestAnimationFrame(this.frame);
  };
}

new DeadblockApp();
