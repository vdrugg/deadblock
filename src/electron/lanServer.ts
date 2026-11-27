import { execFile } from 'node:child_process';
import { createSocket, type Socket as DgramSocket } from 'node:dgram';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  CONTENT_HASH,
  DEFAULT_RESPAWN_HP,
  DISTRICTS,
  ITEMS,
  PROTOCOL_VERSION,
  RECONNECT_GRACE_MS,
  TICK_MS,
  type ClientActionMsg,
  type ClientInputCmd,
  type DistrictId,
  type HealthzResponse,
  type LanBeaconGame,
  type LanInterfaceInfo,
  type MatchPhase,
  type RaidOutcomeDelta,
  type SaveEnvelope,
  type SimEvent,
  type SimSnapshot,
  validateActionMsg,
  validateHelloMsg,
  validateInputCmd,
} from '../protocol';
import {
  BaseHubSim,
  RaidEngine,
  applyBaseAction,
  buildRaidManifest,
  cloneProfile,
  computeWeaponVisualFlags,
  createDefaultSave,
  getOrCreateProfile,
  settlePlayerOutcome,
} from '../sim';
import type { AppLogger } from './logger';
import type { SaveStore } from './saveStore';

export const DEFAULT_PORT = 7777;
export const DISCOVERY_PORT = 47800;
const BEACON_PROTOCOL = 'DEADBLOCK/1';

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

export interface StaticAssetEntry {
  raw: Buffer;
  mime: string;
  immutable: boolean;
}

export function loadStaticAssetsFromDir(distDir: string): Map<string, StaticAssetEntry> {
  const map = new Map<string, StaticAssetEntry>();
  if (!existsSync(distDir)) return map;

  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const urlPath = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(full, urlPath);
      } else {
        const ext = extname(entry.name).toLowerCase();
        const mime = MIME_MAP[ext] ?? 'application/octet-stream';
        const raw = readFileSync(full);
        const immutable = urlPath.startsWith('/assets/');
        map.set(urlPath, { raw, mime, immutable });
      }
    }
  };
  walk(distDir, '');
  const index = map.get('/index.html');
  if (index) map.set('/', index);
  return map;
}

export function rankLocalInterfaces(): LanInterfaceInfo[] {
  const ifs = networkInterfaces();
  const out: LanInterfaceInfo[] = [];

  for (const [name, addrs] of Object.entries(ifs)) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const lower = name.toLowerCase();
      let kind: LanInterfaceInfo['kind'] = 'ethernet';
      if (a.address === '192.168.137.1' || lower.includes('local area connection*')) {
        kind = 'hotspot';
      } else if (
        a.address.startsWith('169.254.') ||
        a.address.startsWith('172.24.') ||
        lower.includes('wsl') ||
        lower.includes('vethernet') ||
        lower.includes('hyper-v') ||
        lower.includes('docker') ||
        lower.includes('virtualbox') ||
        lower.includes('vmware') ||
        lower.includes('вирт') ||
        lower.includes('loopback')
      ) {
        kind = 'virtual';
      } else if (
        lower.includes('radmin') ||
        lower.includes('hamachi') ||
        lower.includes('zerotier') ||
        lower.includes('tailscale') ||
        lower.includes('wireguard')
      ) {
        kind = 'vpn';
      } else if (lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('wlan') || lower.includes('беспровод')) {
        kind = 'wifi';
      }

      const kindLabel =
        kind === 'hotspot'
          ? 'Хотспот'
          : kind === 'wifi'
            ? 'Wi-Fi'
            : kind === 'ethernet'
              ? 'Кабель'
              : kind === 'vpn'
                ? 'VPN'
                : 'Вирт.';
      out.push({
        name,
        address: a.address,
        netmask: a.netmask,
        kind,
        label: `[${kindLabel}] ${a.address} (${name})`,
      });
    }
  }

  const order: Record<LanInterfaceInfo['kind'], number> = {
    hotspot: 0,
    wifi: 1,
    ethernet: 2,
    vpn: 3,
    virtual: 4,
  };
  out.sort((a, b) => order[a.kind] - order[b.kind]);
  return out;
}

export function checkWindowsFirewallProfile(): Promise<{ isPublic: boolean; profileName: string }> {
  if (process.platform !== 'win32') return Promise.resolve({ isPublic: false, profileName: 'N/A' });
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', '(Get-NetConnectionProfile | Select-Object -ExpandProperty NetworkCategory) -join ","'],
      { timeout: 1500 },
      (err, stdout) => {
        if (err) {
          resolve({ isPublic: false, profileName: 'Unknown' });
          return;
        }
        const raw = String(stdout || '').trim();
        resolve({ isPublic: raw.toLowerCase().includes('public'), profileName: raw || 'Private' });
      },
    );
  });
}

function subnetBroadcast(ip: string, mask: string): string {
  const ipParts = ip.split('.').map(Number);
  const maskParts = mask.split('.').map(Number);
  if (ipParts.length !== 4 || maskParts.length !== 4) return '255.255.255.255';
  return ipParts.map((b, i) => (b | (~maskParts[i] & 255)) & 255).join('.');
}

interface ClientSlot {
  id: number;
  token: string;
  name: string;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  ws: WebSocket | null;
  msgTokens: number;
  lastTokenRefill: number;
  alive: boolean;
  disconnectedAt: number | null;
  needFullSync: boolean;
  lastLobbySeq: number;
  profileRev: number;
  lastSentProfileRev: number;
  lastSentBaseRev: number;
  lastSummary: SimSnapshot['lastRaidSummary'];
}

export interface LanServerOptions {
  lan: boolean;
  hostName: string;
  hostToken: string;
  appVersion: string;
  saveStore?: SaveStore;
  initialSave?: SaveEnvelope;
  staticAssets?: Map<string, StaticAssetEntry>;
  webDistDir?: string;
  logger?: AppLogger;
  portStart?: number;
  fixedPin?: string;
}

export class LanHostServer {
  private httpServer: Server | null = null;
  private wss: WebSocketServer | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private beaconTimer: ReturnType<typeof setInterval> | null = null;
  private beaconSockets: DgramSocket[] = [];
  private staticMap: Map<string, StaticAssetEntry>;
  private save: SaveEnvelope;
  private phase: MatchPhase = 'LOBBY_BASE';
  private districtId: DistrictId = 'suburb_01';
  private raid: RaidEngine | null = null;
  private baseHub = new BaseHubSim();
  private baseHubDirty = false;
  private baseRev = 1;
  private slots: ClientSlot[] = [];
  private nextPlayerId = 1;
  private failedPinCooldown = new Map<string, { fails: number; until: number }>();

  port = 0;
  readonly pin: string;

  constructor(private opts: LanServerOptions) {
    this.pin = opts.fixedPin ?? String(Math.floor(1000 + Math.random() * 9000));
    this.staticMap =
      opts.staticAssets ?? (opts.webDistDir ? loadStaticAssetsFromDir(opts.webDistDir) : new Map());
    if (opts.initialSave) {
      this.save = opts.initialSave;
      getOrCreateProfile(this.save, opts.hostToken, opts.hostName);
    } else if (opts.saveStore) {
      this.save = opts.saveStore.loadOrCreate(opts.hostToken, opts.hostName).save;
    } else {
      this.save = createDefaultSave(opts.hostToken, opts.hostName);
    }
    this.baseHub.syncRubble(this.save.baseState.rubbleCleared);
  }

  getPhase(): MatchPhase {
    return this.phase;
  }

  getHostToken(): string {
    return this.opts.hostToken;
  }

  hasActiveExternalPlayers(): boolean {
    return this.phase === 'RAID_ACTIVE' && this.slots.some((s) => !s.isHost && s.connected);
  }

  async start(): Promise<{ port: number; pin: string; urls: string[] }> {
    const startPort = this.opts.portStart ?? DEFAULT_PORT;
    const bindHost = this.opts.lan ? '0.0.0.0' : '127.0.0.1';

    this.wss = new WebSocketServer({ noServer: true, maxPayload: 16384 });
    this.wss.on('connection', (ws, req) => this.handleWsConnection(ws, req));

    this.port = await new Promise<number>((resolve, reject) => {
      const tryListen = (port: number, left: number) => {
        const srv = createServer((req, res) => this.handleHttp(req, res));
        srv.on('upgrade', (req, socket, head) => {
          if (!this.wss || this.wss.clients.size >= 8) {
            socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
            socket.destroy();
            return;
          }
          this.wss.handleUpgrade(req, socket, head, (ws) => {
            this.wss!.emit('connection', ws, req);
          });
        });
        srv.once('error', (err: NodeJS.ErrnoException) => {
          if (err.code === 'EADDRINUSE' && left > 0) {
            tryListen(port + 1, left - 1);
          } else {
            reject(err);
          }
        });
        srv.listen(port, bindHost, () => {
          this.httpServer = srv;
          resolve(port);
        });
      };
      tryListen(startPort, 8);
    });

    this.tickTimer = setInterval(() => this.onTick(), TICK_MS);
    this.pingTimer = setInterval(() => this.checkHeartbeats(), 2000);
    if (this.opts.lan) this.startUdpBeacons();

    const ips = rankLocalInterfaces().filter((n) => n.kind !== 'virtual').map((n) => n.address);
    const urls = ips.map((ip) => `http://${ip}:${this.port}/?pin=${this.pin}`);
    this.opts.logger?.log('INFO', 'LAN server started', { port: this.port, lan: this.opts.lan, urls });
    return { port: this.port, pin: this.pin, urls };
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.beaconTimer) clearInterval(this.beaconTimer);
    this.tickTimer = null;
    this.pingTimer = null;
    this.beaconTimer = null;

    for (const s of this.beaconSockets) {
      try {
        s.close();
      } catch {}
    }
    this.beaconSockets = [];

    if (this.raid && this.phase === 'RAID_ACTIVE') {
      this.raid.forceFinishAbandoned();
      this.raid = null;
      this.phase = 'LOBBY_BASE';
    }
    try {
      this.opts.saveStore?.write(this.save);
    } catch {}

    if (this.wss) {
      for (const c of this.wss.clients) {
        try {
          c.close();
        } catch {}
      }
      this.wss.close();
      this.wss = null;
    }
    if (this.httpServer) {
      try {
        this.httpServer.close();
      } catch {}
      this.httpServer = null;
    }
  }

  private handleHttp(req: IncomingMessage, res: ServerResponse): void {
    const rawUrl = (req.url || '/').split('?')[0];
    if (rawUrl === '/healthz') {
      const body: HealthzResponse = {
        game: 'DEADBLOCK',
        version: this.opts.appVersion,
        protocolVersion: PROTOCOL_VERSION,
        contentHash: CONTENT_HASH,
        phase: this.phase,
        players: this.slots.filter((s) => s.connected).length,
        maxPlayers: 4,
      };
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify(body));
      return;
    }

    const asset = this.staticMap.get(rawUrl) ?? (rawUrl === '/' ? this.staticMap.get('/index.html') : undefined);
    if (!asset) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    res.writeHead(200, {
      'Content-Type': asset.mime,
      'Cache-Control': asset.immutable ? 'public, max-age=31536000, immutable' : 'no-store',
    });
    res.end(asset.raw);
  }

  private handleWsConnection(ws: WebSocket, req: IncomingMessage): void {
    const ip = req.socket.remoteAddress || 'unknown';
    let slot: ClientSlot | null = null;
    let helloDone = false;

    const helloTimer = setTimeout(() => {
      if (!helloDone) {
        ws.close(1008, 'Hello timeout');
      }
    }, 3000);

    ws.on('pong', () => {
      if (slot) slot.alive = true;
    });

    ws.on('message', (data) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(data));
      } catch {
        return;
      }

      if (!helloDone) {
        const hello = validateHelloMsg(parsed);
        if (!hello) {
          ws.send(JSON.stringify({ t: 'reject', code: 'BAD_HELLO', reason: 'Некорректное рукопожатие' }));
          ws.close();
          return;
        }
        clearTimeout(helloTimer);

        if (hello.protocolVersion !== PROTOCOL_VERSION || hello.contentHash !== CONTENT_HASH) {
          ws.send(
            JSON.stringify({
              t: 'reject',
              code: 'BAD_PROTOCOL',
              reason: `Несовпадение версий: у вас v${hello.protocolVersion} (${hello.contentHash}), на хосте v${PROTOCOL_VERSION} (${CONTENT_HASH}).`,
            }),
          );
          ws.close();
          return;
        }

        const isLoopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
        if (!isLoopback || hello.playerToken !== this.opts.hostToken) {
          const cd = this.failedPinCooldown.get(ip);
          if (cd && Date.now() < cd.until) {
            ws.send(JSON.stringify({ t: 'reject', code: 'BAD_PIN', reason: 'Слишком много неверных попыток PIN. Подождите 3 с.' }));
            ws.close();
            return;
          }
          if (hello.pin !== this.pin) {
            const fails = (cd?.fails ?? 0) + 1;
            this.failedPinCooldown.set(ip, { fails, until: fails >= 3 ? Date.now() + 3000 : 0 });
            ws.send(JSON.stringify({ t: 'reject', code: 'BAD_PIN', reason: 'Неверный PIN комнаты.' }));
            ws.close();
            return;
          }
          this.failedPinCooldown.delete(ip);
        }

        const existing = this.slots.find((s) => s.token === hello.playerToken);
        if (existing) {
          if (existing.ws && existing.ws !== ws) {
            try {
              existing.ws.close(1000, 'Replaced by reconnect');
            } catch {}
          }
          slot = existing;
          slot.name = hello.name;
          slot.ws = ws;
          slot.connected = true;
          slot.alive = true;
          slot.disconnectedAt = null;
          slot.needFullSync = true;
          slot.lastSentBaseRev = 0;
          slot.lastSentProfileRev = 0;
          this.raid?.setPlayerDisconnected(slot.id, false);
        } else {
          if (this.phase !== 'LOBBY_BASE') {
            ws.send(JSON.stringify({ t: 'reject', code: 'RAID_LOCKED', reason: 'Рейд уже идёт. Подождите возвращения отряда на базу.' }));
            ws.close();
            return;
          }
          if (this.slots.length >= 4) {
            ws.send(JSON.stringify({ t: 'reject', code: 'LOBBY_FULL', reason: 'Лобби заполнено (4/4).' }));
            ws.close();
            return;
          }
          const isHost = hello.playerToken === this.opts.hostToken;
          slot = {
            id: this.nextPlayerId++,
            token: hello.playerToken,
            name: hello.name,
            isHost,
            ready: isHost,
            connected: true,
            ws,
            msgTokens: 60,
            lastTokenRefill: Date.now(),
            alive: true,
            disconnectedAt: null,
            needFullSync: true,
            lastLobbySeq: 0,
            profileRev: 1,
            lastSentProfileRev: 0,
            lastSentBaseRev: 0,
            lastSummary: null,
          };
          this.slots.push(slot);
          getOrCreateProfile(this.save, slot.token, slot.name);
        }

        helloDone = true;
        ws.send(
          JSON.stringify({
            t: 'welcome',
            protocolVersion: PROTOCOL_VERSION,
            contentHash: CONTENT_HASH,
            playerId: slot.id,
            playerToken: slot.token,
            isHost: slot.isHost,
          }),
        );
        this.broadcastSnapshots(false);
        return;
      }

      if (!slot) return;

      // Token-bucket rate limit (handles 144Hz monitors cleanly, blocks DoS >150 msg/s)
      const now = Date.now();
      const elapsedSec = (now - slot.lastTokenRefill) / 1000;
      slot.lastTokenRefill = now;
      slot.msgTokens = Math.min(100, slot.msgTokens + elapsedSec * 65);
      if (slot.msgTokens < 1) {
        if (slot.msgTokens < -40) {
          ws.close(1008, 'Rate limit exceeded');
        }
        return;
      }
      slot.msgTokens -= 1;

      const msgObj = parsed as { t?: string; sentAt?: number };
      if (msgObj.t === 'ping') {
        ws.send(JSON.stringify({ t: 'pong', sentAt: Number(msgObj.sentAt || 0) }));
        return;
      }

      const cmd = validateInputCmd(parsed);
      if (cmd && this.raid && this.phase === 'RAID_ACTIVE') {
        this.raid.submitInput(slot.id, cmd);
        return;
      }
      if (cmd && this.phase === 'LOBBY_BASE') {
        const prof = getOrCreateProfile(this.save, slot.token, slot.name);
        const mods = this.save.baseState.modules;
        const rangeAllowed = !mods.shooting_range.destroyed && mods.shooting_range.level > 0;
        const equippedGun =
          cmd.activeSlot === 0 ? prof.equipment.primary : cmd.activeSlot === 1 ? prof.equipment.secondary : null;
        const hubEvents: SimEvent[] = [];
        this.baseHub.stepPlayer(slot.id, cmd, rangeAllowed, equippedGun, (ev) => hubEvents.push(ev));
        slot.lastLobbySeq = cmd.inputSeq;
        this.baseHubDirty = true;
        if (hubEvents.length > 0) {
          const payload = JSON.stringify({ t: 'events', events: hubEvents });
          for (const s of this.slots) {
            if (s.connected && s.ws && s.ws.readyState === 1) s.ws.send(payload);
          }
        }
        return;
      }

      const action = validateActionMsg(parsed);
      if (action) {
        this.handleClientAction(slot, action);
      }
    });

    ws.on('close', () => {
      clearTimeout(helloTimer);
      if (!slot || slot.ws !== ws) return; // Prevents F5 reconnect close race!
      slot.connected = false;
      slot.ws = null;
      slot.disconnectedAt = Date.now();
      if (this.phase === 'LOBBY_BASE') {
        if (!slot.isHost) {
          this.baseHub.removePlayer(slot.id);
          this.slots = this.slots.filter((s) => s !== slot);
        }
        this.broadcastSnapshots(false);
      } else if (this.raid && this.phase === 'RAID_ACTIVE') {
        this.raid.setPlayerDisconnected(slot.id, true);
      }
    });
  }

  private handleClientAction(slot: ClientSlot, action: ClientActionMsg): void {
    if (action.action === 'SET_NAME') {
      slot.name = action.name;
      getOrCreateProfile(this.save, slot.token, slot.name);
      slot.profileRev++;
      this.broadcastSnapshots(false);
      return;
    }

    if (this.phase === 'RAID_ACTIVE' && this.raid) {
      this.raid.applyAction(slot.id, action);
      this.flushRaidEvents();
      this.broadcastSnapshots(false);
      return;
    }

    if (this.phase !== 'LOBBY_BASE') return;

    if (action.action === 'SELECT_DISTRICT') {
      if (!slot.isHost) return;
      this.districtId = action.districtId;
      this.broadcastSnapshots(false);
      return;
    }

    if (action.action === 'SET_READY') {
      slot.ready = action.ready;
      this.broadcastSnapshots(false);
      return;
    }

    if (action.action === 'START_RAID') {
      if (!slot.isHost) return;
      if (!this.slots.every((s) => s.ready || !s.connected)) return;
      this.launchRaid();
      return;
    }

    if (action.action === 'TRIGGER_PRESTIGE' && !slot.isHost && action.wipeBunker) {
      if (slot.ws?.readyState === 1) {
        const ev: SimEvent = {
          seq: Date.now(),
          tick: 0,
          type: 'TOAST',
          text: 'Только хост может сбросить общий бункер.',
          tone: 'warn',
        };
        slot.ws.send(JSON.stringify({ t: 'events', events: [ev] }));
      }
      return;
    }

    const res = applyBaseAction(this.save, slot.token, action);
    if (res.ok) {
      this.baseRev++;
      slot.profileRev++;
      if (action.action === 'TRIGGER_PRESTIGE') {
        for (const s of this.slots) s.profileRev++;
      }
      this.baseHub.syncRubble(this.save.baseState.rubbleCleared);
    }
    try {
      this.opts.saveStore?.write(this.save);
    } catch {}
    if (res.message && slot.ws?.readyState === 1) {
      const ev: SimEvent = {
        seq: Date.now(),
        tick: 0,
        type: 'TOAST',
        text: res.message,
        tone: res.ok ? 'ok' : 'warn',
      };
      slot.ws.send(JSON.stringify({ t: 'events', events: [ev] }));
    }
    this.broadcastSnapshots(false);
  }

  private launchRaid(): void {
    for (const s of this.slots) s.lastSummary = null;
    const activeSlots = this.slots.filter((s) => s.connected);
    const seed = (Date.now() ^ 0x9e3779b9) >>> 0;
    const manifest = buildRaidManifest(
      this.save,
      this.districtId,
      activeSlots.map((s) => ({ id: s.id, token: s.token, name: s.name })),
      seed,
      `raid_${Date.now()}`,
    );
    try {
      this.opts.saveStore?.write(this.save);
    } catch {}

    this.raid = new RaidEngine(manifest, {
      onPlayerSettled: (delta: RaidOutcomeDelta) => {
        const gained = settlePlayerOutcome(this.save, delta);
        this.baseRev++;
        try {
          this.opts.saveStore?.write(this.save);
        } catch {}
        const s = this.slots.find((x) => x.token === delta.token);
        if (s) {
          s.profileRev++;
          s.lastSummary = {
            extracted: delta.extracted,
            kills: delta.kills,
            bossKills: delta.bossKills,
            lootGained: gained,
            reason: delta.extracted ? 'Успешная эвакуация' : 'Погиб в рейде',
          };
        }
        return gained;
      },
      onRaidFinished: () => {
        this.raid = null;
        this.phase = 'LOBBY_BASE';
        this.baseRev++;
        this.baseHub.syncRubble(this.save.baseState.rubbleCleared);
        for (const s of this.slots) {
          s.ready = s.isHost;
          s.needFullSync = true;
          s.profileRev++;
          s.lastSentBaseRev = 0;
          s.lastSentProfileRev = 0;
        }
        this.slots = this.slots.filter((s) => s.connected || s.isHost);
        this.broadcastSnapshots(true);
      },
    });
    this.phase = 'RAID_ACTIVE';
    this.broadcastSnapshots(true);
  }

  private onTick(): void {
    if (this.phase === 'LOBBY_BASE') {
      if (this.baseHubDirty) {
        this.baseHubDirty = false;
        this.broadcastSnapshots(false);
      }
      return;
    }
    if (this.phase !== 'RAID_ACTIVE' || !this.raid) return;

    // Expire 90-second disconnect grace
    const now = Date.now();
    for (const s of this.slots) {
      if (!s.connected && s.disconnectedAt && now - s.disconnectedAt > RECONNECT_GRACE_MS) {
        const rp = this.raid.players.find((p) => p.id === s.id);
        if (rp && !rp.settled) {
          rp.status = 'DEAD_SPECTATING';
          rp.settled = true;
          settlePlayerOutcome(this.save, {
            token: rp.token,
            districtId: this.districtId,
            extracted: false,
            hpAfter: DEFAULT_RESPAWN_HP,
            kills: rp.kills,
            killsByKind: rp.killsByKind,
            bossKills: rp.bossKills,
            survivedSurge: false,
            traumaAfter: { bleed: 0, fracture: false, radiation: 0, hunger: 65, thirst: 65 },
            finalProfile: cloneProfile(rp.profile),
          });
          s.profileRev++;
          this.baseRev++;
          try {
            this.opts.saveStore?.write(this.save);
          } catch {}
        }
      }
    }

    this.raid.step();
    this.flushRaidEvents();
    if (this.raid && this.phase === 'RAID_ACTIVE') {
      this.broadcastSnapshots(false);
    }
  }

  private flushRaidEvents(): void {
    if (!this.raid) return;
    const events = this.raid.drainEvents();
    if (events.length === 0) return;
    const payload = JSON.stringify({ t: 'events', events });
    for (const s of this.slots) {
      if (s.connected && s.ws && s.ws.readyState === 1) {
        s.ws.send(payload);
      }
    }
  }

  private broadcastSnapshots(forceFull: boolean): void {
    for (const s of this.slots) {
      if (!s.connected || !s.ws || s.ws.readyState !== 1) continue;
      const isFull = forceFull || s.needFullSync;
      // Backpressure snapshot shedding (never drops reliable SimEvents)
      if (!isFull && s.ws.bufferedAmount > 64 * 1024) continue;
      s.needFullSync = false;

      if (this.phase === 'RAID_ACTIVE' && this.raid) {
        const snap = this.raid.buildSnapshotForPlayer(s.id, isFull);
        s.ws.send(JSON.stringify(snap));
      } else {
        const snap = this.buildLobbySnapshot(s, isFull);
        s.ws.send(JSON.stringify(snap));
      }
    }
  }

  private buildLobbySnapshot(viewer: ClientSlot, forceFull: boolean): SimSnapshot {
    const prof = getOrCreateProfile(this.save, viewer.token, viewer.name);
    const activeTokens = new Set(this.slots.map((s) => s.token));
    const claimableProfiles = Object.values(this.save.profiles)
      .filter((p) => !activeTokens.has(p.token))
      .map((p) => ({
        token: p.token,
        name: p.name,
        gearCount: p.backpack.filter(Boolean).length + (p.equipment.primary ? 1 : 0) + (p.equipment.armor ? 1 : 0),
      }));

    const sendBase = forceFull || this.baseRev !== viewer.lastSentBaseRev;
    const sendProfile = forceFull || viewer.profileRev !== viewer.lastSentProfileRev;
    if (sendBase) viewer.lastSentBaseRev = this.baseRev;
    if (sendProfile) viewer.lastSentProfileRev = viewer.profileRev;

    return {
      t: 'snapshot',
      full: sendBase,
      tick: 0,
      serverTimeMs: Date.now(),
      echoSentAt: 0,
      phase: 'LOBBY_BASE',
      myPlayerId: viewer.id,
      ackInputSeq: viewer.lastLobbySeq,
      profileRev: viewer.profileRev,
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
        pin: this.pin,
        hostToken: this.opts.hostToken,
        baseRev: this.baseRev,
        baseState: sendBase ? this.save.baseState : null,
        players: this.slots.map((s, idx) => {
          const sp = this.save.profiles[s.token];
          const gearCount = sp
            ? sp.backpack.filter(Boolean).length + (sp.equipment.primary ? 1 : 0) + (sp.equipment.armor ? 1 : 0)
            : 0;
          const pos = this.baseHub.ensurePlayer(s.id, idx);
          const heldEntry = sp
            ? pos.activeSlot === 0
              ? sp.equipment.primary
              : pos.activeSlot === 1
                ? sp.equipment.secondary
                : sp.equipment.melee
            : null;
          return {
            id: s.id,
            token: s.token,
            name: s.name,
            ready: s.ready,
            isHost: s.isHost,
            hp: sp?.hp ?? 100,
            gearCount,
            connected: s.connected,
            x: Math.round(pos.x * 10) / 10,
            y: Math.round(pos.y * 10) / 10,
            aimAngle: Math.round(pos.aimAngle * 100) / 100,
            moving: pos.moving,
            heldWeaponId: heldEntry?.itemId ?? null,
            wFlags: heldEntry && !ITEMS[heldEntry.itemId]?.melee ? computeWeaponVisualFlags(heldEntry, false, false) : 0,
            armorId: sp?.equipment.armor?.itemId ?? null,
            helmetId: sp?.equipment.helmet?.itemId ?? null,
            backpackGearId: sp?.equipment.backpackGear?.itemId ?? null,
            nearInteract: pos.nearInteract,
          };
        }),
        claimableProfiles,
      },
      myProfile: sendProfile ? cloneProfile(prof) : null,
      lastRaidSummary: viewer.lastSummary,
    };
  }

  private checkHeartbeats(): void {
    for (const s of this.slots) {
      if (!s.connected || !s.ws) continue;
      if (!s.alive) {
        try {
          s.ws.terminate();
        } catch {}
        continue;
      }
      s.alive = false;
      try {
        s.ws.ping();
      } catch {}
    }
  }

  private startUdpBeacons(): void {
    const nics = rankLocalInterfaces().filter((n) => n.kind !== 'virtual');
    for (const nic of nics) {
      try {
        const sock = createSocket({ type: 'udp4', reuseAddr: true });
        sock.on('error', (err) => {
          this.opts.logger?.log('WARN', 'UDP beacon socket error', { nic: nic.address, code: err.message });
        });
        sock.bind(0, nic.address, () => {
          try {
            sock.setBroadcast(true);
          } catch {}
        });
        this.beaconSockets.push(sock);
      } catch (err) {
        this.opts.logger?.log('WARN', 'UDP beacon bind failed', { nic: nic.address, err: String(err) });
      }
    }

    const broadcast = () => {
      const payload = Buffer.from(
        JSON.stringify({
          protocol: BEACON_PROTOCOL,
          port: this.port,
          hostName: this.opts.hostName,
          districtId: this.districtId,
          players: this.slots.filter((s) => s.connected).length,
          maxPlayers: 4,
          phase: this.phase,
          protocolVersion: PROTOCOL_VERSION,
        }),
      );
      for (let i = 0; i < this.beaconSockets.length && i < nics.length; i++) {
        const bAddr = subnetBroadcast(nics[i].address, nics[i].netmask);
        this.beaconSockets[i].send(payload, DISCOVERY_PORT, bAddr, (err) => {
          if (err) this.opts.logger?.log('WARN', 'UDP send failed', { addr: bAddr, code: err.message });
        });
      }
    };

    this.beaconTimer = setInterval(broadcast, 1200);
    setTimeout(broadcast, 80);
  }
}

export class LanDiscoveryClient {
  private sock: DgramSocket | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private games = new Map<string, LanBeaconGame>();

  constructor(private onUpdate: (games: LanBeaconGame[]) => void, private logger?: AppLogger) {}

  start(): void {
    if (this.sock) return;
    const sock = createSocket({ type: 'udp4', reuseAddr: true });
    sock.on('error', (err) => {
      this.logger?.log('WARN', 'UDP discover error', { err: err.message });
    });
    sock.on('message', (buf, rinfo) => {
      try {
        const info = JSON.parse(buf.toString('utf8')) as Partial<LanBeaconGame>;
        if (info.protocol !== BEACON_PROTOCOL || typeof info.port !== 'number') return;
        const key = `${rinfo.address}:${info.port}`;
        this.games.set(key, {
          protocol: BEACON_PROTOCOL,
          port: info.port,
          address: rinfo.address,
          hostName: String(info.hostName || 'Хост').slice(0, 20),
          districtId:
            typeof info.districtId === 'string' && info.districtId in DISTRICTS
              ? (info.districtId as DistrictId)
              : 'suburb_01',
          players: Number(info.players || 1),
          maxPlayers: 4,
          phase: info.phase ?? 'LOBBY_BASE',
          protocolVersion: Number(info.protocolVersion || 1),
          seen: Date.now(),
        });
      } catch {}
    });
    sock.bind(DISCOVERY_PORT, () => {
      try {
        sock.setBroadcast(true);
      } catch {}
    });
    this.sock = sock;
    this.timer = setInterval(() => {
      const now = Date.now();
      for (const [k, g] of this.games) {
        if (now - g.seen > 4000) this.games.delete(k);
      }
      this.onUpdate([...this.games.values()]);
    }, 800);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.sock) {
      try {
        this.sock.close();
      } catch {}
      this.sock = null;
    }
    this.games.clear();
  }
}

export type { ClientInputCmd };
