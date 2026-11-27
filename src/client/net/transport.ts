import {
  BASE_SPRINT_SPEED,
  BASE_WALK_SPEED,
  CONTENT_HASH,
  ITEMS,
  InputMask,
  MAP_SIZE,
  PLAYER_RADIUS,
  PREDICT_SNAP_TOLERANCE_PX,
  PROTOCOL_VERSION,
  TICK_DT,
  TICK_MS,
  TileKind,
  type BaseState,
  type ClientActionMsg,
  type ClientInputCmd,
  type ContainerSnapshot,
  type DistrictId,
  type MatchPhase,
  type PlayerProfile,
  type RaidOutcomeDelta,
  type SaveEnvelope,
  type ServerWireMsg,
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
  applyBaseRubbleToTiles,
  buildBaseHubMap,
  buildDistrictMap,
  buildRaidManifest,
  cloneProfile,
  computePlayerMoveSpeed,
  computeWeaponVisualFlags,
  createDefaultSave,
  getOrCreateProfile,
  recoverEscrowOnStartup,
  settlePlayerOutcome,
  stepPlayerMove,
} from '../../sim';

const SOLO_SAVE_KEY = 'deadblock.soloSave.v2';
const SOLO_LEGACY_SAVE_KEY = 'deadblock.soloSave.v1';
const PLAYER_TOKEN_KEY = 'deadblock.playerToken.v1';

export function getOrCreatePlayerToken(): string {
  try {
    const existing = localStorage.getItem(PLAYER_TOKEN_KEY);
    if (existing && existing.length >= 6) return existing;
    const fresh = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    localStorage.setItem(PLAYER_TOKEN_KEY, fresh);
    return fresh;
  } catch {
    return 'p_' + Math.random().toString(36).slice(2, 10);
  }
}

export function loadOrCreateSoloSave(hostToken: string, hostName: string): { save: SaveEnvelope; warning?: string } {
  try {
    const rawV2 = localStorage.getItem(SOLO_SAVE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      const res = validateSaveEnvelope(parsed);
      if (res.ok) {
        const hadEscrow = recoverEscrowOnStartup(res.save);
        if (hadEscrow) {
          localStorage.setItem(SOLO_SAVE_KEY, JSON.stringify(res.save));
        }
        return { save: res.save };
      }
      if (res.reason === 'FUTURE_SCHEMA') {
        return {
          save: createDefaultSave(hostToken, hostName),
          warning: 'Сохранение создано более новой версией DEADBLOCK — открыт новый профиль.',
        };
      }
    }

    const rawV1 = localStorage.getItem(SOLO_LEGACY_SAVE_KEY);
    if (rawV1) {
      const parsed = JSON.parse(rawV1);
      const res = validateSaveEnvelope(parsed);
      if (res.ok) {
        recoverEscrowOnStartup(res.save);
        localStorage.setItem(SOLO_SAVE_KEY, JSON.stringify(res.save));
        return {
          save: res.save,
          warning: 'Профиль v1 перенесён в DEADBLOCK v2 с памятным жетоном пионера!',
        };
      }
    }
  } catch {
    // Corrupted localStorage falls back to clean zero-to-hero start
  }

  const fresh = createDefaultSave(hostToken, hostName);
  try {
    localStorage.setItem(SOLO_SAVE_KEY, JSON.stringify(fresh));
  } catch {}
  return { save: fresh };
}

export class SoloWebTransport implements SessionTransport {
  readonly mode = 'SOLO_WEB' as const;

  private snapListeners = new Set<(snap: SimSnapshot) => void>();
  private eventListeners = new Set<(events: SimEvent[]) => void>();
  private statusListeners = new Set<(s: TransportConnectionState, detail?: string) => void>();

  private save: SaveEnvelope;
  private startupWarning?: string;
  private districtId: DistrictId = 'suburb_01';
  private phase: MatchPhase = 'LOBBY_BASE';
  private raid: RaidEngine | null = null;
  private baseHub = new BaseHubSim();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private lastInputSeq = 0;
  private lastLobbyActiveSlot: 0 | 1 | 2 = 0;
  private lastSimStepMs = 0;
  private baseRev = 1;
  private profileRev = 1;
  private lastRaidSummary: SimSnapshot['lastRaidSummary'] = null;
  private disconnected = false;
  private pendingWarnEmitted = false;

  constructor(private hostToken: string, private hostName: string) {
    const loaded = loadOrCreateSoloSave(hostToken, hostName);
    this.save = loaded.save;
    this.startupWarning = loaded.warning;
    getOrCreateProfile(this.save, hostToken, hostName);
    this.baseHub.syncRubble(this.save.baseState.rubbleCleared);
  }

  private persist(): void {
    try {
      this.save.updatedAt = Date.now();
      localStorage.setItem(SOLO_SAVE_KEY, JSON.stringify(this.save));
    } catch {}
  }

  async connect(): Promise<void> {
    this.disconnected = false;
    this.emitStatus('connected');
    this.emitLobbySnapshot(true);
    if (this.startupWarning && !this.pendingWarnEmitted) {
      this.pendingWarnEmitted = true;
      this.emitEvents([{ seq: Date.now(), tick: 0, type: 'TOAST', text: this.startupWarning, tone: 'info' }]);
    }
    if (!this.tickTimer) {
      this.tickTimer = setInterval(() => this.onTick(), TICK_MS);
    }
  }

  disconnect(): void {
    this.disconnected = true;
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.raid) {
      this.raid.forceFinishAbandoned();
      this.raid = null;
      this.persist();
    }
    this.emitStatus('disconnected');
  }

  sendInput(cmd: ClientInputCmd): void {
    if (this.disconnected) return;
    this.lastInputSeq = cmd.inputSeq;
    this.lastLobbyActiveSlot = cmd.activeSlot;

    if (this.phase === 'RAID_ACTIVE' && this.raid) {
      this.raid.submitInput(1, cmd);
      return;
    }

    if (this.phase === 'LOBBY_BASE') {
      const prof = getOrCreateProfile(this.save, this.hostToken, this.hostName);
      const mods = this.save.baseState.modules;
      const rangeAllowed = !mods.shooting_range.destroyed && mods.shooting_range.level > 0;
      const gun =
        cmd.activeSlot === 0 ? prof.equipment.primary : cmd.activeSlot === 1 ? prof.equipment.secondary : null;
      const hubEvents: SimEvent[] = [];
      this.baseHub.stepPlayer(1, cmd, rangeAllowed, gun, (ev) => hubEvents.push(ev));
      if (hubEvents.length > 0) this.emitEvents(hubEvents);
      this.emitLobbySnapshot(false);
    }
  }

  sendAction(action: ClientActionMsg): void {
    if (this.disconnected) return;

    if (action.action === 'SET_NAME') {
      this.hostName = action.name;
      getOrCreateProfile(this.save, this.hostToken, action.name);
      this.profileRev++;
      this.persist();
      this.emitLobbySnapshot(true);
      return;
    }

    if (this.phase === 'RAID_ACTIVE' && this.raid) {
      this.raid.applyAction(1, action);
      const evs = this.raid.drainEvents();
      if (evs.length > 0) this.emitEvents(evs);
      this.emitSnapshot(this.raid.buildSnapshotForPlayer(1, false));
      return;
    }

    if (this.phase !== 'LOBBY_BASE') return;

    if (action.action === 'SELECT_DISTRICT') {
      this.districtId = action.districtId;
      this.emitLobbySnapshot(false);
      return;
    }

    if (action.action === 'START_RAID') {
      this.launchRaid();
      return;
    }

    if (action.action === 'SET_READY') {
      this.emitLobbySnapshot(false);
      return;
    }

    const res = applyBaseAction(this.save, this.hostToken, action);
    if (res.ok) {
      this.baseRev++;
      this.profileRev++;
      this.baseHub.syncRubble(this.save.baseState.rubbleCleared);
      this.persist();
    }
    if (res.message) {
      this.emitEvents([{ seq: Date.now(), tick: 0, type: 'TOAST', text: res.message, tone: res.ok ? 'ok' : 'warn' }]);
    }
    this.emitLobbySnapshot(true);
  }

  private launchRaid(): void {
    this.lastRaidSummary = null;
    const seed = (Date.now() ^ 0x5f3759df) >>> 0;
    const manifest = buildRaidManifest(
      this.save,
      this.districtId,
      [{ id: 1, token: this.hostToken, name: this.hostName }],
      seed,
      `solo_${Date.now()}`,
    );
    this.persist();

    this.raid = new RaidEngine(manifest, {
      onPlayerSettled: (delta: RaidOutcomeDelta) => {
        const gained = settlePlayerOutcome(this.save, delta);
        this.baseRev++;
        this.profileRev++;
        this.persist();
        this.lastRaidSummary = {
          extracted: delta.extracted,
          kills: delta.kills,
          bossKills: delta.bossKills,
          lootGained: gained,
          reason: delta.extracted ? 'Успешная эвакуация' : 'Погиб в рейде',
        };
        return gained;
      },
      onRaidFinished: () => {
        this.raid = null;
        this.phase = 'LOBBY_BASE';
        this.baseRev++;
        this.profileRev++;
        this.baseHub.syncRubble(this.save.baseState.rubbleCleared);
        this.persist();
        this.emitLobbySnapshot(true);
      },
    });
    this.phase = 'RAID_ACTIVE';
    this.emitSnapshot(this.raid.buildSnapshotForPlayer(1, true));
  }

  private onTick(): void {
    if (this.phase !== 'RAID_ACTIVE' || !this.raid) return;
    const t0 = performance.now();
    this.raid.step();
    const evs = this.raid.drainEvents();
    if (evs.length > 0) this.emitEvents(evs);
    if (this.raid && this.phase === 'RAID_ACTIVE') {
      this.emitSnapshot(this.raid.buildSnapshotForPlayer(1, false));
    }
    this.lastSimStepMs = Math.round((performance.now() - t0) * 100) / 100;
  }

  private emitLobbySnapshot(full: boolean): void {
    const prof = getOrCreateProfile(this.save, this.hostToken, this.hostName);
    const pos = this.baseHub.ensurePlayer(1, 0);
    const heldEntry =
      this.lastLobbyActiveSlot === 0
        ? prof.equipment.primary
        : this.lastLobbyActiveSlot === 1
          ? prof.equipment.secondary
          : prof.equipment.melee;
    const gearCount =
      prof.backpack.filter(Boolean).length + (prof.equipment.primary ? 1 : 0) + (prof.equipment.armor ? 1 : 0);

    const snap: SimSnapshot = {
      t: 'snapshot',
      full,
      tick: 0,
      serverTimeMs: Date.now(),
      echoSentAt: 0,
      phase: 'LOBBY_BASE',
      myPlayerId: 1,
      ackInputSeq: this.lastInputSeq,
      profileRev: this.profileRev,
      districtId: this.districtId,
      raidSeed: 0,
      raidTimeSec: 0,
      surgeStartsSec: 360,
      surgeActive: false,
      weather: 'clear',
      airdropEtaSec: 0,
      beaconCooldownSec: 0,
      revealLootHints: false,
      extraExtractUnlocked: false,
      players: [],
      enemies: [],
      hazards: [],
      containers: [],
      openContainer: null,
      lockpickPrompt: null,
      tileDiffs: [],
      lobby: {
        districtId: this.districtId,
        pin: 'SOLO',
        hostToken: this.hostToken,
        baseRev: this.baseRev,
        baseState: this.save.baseState,
        players: [
          {
            id: 1,
            token: this.hostToken,
            name: this.hostName,
            ready: true,
            isHost: true,
            hp: prof.hp,
            gearCount,
            connected: true,
            x: Math.round(pos.x * 10) / 10,
            y: Math.round(pos.y * 10) / 10,
            aimAngle: Math.round(pos.aimAngle * 100) / 100,
            moving: pos.moving,
            heldWeaponId: heldEntry?.itemId ?? null,
            wFlags: heldEntry && !ITEMS[heldEntry.itemId]?.melee ? computeWeaponVisualFlags(heldEntry, false, false) : 0,
            armorId: prof.equipment.armor?.itemId ?? null,
            helmetId: prof.equipment.helmet?.itemId ?? null,
            backpackGearId: prof.equipment.backpackGear?.itemId ?? null,
            nearInteract: pos.nearInteract,
          },
        ],
        claimableProfiles: [],
      },
      myProfile: cloneProfile(prof),
      lastRaidSummary: this.lastRaidSummary,
    };
    this.emitSnapshot(snap);
  }

  onSnapshot(fn: (snap: SimSnapshot) => void): () => void {
    this.snapListeners.add(fn);
    return () => this.snapListeners.delete(fn);
  }

  onEvents(fn: (events: SimEvent[]) => void): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  onStatus(fn: (s: TransportConnectionState, detail?: string) => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private emitSnapshot(snap: SimSnapshot): void {
    for (const fn of this.snapListeners) fn(snap);
  }

  private emitEvents(events: SimEvent[]): void {
    for (const fn of this.eventListeners) fn(events);
  }

  private emitStatus(s: TransportConnectionState, detail?: string): void {
    for (const fn of this.statusListeners) fn(s, detail);
  }

  getTelemetry(): Partial<TelemetryStats> {
    return {
      rttMs: 0,
      jitterMs: 0,
      snapshotHz: 20,
      simStepMs: this.lastSimStepMs,
      modeLabel: 'SOLO WEB',
    };
  }
}

export class WsClientTransport implements SessionTransport {
  private ws: WebSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private snapListeners = new Set<(snap: SimSnapshot) => void>();
  private eventListeners = new Set<(events: SimEvent[]) => void>();
  private statusListeners = new Set<(s: TransportConnectionState, detail?: string) => void>();

  private myPlayerId = 0;
  private rttMs = 0;
  private jitterMs = 0;
  private lastRtt = 0;
  private snapCount = 0;
  private snapHz = 0;
  private lastHzTime = performance.now();

  // Bandwidth caches for delta lobby/raid snapshots
  private cachedBaseState: BaseState | null = null;
  private cachedProfile: PlayerProfile | null = null;
  private cachedContainers = new Map<number, ContainerSnapshot>();
  private cachedTileDiffs = new Map<number, TileKind>();

  // Client-side prediction state
  private pendingInputs: ClientInputCmd[] = [];
  private predX = 0;
  private predY = 0;
  private predInited = false;
  private predPhase: MatchPhase | null = null;
  private predBaseMap = buildBaseHubMap([]);
  private predBaseRubbleKey = '';
  private predDistrictMapTiles: Uint8Array | null = null;
  private predRaidKey = '';

  constructor(
    public readonly mode: 'LAN_WEB' | 'ELECTRON_HOST' | 'ELECTRON_CLIENT',
    private wsUrl: string,
    private pin: string,
    private playerToken: string,
    private playerName: string,
  ) {}

  async connect(): Promise<void> {
    this.emitStatus('connecting');
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            t: 'hello',
            protocolVersion: PROTOCOL_VERSION,
            contentHash: CONTENT_HASH,
            pin: this.pin,
            playerToken: this.playerToken,
            name: this.playerName,
          }),
        );
      };

      ws.onmessage = (ev) => {
        let msg: ServerWireMsg;
        try {
          msg = JSON.parse(String(ev.data)) as ServerWireMsg;
        } catch {
          return;
        }

        if (msg.t === 'welcome') {
          this.myPlayerId = msg.playerId;
          settled = true;
          this.emitStatus('connected');
          this.startPing();
          resolve();
          return;
        }

        if (msg.t === 'reject') {
          this.emitStatus('error', msg.reason);
          if (!settled) {
            settled = true;
            reject(new Error(msg.reason));
          }
          ws.close();
          return;
        }

        if (msg.t === 'pong') {
          const rtt = Math.max(0, Date.now() - msg.sentAt);
          this.jitterMs = Math.round(Math.abs(rtt - this.lastRtt) * 0.4 + this.jitterMs * 0.6);
          this.lastRtt = rtt;
          this.rttMs = rtt;
          return;
        }

        if (msg.t === 'events') {
          for (const e of msg.events) {
            if (e.type === 'DOOR_TOGGLED') {
              this.cachedTileDiffs.set(e.ty * MAP_SIZE + e.tx, e.tile);
              if (this.predDistrictMapTiles) {
                this.predDistrictMapTiles[e.ty * MAP_SIZE + e.tx] = e.tile;
              }
            } else if (e.type === 'CONTAINER_UPDATED') {
              this.cachedContainers.set(e.container.id, e.container);
            }
          }
          for (const fn of this.eventListeners) fn(msg.events);
          return;
        }

        if (msg.t === 'snapshot') {
          this.snapCount++;
          const now = performance.now();
          if (now - this.lastHzTime >= 1000) {
            this.snapHz = this.snapCount;
            this.snapCount = 0;
            this.lastHzTime = now;
          }

          const hydrated = this.hydrateAndReconcile(msg);
          for (const fn of this.snapListeners) fn(hydrated);
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          this.emitStatus('error', 'Не удалось подключиться к хосту по сети.');
          reject(new Error('WebSocket connection error'));
        }
      };

      ws.onclose = () => {
        this.stopPing();
        if (settled) this.emitStatus('disconnected', 'Связь с хостом потеряна');
      };
    });
  }

  disconnect(): void {
    this.stopPing();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this.pendingInputs = [];
    this.predInited = false;
    this.emitStatus('disconnected');
  }

  sendInput(cmd: ClientInputCmd): void {
    if (!this.ws || this.ws.readyState !== 1) return;
    this.pendingInputs.push(cmd);
    if (this.pendingInputs.length > 40) this.pendingInputs.shift();
    this.ws.send(JSON.stringify(cmd));
  }

  sendAction(action: ClientActionMsg): void {
    if (!this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify(action));
  }

  private hydrateAndReconcile(snap: SimSnapshot): SimSnapshot {
    if (snap.myProfile) this.cachedProfile = snap.myProfile;
    if (snap.lobby?.baseState) {
      this.cachedBaseState = snap.lobby.baseState;
      const key = [...snap.lobby.baseState.rubbleCleared].sort().join(',');
      if (key !== this.predBaseRubbleKey) {
        this.predBaseRubbleKey = key;
        applyBaseRubbleToTiles(this.predBaseMap.tiles, snap.lobby.baseState.rubbleCleared);
      }
    }

    if (snap.phase === 'RAID_ACTIVE') {
      const rKey = `${snap.districtId}:${snap.raidSeed}:${snap.extraExtractUnlocked ? 1 : 0}`;
      if (rKey !== this.predRaidKey) {
        this.predRaidKey = rKey;
        this.predDistrictMapTiles = new Uint8Array(
          buildDistrictMap(snap.districtId, snap.raidSeed, snap.extraExtractUnlocked).tiles,
        );
        this.cachedTileDiffs.clear();
        this.cachedContainers.clear();
      }
      if (snap.full) {
        this.cachedTileDiffs.clear();
        for (const [idx, tile] of snap.tileDiffs) {
          this.cachedTileDiffs.set(idx, tile);
          if (this.predDistrictMapTiles && idx >= 0 && idx < this.predDistrictMapTiles.length) {
            this.predDistrictMapTiles[idx] = tile;
          }
        }
        this.cachedContainers.clear();
        for (const c of snap.containers) this.cachedContainers.set(c.id, c);
      }
    }

    // Reconcile pending inputs for local player
    this.pendingInputs = this.pendingInputs.filter((c) => c.inputSeq > snap.ackInputSeq);
    if (snap.phase !== this.predPhase) {
      this.predPhase = snap.phase;
      this.predInited = false;
      this.pendingInputs = [];
    }

    const hydrated: SimSnapshot = {
      ...snap,
      myProfile: snap.myProfile ?? this.cachedProfile,
      containers: snap.phase === 'RAID_ACTIVE' ? [...this.cachedContainers.values()] : snap.containers,
      tileDiffs: snap.phase === 'RAID_ACTIVE' ? [...this.cachedTileDiffs.entries()] : snap.tileDiffs,
      lobby: snap.lobby
        ? {
            ...snap.lobby,
            baseState: snap.lobby.baseState ?? this.cachedBaseState,
          }
        : null,
    };

    const pid = snap.myPlayerId || this.myPlayerId;
    if (snap.phase === 'LOBBY_BASE' && hydrated.lobby) {
      const me = hydrated.lobby.players.find((p) => p.id === pid);
      if (me) {
        let rx = me.x;
        let ry = me.y;
        for (const cmd of this.pendingInputs) {
          const speed = cmd.mask & InputMask.SPRINT ? BASE_SPRINT_SPEED : BASE_WALK_SPEED;
          const res = stepPlayerMove(this.predBaseMap.tiles, rx, ry, cmd.moveX, cmd.moveY, speed, TICK_DT, PLAYER_RADIUS);
          rx = res.x;
          ry = res.y;
        }
        if (!this.predInited) {
          this.predX = rx;
          this.predY = ry;
          this.predInited = true;
        } else {
          const err = Math.hypot(rx - this.predX, ry - this.predY);
          if (err > PREDICT_SNAP_TOLERANCE_PX * 4) {
            this.predX = rx;
            this.predY = ry;
          } else {
            this.predX += (rx - this.predX) * 0.45;
            this.predY += (ry - this.predY) * 0.45;
          }
        }
      }
    } else if (snap.phase === 'RAID_ACTIVE' && this.predDistrictMapTiles) {
      const me = hydrated.players.find((p) => p.id === pid);
      if (me && (me.status === 'IN_RAID' || me.status === 'DOWNED')) {
        let rx = me.x;
        let ry = me.y;
        let st = me.stamina;
        for (const cmd of this.pendingInputs) {
          const mv = computePlayerMoveSpeed({
            baseMode: false,
            downed: me.status === 'DOWNED',
            sneaking: Boolean(cmd.mask & InputMask.SNEAK),
            wantsSprint: Boolean(cmd.mask & InputMask.SPRINT),
            stamina: st,
            staminaCooldownSec: 0,
            statusFlags: me.statusFlags,
          });
          if (mv.sprinting) st = Math.max(0, st - 22 * TICK_DT);
          const res = stepPlayerMove(
            this.predDistrictMapTiles,
            rx,
            ry,
            cmd.moveX,
            cmd.moveY,
            mv.speed,
            TICK_DT,
            PLAYER_RADIUS,
          );
          rx = res.x;
          ry = res.y;
        }
        if (!this.predInited) {
          this.predX = rx;
          this.predY = ry;
          this.predInited = true;
        } else {
          const err = Math.hypot(rx - this.predX, ry - this.predY);
          if (err > PREDICT_SNAP_TOLERANCE_PX * 3) {
            this.predX = rx;
            this.predY = ry;
          } else {
            this.predX += (rx - this.predX) * 0.45;
            this.predY += (ry - this.predY) * 0.45;
          }
        }
      }
    }

    return hydrated;
  }

  getPredictedPosition(): { x: number; y: number } | null {
    return this.predInited ? { x: this.predX, y: this.predY } : null;
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === 1) {
        this.ws.send(JSON.stringify({ t: 'ping', sentAt: Date.now() }));
      }
    }, 1500);
  }

  private stopPing(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  onSnapshot(fn: (snap: SimSnapshot) => void): () => void {
    this.snapListeners.add(fn);
    return () => this.snapListeners.delete(fn);
  }

  onEvents(fn: (events: SimEvent[]) => void): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  onStatus(fn: (s: TransportConnectionState, detail?: string) => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private emitStatus(s: TransportConnectionState, detail?: string): void {
    for (const fn of this.statusListeners) fn(s, detail);
  }

  getTelemetry(): Partial<TelemetryStats> {
    return {
      rttMs: this.rttMs,
      jitterMs: this.jitterMs,
      snapshotHz: this.snapHz,
      simStepMs: 0,
      modeLabel: this.mode === 'ELECTRON_HOST' ? 'LAN ХОСТ' : this.mode === 'ELECTRON_CLIENT' ? 'LAN КЛИЕНТ' : 'LAN WEB',
    };
  }
}
