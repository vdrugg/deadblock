import {
  CONTAINER_OPEN_MAX_DIST,
  DISTRICTS,
  ENEMIES,
  FOOTSTEP_NOISE_SNEAK,
  FOOTSTEP_NOISE_SPRINT,
  FOOTSTEP_NOISE_WALK,
  HIT_REWIND_MAX_TICKS,
  ITEMS,
  InputMask,
  MAP_SIZE,
  PLAYER_RADIUS,
  SNAPSHOT_CULL_RADIUS,
  TICK_DT,
  TICK_MS,
  TILE_SIZE,
  TileKind,
  type ClientActionMsg,
  type ClientInputCmd,
  type ContainerSnapshot,
  type DistrictId,
  type EnemyKind,
  type HazardSnapshot,
  type InventoryEntry,
  type MatchPhase,
  type PlayerProfile,
  type PlayerRaidStatus,
  type PlayerSnapshot,
  type RaidLaunchManifest,
  type RaidOutcomeDelta,
  type SimEvent,
  type SimEventPayload,
  type SimSnapshot,
  type TraumaState,
} from '../protocol';
import { stepEnemies, type SimEnemy, type SimNoise, type SmokeCloudArea } from './ai';
import {
  addItemToSlots,
  cloneEntry,
  cloneProfile,
  consumeItemFromSlots,
  countItemInSlots,
} from './baseEngine';
import { buildDistrictMap, rollLootItem, type DistrictMap, type MapContainerDef } from './maps';
import { resolveCircleTileCollisions, stepPlayerMove, type FlowField } from './pathfinding';
import {
  applyIncomingPlayerHit,
  consumeItemFromBeltOrBackpack,
  damageEnemyEntity,
  findNextCaliberAmmoId,
  findPreferredOrdnance,
  getActiveGunEntry,
  isWallBlockingExplosion,
  performPlayerMelee,
  performPlayerShot,
  type EnemyPosFrame,
} from './raid/combat';
import { stepPlayerInteraction, takeContainerSlotItem } from './raid/interact';
import { Rng } from './rng';
import {
  applyMedicalOrConsumable,
  computeMaxCarryWeightKg,
  computePlayerMoveSpeed,
  computeProfileWeightKg,
  computeStatusFlags,
  pickSmartBeltTriageSlot,
} from './survival';
import { castRayGridDDA } from './vision';
import { computeEffectiveWeaponStats, computeWeaponVisualFlags } from './weapons';

interface SimPlayer {
  id: number;
  token: string;
  name: string;
  x: number;
  y: number;
  aimAngle: number;
  moving: boolean;
  sneaking: boolean;
  sprinting: boolean;
  aimingOptic: boolean;
  hp: number;
  maxHp: number;
  stamina: number;
  staminaCooldownSec: number;
  battery: number;
  maxBattery: number;
  flashlightOn: boolean;
  laserOn: boolean;
  status: PlayerRaidStatus;
  activeSlot: 0 | 1 | 2;
  preferredOrdnanceId: string | null;
  profile: PlayerProfile;
  trauma: TraumaState;
  painkillerSec: number;
  bleedTickTimerSec: number;
  statusFlags: number;
  moveSpeedMult: number;
  weightKg: number;
  ackInputSeq: number;
  lastMask: number;
  fireCooldownMs: number;
  meleeCooldownMs: number;
  reloadLeftMs: number;
  healLeftMs: number;
  healingBeltIdx: number;
  unjamLeftMs: number;
  jamImmunityShots: number;
  bleedoutLeftSec: number;
  echoCooldownSec: number;
  extractProgressSec: number;
  spectateId: number;
  kills: number;
  killsByKind: Partial<Record<EnemyKind, number>>;
  bossKills: number;
  footstepTimerSec: number;
  openContainerId: number | null;
  lockpickContainerId: number | null;
  lockpickSeed: number;
  interactTargetKey: string | null;
  interactProgress: number;
  interactLabel: string;
  settled: boolean;
  lastSentAt: number;
  profileRev: number;
  profileDirty: boolean;
}

interface SimHazard {
  id: number;
  kind: 'flare' | 'smoke' | 'fire' | 'airdrop_beacon';
  x: number;
  y: number;
  radiusPx: number;
  lifeLeftSec: number;
  pulseTimerSec: number;
}

interface ActiveGrenade {
  x: number;
  y: number;
  kind: 'frag' | 'smoke' | 'molotov';
  fuseLeftSec: number;
  ownerId: number;
}

export interface RaidCallbacks {
  onPlayerSettled?: (delta: RaidOutcomeDelta) => number;
  onRaidFinished?: () => void;
}

export class RaidEngine {
  readonly districtId: DistrictId;
  readonly raidSeed: number;
  readonly map: DistrictMap;
  readonly rng: Rng;
  readonly surgeStartsSec: number;
  readonly echoCooldownBase: number;
  readonly downedBonusSec: number;
  readonly extraExtractUnlocked: boolean;
  readonly revealLootHints: boolean;
  readonly scrubberBonus: number;
  readonly isCoop: boolean;

  tick = 0;
  phase: MatchPhase = 'RAID_ACTIVE';
  raidTimeSec = 0;
  surgeActive = false;
  weather: SimSnapshot['weather'] = 'clear';
  airdropEtaSec = -1;
  private airdropDropped = false;
  beaconCooldownSec = 0;
  private beaconSirenAccum = 0;
  private surgeSpawnTimerSec = 0;

  players: SimPlayer[] = [];
  enemies: SimEnemy[] = [];
  private hazards: SimHazard[] = [];
  private liveGrenades: ActiveGrenade[] = [];
  private nextEnemyId = 1;
  private nextHazardId = 1;
  private nextContainerId = 100;
  private searchedContainers = new Set<number>();
  private tileDiffs = new Map<number, TileKind>();
  private inputQueues = new Map<number, ClientInputCmd[]>();
  private cachedNormalField: FlowField | null = null;
  private cachedMutantField: FlowField | null = null;
  private scratchNormalDist = new Int16Array(MAP_SIZE * MAP_SIZE);
  private scratchMutantDist = new Int16Array(MAP_SIZE * MAP_SIZE);
  private scratchQueue = new Int32Array(MAP_SIZE * MAP_SIZE);
  private enemyHistory: EnemyPosFrame[] = [];
  private events: SimEvent[] = [];
  private nextEventSeq = 1;

  constructor(manifest: RaidLaunchManifest, private callbacks: RaidCallbacks = {}) {
    this.districtId = manifest.districtId;
    this.raidSeed = manifest.raidSeed;
    this.rng = new Rng(manifest.raidSeed);
    this.surgeStartsSec = manifest.surgeDelaySec;
    this.echoCooldownBase = manifest.echoCooldownSec;
    this.downedBonusSec = manifest.downedBonusSec;
    this.extraExtractUnlocked = manifest.extraExtractUnlocked;
    this.revealLootHints = manifest.revealLootHints;
    this.scrubberBonus = manifest.scrubberBonus;
    this.isCoop = manifest.players.length > 1;
    this.map = buildDistrictMap(manifest.districtId, manifest.raidSeed, manifest.extraExtractUnlocked);

    // Deterministic weather per raid seed
    const wRoll = this.rng.next();
    if (wRoll < 0.28) this.weather = 'rain';
    else if (wRoll < 0.48) this.weather = 'fog';
    else if (wRoll < 0.62) this.weather = 'storm';

    if (DISTRICTS[manifest.districtId].hasAirdrop) {
      this.airdropEtaSec = this.rng.int(120, 185);
    }

    manifest.players.forEach((mp, idx) => {
      const sp = this.map.spawnPoints[idx % this.map.spawnPoints.length];
      const prof = cloneProfile(mp.profile);
      const startSlot: 0 | 1 | 2 = prof.equipment.primary ? 0 : prof.equipment.secondary ? 1 : 2;
      const wKg = computeProfileWeightKg(prof);
      const maxKg = computeMaxCarryWeightKg(prof);
      const flags = computeStatusFlags(prof.trauma, 0, false, wKg, maxKg);

      this.players.push({
        id: mp.id,
        token: mp.token,
        name: mp.name,
        x: sp.x,
        y: sp.y,
        aimAngle: 0,
        moving: false,
        sneaking: false,
        sprinting: false,
        aimingOptic: false,
        hp: prof.hp,
        maxHp: prof.maxHp,
        stamina: 100,
        staminaCooldownSec: 0,
        battery: manifest.batteryMaxSec,
        maxBattery: manifest.batteryMaxSec,
        flashlightOn: true,
        laserOn: true,
        status: 'IN_RAID',
        activeSlot: startSlot,
        preferredOrdnanceId: 'flare',
        profile: prof,
        trauma: { ...prof.trauma },
        painkillerSec: 0,
        bleedTickTimerSec: 0,
        statusFlags: flags,
        moveSpeedMult: 1,
        weightKg: wKg,
        ackInputSeq: 0,
        lastMask: 0,
        fireCooldownMs: 0,
        meleeCooldownMs: 0,
        reloadLeftMs: 0,
        healLeftMs: 0,
        healingBeltIdx: -1,
        unjamLeftMs: 0,
        jamImmunityShots: 0,
        bleedoutLeftSec: 0,
        echoCooldownSec: 0,
        extractProgressSec: 0,
        spectateId: 0,
        kills: 0,
        killsByKind: {},
        bossKills: 0,
        footstepTimerSec: 0,
        openContainerId: null,
        lockpickContainerId: null,
        lockpickSeed: 0,
        interactTargetKey: null,
        interactProgress: 0,
        interactLabel: '',
        settled: false,
        lastSentAt: 0,
        profileRev: 1,
        profileDirty: true,
      });
      this.inputQueues.set(mp.id, []);
    });

    for (const sp of this.map.enemySpawns) {
      this.spawnEnemy(sp.kind, sp.x, sp.y, 'patrol');
    }
    if (this.map.bossSpawn) {
      this.spawnEnemy(this.map.bossSpawn.kind, this.map.bossSpawn.x, this.map.bossSpawn.y, 'patrol');
    }
  }

  private spawnEnemy(kind: EnemyKind, x: number, y: number, alert: SimEnemy['alert']): SimEnemy {
    const def = ENEMIES[kind];
    const e: SimEnemy = {
      id: this.nextEnemyId++,
      kind,
      x,
      y,
      homeX: x,
      homeY: y,
      angle: this.rng.next() * Math.PI * 2,
      moving: false,
      hp: def.hp,
      maxHp: def.hp,
      alert,
      targetPlayerId: null,
      investigateX: x,
      investigateY: y,
      investigateIsDecoy: false,
      timerSec: 2 + this.rng.next() * 3,
      attackCooldownMs: 0,
      patrolAngle: this.rng.next() * Math.PI * 2,
      bossWindupSec: 0,
    };
    this.enemies.push(e);
    return e;
  }

  private emit(ev: SimEventPayload): void {
    this.events.push({ ...ev, seq: this.nextEventSeq++, tick: this.tick } as SimEvent);
  }

  drainEvents(): SimEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  submitInput(playerId: number, cmd: ClientInputCmd): void {
    const q = this.inputQueues.get(playerId);
    if (!q) return;
    if (q.length >= 6) q.shift();
    q.push(cmd);
  }

  setPlayerDisconnected(playerId: number, disconnected: boolean): void {
    const p = this.players.find((x) => x.id === playerId);
    if (!p) return;
    if (disconnected && p.status === 'IN_RAID') {
      p.status = 'DISCONNECTED';
      this.emit({ type: 'PLAYER_STATUS', playerId, status: 'DISCONNECTED', reason: 'Потеряна связь' });
    } else if (!disconnected && p.status === 'DISCONNECTED') {
      p.status = 'IN_RAID';
      this.emit({ type: 'PLAYER_STATUS', playerId, status: 'IN_RAID', reason: 'Переподключился' });
    }
  }

  applyAction(playerId: number, action: ClientActionMsg): void {
    const p = this.players.find((x) => x.id === playerId);
    if (!p) return;

    if (action.action === 'LOOT_CLOSE') {
      p.openContainerId = null;
      p.lockpickContainerId = null;
      return;
    }

    if (action.action === 'SWITCH_SPECTATE') {
      if (p.status === 'IN_RAID' || p.status === 'DOWNED') return;
      const alive = this.players.filter((x) => x.id !== p.id && (x.status === 'IN_RAID' || x.status === 'DOWNED'));
      if (alive.length === 0) return;
      const idx = alive.findIndex((x) => x.id === p.spectateId);
      p.spectateId = alive[(idx + 1) % alive.length].id;
      return;
    }

    if (p.status !== 'IN_RAID') return;

    if (action.action === 'USE_RAID_BELT') {
      const idx = action.beltIndex;
      const entry = p.profile.belt[idx];
      if (!entry || entry.qty <= 0) return;
      const def = ITEMS[entry.itemId];
      if (!def) return;
      if (def.id === 'mask_filter' && p.profile.equipment.mask) {
        p.profile.equipment.mask.durability =
          (ITEMS[p.profile.equipment.mask.itemId]?.mask?.maxFilterSec ?? 240) + this.scrubberBonus;
        entry.qty -= 1;
        if (entry.qty <= 0) p.profile.belt[idx] = null;
        p.profileDirty = true;
        this.emit({ type: 'TOAST', text: 'Фильтр противогаза заменён!', tone: 'ok' });
        return;
      }
      if ((def.heal || def.consumable) && p.healLeftMs <= 0) {
        p.healLeftMs = def.heal?.channelMs ?? def.consumable?.channelMs ?? 900;
        p.healingBeltIdx = idx;
      }
      return;
    }

    if (action.action === 'LOCKPICK_RESULT') {
      const c = this.map.containers.find((x) => x.id === action.containerId);
      p.lockpickContainerId = null;
      if (!c || !c.locked || Math.hypot(c.x - p.x, c.y - p.y) > CONTAINER_OPEN_MAX_DIST) return;
      if (action.picksUsed > 0) {
        consumeItemFromSlots(p.profile.backpack, 'lockpick', Math.min(action.picksUsed, countItemInSlots(p.profile.backpack, 'lockpick')));
        p.profileDirty = true;
      }
      if (action.success) {
        c.locked = false;
        this.searchedContainers.add(c.id);
        p.openContainerId = c.id;
        this.emit({ type: 'TOAST', text: 'Сейф взломан!', tone: 'ok' });
        this.emit({
          type: 'CONTAINER_UPDATED',
          container: { id: c.id, x: c.x, y: c.y, kind: c.kind, searched: true, itemCount: c.items.filter(Boolean).length, locked: false },
        });
      } else {
        this.addNoise(c.x, c.y, 720, 'self', p.id);
        this.emit({ type: 'TOAST', text: 'Отмычка сломалась! Сработала трещотка сейфа!', tone: 'danger' });
      }
      return;
    }

    if (action.action === 'LOOT_TAKE') {
      if (p.openContainerId !== action.containerId) return;
      const cont = this.map.containers.find((c) => c.id === action.containerId);
      if (!cont || cont.locked || Math.hypot(cont.x - p.x, cont.y - p.y) > CONTAINER_OPEN_MAX_DIST) return;
      takeContainerSlotItem(p, cont, action.slotIndex, (e) => this.emit(e));
      return;
    }

    if (action.action === 'DROP_BACKPACK_ITEM') {
      const entry = p.profile.backpack[action.slotIndex];
      if (!entry) return;
      p.profile.backpack[action.slotIndex] = null;
      p.profileDirty = true;
      if (p.openContainerId !== null) {
        const cont = this.map.containers.find((c) => c.id === p.openContainerId);
        if (cont) addItemToSlots(cont.items, entry);
      }
    }
  }

  private setTile(tx: number, ty: number, tile: TileKind): void {
    const idx = ty * MAP_SIZE + tx;
    this.map.tiles[idx] = tile;
    this.tileDiffs.set(idx, tile);
    this.cachedNormalField = null;
    this.cachedMutantField = null;
    this.emit({ type: 'DOOR_TOGGLED', tx, ty, tile });
  }

  private tickNoises: SimNoise[] = [];

  private addNoise(x: number, y: number, radius: number, source: 'self' | 'ally' | 'decoy' | 'enemy' | 'airdrop', playerId?: number): void {
    this.tickNoises.push({ x, y, radius, isDecoy: source === 'decoy' });
    this.emit({ type: 'NOISE', x, y, radius, source, playerId });
  }

  private spawnDropBag(items: (InventoryEntry | null)[], x: number, y: number, kind: MapContainerDef['kind'] = 'death_bag'): void {
    const bag: MapContainerDef = {
      id: this.nextContainerId++,
      tx: Math.floor(x / TILE_SIZE),
      ty: Math.floor(y / TILE_SIZE),
      x,
      y,
      kind,
      locked: false,
      items,
    };
    this.map.containers.push(bag);
    this.searchedContainers.add(bag.id);
    this.emit({
      type: 'CONTAINER_UPDATED',
      container: { id: bag.id, x: bag.x, y: bag.y, kind: bag.kind, searched: true, itemCount: items.filter(Boolean).length, locked: false },
    });
  }

  private handleEnemyKilled = (e: SimEnemy): void => {
    const def = ENEMIES[e.kind];
    if (def.isBoss) {
      const bossItems: (InventoryEntry | null)[] = Array(8).fill(null);
      for (let i = 0; i < 4; i++) bossItems[i] = rollLootItem('boss_chest', this.rng);
      bossItems[4] = { itemId: e.kind === 'boss_chemist' ? 'keycard_clinic' : 'keycard_depot', qty: 1, durability: 3 };
      this.spawnDropBag(bossItems, e.x, e.y, 'boss_chest');
      this.emit({ type: 'TOAST', text: `${def.name} повержен! Выпал босс-ящик с трофеями!`, tone: 'ok' });
    }
  };

  step(): void {
    if (this.phase !== 'RAID_ACTIVE') return;
    this.tick += 1;
    this.raidTimeSec += TICK_DT;
    this.tickNoises = [];

    if (this.beaconCooldownSec > 0) this.beaconCooldownSec = Math.max(0, this.beaconCooldownSec - TICK_DT);

    // Mid-raid Airdrop event
    if (this.airdropEtaSec > 0) {
      this.airdropEtaSec = Math.max(0, this.airdropEtaSec - TICK_DT);
      if (this.airdropEtaSec === 0 && !this.airdropDropped) {
        this.airdropDropped = true;
        const dropItems: (InventoryEntry | null)[] = Array(6).fill(null);
        for (let i = 0; i < 4; i++) dropItems[i] = rollLootItem('airdrop', this.rng);
        const s = this.map.airdropSpot;
        this.spawnDropBag(dropItems, s.x, s.y, 'airdrop');
        this.hazards.push({ id: this.nextHazardId++, kind: 'airdrop_beacon', x: s.x, y: s.y, radiusPx: 260, lifeLeftSec: 75, pulseTimerSec: 1.5 });
        this.addNoise(s.x, s.y, 1300, 'airdrop');
        this.emit({ type: 'TOAST', text: 'ЭЙРДРОП ПРИЗЕМЛИЛСЯ! Зелёный дым на карте — монстры стягиваются к ящику!', tone: 'warn' });
      }
    }

    // Night Surge Trigger
    if (!this.surgeActive && this.raidTimeSec >= this.surgeStartsSec) {
      this.surgeActive = true;
      this.surgeSpawnTimerSec = 10;
      this.emit({ type: 'SURGE_STARTED' });
      this.emit({ type: 'TOAST', text: 'НОЧНАЯ ВОЛНА! Заражённые выходят на охоту — к выходу!', tone: 'danger' });
    }

    if (this.surgeActive) {
      this.surgeSpawnTimerSec -= TICK_DT;
      if (this.surgeSpawnTimerSec <= 0 && this.enemies.filter((e) => e.hp > 0).length < 28) {
        this.surgeSpawnTimerSec = 26;
        const alive = this.players.filter((p) => p.status === 'IN_RAID');
        if (alive.length > 0) {
          const anchor = alive[Math.floor(this.rng.next() * alive.length)];
          const angle = this.rng.next() * Math.PI * 2;
          const sx = Math.max(TILE_SIZE * 2, Math.min((MAP_SIZE - 2) * TILE_SIZE, anchor.x + Math.cos(angle) * 620));
          const sy = Math.max(TILE_SIZE * 2, Math.min((MAP_SIZE - 2) * TILE_SIZE, anchor.y + Math.sin(angle) * 620));
          const safe = resolveCircleTileCollisions(this.map.tiles, sx, sy, PLAYER_RADIUS);
          this.spawnEnemy('runner', safe.x, safe.y, 'chase');
          this.spawnEnemy('beast', safe.x + 36, safe.y + 24, 'chase');
        }
      }
    }

    // Step Live Grenades
    for (let i = this.liveGrenades.length - 1; i >= 0; i--) {
      const g = this.liveGrenades[i];
      g.fuseLeftSec -= TICK_DT;
      if (g.fuseLeftSec <= 0) {
        this.liveGrenades.splice(i, 1);
        this.detonateGrenade(g);
      }
    }

    // Step Active Hazards (Flares, Smoke, Molotov Fire, Airdrop beacon)
    const smokeClouds: SmokeCloudArea[] = [];
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.lifeLeftSec -= TICK_DT;
      h.pulseTimerSec -= TICK_DT;

      if (h.kind === 'smoke') {
        smokeClouds.push({ x: h.x, y: h.y, radiusPx: h.radiusPx });
      } else if (h.kind === 'flare' && h.pulseTimerSec <= 0) {
        h.pulseTimerSec = 1.6;
        this.addNoise(h.x, h.y, 570, 'decoy');
      } else if (h.kind === 'fire' && h.pulseTimerSec <= 0) {
        h.pulseTimerSec = 0.5;
        for (const e of this.enemies) {
          if (e.hp > 0 && Math.hypot(e.x - h.x, e.y - h.y) <= h.radiusPx) {
            damageEnemyEntity(e, 14, 0.9, null, (ev) => this.emit(ev), this.handleEnemyKilled);
          }
        }
      }
      if (h.lifeLeftSec <= 0) this.hazards.splice(i, 1);
    }

    // Step Players
    for (const p of this.players) {
      if (p.fireCooldownMs > 0) p.fireCooldownMs = Math.max(0, p.fireCooldownMs - TICK_MS);
      if (p.meleeCooldownMs > 0) p.meleeCooldownMs = Math.max(0, p.meleeCooldownMs - TICK_MS);
      if (p.echoCooldownSec > 0) p.echoCooldownSec = Math.max(0, p.echoCooldownSec - TICK_DT);
      if (p.painkillerSec > 0) p.painkillerSec = Math.max(0, p.painkillerSec - TICK_DT);

      const q = this.inputQueues.get(p.id) ?? [];
      const cmd = q.shift() ?? null;
      if (cmd) {
        p.ackInputSeq = cmd.inputSeq;
        p.lastSentAt = cmd.sentAt;
      }

      if (p.status === 'ECHO_PING') {
        if (cmd) {
          const next = stepPlayerMove(this.map.tiles, p.x, p.y, cmd.moveX, cmd.moveY, 270, TICK_DT, PLAYER_RADIUS);
          p.x = next.x;
          p.y = next.y;
          p.aimAngle = cmd.aimAngle;
          if ((cmd.mask & InputMask.ECHO_DECOY) && p.echoCooldownSec <= 0) {
            p.echoCooldownSec = this.echoCooldownBase;
            const px = Math.max(72, Math.min(MAP_SIZE * TILE_SIZE - 72, p.x + Math.cos(cmd.aimAngle) * 300));
            const py = Math.max(72, Math.min(MAP_SIZE * TILE_SIZE - 72, p.y + Math.sin(cmd.aimAngle) * 300));
            this.addNoise(px, py, 660, 'decoy', p.id);
          }
        }
        continue;
      }

      if (p.status === 'DOWNED') {
        p.bleedoutLeftSec -= TICK_DT;
        if (cmd) {
          const next = stepPlayerMove(this.map.tiles, p.x, p.y, cmd.moveX, cmd.moveY, 70, TICK_DT, PLAYER_RADIUS);
          p.x = next.x;
          p.y = next.y;
        }
        if (p.bleedoutLeftSec <= 0) {
          this.killDownedPlayer(p);
        }
        continue;
      }

      if (p.status !== 'IN_RAID') continue;

      // Survival Trauma & Radiation Zone Ticks
      p.trauma.hunger = Math.max(0, p.trauma.hunger - 0.045 * TICK_DT);
      p.trauma.thirst = Math.max(0, p.trauma.thirst - 0.06 * TICK_DT);

      let inRadZone = false;
      for (const rz of this.map.radZones) {
        if (Math.hypot(p.x - rz.x, p.y - rz.y) <= rz.radiusPx) {
          inRadZone = true;
          const maskDef = p.profile.equipment.mask ? ITEMS[p.profile.equipment.mask.itemId]?.mask : undefined;
          let prot = 0;
          if (maskDef && p.profile.equipment.mask && (p.profile.equipment.mask.durability ?? 0) > 0) {
            prot = maskDef.radProtect;
            p.profile.equipment.mask.durability = Math.max(0, (p.profile.equipment.mask.durability ?? 0) - TICK_DT);
          }
          p.trauma.radiation = Math.min(100, p.trauma.radiation + rz.radPerSec * (1 - prot) * TICK_DT);
        }
      }
      // Boss radiation aura
      for (const e of this.enemies) {
        if (e.hp > 0) {
          const ed = ENEMIES[e.kind];
          if (ed.radAuraRadiusPx && ed.radPerSec && Math.hypot(p.x - e.x, p.y - e.y) <= ed.radAuraRadiusPx) {
            inRadZone = true;
            p.trauma.radiation = Math.min(100, p.trauma.radiation + ed.radPerSec * TICK_DT);
          }
        }
      }

      // Dynamic MaxHP radiation cap (reversible with Antirad!)
      const radCap = p.trauma.radiation >= 35 ? Math.max(40, Math.round(100 - (p.trauma.radiation - 30) * 0.7)) : 100;
      p.maxHp = radCap;
      if (p.hp > p.maxHp) p.hp = p.maxHp;

      if (p.trauma.bleed > 0) {
        p.bleedTickTimerSec += TICK_DT;
        const interval = p.trauma.bleed === 2 ? 1.8 : 3.2;
        if (p.bleedTickTimerSec >= interval) {
          p.bleedTickTimerSec = 0;
          this.damagePlayer(p.id, p.trauma.bleed === 2 ? 3 : 1, 0, 0, false);
        }
      }

      p.weightKg = computeProfileWeightKg(p.profile);
      const maxCarry = computeMaxCarryWeightKg(p.profile);
      p.statusFlags = computeStatusFlags(p.trauma, p.painkillerSec, inRadZone, p.weightKg, maxCarry);

      // Battery drain / low passive trickling
      const gunEntry = getActiveGunEntry(p);
      const effGun = computeEffectiveWeaponStats(gunEntry);
      if (p.flashlightOn) {
        const drainRate = effGun?.hasTacLight ? 1.2 : 1.0;
        p.battery = Math.max(0, p.battery - drainRate * TICK_DT);
        if (p.battery <= 0) {
          p.flashlightOn = false;
          this.emit({ type: 'TOAST', text: 'Фонарь сел! Зарядка до 35%...', tone: 'warn' });
        }
      } else {
        const cap = p.maxBattery * 0.35;
        if (p.battery < cap) p.battery = Math.min(cap, p.battery + p.maxBattery * 0.03 * TICK_DT);
      }

      // Reload & Unjam timers
      if (p.unjamLeftMs > 0) {
        p.unjamLeftMs = Math.max(0, p.unjamLeftMs - TICK_MS);
        if (p.unjamLeftMs === 0 && gunEntry) {
          gunEntry.jammed = false;
          p.jamImmunityShots = 3;
          p.profileDirty = true;
          this.emit({ type: 'TOAST', text: 'Затвор передёрнут — можно стрелять!', tone: 'ok' });
        }
      }
      if (p.reloadLeftMs > 0) {
        p.reloadLeftMs = Math.max(0, p.reloadLeftMs - TICK_MS);
        if (p.reloadLeftMs === 0 && gunEntry && effGun) {
          const need = effGun.magSize - (gunEntry.ammoInMag ?? 0);
          const avail = countItemInSlots(p.profile.backpack, effGun.defaultAmmoId) + countItemInSlots(p.profile.belt, effGun.defaultAmmoId);
          const load = Math.min(need, avail);
          if (load > 0 && consumeItemFromBeltOrBackpack(p.profile, effGun.defaultAmmoId, load)) {
            gunEntry.ammoInMag = (gunEntry.ammoInMag ?? 0) + load;
            p.profileDirty = true;
          }
        }
      }

      // Medical / Food channel
      if (p.healLeftMs > 0) {
        p.healLeftMs = Math.max(0, p.healLeftMs - TICK_MS);
        if (p.healLeftMs === 0 && p.healingBeltIdx >= 0) {
          const entry = p.profile.belt[p.healingBeltIdx];
          const def = entry ? ITEMS[entry.itemId] : undefined;
          if (entry && def) {
            const res = applyMedicalOrConsumable(p.profile, p.trauma, def, p.hp, p.maxHp);
            p.hp = res.hp;
            if (res.painkillerSec > 0) p.painkillerSec = res.painkillerSec;
            if (res.staminaBoost > 0) p.stamina = Math.min(100, p.stamina + res.staminaBoost);
            entry.qty -= 1;
            if (entry.qty <= 0) p.profile.belt[p.healingBeltIdx] = null;
            p.profileDirty = true;
          }
          p.healingBeltIdx = -1;
        }
      }

      if (!cmd) continue;
      p.aimAngle = cmd.aimAngle;
      p.activeSlot = cmd.activeSlot;
      p.aimingOptic = Boolean(cmd.mask & InputMask.AIM_OPTIC);

      if ((cmd.mask & InputMask.FLASHLIGHT) && !(p.lastMask & InputMask.FLASHLIGHT)) {
        p.flashlightOn = !p.flashlightOn && p.battery > 1;
      }
      if ((cmd.mask & InputMask.TOGGLE_LASER) && !(p.lastMask & InputMask.TOGGLE_LASER)) {
        p.laserOn = !p.laserOn;
      }
      if ((cmd.mask & InputMask.CYCLE_ORDNANCE) && !(p.lastMask & InputMask.CYCLE_ORDNANCE)) {
        const ordList = ['flare', 'grenade_frag', 'molotov', 'grenade_smoke'];
        const curIdx = ordList.indexOf(p.preferredOrdnanceId ?? 'flare');
        for (let k = 1; k <= ordList.length; k++) {
          const cand = ordList[(curIdx + k) % ordList.length];
          if (countItemInSlots(p.profile.belt, cand) + countItemInSlots(p.profile.backpack, cand) > 0) {
            p.preferredOrdnanceId = cand;
            this.emit({ type: 'TOAST', text: `Выбрано [G]: ${ITEMS[cand].shortName}`, tone: 'info' });
            break;
          }
        }
      }

      if ((cmd.mask & InputMask.CYCLE_AMMO) && !(p.lastMask & InputMask.CYCLE_AMMO) && gunEntry && effGun) {
        const nextAmmo = findNextCaliberAmmoId(p.profile, effGun.caliber, effGun.defaultAmmoId);
        if (nextAmmo) {
          // Return unloaded rounds safely into backpack before swapping type
          if ((gunEntry.ammoInMag ?? 0) > 0) {
            addItemToSlots(p.profile.backpack, { itemId: effGun.defaultAmmoId, qty: gunEntry.ammoInMag! });
            gunEntry.ammoInMag = 0;
          }
          gunEntry.loadedAmmoId = nextAmmo;
          p.reloadLeftMs = effGun.reloadMs;
          p.profileDirty = true;
          this.emit({ type: 'TOAST', text: `Смена патронов на: ${ITEMS[nextAmmo].shortName}`, tone: 'info' });
        }
      }

      // Ordnance / Flare Throw [G]
      if ((cmd.mask & InputMask.THROW_FLARE) && !(p.lastMask & InputMask.THROW_FLARE)) {
        const picked = findPreferredOrdnance(p.profile, p.preferredOrdnanceId);
        if (picked.total > 0 && consumeItemFromBeltOrBackpack(p.profile, picked.itemId, 1)) {
          p.profileDirty = true;
          const hit = castRayGridDDA(this.map.tiles, p.x, p.y, p.aimAngle, 210);
          const dist = Math.max(24, hit.dist - 16);
          const gx = p.x + Math.cos(p.aimAngle) * dist;
          const gy = p.y + Math.sin(p.aimAngle) * dist;
          const oDef = ITEMS[picked.itemId]?.ordnance;

          if (oDef?.kind === 'flare') {
            this.hazards.push({ id: this.nextHazardId++, kind: 'flare', x: gx, y: gy, radiusPx: oDef.radiusPx, lifeLeftSec: oDef.durationSec, pulseTimerSec: 0.1 });
            this.addNoise(gx, gy, oDef.noisePx, 'decoy', p.id);
            this.emit({ type: 'TOAST', text: 'Брошен сигнальный фаер!', tone: 'info' });
          } else if (oDef) {
            this.liveGrenades.push({
              x: gx,
              y: gy,
              kind: oDef.kind as ActiveGrenade['kind'],
              fuseLeftSec: Math.max(0.05, oDef.fuseSec),
              ownerId: p.id,
            });
            this.emit({ type: 'TOAST', text: `Брошено: ${ITEMS[picked.itemId].shortName}!`, tone: 'warn' });
          }
        } else {
          this.emit({ type: 'TOAST', text: 'Нет фаеров или гранат!', tone: 'warn' });
        }
      }

      // Movement & Speed
      const isMoving = Math.hypot(cmd.moveX, cmd.moveY) > 0.1;
      const isSneak = Boolean(cmd.mask & InputMask.SNEAK);
      const wantsSprint = Boolean(cmd.mask & InputMask.SPRINT) && isMoving;
      const spd = computePlayerMoveSpeed({
        baseMode: false,
        downed: false,
        sneaking: isSneak,
        wantsSprint,
        stamina: p.stamina,
        staminaCooldownSec: p.staminaCooldownSec,
        statusFlags: p.statusFlags,
      });

      p.moving = isMoving;
      p.sneaking = isSneak;
      p.sprinting = spd.sprinting;
      p.moveSpeedMult = spd.moveSpeedMult;

      if (spd.sprinting) {
        p.stamina = Math.max(0, p.stamina - 24 * TICK_DT);
        if (p.stamina <= 0) p.staminaCooldownSec = 0.8;
      } else {
        const hungerFactor = p.trauma.hunger < 20 || p.trauma.thirst < 20 ? 0.5 : 1.0;
        if (p.staminaCooldownSec > 0) p.staminaCooldownSec = Math.max(0, p.staminaCooldownSec - TICK_DT);
        else p.stamina = Math.min(100, p.stamina + 22 * hungerFactor * TICK_DT);
      }

      if (isMoving) {
        if (p.openContainerId !== null) p.openContainerId = null;
        if (p.lockpickContainerId !== null) p.lockpickContainerId = null;
        if (spd.sprinting) p.healLeftMs = 0;

        const moved = stepPlayerMove(this.map.tiles, p.x, p.y, cmd.moveX, cmd.moveY, spd.speed, TICK_DT, PLAYER_RADIUS);
        p.x = moved.x;
        p.y = moved.y;

        p.footstepTimerSec += TICK_DT;
        const interval = spd.sprinting ? 0.32 : isSneak ? 0.65 : 0.45;
        if (p.footstepTimerSec >= interval) {
          p.footstepTimerSec = 0;
          const noiseMult = this.weather === 'storm' ? 0.72 : 1.0;
          const stepNoise = (spd.sprinting ? FOOTSTEP_NOISE_SPRINT : isSneak ? FOOTSTEP_NOISE_SNEAK : FOOTSTEP_NOISE_WALK) * noiseMult;
          this.addNoise(p.x, p.y, Math.round(stepNoise), 'self', p.id);
        }
      } else {
        p.footstepTimerSec = 0.3;
      }

      // Reload OR Unjam [R]
      if ((cmd.mask & InputMask.RELOAD) && !(p.lastMask & InputMask.RELOAD)) {
        if (gunEntry?.jammed && p.unjamLeftMs <= 0) {
          p.unjamLeftMs = 650;
          this.emit({ type: 'TOAST', text: 'Устранение клина...', tone: 'info' });
        } else if (gunEntry && effGun && (gunEntry.ammoInMag ?? 0) < effGun.magSize && p.reloadLeftMs <= 0) {
          if (countAllForCaliber(p.profile, effGun.defaultAmmoId) > 0) {
            p.reloadLeftMs = effGun.reloadMs;
          } else {
            this.emit({ type: 'TOAST', text: `Нет патронов (${ITEMS[effGun.defaultAmmoId]?.shortName})!`, tone: 'warn' });
          }
        } else if (p.battery < p.maxBattery * 0.75 && consumeItemFromBeltOrBackpack(p.profile, 'battery_cell', 1)) {
          p.battery = p.maxBattery;
          p.flashlightOn = true;
          p.profileDirty = true;
          this.emit({ type: 'TOAST', text: 'Аккумулятор фонаря заменён!', tone: 'ok' });
        }
      }

      // Smart Triage [Q]
      if ((cmd.mask & InputMask.USE_HEAL) && !(p.lastMask & InputMask.USE_HEAL) && p.healLeftMs <= 0) {
        const beltIdx = pickSmartBeltTriageSlot(p.profile.belt, p.trauma, p.hp, p.maxHp);
        if (beltIdx >= 0 && p.profile.belt[beltIdx]) {
          const item = p.profile.belt[beltIdx]!;
          const hDef = ITEMS[item.itemId]?.heal;
          p.healLeftMs = hDef?.channelMs ?? 1000;
          p.healingBeltIdx = beltIdx;
          if (hDef) this.addNoise(p.x, p.y, hDef.noisePx, 'self', p.id);
        } else if (p.battery < p.maxBattery * 0.8 && consumeItemFromBeltOrBackpack(p.profile, 'battery_cell', 1)) {
          p.battery = p.maxBattery;
          p.flashlightOn = true;
          p.profileDirty = true;
        }
      }

      // Combat: Melee or Firearm
      const wantsMelee = Boolean(cmd.mask & InputMask.MELEE) || (p.activeSlot === 2 && Boolean(cmd.mask & InputMask.FIRE));
      const fireHeld = Boolean(cmd.mask & InputMask.FIRE);
      const fireEdge = fireHeld && !(p.lastMask & InputMask.FIRE);
      const wantsFire = p.activeSlot !== 2 && !wantsMelee && (effGun?.autoFire ? fireHeld : fireEdge);

      if (wantsMelee && p.meleeCooldownMs <= 0) {
        performPlayerMelee(
          p,
          this.enemies,
          this.map.tiles,
          (x, y, r, s, pid) => this.addNoise(x, y, r, s, pid),
          (e) => this.emit(e),
          (en) => this.handleEnemyKilled(en),
        );
      } else if (wantsFire && p.fireCooldownMs <= 0 && p.reloadLeftMs <= 0 && p.unjamLeftMs <= 0) {
        performPlayerShot(
          p,
          cmd.viewTick,
          this.tick,
          this.enemies,
          this.enemyHistory,
          this.map.tiles,
          this.rng,
          (tx, ty, tile) => this.setTile(tx, ty, tile),
          (x, y, r, s, pid) => this.addNoise(x, y, r, s, pid),
          (e) => this.emit(e),
          (en) => this.handleEnemyKilled(en),
        );
      }

      // Doors / Loot / Extraction / Beacon / Lockpick
      stepPlayerInteraction(
        p,
        {
          map: this.map,
          players: this.players,
          enemies: this.enemies,
          searchedContainers: this.searchedContainers,
          beaconCooldownSec: this.beaconCooldownSec,
          beaconSirenAccum: this.beaconSirenAccum,
          extraExtractUnlocked: this.extraExtractUnlocked,
          holdingE: Boolean(cmd.mask & InputMask.INTERACT),
          justPressedE: Boolean(cmd.mask & InputMask.INTERACT) && !(p.lastMask & InputMask.INTERACT),
          setTile: (tx, ty, tile) => this.setTile(tx, ty, tile),
          addNoise: (x, y, r, s, pid) => this.addNoise(x, y, r, s, pid),
          emit: (e) => this.emit(e),
          setBeaconCooldown: (v) => (this.beaconCooldownSec = v),
          setBeaconSirenAccum: (v) => (this.beaconSirenAccum = v),
          onPlayerExtracted: (pl) => this.settlePlayer(pl as SimPlayer, true),
        },
        this.tick,
      );

      p.lastMask = cmd.mask;
    }

    // Player separation + wall clamp
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (a.status !== 'IN_RAID' && a.status !== 'DOWNED') continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (b.status !== 'IN_RAID' && b.status !== 'DOWNED') continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const minD = PLAYER_RADIUS * 1.9;
        if (d > 0.001 && d < minD) {
          const push = (minD - d) * 0.5;
          a.x -= (dx / d) * push;
          a.y -= (dy / d) * push;
          b.x += (dx / d) * push;
          b.y += (dy / d) * push;
        }
      }
      const res = resolveCircleTileCollisions(this.map.tiles, a.x, a.y, PLAYER_RADIUS);
      a.x = res.x;
      a.y = res.y;
    }

    // Step Enemies + Bosses
    const fields = stepEnemies({
      tiles: this.map.tiles,
      tick: this.tick,
      dtSec: TICK_DT,
      dtMs: TICK_MS,
      rng: this.rng,
      enemies: this.enemies,
      players: this.players.map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        flashlightOn: p.flashlightOn,
        alive: p.status === 'IN_RAID',
      })),
      noises: this.tickNoises,
      smokeClouds,
      cachedNormalField: this.cachedNormalField,
      cachedMutantField: this.cachedMutantField,
      scratchNormalDist: this.scratchNormalDist,
      scratchMutantDist: this.scratchMutantDist,
      scratchQueue: this.scratchQueue,
      onDoorSmashed: (tx, ty) => {
        this.setTile(tx, ty, TileKind.DOOR_OPEN);
        this.addNoise(tx * TILE_SIZE + TILE_SIZE * 0.5, ty * TILE_SIZE + TILE_SIZE * 0.5, 570, 'enemy');
      },
      onAttackPlayer: (playerId, enemy, dmg) => {
        const eDef = ENEMIES[enemy.kind];
        this.damagePlayer(playerId, dmg, eDef.bleedChance, eDef.fractureChance ?? 0, false);
      },
      onRangedAttack: (enemy, tx, ty, dmg, isAcid) => {
        this.emit({ type: 'SHOT_FIRED', playerId: -enemy.id, x1: enemy.x, y1: enemy.y, x2: tx, y2: ty, weaponId: isAcid ? 'acid_spit' : 'akm', hit: true });
        for (const p of this.players) {
          if (p.status === 'IN_RAID' && Math.hypot(p.x - tx, p.y - ty) <= 44) {
            this.damagePlayer(p.id, dmg, isAcid ? 0 : 0.35, 0, isAcid);
          }
        }
      },
    });
    this.cachedNormalField = fields.normalField;
    this.cachedMutantField = fields.mutantField;

    const framePos = new Map<number, { x: number; y: number }>();
    for (const e of this.enemies) {
      if (e.hp > 0) framePos.set(e.id, { x: e.x, y: e.y });
    }
    this.enemyHistory.push({ tick: this.tick, pos: framePos });
    if (this.enemyHistory.length > HIT_REWIND_MAX_TICKS + 4) this.enemyHistory.shift();

    this.checkRaidCompletion();
  }

  private detonateGrenade(g: ActiveGrenade): void {
    const owner = this.players.find((p) => p.id === g.ownerId) ?? null;
    if (g.kind === 'smoke') {
      this.hazards.push({ id: this.nextHazardId++, kind: 'smoke', x: g.x, y: g.y, radiusPx: 170, lifeLeftSec: 16, pulseTimerSec: 0 });
      this.addNoise(g.x, g.y, 320, 'self', g.ownerId);
      return;
    }
    if (g.kind === 'molotov') {
      this.emit({ type: 'EXPLOSION', x: g.x, y: g.y, radiusPx: 145, kind: 'molotov' });
      this.hazards.push({ id: this.nextHazardId++, kind: 'fire', x: g.x, y: g.y, radiusPx: 145, lifeLeftSec: 10, pulseTimerSec: 0.1 });
      this.addNoise(g.x, g.y, 680, 'self', g.ownerId);
      return;
    }

    // Frag Grenade
    this.emit({ type: 'EXPLOSION', x: g.x, y: g.y, radiusPx: 195, kind: 'frag' });
    this.addNoise(g.x, g.y, 1350, 'self', g.ownerId);
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const d = Math.hypot(e.x - g.x, e.y - g.y);
      if (d <= 200 && !isWallBlockingExplosion(this.map.tiles, g.x, g.y, e.x, e.y)) {
        const dmg = Math.round(185 * (1 - d / 240));
        damageEnemyEntity(e, dmg, 0.72, owner, (ev) => this.emit(ev), this.handleEnemyKilled);
      }
    }
    for (const p of this.players) {
      if (p.status !== 'IN_RAID') continue;
      const d = Math.hypot(p.x - g.x, p.y - g.y);
      if (d <= 165 && !isWallBlockingExplosion(this.map.tiles, g.x, g.y, p.x, p.y)) {
        const dmg = Math.round(95 * (1 - d / 200));
        this.damagePlayer(p.id, dmg, 0.55, 0.25, false);
      }
    }
  }

  private damagePlayer(playerId: number, rawDmg: number, bleedChance: number, fractureChance: number, isAcid: boolean): void {
    const p = this.players.find((x) => x.id === playerId);
    if (!p || p.status !== 'IN_RAID') return;

    const res = applyIncomingPlayerHit(p.profile, p.hp, p.trauma, rawDmg, bleedChance, fractureChance, isAcid, this.rng, (ev) =>
      this.emit(ev),
    );
    p.hp = res.hp;
    if (res.armoredHit || res.traumaDirty) p.profileDirty = true;
    this.emit({ type: 'HIT', x: p.x, y: p.y, targetType: 'player', targetId: p.id, dmg: rawDmg, armored: res.armoredHit });

    if (p.hp <= 0) {
      if (!this.isCoop) {
        p.status = 'DEAD_SPECTATING';
        this.emit({ type: 'PLAYER_STATUS', playerId: p.id, status: 'DEAD_SPECTATING', reason: 'Погиб в рейде' });
        this.settlePlayer(p, false);
      } else {
        p.status = 'DOWNED';
        p.bleedoutLeftSec = 30 + this.downedBonusSec;
        this.emit({ type: 'PLAYER_STATUS', playerId: p.id, status: 'DOWNED', reason: 'Тяжело ранен!' });
      }
    }
  }

  private killDownedPlayer(p: SimPlayer): void {
    const dropped: (InventoryEntry | null)[] = [];
    if (p.profile.equipment.primary) dropped.push(cloneEntry(p.profile.equipment.primary));
    if (p.profile.equipment.secondary) dropped.push(cloneEntry(p.profile.equipment.secondary));
    if (p.profile.equipment.armor) dropped.push(cloneEntry(p.profile.equipment.armor));
    if (p.profile.equipment.helmet) dropped.push(cloneEntry(p.profile.equipment.helmet));
    for (const b of p.profile.backpack) if (b) dropped.push(cloneEntry(b));
    if (dropped.length > 0) this.spawnDropBag(dropped, p.x, p.y, 'death_bag');

    p.status = 'ECHO_PING';
    const alive = this.players.find((a) => a.id !== p.id && (a.status === 'IN_RAID' || a.status === 'DOWNED'));
    if (alive) p.spectateId = alive.id;
    this.emit({ type: 'PLAYER_STATUS', playerId: p.id, status: 'ECHO_PING', reason: 'Перешёл в режим Эхо' });
  }

  private settlePlayer(p: SimPlayer, extracted: boolean): void {
    if (p.settled) return;
    p.settled = true;
    this.callbacks.onPlayerSettled?.({
      token: p.token,
      districtId: this.districtId,
      extracted,
      hpAfter: extracted ? p.hp : 50,
      kills: p.kills,
      killsByKind: p.killsByKind,
      bossKills: p.bossKills,
      survivedSurge: this.surgeActive && extracted,
      traumaAfter: { ...p.trauma },
      finalProfile: cloneProfile(p.profile),
    });
  }

  private checkRaidCompletion(): void {
    const anyActive = this.players.some((p) => p.status === 'IN_RAID' || p.status === 'DOWNED' || p.status === 'DISCONNECTED');
    if (anyActive) return;

    for (const p of this.players) {
      if (!p.settled) this.settlePlayer(p, false);
    }
    this.phase = 'POST_RAID_SETTLEMENT';
    this.callbacks.onRaidFinished?.();
  }

  forceFinishAbandoned(): void {
    for (const p of this.players) {
      if (!p.settled) this.settlePlayer(p, false);
    }
    this.phase = 'POST_RAID_SETTLEMENT';
  }

  buildSnapshotForPlayer(viewerId: number, full: boolean): SimSnapshot {
    const viewer = this.players.find((p) => p.id === viewerId);
    const viewX = viewer?.spectateId ? (this.players.find((x) => x.id === viewer.spectateId)?.x ?? viewer.x) : (viewer?.x ?? 1920);
    const viewY = viewer?.spectateId ? (this.players.find((x) => x.id === viewer.spectateId)?.y ?? viewer.y) : (viewer?.y ?? 1920);

    if (viewer && viewer.profileDirty) {
      viewer.profileRev += 1;
      viewer.profileDirty = false;
    }

    const playersSnap: PlayerSnapshot[] = this.players.map((p) => {
      const gun = getActiveGunEntry(p);
      const eff = computeEffectiveWeaponStats(gun);
      const held = p.activeSlot === 2 ? p.profile.equipment.melee : gun ?? p.profile.equipment.melee;
      return {
        id: p.id,
        token: p.token,
        name: p.name,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        aimAngle: Math.round(p.aimAngle * 1000) / 1000,
        moving: p.moving,
        sneaking: p.sneaking,
        sprinting: p.sprinting,
        aimingOptic: p.aimingOptic,
        hp: p.hp,
        maxHp: p.maxHp,
        stamina: Math.round(p.stamina),
        battery: Math.round(p.battery),
        maxBattery: p.maxBattery,
        flashlightOn: p.flashlightOn,
        status: p.status,
        activeSlot: p.activeSlot,
        heldItemId: held?.itemId ?? null,
        primaryId: p.profile.equipment.primary?.itemId ?? null,
        secondaryId: p.profile.equipment.secondary?.itemId ?? null,
        meleeId: p.profile.equipment.melee?.itemId ?? null,
        armorId: p.profile.equipment.armor?.itemId ?? null,
        armorDurability: p.profile.equipment.armor?.durability ?? 0,
        helmetId: p.profile.equipment.helmet?.itemId ?? null,
        maskId: p.profile.equipment.mask?.itemId ?? null,
        maskFilterSec: Math.round(p.profile.equipment.mask?.durability ?? 0),
        backpackGearId: p.profile.equipment.backpackGear?.itemId ?? null,
        wFlags: computeWeaponVisualFlags(gun, p.laserOn, p.flashlightOn),
        loadedAmmoId: eff?.defaultAmmoId ?? null,
        weaponDurability: Math.round(gun?.durability ?? 100),
        ordnanceId: findPreferredOrdnance(p.profile, p.preferredOrdnanceId).itemId,
        ordnanceCount: findPreferredOrdnance(p.profile, p.preferredOrdnanceId).total,
        magAmmo: gun?.ammoInMag ?? 0,
        reserveAmmo: eff ? countAllForCaliber(p.profile, eff.defaultAmmoId) : 0,
        reloadLeftMs: p.reloadLeftMs || p.unjamLeftMs,
        statusFlags: p.statusFlags,
        moveSpeedMult: Math.round(p.moveSpeedMult * 100) / 100,
        radiation: Math.round(p.trauma.radiation),
        hunger: Math.round(p.trauma.hunger),
        thirst: Math.round(p.trauma.thirst),
        weightKg: p.weightKg,
        interactProgress: Math.round(p.interactProgress * 100) / 100,
        interactLabel: p.id === viewer?.id ? p.interactLabel : '',
        bleedoutLeftSec: Math.ceil(p.bleedoutLeftSec),
        echoCooldownSec: Math.ceil(p.echoCooldownSec),
        extractProgressSec: Math.round(p.extractProgressSec * 10) / 10,
        spectateId: p.spectateId,
        kills: p.kills,
        opticRangePx: eff?.opticPeekPx ?? 90,
      };
    });

    const enemiesSnap = this.enemies
      .filter((e) => e.hp > 0 && Math.hypot(e.x - viewX, e.y - viewY) <= SNAPSHOT_CULL_RADIUS)
      .map((e) => ({
        id: e.id,
        kind: e.kind,
        x: Math.round(e.x * 10) / 10,
        y: Math.round(e.y * 10) / 10,
        angle: Math.round(e.angle * 100) / 100,
        moving: e.moving,
        hp: e.hp,
        maxHp: e.maxHp,
        alert: e.alert,
        isBoss: ENEMIES[e.kind].isBoss || undefined,
        windup: e.bossWindupSec && e.bossWindupSec > 0 ? true : undefined,
      }));

    const hazardsSnap: HazardSnapshot[] = [
      ...this.hazards.map((h) => ({
        id: h.id,
        kind: h.kind,
        x: Math.round(h.x),
        y: Math.round(h.y),
        radiusPx: h.radiusPx,
        lifeLeftSec: Math.round(h.lifeLeftSec * 10) / 10,
      })),
      ...this.map.radZones.map((rz, idx) => ({
        id: 9000 + idx,
        kind: 'rad' as const,
        x: Math.round(rz.x),
        y: Math.round(rz.y),
        radiusPx: rz.radiusPx,
        lifeLeftSec: 999,
      })),
    ];

    const containersSnap: ContainerSnapshot[] = full
      ? this.map.containers.map((c) => ({
          id: c.id,
          x: c.x,
          y: c.y,
          kind: c.kind,
          searched: this.searchedContainers.has(c.id),
          itemCount: c.items.filter(Boolean).length,
          locked: c.locked,
          lockLevel: c.lockLevel,
        }))
      : [];

    let openContainer: SimSnapshot['openContainer'] = null;
    if (viewer && viewer.openContainerId !== null && this.searchedContainers.has(viewer.openContainerId)) {
      const c = this.map.containers.find((x) => x.id === viewer.openContainerId);
      if (c && !c.locked && Math.hypot(c.x - viewer.x, c.y - viewer.y) <= CONTAINER_OPEN_MAX_DIST) {
        openContainer = { containerId: c.id, items: c.items };
      } else {
        viewer.openContainerId = null;
      }
    }

    let lockpickPrompt: SimSnapshot['lockpickPrompt'] = null;
    if (viewer && viewer.lockpickContainerId !== null) {
      const c = this.map.containers.find((x) => x.id === viewer.lockpickContainerId);
      if (c && c.locked && Math.hypot(c.x - viewer.x, c.y - viewer.y) <= CONTAINER_OPEN_MAX_DIST) {
        lockpickPrompt = { containerId: c.id, level: c.lockLevel ?? 2, seed: viewer.lockpickSeed };
      } else {
        viewer.lockpickContainerId = null;
      }
    }

    return {
      t: 'snapshot',
      full,
      tick: this.tick,
      serverTimeMs: Date.now(),
      echoSentAt: viewer?.lastSentAt ?? 0,
      phase: this.phase,
      myPlayerId: viewer?.id ?? 0,
      ackInputSeq: viewer?.ackInputSeq ?? 0,
      profileRev: viewer?.profileRev ?? 0,
      districtId: this.districtId,
      raidSeed: this.raidSeed,
      raidTimeSec: Math.round(this.raidTimeSec * 10) / 10,
      surgeStartsSec: this.surgeStartsSec,
      surgeActive: this.surgeActive,
      weather: this.weather,
      airdropEtaSec: Math.ceil(this.airdropEtaSec),
      beaconCooldownSec: Math.ceil(this.beaconCooldownSec),
      revealLootHints: this.revealLootHints,
      extraExtractUnlocked: this.extraExtractUnlocked,
      players: playersSnap,
      enemies: enemiesSnap,
      hazards: hazardsSnap,
      containers: containersSnap,
      openContainer,
      lockpickPrompt,
      tileDiffs: full ? [...this.tileDiffs.entries()] : [],
      lobby: null,
      myProfile: viewer ? cloneProfile(viewer.profile) : null,
      lastRaidSummary: null,
    };
  }
}

function countAllForCaliber(profile: PlayerProfile, ammoId: string): number {
  return countItemInSlots(profile.backpack, ammoId) + countItemInSlots(profile.belt, ammoId);
}
