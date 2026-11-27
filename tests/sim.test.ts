import { describe, expect, it } from 'vitest';
import {
  InputMask,
  SCHEMA_VERSION,
  TileKind,
  computeContentHash,
  validateActionMsg,
  validateInputCmd,
  validateSaveEnvelope,
} from '../src/protocol';
import {
  BaseHubSim,
  RaidEngine,
  applyBaseAction,
  attenuatedSoundRadius,
  buildBaseHubMap,
  buildDistrictMap,
  buildRaidManifest,
  castRayGridDDA,
  countWallsBetween,
  createDefaultSave,
  createStarterProfile,
  recoverEscrowOnStartup,
  settlePlayerOutcome,
} from '../src/sim';

describe('Protocol & Save validation', () => {
  it('computes deterministic content hash and validates inputs safely', () => {
    expect(computeContentHash()).toMatch(/^[0-9a-f]{8}$/);
    expect(validateInputCmd({ t: 'input', inputSeq: 1, viewTick: 0, sentAt: 10, moveX: 5, moveY: 5, aimAngle: 0, activeSlot: 0, mask: 0 })?.moveX).toBeCloseTo(
      Math.SQRT1_2,
      3,
    );
    expect(validateInputCmd({ t: 'input', inputSeq: 1, viewTick: 0, sentAt: 10, moveX: Number.NaN, moveY: 0, aimAngle: 0, activeSlot: 0, mask: 0 })).toBeNull();
    expect(validateActionMsg({ t: 'action', action: 'CRAFT', recipeId: 'craft_bandage' })).not.toBeNull();
    expect(validateActionMsg({ t: 'action', action: 'CRAFT', recipeId: 'hack_item' })).toBeNull();
  });

  it('rejects future save schema versions without overwriting', () => {
    const res = validateSaveEnvelope({ schemaVersion: SCHEMA_VERSION + 1, updatedAt: 1, baseState: {}, profiles: {} });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('FUTURE_SCHEMA');
  });
});

describe('Vision, Maps & Sound attenuation', () => {
  it('generates valid 64x64 districts with props, lamps, doors, containers, extracts and beacon', () => {
    const sub = buildDistrictMap('suburb_01', 42, false);
    const clinic = buildDistrictMap('clinic_01', 42, false);
    const dep = buildDistrictMap('depot_01', 42, true);
    const cp = buildDistrictMap('checkpoint_01', 42, false);
    expect(sub.tiles.length).toBe(64 * 64);
    expect(sub.containers.length).toBe(12);
    expect(clinic.containers.length).toBe(14);
    expect(dep.containers.length).toBe(14);
    expect(cp.containers.length).toBe(14);
    expect(clinic.enemySpawns.some((s) => s.kind === 'runner')).toBe(true);
    expect(sub.props.length).toBeGreaterThan(5);
    expect(sub.streetLamps.length).toBeGreaterThan(0);
    expect(sub.extractCenters.filter((e) => !e.bonus).length).toBe(2);
    expect(dep.tiles.some((t) => t === TileKind.EXTRACT_ZONE)).toBe(true);
  });

  it('supports walkable BaseHubSim movement & station proximity detection', () => {
    const map = buildBaseHubMap();
    const hub = new BaseHubSim();
    const p = hub.ensurePlayer(1, 0);
    expect(p.x).toBeGreaterThan(0);
    const wb = map.stations.find((s) => s.id === 'workbench')!;
    expect(hub.findNearStation(wb.x + 8, wb.y)).toBe('workbench');
    expect(hub.findNearStation(wb.x + 120, wb.y)).toBeNull();
    hub.stepPlayer(1, {
      t: 'input',
      inputSeq: 1,
      viewTick: 0,
      sentAt: 10,
      moveX: 1,
      moveY: 0,
      aimAngle: 0,
      activeSlot: 0,
      mask: 0,
    });
    const after = hub.ensurePlayer(1, 0);
    expect(after.x).not.toBe(p.x);
    expect(after.moving).toBe(true);
  });

  it('halves sound radius per wall and stops DDA rays on walls but breaks windows', () => {
    const tiles = new Uint8Array(64 * 64);
    tiles[5 * 64 + 8] = TileKind.WALL_SOLID;
    tiles[5 * 64 + 10] = TileKind.WINDOW;
    expect(countWallsBetween(tiles, 4 * 16 + 8, 5 * 16 + 8, 9 * 16 + 8, 5 * 16 + 8)).toBe(1);
    expect(attenuatedSoundRadius(tiles, 4 * 16 + 8, 5 * 16 + 8, 9 * 16 + 8, 5 * 16 + 8, 200)).toBe(100);

    const ray = castRayGridDDA(tiles, 11 * 16 + 8, 5 * 16 + 8, Math.PI, 160, {
      stopOnBulletBlock: true,
      recordWindows: true,
    });
    expect(ray.hitWall).toBe(true);
    expect(ray.hitTx).toBe(8);
    expect(ray.brokenWindows).toEqual([{ tx: 10, ty: 5 }]);
  });
});

describe('BaseEngine crafting, upgrades & escrow recovery', () => {
  it('crafts items, upgrades stations, claims profiles, and recovers escrow', () => {
    const save = createDefaultSave('host_token_01', 'Кирилл');
    save.profiles['guest_old_01'] = createStarterProfile('guest_old_01', 'Друг');
    save.profiles['guest_old_01'].backpack[3] = { itemId: 'electronics', qty: 3 };

    const craftRes = applyBaseAction(save, 'host_token_01', { t: 'action', action: 'CRAFT', recipeId: 'craft_ammo_pistol' });
    expect(craftRes.ok).toBe(true);

    // Claim old guest profile under new token (e.g. changed Wi-Fi IP)
    save.profiles['guest_new_02'] = createStarterProfile('guest_new_02', 'Друг');
    const claim = applyBaseAction(save, 'guest_new_02', { t: 'action', action: 'CLAIM_PROFILE', oldToken: 'guest_old_01' });
    expect(claim.ok).toBe(true);
    expect(save.profiles['guest_old_01']).toBeUndefined();
    expect(save.profiles['guest_new_02'].backpack[3]?.itemId).toBe('electronics');

    // Escrow + immediate per-player settle + crash recovery
    const manifest = buildRaidManifest(
      save,
      'suburb_01',
      [
        { id: 1, token: 'host_token_01', name: 'Кирилл' },
        { id: 2, token: 'guest_new_02', name: 'Друг' },
      ],
      100,
      'raid-1',
    );
    expect(save.activeRaidEscrow).not.toBeNull();
    settlePlayerOutcome(save, {
      token: 'host_token_01',
      extracted: true,
      hpAfter: 90,
      kills: 2,
      finalProfile: manifest.players[0].profile,
    });
    expect(save.activeRaidEscrow?.settledTokens).toContain('host_token_01');
    // Host crashed before guest settled -> startup recovery restores guest's pre-raid profile cleanly
    const recovered = recoverEscrowOnStartup(save);
    expect(recovered).toBe(true);
    expect(save.activeRaidEscrow).toBeNull();
    expect(save.profiles['guest_new_02'].backpack[3]?.itemId).toBe('electronics');
  });
});

describe('RaidEngine gameplay, determinism & co-op states', () => {
  it('runs deterministically and handles shooting, looting, downed/echo and surge', () => {
    const save = createDefaultSave('p1_token_1234', 'P1');
    save.profiles['p2_token_1234'] = createStarterProfile('p2_token_1234', 'P2');
    const m1 = buildRaidManifest(
      save,
      'suburb_01',
      [
        { id: 1, token: 'p1_token_1234', name: 'P1' },
        { id: 2, token: 'p2_token_1234', name: 'P2' },
      ],
      777,
      'r1',
    );
    const e1 = new RaidEngine(m1);
    const e2 = new RaidEngine(m1);

    for (let t = 0; t < 40; t++) {
      e1.submitInput(1, { t: 'input', inputSeq: t + 1, viewTick: t, sentAt: t * 50, moveX: 1, moveY: -0.5, aimAngle: 0, activeSlot: 0, mask: 0 });
      e2.submitInput(1, { t: 'input', inputSeq: t + 1, viewTick: t, sentAt: t * 50, moveX: 1, moveY: -0.5, aimAngle: 0, activeSlot: 0, mask: 0 });
      e1.step();
      e2.step();
    }
    expect(e1.players[0].x).toBe(e2.players[0].x);
    expect(e1.players[0].y).toBe(e2.players[0].y);
    expect(e1.enemies[0].x).toBe(e2.enemies[0].x);

    // Test gunshot kills enemy in clear line of sight
    const p1 = e1.players[0];
    const target = e1.enemies[0];
    target.x = p1.x + 60;
    target.y = p1.y;
    target.hp = 20;
    // Advance 1 tick so enemyHistory records the positioned target
    e1.submitInput(1, { t: 'input', inputSeq: 49, viewTick: e1.tick, sentAt: 2450, moveX: 0, moveY: 0, aimAngle: 0, activeSlot: 0, mask: 0 });
    e1.step();
    target.x = p1.x + 60;
    target.y = p1.y;
    e1.submitInput(1, { t: 'input', inputSeq: 50, viewTick: e1.tick, sentAt: 2500, moveX: 0, moveY: 0, aimAngle: 0, activeSlot: 0, mask: InputMask.FIRE });
    e1.step();
    expect(target.hp).toBe(0);
    expect(p1.kills).toBe(1);

    // Test co-op bleedout -> DEATH_BAG + ECHO_PING + Beacon revive
    const p2 = e1.players[1];
    p2.status = 'DOWNED';
    p2.bleedoutLeftSec = 0.02;
    e1.step();
    expect(p2.status).toBe('ECHO_PING');
    expect(e1.map.containers.some((c) => c.kind === 'death_bag')).toBe(true);

    // Move p1 to revive beacon (isolated from random wandering spawns) and hold E for 5s
    e1.enemies = [];
    p1.x = e1.map.beaconTile.x;
    p1.y = e1.map.beaconTile.y;
    for (let i = 0; i < 105; i++) {
      e1.submitInput(1, {
        t: 'input',
        inputSeq: 100 + i,
        viewTick: e1.tick,
        sentAt: 5000 + i * 50,
        moveX: 0,
        moveY: 0,
        aimAngle: 0,
        activeSlot: 0,
        mask: InputMask.INTERACT,
      });
      e1.step();
    }
    expect(p2.status).toBe('IN_RAID');
    expect(p2.hp).toBe(40);
  });

  it('prevents concurrent container loot duplication between co-op players', () => {
    const save = createDefaultSave('p1_token_1234', 'P1');
    save.profiles['p2_token_1234'] = createStarterProfile('p2_token_1234', 'P2');
    const manifest = buildRaidManifest(
      save,
      'suburb_01',
      [
        { id: 1, token: 'p1_token_1234', name: 'P1' },
        { id: 2, token: 'p2_token_1234', name: 'P2' },
      ],
      123,
      'r_loot',
    );
    const engine = new RaidEngine(manifest);
    engine.enemies = []; // isolate loot interaction from random spawns
    const p1 = engine.players[0];
    const p2 = engine.players[1];
    const cont = engine.map.containers[0];
    cont.items = [{ itemId: 'electronics', qty: 2 }, null];

    p1.x = cont.x;
    p1.y = cont.y;
    p2.x = cont.x;
    p2.y = cont.y;

    for (let i = 0; i < 26; i++) {
      engine.submitInput(1, {
        t: 'input',
        inputSeq: i + 1,
        viewTick: engine.tick,
        sentAt: i * 50,
        moveX: 0,
        moveY: 0,
        aimAngle: 0,
        activeSlot: 0,
        mask: InputMask.INTERACT,
      });
      engine.step();
    }

    // Player 2 opens the already-searched container
    engine.submitInput(2, {
      t: 'input',
      inputSeq: 1,
      viewTick: engine.tick,
      sentAt: 2000,
      moveX: 0,
      moveY: 0,
      aimAngle: 0,
      activeSlot: 0,
      mask: InputMask.INTERACT,
    });
    engine.step();

    engine.applyAction(1, { t: 'action', action: 'LOOT_TAKE', containerId: cont.id, slotIndex: 0 });
    engine.applyAction(2, { t: 'action', action: 'LOOT_TAKE', containerId: cont.id, slotIndex: 0 });
    expect(cont.items[0]).toBeNull();
    const totalElec =
      p1.profile.backpack.filter((b) => b?.itemId === 'electronics').reduce((s, b) => s + (b?.qty ?? 0), 0) +
      p2.profile.backpack.filter((b) => b?.itemId === 'electronics').reduce((s, b) => s + (b?.qty ?? 0), 0);
    expect(totalElec).toBe(2);
  });

  it('throws flare decoy on THROW_FLARE input and exposes flare in snapshot', () => {
    const save = createDefaultSave('p1_flare_123', 'FlareTester');
    const manifest = buildRaidManifest(save, 'clinic_01', [{ id: 1, token: 'p1_flare_123', name: 'FlareTester' }], 999, 'r_flare');
    const engine = new RaidEngine(manifest);
    const p1 = engine.players[0];
    p1.profile.backpack[6] = { itemId: 'flare', qty: 2 };
    engine.submitInput(1, {
      t: 'input',
      inputSeq: 1,
      viewTick: 0,
      sentAt: 50,
      moveX: 0,
      moveY: 0,
      aimAngle: 0,
      activeSlot: 0,
      mask: InputMask.THROW_FLARE,
    });
    engine.step();
    const snap = engine.buildSnapshotForPlayer(1, true);
    expect(snap.flares.length).toBe(1);
    expect(snap.players[0].flareCount).toBeGreaterThanOrEqual(1);
  });
});
