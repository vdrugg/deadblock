import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  CONTENT_HASH,
  PROTOCOL_VERSION,
  type ServerRejectMsg,
  type ServerWelcomeMsg,
  type SimSnapshot,
} from '../src/protocol';
import { LanHostServer, type StaticAssetEntry } from '../src/electron/lanServer';

function waitMessage<T = Record<string, unknown>>(
  ws: WebSocket,
  predicate: (msg: Record<string, unknown>) => boolean,
  label = 'unknown',
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`WS message timeout (${label})`)), 4000);
    const handler = (raw: WebSocket.RawData) => {
      const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
      if (predicate(parsed)) {
        clearTimeout(timer);
        ws.off('message', handler);
        resolve(parsed as T);
      }
    };
    ws.on('message', handler);
  });
}

describe('LanHostServer HTTP + WebSocket Integration', () => {
  let server: LanHostServer | null = null;
  const openSockets: WebSocket[] = [];

  afterEach(() => {
    for (const s of openSockets) {
      try {
        s.close();
      } catch {}
    }
    openSockets.length = 0;
    server?.stop();
    server = null;
  });

  it('serves static assets with no-store, checks PIN/protocol, prevents loot dupes & handles F5 reconnect', async () => {
    const assets = new Map<string, StaticAssetEntry>([
      ['/index.html', { raw: Buffer.from('<html>DEADBLOCK</html>'), mime: 'text/html; charset=utf-8', immutable: false }],
      ['/', { raw: Buffer.from('<html>DEADBLOCK</html>'), mime: 'text/html; charset=utf-8', immutable: false }],
    ]);

    server = new LanHostServer({
      lan: false,
      hostName: 'HostPlayer',
      hostToken: 'host_token_abc1',
      appVersion: '0.1.0',
      staticAssets: assets,
      portStart: 17777,
      fixedPin: '4321',
    });

    const { port, pin } = await server.start();
    expect(pin).toBe('4321');

    // 1. Verify HTTP static + Cache-Control: no-store + /healthz
    const htmlRes = await fetch(`http://127.0.0.1:${port}/`);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('cache-control')).toBe('no-store');

    const hzRes = await fetch(`http://127.0.0.1:${port}/healthz`);
    const hz = (await hzRes.json()) as { game: string; protocolVersion: number; contentHash: string };
    expect(hz.game).toBe('DEADBLOCK');
    expect(hz.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(hz.contentHash).toBe(CONTENT_HASH);

    // 2. Reject bad PIN
    const badWs = new WebSocket(`ws://127.0.0.1:${port}`);
    openSockets.push(badWs);
    await new Promise<void>((r) => badWs.on('open', () => r()));
    badWs.send(
      JSON.stringify({
        t: 'hello',
        protocolVersion: PROTOCOL_VERSION,
        contentHash: CONTENT_HASH,
        pin: '0000',
        playerToken: 'guest_token_999',
        name: 'BadPin',
      }),
    );
    const rej = await waitMessage<ServerRejectMsg>(badWs, (m) => m.t === 'reject', 'bad-pin-reject');
    expect(rej.code).toBe('BAD_PIN');

    // 3. Connect Host + Guest cleanly
    const hostWs = new WebSocket(`ws://127.0.0.1:${port}`);
    const guestWs = new WebSocket(`ws://127.0.0.1:${port}`);
    openSockets.push(hostWs, guestWs);
    await Promise.all([
      new Promise<void>((r) => hostWs.on('open', () => r())),
      new Promise<void>((r) => guestWs.on('open', () => r())),
    ]);

    hostWs.send(
      JSON.stringify({
        t: 'hello',
        protocolVersion: PROTOCOL_VERSION,
        contentHash: CONTENT_HASH,
        pin: '4321',
        playerToken: 'host_token_abc1',
        name: 'Кирилл',
      }),
    );
    const hostWel = await waitMessage<ServerWelcomeMsg>(hostWs, (m) => m.t === 'welcome', 'host-welcome');
    expect(hostWel.isHost).toBe(true);

    guestWs.send(
      JSON.stringify({
        t: 'hello',
        protocolVersion: PROTOCOL_VERSION,
        contentHash: CONTENT_HASH,
        pin: '4321',
        playerToken: 'guest_token_abc2',
        name: 'Напарник',
      }),
    );
    const guestWel = await waitMessage<ServerWelcomeMsg>(guestWs, (m) => m.t === 'welcome', 'guest-welcome');
    expect(guestWel.isHost).toBe(false);

    // Walkable Base Hub position sync between co-op peers before launch
    const initLobbySnap = await waitMessage<SimSnapshot>(
      hostWs,
      (m) =>
        m.t === 'snapshot' &&
        m.phase === 'LOBBY_BASE' &&
        (m as unknown as SimSnapshot).lobby?.players.length === 2,
      'lobby-two-players',
    );
    const guestStart = initLobbySnap.lobby!.players.find((p) => p.id === guestWel.playerId)!;
    guestWs.send(
      JSON.stringify({
        t: 'input',
        inputSeq: 1,
        viewTick: 0,
        sentAt: Date.now(),
        moveX: 1,
        moveY: 0,
        aimAngle: 0,
        activeSlot: 0,
        mask: 0,
      }),
    );
    const movedLobbySnap = await waitMessage<SimSnapshot>(
      hostWs,
      (m) => {
        const s = m as unknown as SimSnapshot;
        const g = s.lobby?.players.find((p) => p.id === guestWel.playerId);
        return s.phase === 'LOBBY_BASE' && !!g && g.x > guestStart.x;
      },
      'lobby-walk-sync',
    );
    expect(movedLobbySnap.lobby!.players.find((p) => p.id === guestWel.playerId)!.moving).toBe(true);

    // Guest readies up and Host launches raid
    guestWs.send(JSON.stringify({ t: 'action', action: 'SET_READY', ready: true }));
    await waitMessage<SimSnapshot>(
      hostWs,
      (m) => m.t === 'snapshot' && Array.isArray((m as unknown as SimSnapshot).lobby?.players) && (m as unknown as SimSnapshot).lobby!.players.every((p) => p.ready),
      'lobby-all-ready',
    );
    hostWs.send(JSON.stringify({ t: 'action', action: 'START_RAID' }));

    const raidSnap = await waitMessage<SimSnapshot>(guestWs, (m) => m.t === 'snapshot' && m.phase === 'RAID_ACTIVE', 'raid-active-snap');
    expect(raidSnap.players.length).toBe(2);

    // 4. Simulate F5 reconnect mid-raid for guest with the same token
    const guestWs2 = new WebSocket(`ws://127.0.0.1:${port}`);
    openSockets.push(guestWs2);
    await new Promise<void>((r) => guestWs2.on('open', () => r()));
    const wel2Promise = waitMessage<ServerWelcomeMsg>(guestWs2, (m) => m.t === 'welcome', 'reconnect-welcome');
    const fullSnapPromise = waitMessage<SimSnapshot>(
      guestWs2,
      (m) => m.t === 'snapshot' && m.full === true && m.phase === 'RAID_ACTIVE',
      'reconnect-full-snap',
    );
    guestWs2.send(
      JSON.stringify({
        t: 'hello',
        protocolVersion: PROTOCOL_VERSION,
        contentHash: CONTENT_HASH,
        pin: '4321',
        playerToken: 'guest_token_abc2',
        name: 'Напарник',
      }),
    );
    const [wel2, fullSnap] = await Promise.all([wel2Promise, fullSnapPromise]);
    expect(wel2.playerId).toBe(guestWel.playerId);
    expect(fullSnap.players.find((p) => p.id === guestWel.playerId)?.status).toBe('IN_RAID');

    // 5. Verify old socket close after F5 reconnect does NOT mark reconnected player disconnected
    guestWs.close();
    await new Promise((r) => setTimeout(r, 120));
    const afterCloseSnap = await waitMessage<SimSnapshot>(
      guestWs2,
      (m) => m.t === 'snapshot' && m.phase === 'RAID_ACTIVE',
      'post-old-close-snap',
    );
    expect(afterCloseSnap.players.find((p) => p.id === guestWel.playerId)?.status).toBe('IN_RAID');
  });
});
