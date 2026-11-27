import { describe, expect, it } from 'vitest';
import {
  BASE_MODULES,
  ITEMS,
  InputMask,
  MAP_SIZE,
  TILE_SIZE,
  TileKind,
  validateSaveEnvelope,
} from '../src/protocol';
import {
  BaseHubSim,
  RaidEngine,
  applyBaseAction,
  buildDistrictMap,
  buildRaidManifest,
  castRayGridDDA,
  computeArmorPenetratedDamage,
  computeEffectiveWeaponStats,
  createDefaultSave,
  pickSmartBeltTriageSlot,
  recoverEscrowOnStartup,
  settlePlayerOutcome,
} from '../src/sim';

describe('DEADBLOCK v0.2 simulation kernel (48px HD & Zero-to-Hero)', () => {
  it('initializes Zero-to-Hero starter state with dark bunker, rubble, and minimal gear', () => {
    const save = createDefaultSave('host_z2h_1', 'Hero');
    const p = save.profiles.host_z2h_1;
    expect(p.credits).toBe(250);
    expect(p.equipment.primary).toBeNull();
    expect(p.equipment.melee?.itemId).toBe('shiv');
    expect(p.equipment.armor).toBeNull();
    expect(p.belt[0]?.itemId).toBe('bandage');
    expect(p.belt[1]?.itemId).toBe('flare');
    expect(save.baseState.power.running).toBe(false);
    expect(save.baseState.modules.stash_vault.level).toBe(1);
    expect(save.baseState.modules.generator.level).toBe(0);
    expect(save.baseState.rubbleCleared).toEqual([]);
  });

  it('migrates legacy schemaVersion 1 saves safely into v2 with pioneer bonus', () => {
    const legacyV1 = {
      schemaVersion: 1,
      updatedAt: 1700000000000,
      baseState: {
        stash: [{ itemId: 'scrap', qty: 5 }, { itemId: 'akm', qty: 1 }],
      },
      profiles: {
        usr_old: { name: 'Stalker', credits: 999 },
      },
    };
    const res = validateSaveEnvelope(legacyV1);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.save.schemaVersion).toBe(2);
    expect(res.save.profiles.usr_old.prestige.badges).toContain('badge_v1_pioneer');
    expect(res.save.profiles.usr_old.credits).toBe(600);
    expect(res.save.baseState.stash.some((s) => s?.itemId === 'scrap')).toBe(true);
  });

  it('guarantees crash escrow recovery and idempotent raid settlement', () => {
    const save = createDefaultSave('tok_123456', 'Tester');
    save.profiles.tok_123456.safeBox[0] = { itemId: 'intel_folder', qty: 1 };
    const manifest = buildRaidManifest(save, 'suburb_01', [{ id: 1, token: 'tok_123456', name: 'Tester' }], 1234, 'raid_t1');
    expect(manifest.players).toHaveLength(1);
    expect(save.activeRaidEscrow?.raidId).toBe('raid_t1');

    // Simulate abrupt process exit before extraction -> recover escrow restores stash/profile
    const recovered = recoverEscrowOnStartup(save);
    expect(recovered).toBe(true);
    expect(save.activeRaidEscrow).toBeNull();
    expect(save.profiles.tok_123456.safeBox[0]?.itemId).toBe('intel_folder');

    // Start new raid & extract once (second settle is no-op)
    buildRaidManifest(save, 'suburb_01', [{ id: 1, token: 'tok_123456', name: 'Tester' }], 5678, 'raid_t2');
    const finalProf = structuredClone(save.profiles.tok_123456);
    finalProf.backpack[0] = { itemId: 'electronics', qty: 2 };

    const gainedFirst = settlePlayerOutcome(save, {
      token: 'tok_123456',
      districtId: 'suburb_01',
      extracted: true,
      hpAfter: 82,
      kills: 4,
      killsByKind: { infected: 4 },
      bossKills: 0,
      survivedSurge: false,
      traumaAfter: { bleed: 0, fracture: false, radiation: 5, hunger: 80, thirst: 78 },
      finalProfile: finalProf,
    });
    const gainedDup = settlePlayerOutcome(save, {
      token: 'tok_123456',
      districtId: 'suburb_01',
      extracted: true,
      hpAfter: 82,
      kills: 4,
      killsByKind: { infected: 4 },
      bossKills: 0,
      survivedSurge: false,
      traumaAfter: { bleed: 0, fracture: false, radiation: 5, hunger: 80, thirst: 78 },
      finalProfile: finalProf,
    });
    expect(gainedFirst).toBeGreaterThanOrEqual(1);
    expect(gainedDup).toBe(0);
    expect(save.activeRaidEscrow).toBeNull();
  });

  it('builds valid 80x80 maps for all 4 districts and traverses >128-cell DDA rays without stall', () => {
    const ids = ['suburb_01', 'depot_01', 'clinic_01', 'checkpoint_01'] as const;
    for (const id of ids) {
      const map = buildDistrictMap(id, 4242, id !== 'suburb_01');
      expect(map.spawnPoints.length).toBeGreaterThanOrEqual(4);
      expect(map.extractCenters.length).toBeGreaterThanOrEqual(1);
      expect(map.containers.length).toBeGreaterThanOrEqual(14);
      expect(map.tiles[map.beaconTile.ty * MAP_SIZE + map.beaconTile.tx]).toBe(TileKind.REVIVE_BEACON);
    }

    // Open diagonal ray across empty 80x80 map must reach full 3500px range
    const openTiles = new Uint8Array(MAP_SIZE * MAP_SIZE);
    const farHit = castRayGridDDA(openTiles, 200, 200, Math.PI * 0.25, 3500);
    expect(farHit.hitWall).toBe(false);
    expect(farHit.dist).toBeGreaterThan(3400);
  });

  it('computes effective weapon modding stats and armor-piercing penetration accurately', () => {
    const akm = {
      itemId: 'akm',
      qty: 1,
      ammoInMag: 30,
      durability: 100,
      loadedAmmoId: 'ammo_762x39_bp',
      attachments: {
        muzzle: 'mod_suppressor_rifle',
        optic: 'mod_scope_4x',
        mag: 'mod_ext_mag',
      },
    };
    const eff = computeEffectiveWeaponStats(akm)!;
    expect(eff.hasSuppressor).toBe(true);
    expect(eff.hasOptic).toBe(true);
    expect(eff.opticPeekPx).toBeGreaterThan(200);
    expect(eff.magSize).toBeGreaterThan(30);
    expect(eff.noisePx).toBeLessThan(ITEMS.akm.weapon!.noisePx);

    const apHit = computeArmorPenetratedDamage(50, eff.armorPen, 0.65);
    const hpHit = computeArmorPenetratedDamage(50, 0.2, 0.65);
    expect(apHit.damage).toBeGreaterThan(hpHit.damage);
  });

  it('picks correct belt triage priority for trauma (tourniquet -> bandage -> splint -> medkit)', () => {
    const belt = [
      { itemId: 'medkit', qty: 1 },
      { itemId: 'splint', qty: 1 },
      { itemId: 'tourniquet', qty: 1 },
      { itemId: 'bandage', qty: 1 },
    ];
    expect(pickSmartBeltTriageSlot(belt, { bleed: 2, fracture: true, radiation: 0, hunger: 100, thirst: 100 }, 50, 100)).toBe(2);
    expect(pickSmartBeltTriageSlot(belt, { bleed: 1, fracture: false, radiation: 0, hunger: 100, thirst: 100 }, 90, 100)).toBe(3);
    expect(pickSmartBeltTriageSlot(belt, { bleed: 0, fracture: true, radiation: 0, hunger: 100, thirst: 100 }, 90, 100)).toBe(1);
    expect(pickSmartBeltTriageSlot(belt, { bleed: 0, fracture: false, radiation: 0, hunger: 100, thirst: 100 }, 40, 100)).toBe(0);
  });

  it('clears rubble, builds Shooting Range module, and simulates unlimited range firing in BaseHubSim', () => {
    const save = createDefaultSave('host_range', 'Gunner');
    const p = save.profiles.host_range;
    p.credits = 5000;
    save.baseState.stash[0] = { itemId: 'scrap', qty: 30 };
    save.baseState.stash[1] = { itemId: 'wood_planks', qty: 30 };
    save.baseState.stash[2] = { itemId: 'electronics', qty: 10 };

    const rubRes = applyBaseAction(save, 'host_range', { t: 'action', action: 'CLEAR_RUBBLE', zoneId: 'range_bay' });
    expect(rubRes.ok).toBe(true);
    const modRes = applyBaseAction(save, 'host_range', { t: 'action', action: 'BUILD_MODULE', moduleId: 'shooting_range' });
    expect(modRes.ok).toBe(true);
    expect(save.baseState.modules.shooting_range.level).toBe(1);

    const hub = new BaseHubSim();
    hub.syncRubble(save.baseState.rubbleCleared);
    // Rubble passage at (17, 7) must become walkable FLOOR_INT
    expect(hub.map.tiles[7 * MAP_SIZE + 17]).toBe(TileKind.FLOOR_INT);

    // Walk east 8 ticks from (15,11) -> (17,11), then north through cleared range_bay (17,7) into (17,4)
    const tgt = hub.map.targets[0];
    const events: unknown[] = [];
    const gun = { itemId: 'pistol', qty: 1, ammoInMag: 0, durability: 100 }; // fires unlimited ammo inside range!
    for (let i = 0; i < 8; i++) {
      hub.stepPlayer(1, { t: 'input', inputSeq: i + 1, viewTick: 0, sentAt: 0, moveX: 1, moveY: 0, aimAngle: 0, activeSlot: 0, mask: 0 }, true, gun, (ev) => events.push(ev));
    }
    for (let i = 0; i < 45; i++) {
      hub.stepPlayer(1, { t: 'input', inputSeq: i + 20, viewTick: 0, sentAt: 0, moveX: 0, moveY: -1, aimAngle: 0, activeSlot: 0, mask: 0 }, true, gun, (ev) => events.push(ev));
    }
    const posNow = hub.ensurePlayer(1, 0);
    const aim = Math.atan2(tgt.y - posNow.y, tgt.x - posNow.x);
    hub.stepPlayer(1, { t: 'input', inputSeq: 99, viewTick: 0, sentAt: 0, moveX: 0, moveY: 0, aimAngle: aim, activeSlot: 0, mask: InputMask.FIRE }, true, gun, (ev) => events.push(ev));
    expect(posNow.y).toBeLessThan(7 * TILE_SIZE);
    expect(events.some((e: any) => e.type === 'SHOT_FIRED')).toBe(true);
    expect(events.some((e: any) => e.type === 'HIT')).toBe(true);
  });

  it('supports Traders, Quests, and Prestige Season Wipe reset', () => {
    const save = createDefaultSave('host_prestige', 'Veteran');
    const p = save.profiles.host_prestige;
    const acc = applyBaseAction(save, 'host_prestige', { t: 'action', action: 'ACCEPT_QUEST', questId: 'q_medic_runners' });
    expect(acc.ok).toBe(true);
    p.quests.active.q_medic_runners = 8;
    const clm = applyBaseAction(save, 'host_prestige', { t: 'action', action: 'CLAIM_QUEST', questId: 'q_medic_runners' });
    expect(clm.ok).toBe(true);
    expect(p.quests.completedIds).toContain('q_medic_runners');

    // Upgrade 4 modules to level 3 + give 5000 credits to satisfy prestige rules
    for (const id of (Object.keys(BASE_MODULES) as (keyof typeof BASE_MODULES)[]).slice(0, 4)) {
      save.baseState.modules[id].level = 3;
    }
    p.credits = 5000;

    const pres = applyBaseAction(save, 'host_prestige', {
      t: 'action',
      action: 'TRIGGER_PRESTIGE',
      wipeBunker: true,
      totemId: 'totem_scav',
    });
    expect(pres.ok).toBe(true);
    const newProf = save.profiles.host_prestige;
    expect(newProf.prestige.tier).toBe(1);
    expect(newProf.prestige.totemId).toBe('totem_scav');
    expect(save.baseState.modules.workbench.level).toBe(0);
  });

  it('enforces co-op container loot mutex and handles throws/hazards cleanly', () => {
    const save = createDefaultSave('p1_token_123', 'One');
    const manifest = buildRaidManifest(
      save,
      'depot_01',
      [
        { id: 1, token: 'p1_token_123', name: 'One' },
        { id: 2, token: 'p2_token_123', name: 'Two' },
      ],
      777,
      'raid_coop',
    );
    const engine = new RaidEngine(manifest);
    engine.enemies = []; // Keep co-op search/loot deterministic
    const p1 = engine.players[0];
    const p2 = engine.players[1];
    const cont = engine.map.containers[0];
    cont.locked = false;
    cont.items = [{ itemId: 'electronics', qty: 2 }, null, null, null];

    p1.x = cont.x;
    p1.y = cont.y;
    p2.x = cont.x + 14;
    p2.y = cont.y;
    for (let t = 1; t <= 26; t++) {
      engine.submitInput(1, {
        t: 'input',
        inputSeq: t,
        viewTick: t - 1,
        sentAt: t * 50,
        moveX: 0,
        moveY: 0,
        aimAngle: 0,
        activeSlot: 0,
        mask: InputMask.INTERACT,
      });
      engine.step();
    }
    engine.applyAction(1, { t: 'action', action: 'LOOT_TAKE', containerId: cont.id, slotIndex: 0 });
    engine.applyAction(2, { t: 'action', action: 'LOOT_TAKE', containerId: cont.id, slotIndex: 0 });
    expect(cont.items[0]).toBeNull();
    const totalElec =
      p1.profile.backpack.filter((b) => b?.itemId === 'electronics').reduce((s, b) => s + (b?.qty ?? 0), 0) +
      p2.profile.backpack.filter((b) => b?.itemId === 'electronics').reduce((s, b) => s + (b?.qty ?? 0), 0);
    expect(totalElec).toBe(2);

    // Ordnance flare throw exposes hazard in snapshot
    p1.profile.belt[2] = { itemId: 'flare', qty: 2 };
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
    expect(snap.hazards.some((h) => h.kind === 'flare')).toBe(true);
    expect(snap.players[0].ordnanceCount).toBeGreaterThanOrEqual(1);
  });
});
