import {
  DEFAULT_RESPAWN_HP,
  DISTRICTS,
  QUESTS,
  type DistrictId,
  type RaidLaunchManifest,
  type RaidOutcomeDelta,
  type SaveEnvelope,
} from '../../protocol';
import { isPowerOnline } from './actions';
import { addItemToSlots, cloneProfile, ensureStarterKit, getOrCreateProfile, makeFreshEntry, syncBackpackCapacity } from './inventory';

export function buildRaidManifest(
  save: SaveEnvelope,
  districtId: DistrictId,
  squad: { id: number; token: string; name: string }[],
  raidSeed: number,
  raidId: string,
): RaidLaunchManifest {
  const mods = save.baseState.modules;
  const powered = isPowerOnline(save);

  // Burn diesel ONLY when launching a raid (never while idle in bunker!)
  if (powered) {
    const fuelBurn = mods.generator.level >= 5 ? 5 : 10;
    save.baseState.power.fuel = Math.max(0, save.baseState.power.fuel - fuelBurn);
    if (save.baseState.power.fuel <= 0) save.baseState.power.running = false;
  }

  const genLvl = powered ? mods.generator.level : 0;
  const radioLvl = mods.radio.destroyed ? 0 : mods.radio.level;
  const medLvl = mods.medbay.destroyed ? 0 : mods.medbay.level;
  const scrubberLvl = powered && !mods.air_scrubber.destroyed ? mods.air_scrubber.level : 0;

  const baseSurge = DISTRICTS[districtId].surgeTimeBaseSec;
  const surgeDelaySec = baseSurge + (genLvl >= 4 ? 60 : genLvl >= 2 ? 30 : 0);
  const batteryMaxSec = genLvl >= 5 ? 520 : genLvl >= 4 ? 440 : genLvl >= 3 ? 360 : genLvl >= 2 ? 300 : genLvl >= 1 ? 240 : 140;
  const echoCooldownSec = radioLvl >= 4 ? 5 : radioLvl >= 2 ? 8 : 10;
  const downedBonusSec = medLvl >= 5 ? 12 : 0;
  const extraExtractUnlocked = radioLvl >= 3 && powered;
  const revealLootHints = radioLvl >= 2;
  const scrubberBonus = scrubberLvl >= 3 ? 20 : 0;

  save.baseState.stats.raidsPlayed += 1;

  const preRaidProfiles: SaveEnvelope['activeRaidEscrow'] extends infer T
    ? T extends { preRaidProfiles: infer P }
      ? P
      : never
    : never = {};
  const players = squad.map((s) => {
    const prof = cloneProfile(getOrCreateProfile(save, s.token, s.name));
    prof.name = s.name;
    // Campfire level 4 gives full stamina + 100 hunger at deployment
    if (mods.campfire.level >= 3 && !mods.campfire.destroyed) {
      prof.trauma.hunger = Math.max(prof.trauma.hunger, mods.campfire.level >= 4 ? 100 : 85);
    }
    if (mods.water_filter.level >= 2 && !mods.water_filter.destroyed) {
      prof.trauma.thirst = Math.max(prof.trauma.thirst, mods.water_filter.level >= 3 ? 100 : 85);
    }
    preRaidProfiles[s.token] = cloneProfile(prof);
    return { id: s.id, token: s.token, name: s.name, profile: prof };
  });

  save.activeRaidEscrow = {
    raidId,
    districtId,
    preRaidProfiles,
    settledTokens: [],
  };
  save.updatedAt = Date.now();

  return {
    raidId,
    districtId,
    raidSeed,
    surgeDelaySec,
    batteryMaxSec,
    echoCooldownSec,
    downedBonusSec,
    extraExtractUnlocked,
    revealLootHints,
    generatorPowered: powered,
    scrubberBonus,
    players,
  };
}

export function settlePlayerOutcome(save: SaveEnvelope, delta: RaidOutcomeDelta): number {
  if (!save.activeRaidEscrow || save.activeRaidEscrow.settledTokens.includes(delta.token)) {
    return 0;
  }
  const mods = save.baseState.modules;
  const powered = isPowerOnline(save);
  const medLvl = mods.medbay.destroyed ? 0 : mods.medbay.level;
  const healTarget =
    medLvl >= 4 && powered ? 100 : medLvl >= 3 && powered ? 95 : medLvl >= 2 ? 80 : medLvl >= 1 ? 65 : DEFAULT_RESPAWN_HP;

  let lootDeposited = 0;
  const updated = cloneProfile(delta.finalProfile);
  updated.hp = Math.max(healTarget, Math.min(updated.maxHp, delta.hpAfter));
  updated.trauma = { ...delta.traumaAfter };

  // Module recovery benefits at home
  if (medLvl >= 2) updated.trauma.bleed = 0;
  if (medLvl >= 3 && powered) updated.trauma.fracture = false;
  if (mods.campfire.level >= 1 && !mods.campfire.destroyed) {
    const minFood = mods.campfire.level >= 4 ? 100 : mods.campfire.level >= 3 ? 85 : mods.campfire.level >= 2 ? 75 : 60;
    updated.trauma.hunger = Math.max(updated.trauma.hunger, minFood);
  }
  if (mods.water_filter.level >= 1 && !mods.water_filter.destroyed) {
    const minWater = mods.water_filter.level >= 3 ? 100 : mods.water_filter.level >= 2 ? 85 : 65;
    updated.trauma.thirst = Math.max(updated.trauma.thirst, minWater);
    if (mods.water_filter.level >= 2) {
      updated.trauma.radiation = Math.max(0, updated.trauma.radiation - (mods.water_filter.level >= 3 ? 25 : 10));
    }
  }
  if (mods.air_scrubber.level >= 1 && !mods.air_scrubber.destroyed && powered) {
    const scrub = mods.air_scrubber.level >= 3 ? 100 : mods.air_scrubber.level === 2 ? 70 : 35;
    updated.trauma.radiation = Math.max(0, updated.trauma.radiation - scrub);
  }

  // Update kills stats & quest counters
  for (const [k, v] of Object.entries(delta.killsByKind)) {
    const key = k as keyof typeof updated.killsByKind;
    updated.killsByKind[key] = (updated.killsByKind[key] ?? 0) + (v ?? 0);
  }

  for (const qId of Object.keys(updated.quests.active)) {
    const q = QUESTS.find((x) => x.id === qId);
    if (!q) continue;
    let inc = 0;
    if (q.objectiveType === 'kill_any' && delta.extracted) inc = delta.kills;
    else if (q.objectiveType === 'kill_kind' && q.targetId) {
      inc = delta.killsByKind[q.targetId as keyof typeof delta.killsByKind] ?? 0;
    } else if (q.objectiveType === 'extract_district' && delta.extracted && delta.districtId === q.targetId) {
      inc = 1;
    } else if (q.objectiveType === 'survive_surge' && delta.extracted && delta.survivedSurge) {
      inc = 1;
    }
    updated.quests.active[qId] = Math.min(q.targetCount, (updated.quests.active[qId] ?? 0) + inc);
  }

  if (delta.extracted) {
    save.baseState.stats.extractions += 1;
    // Note: safeBox stays intact in profile; backpack auto-deposits into stash!
    for (let i = 0; i < updated.backpack.length; i++) {
      const entry = updated.backpack[i];
      if (!entry) continue;
      lootDeposited += entry.qty;
      const leftover = addItemToSlots(save.baseState.stash, entry, save.baseState.stashSlotsUnlocked);
      updated.backpack[i] = leftover > 0 ? { ...entry, qty: leftover } : null;
    }
  } else {
    // Lost equipped & backpack loot, BUT safeBox, credits, quests, and prestige stay!
    updated.equipment = {
      primary: null,
      secondary: null,
      melee: null,
      armor: null,
      helmet: null,
      mask: null,
      backpackGear: null,
    };
    updated.belt = updated.belt.map(() => null);
    updated.backpack = Array(8).fill(null);
    ensureStarterKit(updated);
    syncBackpackCapacity(save, updated);
  }

  // Greenhouse harvest on squad return (host settles once per raid)
  if (!save.activeRaidEscrow || save.activeRaidEscrow.settledTokens.length === 0) {
    const gh = mods.greenhouse;
    if (gh.level >= 1 && !gh.destroyed && (gh.level === 1 || powered)) {
      addItemToSlots(save.baseState.stash, makeFreshEntry('herbs', gh.level * 2), save.baseState.stashSlotsUnlocked);
      if (gh.level >= 2) {
        addItemToSlots(save.baseState.stash, makeFreshEntry('med_parts', gh.level - 1), save.baseState.stashSlotsUnlocked);
      }
      if (gh.level >= 3) {
        addItemToSlots(save.baseState.stash, makeFreshEntry('canned_food', 1), save.baseState.stashSlotsUnlocked);
      }
    }
  }

  save.baseState.stats.kills += delta.kills;
  save.baseState.stats.bossKills += delta.bossKills;
  save.profiles[delta.token] = updated;

  if (save.activeRaidEscrow && !save.activeRaidEscrow.settledTokens.includes(delta.token)) {
    save.activeRaidEscrow.settledTokens.push(delta.token);
    const allTokens = Object.keys(save.activeRaidEscrow.preRaidProfiles);
    if (allTokens.every((t) => save.activeRaidEscrow!.settledTokens.includes(t))) {
      save.activeRaidEscrow = null;
    }
  }
  save.updatedAt = Date.now();
  return lootDeposited;
}

export function recoverEscrowOnStartup(save: SaveEnvelope): boolean {
  if (!save.activeRaidEscrow) return false;
  for (const [token, preProfile] of Object.entries(save.activeRaidEscrow.preRaidProfiles)) {
    if (!save.activeRaidEscrow.settledTokens.includes(token)) {
      save.profiles[token] = cloneProfile(preProfile);
    }
  }
  save.activeRaidEscrow = null;
  save.updatedAt = Date.now();
  return true;
}
