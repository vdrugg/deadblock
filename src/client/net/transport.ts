import {
  CONTENT_HASH,
  ITEMS,
  PROTOCOL_VERSION,
  TICK_MS,
  type ClientActionMsg,
  type ClientInputCmd,
  type DistrictId,
  type HealthzResponse,
  type PlayerSnapshot,
  type RaidOutcomeDelta,
  type SaveEnvelope,
  type SessionTransport,
  type SimEvent,
  type SimSnapshot,
  type TelemetryStats,
  type TransportConnectionState,
  validateSaveEnvelope,
} from '../../protocol';
import {
  BaseHubSim,
  RaidEngine,
  applyBaseAction,
  buildBaseHubMap,
  buildDistrictMap,
  buildRaidManifest,
  cloneProfile,
  createDefaultSave,
  getOrCreateProfile,
  recoverEscrowOnStartup,
  settlePlayerOutcome,
  stepPlayerMove,
  type BaseHubMap,
  type DistrictMap,
} from '../../sim';
import { getPlayerToken, getStoredPlayerName } from '../env';

const SOLO_SAVE_KEY = 'deadblock.soloSave.v1';

function loadOrCreateSoloSave(token: string, name: string): SaveEnvelope {
  try {
    const raw = localStorage.getItem(SOLO_SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const res = validateSaveEnvelope(parsed);
      if (res.ok) {
        recoverEscrowOnStartup(res.save);
        getOrCreateProfile(res.save, token, name);
        return res.save;
      }
    }
  } catch {
    // Fallback to clean save on parse error
  }
  const fresh = createDefaultSave(token, name);
  localStorage.setItem(SOLO_SAVE_KEY, JSON.stringify(fresh));
  return fresh;
}

function persistSoloSave(save: SaveEnvelope): void {
  try {
    localStorage.setItem(SOLO_SAVE_KEY, JSON.stringify(save));
  } catch {
    // Ignore quota errors
  }
}

export class LocalLoopbackTransport implements SessionTransport {
  readonly mode = 'SOLO_WEB' as const;
  private token = getPlayerToken();
  private playerName = getStoredPlayerName();
  private save: SaveEnvelope;
  private districtId: DistrictId = 'suburb_01';
  private raid: RaidEngine | null = null;
  private baseHub = new BaseHubSim();
  private lobbyDirty = false;
  private lastAckInputSeq = 0;
  private timer: number | null = null;
  private snapListeners = new Set<(s: SimSnapshot) => void>();
  private eventListeners = new Set<(e: SimEvent[]) => void>();
  private statusListeners = new Set<(st: TransportConnectionState, detail?: string) => void>();
  private lastSimStepMs = 0;
  private lastSummary: SimSnapshot['lastRaidSummary'] = null;
  private lobbyLootGained = 0;

  constructor() {
    this.save = loadOrCreateSoloSave(this.token, this.playerName);
  }

  async connect(): Promise<void> {
    this.emitStatus('connected');
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
    this.emitCurrentSnapshot(true);
  }

  disconnect(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.emitStatus('disconnected');
  }

  sendInput(cmd: ClientInputCmd): void {
    if (this.raid && this.raid.phase === 'RAID_ACTIVE') {
      this.raid.submitInput(1, cmd);
    } else if (!this.raid) {
      this.baseHub.stepPlayer(1, cmd);
      this.lastAckInputSeq = cmd.inputSeq;
      this.lobbyDirty = true;
    }
  }

  sendAction(action: ClientActionMsg): void {
    if (action.action === 'SET_NAME') {
      this.playerName = action.name;
      getOrCreateProfile(this.save, this.token, this.playerName);
      persistSoloSave(this.save);
      this.emitCurrentSnapshot(false);
      return;
    }

    if (this.raid && this.raid.phase === 'RAID_ACTIVE') {
      this.raid.applyAction(1, action);
      this.emitEvents(this.raid.drainEvents());
      this.emitCurrentSnapshot(false);
      return;
    }

    if (action.action === 'SELECT_DISTRICT') {
      this.districtId = action.districtId;
      this.emitCurrentSnapshot(false);
      return;
    }

    if (action.action === 'START_RAID' || action.action === 'SET_READY') {
      if (action.action === 'SET_READY' && !action.ready) return;
      this.lastSummary = null;
      this.lobbyLootGained = 0;
      const seed = (Date.now() ^ 0x9e3779b9) >>> 0;
      const manifest = buildRaidManifest(
        this.save,
        this.districtId,
        [{ id: 1, token: this.token, name: this.playerName }],
        seed,
        `solo_${Date.now()}`,
      );
      persistSoloSave(this.save);
      this.raid = new RaidEngine(manifest, {
        onPlayerSettled: (delta: RaidOutcomeDelta) => {
          this.lobbyLootGained = settlePlayerOutcome(this.save, delta);
          persistSoloSave(this.save);
          this.lastSummary = {
            extracted: delta.extracted,
            kills: delta.kills,
            lootGained: this.lobbyLootGained,
            reason: delta.extracted ? 'Успешная эвакуация' : 'Вы погибли в рейде',
          };
          return this.lobbyLootGained;
        },
        onRaidFinished: () => {
          this.raid = null;
          this.emitCurrentSnapshot(true);
        },
      });
      this.emitCurrentSnapshot(true);
      return;
    }

    const res = applyBaseAction(this.save, this.token, action);
    persistSoloSave(this.save);
    if (res.message) {
      this.emitEvents([
        { seq: Date.now(), tick: 0, type: 'TOAST', text: res.message, tone: res.ok ? 'ok' : 'warn' },
      ]);
    }
    this.emitCurrentSnapshot(false);
  }

  private tick(): void {
    if (!this.raid) {
      if (this.lobbyDirty) {
        this.lobbyDirty = false;
        this.emitCurrentSnapshot(false);
      }
      return;
    }
    const t0 = performance.now();
    this.raid.step();
    this.lastSimStepMs = Math.round((performance.now() - t0) * 100) / 100;
    const events = this.raid.drainEvents();
    if (events.length > 0) this.emitEvents(events);
    if (this.raid) {
      this.emitCurrentSnapshot(false);
    }
  }

  private emitCurrentSnapshot(full: boolean): void {
    if (this.raid) {
      const snap = this.raid.buildSnapshotForPlayer(1, full);
      for (const fn of this.snapListeners) fn(snap);
      return;
    }

    const prof = getOrCreateProfile(this.save, this.token, this.playerName);
    const gearCount =
      prof.backpack.filter(Boolean).length +
      (prof.equipment.primary ? 1 : 0) +
      (prof.equipment.armor ? 1 : 0);
    const pos = this.baseHub.ensurePlayer(1, 0);

    const snap: SimSnapshot = {
      t: 'snapshot',
      full,
      tick: 0,
      serverTimeMs: Date.now(),
      echoSentAt: 0,
      phase: 'LOBBY_BASE',
      myPlayerId: 1,
      ackInputSeq: this.lastAckInputSeq,
      districtId: this.districtId,
      raidSeed: 0,
      raidTimeSec: 0,
      surgeStartsSec: 360,
      surgeActive: false,
      beaconCooldownSec: 0,
      revealLootHints: false,
      extraExtractUnlocked: false,
      players: [],
      enemies: [],
      flares: [],
      containers: [],
      openContainer: null,
      tileDiffs: [],
      lobby: {
        districtId: this.districtId,
        pin: 'SOLO',
        hostToken: this.token,
        baseState: this.save.baseState,
        players: [
          {
            id: 1,
            token: this.token,
            name: prof.name,
            ready: true,
            isHost: true,
            hp: prof.hp,
            gearCount,
            connected: true,
            x: Math.round(pos.x * 10) / 10,
            y: Math.round(pos.y * 10) / 10,
            aimAngle: Math.round(pos.aimAngle * 100) / 100,
            moving: pos.moving,
            primaryId: prof.equipment.primary?.itemId ?? null,
            meleeId: prof.equipment.melee?.itemId ?? null,
            nearInteract: pos.nearInteract,
          },
        ],
        claimableProfiles: [],
      },
      myProfile: cloneProfile(prof),
      lastRaidSummary: this.lastSummary,
    };
    for (const fn of this.snapListeners) fn(snap);
  }

  private emitEvents(events: SimEvent[]): void {
    if (events.length === 0) return;
    for (const fn of this.eventListeners) fn(events);
  }

  private emitStatus(st: TransportConnectionState, detail?: string): void {
    for (const fn of this.statusListeners) fn(st, detail);
  }

  onSnapshot(fn: (snap: SimSnapshot) => void): () => void {
    this.snapListeners.add(fn);
    return () => this.snapListeners.delete(fn);
  }

  onEvents(fn: (events: SimEvent[]) => void): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  onStatus(fn: (state: TransportConnectionState, detail?: string) => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  getTelemetry(): Partial<TelemetryStats> {
    return {
      rttMs: 0,
      jitterMs: 0,
      snapshotHz: 20,
      simStepMs: this.lastSimStepMs,
      modeLabel: 'SOLO_WEB',
    };
  }
}

interface PendingInput {
  seq: number;
  moveX: number;
  moveY: number;
  speed: number;
}

interface EntityInterpState<T> {
  prev: T;
  curr: T;
  prevTime: number;
  currTime: number;
}

export class WsClientTransport implements SessionTransport {
  readonly mode: 'LAN_WEB' | 'ELECTRON_HOST' | 'ELECTRON_CLIENT';
  private url: string;
  private httpBase: string;
  private pin: string;
  private tokenOverride?: string;
  private ws: WebSocket | null = null;
  private snapListeners = new Set<(s: SimSnapshot) => void>();
  private eventListeners = new Set<(e: SimEvent[]) => void>();
  private statusListeners = new Set<(st: TransportConnectionState, detail?: string) => void>();
  private closedManually = false;
  private lastEventSeq = 0;

  private pendingInputs: PendingInput[] = [];
  private predictedPos: { x: number; y: number } | null = null;
  private mapCache: { key: string; map: DistrictMap } | null = null;
  private baseMap: BaseHubMap | null = null;
  private lastPhase: SimSnapshot['phase'] | null = null;
  private enemyInterp = new Map<number, EntityInterpState<{ x: number; y: number; angle: number }>>();
  private playerInterp = new Map<number, EntityInterpState<{ x: number; y: number; angle: number }>>();

  private rttEwma = 0;
  private jitterEwma = 0;
  private lastRttSample = 0;
  private snapCountWindow = 0;
  private snapWindowStart = performance.now();
  private snapHz = 0;

  constructor(
    mode: 'LAN_WEB' | 'ELECTRON_HOST' | 'ELECTRON_CLIENT',
    hostAddr: string,
    port: number,
    pin: string,
    tokenOverride?: string,
  ) {
    this.mode = mode;
    this.pin = pin;
    this.tokenOverride = tokenOverride;
    this.url = `ws://${hostAddr}:${port}`;
    this.httpBase = `http://${hostAddr}:${port}`;
  }

  async connect(): Promise<void> {
    this.closedManually = false;
    this.emitStatus('connecting', 'Подключение к серверу...');
    await this.openSocket();
  }

  private async openSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.url);
      this.ws = ws;

      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {}
          void this.diagnoseFailure('Таймаут подключения. Проверьте Wi-Fi/хотспот и брандмауэр Windows («Частная сеть»).');
          reject(new Error('TIMEOUT'));
        }
      }, 6000);

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            t: 'hello',
            protocolVersion: PROTOCOL_VERSION,
            contentHash: CONTENT_HASH,
            pin: this.pin,
            playerToken: this.tokenOverride ?? getPlayerToken(),
            name: getStoredPlayerName(),
          }),
        );
      };

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.t === 'welcome') {
          window.clearTimeout(timeout);
          settled = true;
          this.lastEventSeq = 0;
          this.emitStatus('connected');
          resolve();
          return;
        }

        if (msg.t === 'reject') {
          window.clearTimeout(timeout);
          settled = true;
          this.closedManually = true;
          const reason = String(msg.reason || 'Подключение отклонено');
          this.emitStatus('error', reason);
          reject(new Error(reason));
          return;
        }

        if (msg.t === 'events') {
          const list = (msg.events as SimEvent[]).filter((e) => {
            if (e.seq <= this.lastEventSeq) return false;
            this.lastEventSeq = e.seq;
            return true;
          });
          if (list.length > 0) {
            for (const fn of this.eventListeners) fn(list);
          }
          return;
        }

        if (msg.t === 'snapshot') {
          this.handleSnapshot(msg as unknown as SimSnapshot);
        }
      };

      ws.onerror = () => {
        if (!settled) {
          window.clearTimeout(timeout);
          settled = true;
          void this.diagnoseFailure('Не удалось подключиться к хосту. Убедитесь, что игра запущена и порт не заблокирован.');
          reject(new Error('WS_ERROR'));
        }
      };

      ws.onclose = () => {
        window.clearTimeout(timeout);
        if (this.closedManually) {
          this.emitStatus('disconnected');
          return;
        }
        if (settled) {
          // Dropped mid-session -> try seamless auto-reconnect
          this.emitStatus('connecting', 'Потеряна связь — переподключение...');
          window.setTimeout(() => {
            if (!this.closedManually) void this.openSocket().catch(() => {});
          }, 1500);
        }
      };
    });
  }

  private async diagnoseFailure(fallback: string): Promise<void> {
    try {
      const ctrl = new AbortController();
      const t = window.setTimeout(() => ctrl.abort(), 2000);
      const res = await fetch(`${this.httpBase}/healthz`, { signal: ctrl.signal });
      window.clearTimeout(t);
      if (res.ok) {
        const hz = (await res.json()) as HealthzResponse;
        if (hz.protocolVersion !== PROTOCOL_VERSION || hz.contentHash !== CONTENT_HASH) {
          this.emitStatus('error', `Разные версии игры у хоста и клиента (протокол ${hz.protocolVersion} vs ${PROTOCOL_VERSION}).`);
          return;
        }
        if (hz.players >= hz.maxPlayers) {
          this.emitStatus('error', 'Лобби заполнено (4/4).');
          return;
        }
      }
    } catch {
      // Unreachable -> firewall or AP isolation
    }
    this.emitStatus('error', fallback);
  }

  disconnect(): void {
    this.closedManually = true;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this.emitStatus('disconnected');
  }

  sendInput(cmd: ClientInputCmd): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(cmd));
    }
    // Client-side local prediction at fixed 50 ms step
    if (this.predictedPos) {
      if (this.lastPhase === 'RAID_ACTIVE' && this.mapCache) {
        const speed = cmd.mask & 1 ? 118 : cmd.mask & 2 ? 44 : 76;
        this.predictedPos = stepPlayerMove(
          this.mapCache.map.tiles,
          this.predictedPos.x,
          this.predictedPos.y,
          cmd.moveX,
          cmd.moveY,
          speed,
          0.05,
          5.5,
        );
        this.pendingInputs.push({ seq: cmd.inputSeq, moveX: cmd.moveX, moveY: cmd.moveY, speed });
        if (this.pendingInputs.length > 40) this.pendingInputs.shift();
      } else if (this.lastPhase === 'LOBBY_BASE' && this.baseMap) {
        const speed = cmd.mask & 1 ? 115 : 82;
        this.predictedPos = stepPlayerMove(
          this.baseMap.tiles,
          this.predictedPos.x,
          this.predictedPos.y,
          cmd.moveX,
          cmd.moveY,
          speed,
          0.05,
          5.5,
        );
        this.pendingInputs.push({ seq: cmd.inputSeq, moveX: cmd.moveX, moveY: cmd.moveY, speed });
        if (this.pendingInputs.length > 40) this.pendingInputs.shift();
      }
    }
  }

  sendAction(action: ClientActionMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(action));
    }
  }

  private getMap(snap: SimSnapshot): DistrictMap {
    const key = `${snap.districtId}:${snap.raidSeed}:${snap.extraExtractUnlocked ? 1 : 0}`;
    if (!this.mapCache || this.mapCache.key !== key) {
      this.mapCache = {
        key,
        map: buildDistrictMap(snap.districtId, snap.raidSeed, snap.extraExtractUnlocked),
      };
    }
    for (const [idx, tile] of snap.tileDiffs) {
      this.mapCache.map.tiles[idx] = tile;
    }
    return this.mapCache.map;
  }

  private handleSnapshot(snap: SimSnapshot): void {
    const now = performance.now();
    this.snapCountWindow++;
    if (now - this.snapWindowStart >= 1000) {
      this.snapHz = this.snapCountWindow;
      this.snapCountWindow = 0;
      this.snapWindowStart = now;
    }

    if (snap.echoSentAt > 0) {
      const rtt = Math.max(0, Date.now() - snap.echoSentAt);
      const diff = Math.abs(rtt - this.lastRttSample);
      this.lastRttSample = rtt;
      this.rttEwma = this.rttEwma === 0 ? rtt : this.rttEwma * 0.8 + rtt * 0.2;
      this.jitterEwma = this.jitterEwma * 0.8 + diff * 0.2;
    }

    if (snap.full || snap.phase !== this.lastPhase) {
      this.enemyInterp.clear();
      this.playerInterp.clear();
      this.pendingInputs = [];
      this.predictedPos = null;
      this.lastPhase = snap.phase;
    }

    if (snap.phase === 'RAID_ACTIVE') {
      const map = this.getMap(snap);
      const me = snap.players.find((p) => p.id === snap.myPlayerId);
      if (me && me.status === 'IN_RAID') {
        this.pendingInputs = this.pendingInputs.filter((i) => i.seq > snap.ackInputSeq);
        let rx = me.x;
        let ry = me.y;
        for (const inp of this.pendingInputs) {
          const p = stepPlayerMove(map.tiles, rx, ry, inp.moveX, inp.moveY, inp.speed, 0.05, 5.5);
          rx = p.x;
          ry = p.y;
        }
        if (!this.predictedPos || Math.hypot(rx - this.predictedPos.x, ry - this.predictedPos.y) > 4) {
          this.predictedPos = { x: rx, y: ry };
        }
      } else {
        this.predictedPos = null;
      }

      // Update remote interpolation maps and prune missing enemies immediately
      const seenEnemies = new Set<number>();
      for (const e of snap.enemies) {
        seenEnemies.add(e.id);
        const existing = this.enemyInterp.get(e.id);
        const cur = { x: e.x, y: e.y, angle: e.angle };
        if (!existing) {
          this.enemyInterp.set(e.id, { prev: cur, curr: cur, prevTime: now, currTime: now });
        } else {
          existing.prev = existing.curr;
          existing.prevTime = existing.currTime;
          existing.curr = cur;
          existing.currTime = now;
        }
      }
      for (const id of this.enemyInterp.keys()) {
        if (!seenEnemies.has(id)) this.enemyInterp.delete(id);
      }

      const seenPlayers = new Set<number>();
      for (const p of snap.players) {
        seenPlayers.add(p.id);
        if (p.id === snap.myPlayerId) continue;
        const existing = this.playerInterp.get(p.id);
        const cur = { x: p.x, y: p.y, angle: p.aimAngle };
        if (!existing) {
          this.playerInterp.set(p.id, { prev: cur, curr: cur, prevTime: now, currTime: now });
        } else {
          existing.prev = existing.curr;
          existing.prevTime = existing.currTime;
          existing.curr = cur;
          existing.currTime = now;
        }
      }
      for (const id of this.playerInterp.keys()) {
        if (!seenPlayers.has(id)) this.playerInterp.delete(id);
      }
    } else if (snap.phase === 'LOBBY_BASE' && snap.lobby) {
      if (!this.baseMap) this.baseMap = buildBaseHubMap();
      const me = snap.lobby.players.find((p) => p.id === snap.myPlayerId);
      if (me) {
        this.pendingInputs = this.pendingInputs.filter((i) => i.seq > snap.ackInputSeq);
        let rx = me.x;
        let ry = me.y;
        for (const inp of this.pendingInputs) {
          const p = stepPlayerMove(this.baseMap.tiles, rx, ry, inp.moveX, inp.moveY, inp.speed, 0.05, 5.5);
          rx = p.x;
          ry = p.y;
        }
        if (!this.predictedPos || Math.hypot(rx - this.predictedPos.x, ry - this.predictedPos.y) > 4) {
          this.predictedPos = { x: rx, y: ry };
        }
      }

      const seenLobby = new Set<number>();
      for (const p of snap.lobby.players) {
        seenLobby.add(p.id);
        if (p.id === snap.myPlayerId) continue;
        const existing = this.playerInterp.get(p.id);
        const cur = { x: p.x, y: p.y, angle: p.aimAngle };
        if (!existing) {
          this.playerInterp.set(p.id, { prev: cur, curr: cur, prevTime: now, currTime: now });
        } else {
          existing.prev = existing.curr;
          existing.prevTime = existing.currTime;
          existing.curr = cur;
          existing.currTime = now;
        }
      }
      for (const id of this.playerInterp.keys()) {
        if (!seenLobby.has(id)) this.playerInterp.delete(id);
      }
    }

    for (const fn of this.snapListeners) fn(snap);
  }

  /** Returns interpolated snapshot copy for smooth 60+ FPS rendering over 20 Hz network ticks. */
  interpolateSnapshot(snap: SimSnapshot): SimSnapshot {
    const renderTime = performance.now() - 80;
    if (snap.phase === 'LOBBY_BASE' && snap.lobby) {
      const players = snap.lobby.players.map((p) => {
        if (p.id === snap.myPlayerId && this.predictedPos) {
          return { ...p, x: this.predictedPos.x, y: this.predictedPos.y };
        }
        const interp = this.playerInterp.get(p.id);
        if (!interp) return p;
        const span = Math.max(1, interp.currTime - interp.prevTime);
        const t = Math.max(0, Math.min(1, (renderTime - interp.prevTime) / span));
        return {
          ...p,
          x: interp.prev.x + (interp.curr.x - interp.prev.x) * t,
          y: interp.prev.y + (interp.curr.y - interp.prev.y) * t,
        };
      });
      return { ...snap, lobby: { ...snap.lobby, players } };
    }

    if (snap.phase !== 'RAID_ACTIVE') return snap;

    const players: PlayerSnapshot[] = snap.players.map((p) => {
      if (p.id === snap.myPlayerId && this.predictedPos && p.status === 'IN_RAID') {
        return { ...p, x: this.predictedPos.x, y: this.predictedPos.y };
      }
      const interp = this.playerInterp.get(p.id);
      if (!interp) return p;
      const span = Math.max(1, interp.currTime - interp.prevTime);
      const t = Math.max(0, Math.min(1, (renderTime - interp.prevTime) / span));
      return {
        ...p,
        x: interp.prev.x + (interp.curr.x - interp.prev.x) * t,
        y: interp.prev.y + (interp.curr.y - interp.prev.y) * t,
      };
    });

    const enemies = snap.enemies.map((e) => {
      const interp = this.enemyInterp.get(e.id);
      if (!interp) return e;
      const span = Math.max(1, interp.currTime - interp.prevTime);
      const t = Math.max(0, Math.min(1, (renderTime - interp.prevTime) / span));
      return {
        ...e,
        x: interp.prev.x + (interp.curr.x - interp.prev.x) * t,
        y: interp.prev.y + (interp.curr.y - interp.prev.y) * t,
      };
    });

    return { ...snap, players, enemies };
  }

  private emitStatus(st: TransportConnectionState, detail?: string): void {
    for (const fn of this.statusListeners) fn(st, detail);
  }

  onSnapshot(fn: (snap: SimSnapshot) => void): () => void {
    this.snapListeners.add(fn);
    return () => this.snapListeners.delete(fn);
  }

  onEvents(fn: (events: SimEvent[]) => void): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  onStatus(fn: (state: TransportConnectionState, detail?: string) => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  getTelemetry(): Partial<TelemetryStats> {
    return {
      rttMs: Math.round(this.rttEwma),
      jitterMs: Math.round(this.jitterEwma),
      snapshotHz: this.snapHz,
      modeLabel: this.mode,
    };
  }
}

export { ITEMS };
