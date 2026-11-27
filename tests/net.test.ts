import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import {
  BASE_MODULES,
  CONTENT_HASH,
  PROTOCOL_VERSION,
  type ServerWireMsg,
  type SimSnapshot,
} from '../src/protocol';
import { LanHostServer } from '../src/electron/lanServer';
import { createDefaultSave } from '../src/sim';

function connectClient(
  port: number,
  pin: string,
  playerToken: string,
  name: string,
  overrideProto = PROTOCOL_VERSION,
): Promise<{ ws: WebSocket; msgs: ServerWireMsg[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const msgs: ServerWireMsg[] = [];
    ws.on('message', (data) => {
      const m = JSON.parse(data.toString('utf8')) as ServerWireMsg;
      msgs.push(m);
      if (m.t === 'welcome') resolve({ ws, msgs });
      if (m.t === 'reject') reject(new Error(`${m.code}:${m.reason}`));
    });
    ws.on('open', () => {
      ws.send(
        JSON.stringify({
          t: 'hello',
          protocolVersion: overrideProto,
          contentHash: CONTENT_HASH,
          pin,
          playerToken,
          name,
        }),
      );
    });
    ws.on('error', reject);
  });
}

describe('LAN Host Server protocol v3 & co-op sync', () => {
  const servers: LanHostServer[] = [];

  afterEach(() => {
    while (servers.length > 0) servers.pop()?.stop();
  });

  it('rejects wrong protocol version and wrong PIN', async () => {
    const srv = new LanHostServer({
      lan: false,
      hostName: 'Host',
      hostToken: 'host_tok_123',
      appVersion: '0.2.0',
      portStart: 18800,
      fixedPin: '4321',
    });
    servers.push(srv);
    const { port } = await srv.start();

    await expect(connectClient(port, '4321', 'guest_tok_1', 'Guest', PROTOCOL_VERSION + 1)).rejects.toThrow(
      'BAD_PROTOCOL',
    );
    await expect(connectClient(port, '9999', 'guest_tok_1', 'Guest')).rejects.toThrow('BAD_PIN');
  });

  it('runs 2-player walkable lobby with baseRev delta compression and host-only bunker wipe guard', async () => {
    const initial = createDefaultSave('host_tok_abc', 'Host');
    for (const k of (Object.keys(BASE_MODULES) as (keyof typeof BASE_MODULES)[]).slice(0, 4)) {
      initial.baseState.modules[k].level = 3;
    }
    initial.profiles.host_tok_abc.credits = 5000;

    const srv = new LanHostServer({
      lan: false,
      hostName: 'Host',
      hostToken: 'host_tok_abc',
      appVersion: '0.2.0',
      initialSave: initial,
      portStart: 18820,
      fixedPin: '1234',
    });
    servers.push(srv);
    const { port } = await srv.start();

    const hostCli = await connectClient(port, '1234', 'host_tok_abc', 'Host');
    const guestCli = await connectClient(port, '1234', 'guest_tok_xyz', 'Guest');

    // Guest cannot wipe shared host bunker
    guestCli.ws.send(
      JSON.stringify({
        t: 'action',
        action: 'TRIGGER_PRESTIGE',
        wipeBunker: true,
        totemId: 'totem_pack',
      }),
    );

    // Move host in bunker -> baseRev unchanged so walk snapshot omits heavy baseState
    hostCli.ws.send(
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

    await new Promise((r) => setTimeout(r, 140));
    const snaps = hostCli.msgs.filter((m): m is SimSnapshot => m.t === 'snapshot');
    expect(snaps.some((s) => s.phase === 'LOBBY_BASE' && s.lobby?.baseState === null)).toBe(true);
    const latestFullBase = [...snaps].reverse().find((s) => s.lobby?.baseState)?.lobby?.baseState;
    expect(latestFullBase?.modules.generator.level).toBe(3);

    // Guest readies and Host launches raid in checkpoint_01
    guestCli.ws.send(JSON.stringify({ t: 'action', action: 'SET_READY', ready: true }));
    hostCli.ws.send(JSON.stringify({ t: 'action', action: 'SELECT_DISTRICT', districtId: 'checkpoint_01' }));
    hostCli.ws.send(JSON.stringify({ t: 'action', action: 'START_RAID' }));

    await new Promise((r) => setTimeout(r, 150));
    const raidSnap = [...guestCli.msgs].reverse().find((m): m is SimSnapshot => m.t === 'snapshot' && m.phase === 'RAID_ACTIVE');
    expect(raidSnap).toBeDefined();
    expect(raidSnap?.districtId).toBe('checkpoint_01');
    expect(raidSnap?.players.length).toBe(2);

    hostCli.ws.close();
    guestCli.ws.close();
  });
});
