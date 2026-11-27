import {
  BACKPACK_SLOTS,
  ENEMIES,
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
  type FlareSnapshot,
  type InventoryEntry,
  type MatchPhase,
  type PlayerProfile,
  type PlayerRaidStatus,
  type PlayerSnapshot,
  type RaidLaunchManifest,
  type RaidOutcomeDelta,
  type SimEvent,
  type SimSnapshot,
} from '../protocol';
import { stepEnemies, type SimEnemy, type SimNoise } from './ai';
import { addItemToSlots, cloneEntry, cloneProfile, consumeItemFromSlots, countItemInSlots } from './baseEngine';
import { buildDistrictMap, type DistrictMap, type MapContainerDef } from './maps';
import { resolveCircleTileCollisions, stepPlayerMove, type FlowField } from './pathfinding';
import { Rng } from './rng';
import { castRayGridDDA, raySegmentCircleHit } from './vision';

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
  hp: number;
  maxHp: number;
  stamina: number;
  staminaCooldownSec: number;
  battery: number;
  maxBattery: number;
  flashlightOn: boolean;
  status: PlayerRaidStatus;
  activeSlot: 0 | 1;
  profile: PlayerProfile;
  ackInputSeq: number;
  lastMask: number;
  fireCooldownMs: number;
  meleeCooldownMs: number;
  reloadLeftMs: number;
  healLeftMs: number;
  bleedoutLeftSec: number;
  echoCooldownSec: number;
  extractProgressSec: number;
  spectateId: number;
  kills: number;
  footstepTimerSec: number;
  openContainerId: number | null;
  interactTargetKey: string | null;
  interactProgress: number;
  interactLabel: string;
  settled: boolean;
  lastSentAt: number;
}

interface SimFlare {
  id: number;
  x: number;
  y: number;
  lifeLeftSec: number;
  pulseTimerSec: number;
}

interface EnemyPosFrame {
  tick: number;
  pos: Map<number, { x: number; y: number }>;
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
  readonly echoCooldownBaseSec: number;
  readonly downedBonusSec: number;
  readonly extraExtractUnlocked: boolean;
  readonly revealLootHints: boolean;
  readonly isCoop: boolean;

  tick = 0;
  raidTimeSec = 0;
  surgeActive = false;
  surgeSpawnTimerSec = 0;
  surgeSpawnCount = 0;
  beaconCooldownSec = 0;
  beaconSirenAccum = 0;
  phase: MatchPhase = 'RAID_ACTIVE';

  players: SimPlayer[] = [];
  enemies: SimEnemy[] = [];
  flares: SimFlare[] = [];
  tileDiffs = new Map<number, TileKind>();
  private nextEnemyId = 1;
  private nextContainerId = 100;
  private nextFlareId = 1;
  private nextEventSeq = 1;
  private pendingEvents: SimEvent[] = [];
  private enemyHistory: EnemyPosFrame[] = [];
  private cachedNormalField: FlowField | null = null;
  private cachedMutantField: FlowField | null = null;
  private callbacks: RaidCallbacks;
  private lastInputByPlayer = new Map<number, ClientInputCmd>();
  private searchedContainers = new Set<number>();

  constructor(manifest: RaidLaunchManifest, callbacks: RaidCallbacks = {}) {
    this.districtId = manifest.districtId;
    this.raidSeed = manifest.raidSeed;
    this.rng = new Rng(manifest.raidSeed);
    this.surgeStartsSec = manifest.surgeDelaySec;
    this.echoCooldownBaseSec = manifest.echoCooldownSec;
    this.downedBonusSec = manifest.downedBonusSec;
    this.extraExtractUnlocked = manifest.extraExtractUnlocked;
    this.revealLootHints = manifest.revealLootHints;
    this.isCoop = manifest.players.length > 1;
    this.callbacks = callbacks;

    this.map = buildDistrictMap(manifest.districtId, manifest.raidSeed, manifest.extraExtractUnlocked);
    this.nextContainerId = this.map.containers.reduce((m, c) => Math.max(m, c.id), 10) + 1;

    manifest.players.forEach((mp, idx) => {
      const sp = this.map.spawnPoints[idx % this.map.spawnPoints.length];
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
        hp: mp.profile.hp,
        maxHp: mp.profile.maxHp,
        stamina: 100,
        staminaCooldownSec: 0,
        battery: manifest.batteryMaxSec,
        maxBattery: manifest.batteryMaxSec,
        flashlightOn: true,
        status: 'IN_RAID',
        activeSlot: 0,
        profile: cloneProfile(mp.profile),
        ackInputSeq: 0,
        lastMask: 0,
        fireCooldownMs: 0,
        meleeCooldownMs: 0,
        reloadLeftMs: 0,
        healLeftMs: 0,
        bleedoutLeftSec: 30 + this.downedBonusSec,
        echoCooldownSec: 0,
        extractProgressSec: 0,
        spectateId: mp.id,
        kills: 0,
        footstepTimerSec: 0,
        openContainerId: null,
        interactTargetKey: null,
        interactProgress: 0,
        interactLabel: '',
        settled: false,
        lastSentAt: 0,
      });
    });

    for (const sp of this.map.enemySpawns) {
      this.spawnEnemy(sp.kind, sp.x, sp.y);
    }
  }

  private spawnEnemy(
    kind: EnemyKind,
    x: number,
    y: number,
    alert: SimEnemy['alert'] = 'patrol',
    targetId: number | null = null,
  ): SimEnemy {
    const def = ENEMIES[kind];
    const e: SimEnemy = {
      id: this.nextEnemyId++,
      kind,
      x,
      y,
      homeX: x,
      homeY: y,
      angle: this.rng.range(-Math.PI, Math.PI),
      moving: false,
      hp: def.hp,
      maxHp: def.hp,
      alert,
      targetPlayerId: targetId,
      investigateX: x,
      investigateY: y,
      investigateIsDecoy: false,
      timerSec: this.rng.range(1.5, 4.0),
      attackCooldownMs: 0,
      patrolAngle: this.rng.range(-Math.PI, Math.PI),
    };
    this.enemies.push(e);
    return e;
  }

  private emit(ev: SimEvent extends infer U ? (U extends SimEvent ? Omit<U, 'seq' | 'tick'> : never) : never): void {
    const full = { ...ev, seq: this.nextEventSeq++, tick: this.tick } as SimEvent;
    this.pendingEvents.push(full);
  }

  drainEvents(): SimEvent[] {
    if (this.pendingEvents.length === 0) return [];
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  setPlayerDisconnected(playerId: number, disconnected: boolean): void {
    const p = this.players.find((x) => x.id === playerId);
    if (!p || p.settled) return;
    if (disconnected && p.status === 'IN_RAID') {
      p.status = 'DISCONNECTED';
      this.emit({ type: 'PLAYER_STATUS', playerId, status: 'DISCONNECTED', reason: 'Связь прервана' });
    } else if (!disconnected && p.status === 'DISCONNECTED') {
      p.status = 'IN_RAID';
      this.emit({ type: 'PLAYER_STATUS', playerId, status: 'IN_RAID', reason: 'Переподключился' });
    }
  }

  submitInput(playerId: number, cmd: ClientInputCmd): void {
    const p = this.players.find((x) => x.id === playerId);
    if (!p) return;
    this.lastInputByPlayer.set(playerId, cmd);
    p.lastSentAt = cmd.sentAt;
  }

  applyAction(playerId: number, action: ClientActionMsg): void {
    const p = this.players.find((x) => x.id === playerId);
    if (!p) return;

    if (action.action === 'LOOT_CLOSE') {
      p.openContainerId = null;
      return;
    }

    if (action.action === 'SWITCH_SPECTATE') {
      const alive = this.players.filter((x) => x.status === 'IN_RAID' || x.status === 'DOWNED');
      if (alive.length > 0) {
        const idx = alive.findIndex((x) => x.id === p.spectateId);
        p.spectateId = alive[(idx + 1) % alive.length].id;
      }
      return;
    }

    if (p.status !== 'IN_RAID') return;

    if (action.action === 'DROP_BACKPACK_ITEM') {
      const item = p.profile.backpack[action.slotIndex];
      if (!item) return;
      p.profile.backpack[action.slotIndex] = null;
      this.emit({ type: 'TOAST', text: `Выброшено: ${ITEMS[item.itemId]?.shortName ?? item.itemId}`, tone: 'info' });
      return;
    }

    if (action.action === 'LOOT_TAKE') {
      if (p.openContainerId !== action.containerId) return;
      const cont = this.map.containers.find((c) => c.id === action.containerId);
      if (!cont || Math.hypot(cont.x - p.x, cont.y - p.y) > 40) return;
      const entry = cont.items[action.slotIndex];
      if (!entry) return;

      let remaining = entry.qty;
      const def = ITEMS[entry.itemId];
      if (def?.category === 'med') {
        if (!p.profile.equipment.quickHeal) {
          p.profile.equipment.quickHeal = cloneEntry(entry);
          remaining = 0;
        } else if (
          p.profile.equipment.quickHeal.itemId === entry.itemId &&
          p.profile.equipment.quickHeal.qty < def.maxStack
        ) {
          const add = Math.min(remaining, def.maxStack - p.profile.equipment.quickHeal.qty);
          p.profile.equipment.quickHeal.qty += add;
          remaining -= add;
        }
      } else if (def?.category === 'weapon' && !p.profile.equipment.primary) {
        p.profile.equipment.primary = cloneEntry(entry);
        remaining = 0;
      } else if (def?.category === 'armor' && !p.profile.equipment.armor) {
        p.profile.equipment.armor = cloneEntry(entry);
        remaining = 0;
      }

      if (remaining > 0) {
        remaining = addItemToSlots(p.profile.backpack, { ...entry, qty: remaining });
      }

      if (remaining === entry.qty) {
        this.emit({ type: 'TOAST', text: 'Рюкзак полон! Выбросите ненужное.', tone: 'warn' });
        return;
      }

      if (remaining <= 0) cont.items[action.slotIndex] = null;
      else cont.items[action.slotIndex] = { ...entry, qty: remaining };
      this.emit({ type: 'LOOT_TAKEN', playerId: p.id, itemId: entry.itemId, qty: entry.qty - remaining });
    }
  }

  step(): void {
    if (this.phase !== 'RAID_ACTIVE') return;
    this.tick++;
    this.raidTimeSec += TICK_DT;
    if (this.beaconCooldownSec > 0) this.beaconCooldownSec = Math.max(0, this.beaconCooldownSec - TICK_DT);

    if (!this.surgeActive && this.raidTimeSec >= this.surgeStartsSec) {
      this.surgeActive = true;
      this.surgeSpawnTimerSec = 4;
      this.emit({ type: 'SURGE_STARTED' });
      this.emit({ type: 'TOAST', text: 'НОЧНАЯ ВОЛНА! Бегите к точке эвакуации!', tone: 'danger' });
    }
    if (this.surgeActive && this.surgeSpawnCount < 24) {
      this.surgeSpawnTimerSec -= TICK_DT;
      if (this.surgeSpawnTimerSec <= 0) {
        this.surgeSpawnTimerSec = 15;
        this.spawnSurgePair();
      }
    }

    const tickNoises: SimNoise[] = [];
    const addNoise = (
      x: number,
      y: number,
      radius: number,
      source: 'self' | 'ally' | 'decoy' | 'enemy',
      playerId?: number,
    ) => {
      tickNoises.push({ x, y, radius, isDecoy: source === 'decoy' });
      this.emit({ type: 'NOISE', x, y, radius, source, playerId });
    };

    // Update burning flares (emit decoy noise every 2s to distract enemies)
    this.flares = this.flares.filter((f) => {
      f.lifeLeftSec -= TICK_DT;
      f.pulseTimerSec -= TICK_DT;
      if (f.pulseTimerSec <= 0) {
        f.pulseTimerSec = 2.0;
        addNoise(f.x, f.y, 190, 'decoy');
      }
      return f.lifeLeftSec > 0;
    });

    for (const p of this.players) {
      p.moving = false;
      p.sneaking = false;
      p.sprinting = false;
      const cmd = this.lastInputByPlayer.get(p.id);
      if (cmd) p.ackInputSeq = cmd.inputSeq;

      if (p.status === 'ECHO_PING') {
        if (p.echoCooldownSec > 0) p.echoCooldownSec = Math.max(0, p.echoCooldownSec - TICK_DT);
        if (cmd) {
          p.aimAngle = cmd.aimAngle;
          if ((cmd.mask & InputMask.ECHO_DECOY) && !(p.lastMask & InputMask.ECHO_DECOY) && p.echoCooldownSec <= 0) {
            const anchor =
              this.players.find((a) => a.id === p.spectateId && (a.status === 'IN_RAID' || a.status === 'DOWNED')) ??
              this.players.find((a) => a.status === 'IN_RAID' || a.status === 'DOWNED');
            if (anchor) {
              p.spectateId = anchor.id;
              const px = Math.max(24, Math.min(MAP_SIZE * TILE_SIZE - 24, anchor.x + Math.cos(cmd.aimAngle) * 100));
              const py = Math.max(24, Math.min(MAP_SIZE * TILE_SIZE - 24, anchor.y + Math.sin(cmd.aimAngle) * 100));
              p.echoCooldownSec = this.echoCooldownBaseSec;
              addNoise(px, py, 220, 'decoy', p.id);
            }
          }
          p.lastMask = cmd.mask;
        }
        continue;
      }

      if (p.status === 'DOWNED') {
        p.bleedoutLeftSec -= TICK_DT;
        if (cmd) {
          p.aimAngle = cmd.aimAngle;
          p.moving = Math.hypot(cmd.moveX, cmd.moveY) > 0.1;
          const moved = stepPlayerMove(this.map.tiles, p.x, p.y, cmd.moveX, cmd.moveY, 24, TICK_DT, PLAYER_RADIUS);
          p.x = moved.x;
          p.y = moved.y;
          p.lastMask = cmd.mask;
        }
        if (p.bleedoutLeftSec <= 0) this.killDownedPlayer(p);
        continue;
      }

      if (p.status !== 'IN_RAID') continue;

      if (p.fireCooldownMs > 0) p.fireCooldownMs = Math.max(0, p.fireCooldownMs - TICK_MS);
      if (p.meleeCooldownMs > 0) p.meleeCooldownMs = Math.max(0, p.meleeCooldownMs - TICK_MS);

      if (p.flashlightOn) {
        p.battery = Math.max(0, p.battery - TICK_DT);
        if (p.battery <= 0) {
          p.flashlightOn = false;
          this.emit({ type: 'TOAST', text: 'Фонарь разрядился! Зарядка до 35%...', tone: 'warn' });
        }
      } else {
        const cap = p.maxBattery * 0.35;
        if (p.battery < cap) {
          p.battery = Math.min(cap, p.battery + p.maxBattery * 0.03 * TICK_DT);
        }
      }

      if (p.reloadLeftMs > 0) {
        p.reloadLeftMs = Math.max(0, p.reloadLeftMs - TICK_MS);
        if (p.reloadLeftMs === 0 && p.profile.equipment.primary) {
          const w = p.profile.equipment.primary;
          const wDef = ITEMS[w.itemId]?.weapon;
          if (wDef) {
            const need = wDef.magSize - (w.ammoInMag ?? 0);
            const avail = countItemInSlots(p.profile.backpack, wDef.ammoItemId);
            const load = Math.min(need, avail);
            if (load > 0 && consumeItemFromSlots(p.profile.backpack, wDef.ammoItemId, load)) {
              w.ammoInMag = (w.ammoInMag ?? 0) + load;
            }
          }
        }
      }

      if (p.healLeftMs > 0) {
        p.healLeftMs = Math.max(0, p.healLeftMs - TICK_MS);
        if (p.healLeftMs === 0 && p.profile.equipment.quickHeal) {
          const q = p.profile.equipment.quickHeal;
          const hDef = ITEMS[q.itemId]?.heal;
          if (hDef) {
            p.hp = Math.min(p.maxHp, p.hp + hDef.healAmount);
            q.qty -= 1;
            if (q.qty <= 0) p.profile.equipment.quickHeal = null;
          }
        }
      }

      if (!cmd) continue;
      p.aimAngle = cmd.aimAngle;
      p.activeSlot = cmd.activeSlot;

      if ((cmd.mask & InputMask.FLASHLIGHT) && !(p.lastMask & InputMask.FLASHLIGHT)) {
        if (!p.flashlightOn && p.battery > 1) p.flashlightOn = true;
        else p.flashlightOn = false;
      }

      // Throw flare [G]
      if ((cmd.mask & InputMask.THROW_FLARE) && !(p.lastMask & InputMask.THROW_FLARE)) {
        if (consumeItemFromSlots(p.profile.backpack, 'flare', 1)) {
          const throwHit = castRayGridDDA(this.map.tiles, p.x, p.y, p.aimAngle, 56);
          const dist = Math.max(12, throwHit.dist - 6);
          const fx = p.x + Math.cos(p.aimAngle) * dist;
          const fy = p.y + Math.sin(p.aimAngle) * dist;
          this.flares.push({ id: this.nextFlareId++, x: fx, y: fy, lifeLeftSec: 15, pulseTimerSec: 0.1 });
          addNoise(fx, fy, 190, 'decoy', p.id);
          this.emit({ type: 'TOAST', text: 'Брошен сигнальный фаер!', tone: 'info' });
        } else {
          this.emit({ type: 'TOAST', text: 'Нет фаеров в рюкзаке.', tone: 'warn' });
        }
      }

      const isMoving = Math.hypot(cmd.moveX, cmd.moveY) > 0.1;
      const wantsSprint = Boolean(cmd.mask & InputMask.SPRINT) && isMoving && !(cmd.mask & InputMask.SNEAK);
      const canSprint = wantsSprint && p.stamina > 2 && p.staminaCooldownSec <= 0;
      const isSneak = Boolean(cmd.mask & InputMask.SNEAK);

      p.moving = isMoving;
      p.sneaking = isSneak;
      p.sprinting = canSprint;

      let speed = 76;
      if (canSprint) {
        speed = 118;
        p.stamina = Math.max(0, p.stamina - 28 * TICK_DT);
        if (p.stamina <= 0) p.staminaCooldownSec = 0.8;
      } else {
        if (p.staminaCooldownSec > 0) p.staminaCooldownSec = Math.max(0, p.staminaCooldownSec - TICK_DT);
        else p.stamina = Math.min(100, p.stamina + 22 * TICK_DT);
        if (isSneak) speed = 44;
      }

      if (isMoving) {
        if (p.openContainerId !== null) p.openContainerId = null;
        if (canSprint) p.healLeftMs = 0;

        const moved = stepPlayerMove(this.map.tiles, p.x, p.y, cmd.moveX, cmd.moveY, speed, TICK_DT, PLAYER_RADIUS);
        p.x = moved.x;
        p.y = moved.y;

        p.footstepTimerSec += TICK_DT;
        const interval = canSprint ? 0.32 : isSneak ? 0.65 : 0.45;
        if (p.footstepTimerSec >= interval) {
          p.footstepTimerSec = 0;
          const stepNoise = canSprint ? 110 : isSneak ? 16 : 48;
          addNoise(p.x, p.y, stepNoise, 'self', p.id);
        }
      } else {
        p.footstepTimerSec = 0.3;
      }

      if ((cmd.mask & InputMask.RELOAD) && !(p.lastMask & InputMask.RELOAD)) {
        const w = p.profile.equipment.primary;
        const wDef = w ? ITEMS[w.itemId]?.weapon : undefined;
        if (w && wDef && (w.ammoInMag ?? 0) < wDef.magSize && p.reloadLeftMs <= 0) {
          if (countItemInSlots(p.profile.backpack, wDef.ammoItemId) > 0) {
            p.reloadLeftMs = wDef.reloadMs;
          } else {
            this.emit({ type: 'TOAST', text: 'Нет патронов в рюкзаке!', tone: 'warn' });
          }
        } else if (p.battery < p.maxBattery * 0.7 && consumeItemFromSlots(p.profile.backpack, 'battery_cell', 1)) {
          p.battery = p.maxBattery;
          p.flashlightOn = true;
          this.emit({ type: 'TOAST', text: 'Батарея фонаря заменена (+100%)', tone: 'ok' });
        }
      }

      if ((cmd.mask & InputMask.USE_HEAL) && !(p.lastMask & InputMask.USE_HEAL) && p.healLeftMs <= 0) {
        const q = p.profile.equipment.quickHeal;
        const hDef = q ? ITEMS[q.itemId]?.heal : undefined;
        if (q && hDef && p.hp < p.maxHp) {
          p.healLeftMs = hDef.channelMs;
          addNoise(p.x, p.y, hDef.noisePx, 'self', p.id);
        } else if (p.battery < p.maxBattery * 0.8 && consumeItemFromSlots(p.profile.backpack, 'battery_cell', 1)) {
          p.battery = p.maxBattery;
          p.flashlightOn = true;
        }
      }

      const wantsMelee = Boolean(cmd.mask & InputMask.MELEE) || (p.activeSlot === 1 && Boolean(cmd.mask & InputMask.FIRE));
      const pWeapon = p.profile.equipment.primary ? ITEMS[p.profile.equipment.primary.itemId]?.weapon : undefined;
      const fireHeld = Boolean(cmd.mask & InputMask.FIRE);
      const fireEdge = fireHeld && !(p.lastMask & InputMask.FIRE);
      const wantsFire = p.activeSlot === 0 && !wantsMelee && (pWeapon?.autoFire ? fireHeld : fireEdge);

      if (wantsMelee && p.meleeCooldownMs <= 0) {
        this.performMelee(p, addNoise);
      } else if (wantsFire && p.fireCooldownMs <= 0 && p.reloadLeftMs <= 0) {
        this.performShot(p, cmd.viewTick, addNoise);
      }

      this.processInteractAndExtract(p, Boolean(cmd.mask & InputMask.INTERACT), !(p.lastMask & InputMask.INTERACT), addNoise);
      p.lastMask = cmd.mask;
    }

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
      noises: tickNoises,
      cachedNormalField: this.cachedNormalField,
      cachedMutantField: this.cachedMutantField,
      onDoorSmashed: (tx, ty) => {
        this.setTile(tx, ty, TileKind.DOOR_OPEN);
        addNoise(tx * TILE_SIZE + 8, ty * TILE_SIZE + 8, 190, 'enemy');
      },
      onAttackPlayer: (playerId, _enemy, dmg) => {
        this.damagePlayer(playerId, dmg);
      },
    });
    this.cachedNormalField = fields.normalField;
    this.cachedMutantField = fields.mutantField;

    const framePos = new Map<number, { x: number; y: number }>();
    for (const e of this.enemies) {
      if (e.hp > 0) framePos.set(e.id, { x: e.x, y: e.y });
    }
    this.enemyHistory.push({ tick: this.tick, pos: framePos });
    if (this.enemyHistory.length > HIT_REWIND_MAX_TICKS + 3) this.enemyHistory.shift();

    this.checkRaidCompletion();
  }

  private setTile(tx: number, ty: number, tile: TileKind): void {
    const idx = ty * MAP_SIZE + tx;
    this.map.tiles[idx] = tile;
    this.tileDiffs.set(idx, tile);
    this.cachedNormalField = null;
    this.cachedMutantField = null;
    this.emit({ type: 'DOOR_TOGGLED', tx, ty, tile });
  }

  private performMelee(
    p: SimPlayer,
    addNoise: (x: number, y: number, r: number, s: 'self', pid: number) => void,
  ): void {
    const melee = p.profile.equipment.melee;
    const mDef = (melee ? ITEMS[melee.itemId]?.melee : undefined) ?? ITEMS.crowbar.melee!;
    p.meleeCooldownMs = mDef.cooldownMs;
    p.healLeftMs = 0;
    this.emit({ type: 'MELEE_SWING', x: p.x, y: p.y, angle: p.aimAngle, range: mDef.rangePx });
    addNoise(p.x, p.y, mDef.noisePx, 'self', p.id);

    const halfArc = ((mDef.arcDeg * Math.PI) / 180) * 0.5;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > mDef.rangePx + 6) continue;
      let diff = Math.atan2(dy, dx) - p.aimAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) > halfArc && dist > 12) continue;

      this.damageEnemy(e, mDef.damage, p);
      if (dist > 0.1) {
        const pushed = resolveCircleTileCollisions(
          this.map.tiles,
          e.x + (dx / dist) * mDef.knockbackPx,
          e.y + (dy / dist) * mDef.knockbackPx,
          5.5,
        );
        e.x = pushed.x;
        e.y = pushed.y;
      }
    }
  }

  private performShot(
    p: SimPlayer,
    viewTick: number,
    addNoise: (x: number, y: number, r: number, s: 'self', pid: number) => void,
  ): void {
    const w = p.profile.equipment.primary;
    const wDef = w ? ITEMS[w.itemId]?.weapon : undefined;
    if (!w || !wDef) return;
    if ((w.ammoInMag ?? 0) <= 0) {
      p.fireCooldownMs = 250;
      this.emit({ type: 'TOAST', text: 'Магазин пуст! Нажмите R', tone: 'warn' });
      return;
    }

    w.ammoInMag = (w.ammoInMag ?? 0) - 1;
    p.fireCooldownMs = wDef.cooldownMs;
    p.healLeftMs = 0;

    const clampedViewTick = Math.max(this.tick - HIT_REWIND_MAX_TICKS, Math.min(this.tick, viewTick));
    const historyFrame = this.enemyHistory.find((f) => f.tick === clampedViewTick);

    addNoise(p.x, p.y, wDef.noisePx, 'self', p.id);

    for (let i = 0; i < wDef.pellets; i++) {
      const spread = ((this.rng.next() - 0.5) * 2 * wDef.spreadDeg * Math.PI) / 180;
      const rayAngle = p.aimAngle + spread;
      const wallHit = castRayGridDDA(this.map.tiles, p.x, p.y, rayAngle, wDef.rangePx, {
        stopOnBulletBlock: true,
        recordWindows: true,
      });

      for (const bw of wallHit.brokenWindows) {
        this.setTile(bw.tx, bw.ty, TileKind.WINDOW_BROKEN);
        addNoise(bw.tx * TILE_SIZE + 8, bw.ty * TILE_SIZE + 8, 160, 'self', p.id);
      }

      let bestT = 1.0;
      let hitEnemy: SimEnemy | null = null;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        const pos = historyFrame?.pos.get(e.id) ?? { x: e.x, y: e.y };
        const t = raySegmentCircleHit(p.x, p.y, wallHit.x, wallHit.y, pos.x, pos.y, 7.5);
        if (t !== null && t < bestT) {
          bestT = t;
          hitEnemy = e;
        }
      }

      const endX = p.x + (wallHit.x - p.x) * bestT;
      const endY = p.y + (wallHit.y - p.y) * bestT;
      this.emit({
        type: 'SHOT_FIRED',
        x1: p.x,
        y1: p.y,
        x2: endX,
        y2: endY,
        weaponId: w.itemId,
        hit: hitEnemy !== null,
      });
      if (hitEnemy) this.damageEnemy(hitEnemy, wDef.damage, p);
    }
  }

  private damageEnemy(e: SimEnemy, dmg: number, attacker: SimPlayer): void {
    e.hp -= dmg;
    e.alert = 'chase';
    e.targetPlayerId = attacker.id;
    e.timerSec = 6.0;
    this.emit({ type: 'HIT', x: e.x, y: e.y, targetType: 'enemy', targetId: e.id, dmg });
    if (e.hp <= 0) {
      e.hp = 0;
      attacker.kills += 1;
    }
  }

  private damagePlayer(playerId: number, rawDmg: number): void {
    const p = this.players.find((x) => x.id === playerId);
    if (!p || p.status !== 'IN_RAID') return;

    let dmg = rawDmg;
    const armor = p.profile.equipment.armor;
    const aDef = armor ? ITEMS[armor.itemId]?.armor : undefined;
    if (armor && aDef && (armor.durability ?? 0) > 0) {
      dmg = Math.max(1, Math.round(rawDmg * (1 - aDef.mitigation)));
      armor.durability = Math.max(0, (armor.durability ?? aDef.maxDurability) - Math.ceil(rawDmg * 0.4));
      if (armor.durability <= 0) {
        p.profile.equipment.armor = null;
        this.emit({ type: 'TOAST', text: 'Броня разрушена!', tone: 'danger' });
      }
    }

    p.hp = Math.max(0, p.hp - dmg);
    p.openContainerId = null;
    p.healLeftMs = 0;
    this.emit({ type: 'HIT', x: p.x, y: p.y, targetType: 'player', targetId: p.id, dmg });

    if (p.hp <= 0) {
      if (!this.isCoop) {
        p.status = 'DEAD_SPECTATING';
        p.settled = true;
        this.emit({ type: 'PLAYER_STATUS', playerId: p.id, status: 'DEAD_SPECTATING', reason: 'Погиб в рейде' });
        this.callbacks.onPlayerSettled?.({
          token: p.token,
          extracted: false,
          hpAfter: 50,
          kills: p.kills,
          finalProfile: cloneProfile(p.profile),
        });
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
    if (p.profile.equipment.armor) dropped.push(cloneEntry(p.profile.equipment.armor));
    if (p.profile.equipment.quickHeal) dropped.push(cloneEntry(p.profile.equipment.quickHeal));
    for (const b of p.profile.backpack) {
      if (b) dropped.push(cloneEntry(b));
    }
    if (dropped.length > 0) {
      this.map.containers.push({
        id: this.nextContainerId++,
        tx: Math.floor(p.x / TILE_SIZE),
        ty: Math.floor(p.y / TILE_SIZE),
        x: p.x,
        y: p.y,
        kind: 'death_bag',
        locked: false,
        items: dropped,
      });
    }

    p.status = 'ECHO_PING';
    const alive = this.players.find((a) => a.status === 'IN_RAID' || a.status === 'DOWNED');
    if (alive) p.spectateId = alive.id;
    this.emit({
      type: 'PLAYER_STATUS',
      playerId: p.id,
      status: 'ECHO_PING',
      reason: 'Рюкзак сброшен — активен режим Эхо-сигнала [Space]',
    });
  }

  private processInteractAndExtract(
    p: SimPlayer,
    holdingE: boolean,
    justPressedE: boolean,
    addNoise: (x: number, y: number, r: number, s: 'self', pid: number) => void,
  ): void {
    const ptx = Math.floor(p.x / TILE_SIZE);
    const pty = Math.floor(p.y / TILE_SIZE);
    const currentTile = this.map.tiles[pty * MAP_SIZE + ptx] as TileKind;

    if (currentTile === TileKind.EXTRACT_ZONE) {
      p.extractProgressSec += TICK_DT;
      if (p.extractProgressSec >= 5.0) {
        p.status = 'EXTRACTED_SPECTATING';
        p.openContainerId = null;
        p.settled = true;
        const alive = this.players.find((a) => a.id !== p.id && (a.status === 'IN_RAID' || a.status === 'DOWNED'));
        if (alive) p.spectateId = alive.id;
        this.emit({ type: 'PLAYER_STATUS', playerId: p.id, status: 'EXTRACTED_SPECTATING', reason: 'Эвакуировался' });
        this.callbacks.onPlayerSettled?.({
          token: p.token,
          extracted: true,
          hpAfter: p.hp,
          kills: p.kills,
          finalProfile: cloneProfile(p.profile),
        });
        return;
      }
    } else {
      p.extractProgressSec = 0;
    }

    const downedAlly = this.players.find(
      (a) => a.id !== p.id && a.status === 'DOWNED' && Math.hypot(a.x - p.x, a.y - p.y) <= 26,
    );
    if (downedAlly) {
      const hasStim = p.profile.equipment.quickHeal?.itemId === 'stim' && p.profile.equipment.quickHeal.qty > 0;
      const dur = hasStim ? 1.0 : 3.0;
      p.interactLabel = hasStim ? `[E] Поднять (${downedAlly.name}, стим 1с)` : `[E] Поднять (${downedAlly.name}, 3с)`;
      if (holdingE) {
        if (p.interactTargetKey !== `rev:${downedAlly.id}`) {
          p.interactTargetKey = `rev:${downedAlly.id}`;
          p.interactProgress = 0;
        }
        p.interactProgress += TICK_DT / dur;
        if (p.interactProgress >= 1) {
          if (hasStim && p.profile.equipment.quickHeal) {
            p.profile.equipment.quickHeal.qty -= 1;
            if (p.profile.equipment.quickHeal.qty <= 0) p.profile.equipment.quickHeal = null;
          }
          downedAlly.status = 'IN_RAID';
          downedAlly.hp = hasStim ? 75 : 40;
          p.interactProgress = 0;
          p.interactTargetKey = null;
          this.emit({ type: 'PLAYER_STATUS', playerId: downedAlly.id, status: 'IN_RAID', reason: 'Поднят союзником' });
        }
        return;
      }
      p.interactProgress = 0;
      return;
    }

    const echoAllies = this.players.filter((a) => a.status === 'ECHO_PING');
    if (
      echoAllies.length > 0 &&
      this.beaconCooldownSec <= 0 &&
      Math.hypot(this.map.beaconTile.x - p.x, this.map.beaconTile.y - p.y) <= 28
    ) {
      p.interactLabel = `[E] Маяк возрождения (5с — громко!)`;
      if (holdingE) {
        if (p.interactTargetKey !== 'beacon') {
          p.interactTargetKey = 'beacon';
          p.interactProgress = 0;
        }
        p.interactProgress += TICK_DT / 5.0;
        this.beaconSirenAccum += TICK_DT;
        if (this.beaconSirenAccum >= 1.0) {
          this.beaconSirenAccum = 0;
          addNoise(this.map.beaconTile.x, this.map.beaconTile.y, 320, 'self', p.id);
        }
        if (p.interactProgress >= 1) {
          for (const dead of echoAllies) {
            dead.status = 'IN_RAID';
            dead.hp = 40;
            dead.x = this.map.beaconTile.x;
            dead.y = this.map.beaconTile.y;
            dead.profile.equipment = {
              primary: null,
              melee: { itemId: 'crowbar', qty: 1 },
              armor: null,
              quickHeal: null,
            };
            dead.profile.backpack = Array(BACKPACK_SLOTS).fill(null);
            this.emit({ type: 'PLAYER_STATUS', playerId: dead.id, status: 'IN_RAID', reason: 'Возвращён на маяке!' });
          }
          this.beaconCooldownSec = 60;
          p.interactProgress = 0;
          p.interactTargetKey = null;
        }
        return;
      }
      p.interactProgress = 0;
      return;
    }

    const doorTile = this.findNearestInteractTile(p);
    if (doorTile) {
      const { tx, ty, tile } = doorTile;
      if (tile === TileKind.DOOR_LOCKED) {
        const hasPick = countItemInSlots(p.profile.backpack, 'lockpick') > 0;
        p.interactLabel = hasPick ? `[E] Вскрыть отмычкой (0.8с)` : `[E] Взломать ломом (2.5с, шум!)`;
        if (holdingE) {
          const key = `lock:${tx},${ty}`;
          if (p.interactTargetKey !== key) {
            p.interactTargetKey = key;
            p.interactProgress = 0;
          }
          const dur = hasPick ? 0.8 : 2.5;
          p.interactProgress += TICK_DT / dur;
          if (p.interactProgress >= 1) {
            if (hasPick) consumeItemFromSlots(p.profile.backpack, 'lockpick', 1);
            this.setTile(tx, ty, TileKind.DOOR_OPEN);
            addNoise(tx * TILE_SIZE + 8, ty * TILE_SIZE + 8, hasPick ? 40 : 190, 'self', p.id);
            p.interactProgress = 0;
            p.interactTargetKey = null;
          }
          return;
        }
        p.interactProgress = 0;
        return;
      }

      if (tile === TileKind.DOOR_CLOSED || tile === TileKind.DOOR_OPEN) {
        p.interactLabel = tile === TileKind.DOOR_CLOSED ? '[E] Открыть дверь' : '[E] Закрыть дверь';
        if (justPressedE) {
          const next = tile === TileKind.DOOR_CLOSED ? TileKind.DOOR_OPEN : TileKind.DOOR_CLOSED;
          const cx = tx * TILE_SIZE + 8;
          const cy = ty * TILE_SIZE + 8;
          const occupied =
            next === TileKind.DOOR_CLOSED &&
            (this.players.some((a) => a.status === 'IN_RAID' && Math.hypot(a.x - cx, a.y - cy) < 12) ||
              this.enemies.some((e) => e.hp > 0 && Math.hypot(e.x - cx, e.y - cy) < 12));
          if (!occupied) {
            this.setTile(tx, ty, next);
            addNoise(cx, cy, 75, 'self', p.id);
          }
        }
        p.interactProgress = 0;
        return;
      }

      if (tile === TileKind.WINDOW) {
        p.interactLabel = '[E] Выбить окно (шум)';
        if (justPressedE) {
          this.setTile(tx, ty, TileKind.WINDOW_BROKEN);
          addNoise(tx * TILE_SIZE + 8, ty * TILE_SIZE + 8, 160, 'self', p.id);
        }
        p.interactProgress = 0;
        return;
      }

      if (tile === TileKind.WINDOW_BROKEN) {
        p.interactLabel = '[E] Перелезть через окно';
        if (justPressedE) {
          const wx = tx * TILE_SIZE + 8;
          const wy = ty * TILE_SIZE + 8;
          const dx = wx - p.x;
          const dy = wy - p.y;
          const stepX = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx || 1) : 0;
          const stepY = Math.abs(dy) > Math.abs(dx) ? Math.sign(dy || 1) : 0;
          const destX = (tx + stepX) * TILE_SIZE + 8;
          const destY = (ty + stepY) * TILE_SIZE + 8;
          const res = resolveCircleTileCollisions(this.map.tiles, destX, destY, PLAYER_RADIUS);
          p.x = res.x;
          p.y = res.y;
          addNoise(wx, wy, 55, 'self', p.id);
        }
        p.interactProgress = 0;
        return;
      }
    }

    const cont = this.findNearestContainer(p);
    if (cont) {
      const hasItems = cont.items.some((x) => x !== null);
      const alreadySearched = this.searchedContainers.has(cont.id);
      if (alreadySearched) {
        p.interactLabel = hasItems ? '[E] Взять добычу' : 'Пусто';
        if (justPressedE) p.openContainerId = p.openContainerId === cont.id ? null : cont.id;
        p.interactProgress = 0;
        return;
      }

      p.interactLabel = cont.kind === 'death_bag' ? '[E] Осмотреть рюкзак' : '[E] Обыскать (1.2с)';
      if (holdingE) {
        const key = `loot:${cont.id}`;
        if (p.interactTargetKey !== key) {
          p.interactTargetKey = key;
          p.interactProgress = 0;
          addNoise(cont.x, cont.y, 65, 'self', p.id);
        }
        p.interactProgress += TICK_DT / 1.2;
        if (p.interactProgress >= 1) {
          this.searchedContainers.add(cont.id);
          p.openContainerId = cont.id;
          p.interactProgress = 0;
          p.interactTargetKey = null;
        }
        return;
      }
      p.interactProgress = 0;
      return;
    }

    p.interactLabel = '';
    p.interactProgress = 0;
    p.interactTargetKey = null;
  }

  private findNearestInteractTile(p: SimPlayer): { tx: number; ty: number; tile: TileKind } | null {
    const ptx = Math.floor(p.x / TILE_SIZE);
    const pty = Math.floor(p.y / TILE_SIZE);
    let best: { tx: number; ty: number; tile: TileKind; dist: number } | null = null;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const tx = ptx + dx;
        const ty = pty + dy;
        if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) continue;
        const tile = this.map.tiles[ty * MAP_SIZE + tx] as TileKind;
        if (
          tile === TileKind.DOOR_CLOSED ||
          tile === TileKind.DOOR_OPEN ||
          tile === TileKind.DOOR_LOCKED ||
          tile === TileKind.WINDOW ||
          tile === TileKind.WINDOW_BROKEN
        ) {
          const dist = Math.hypot(tx * TILE_SIZE + 8 - p.x, ty * TILE_SIZE + 8 - p.y);
          if (dist <= 24 && (!best || dist < best.dist)) best = { tx, ty, tile, dist };
        }
      }
    }
    return best ? { tx: best.tx, ty: best.ty, tile: best.tile } : null;
  }

  private findNearestContainer(p: SimPlayer): MapContainerDef | null {
    let best: { c: MapContainerDef; d: number } | null = null;
    for (const c of this.map.containers) {
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d <= 26 && (!best || d < best.d)) best = { c, d };
    }
    return best ? best.c : null;
  }

  private spawnSurgePair(): void {
    const candidates = [
      { x: 3 * TILE_SIZE, y: 3 * TILE_SIZE },
      { x: 60 * TILE_SIZE, y: 3 * TILE_SIZE },
      { x: 3 * TILE_SIZE, y: 60 * TILE_SIZE },
      { x: 60 * TILE_SIZE, y: 60 * TILE_SIZE },
    ];
    const alive = this.players.filter((p) => p.status === 'IN_RAID');
    if (alive.length === 0) return;
    const spot = this.rng.pick(candidates);
    const target = this.rng.pick(alive);
    const e1 = this.spawnEnemy('runner', spot.x, spot.y, 'chase', target.id);
    const e2 = this.spawnEnemy('beast', spot.x + 12, spot.y + 8, 'chase', target.id);
    e1.timerSec = 25;
    e2.timerSec = 25;
    this.surgeSpawnCount += 2;
  }

  private checkRaidCompletion(): void {
    const activeCount = this.players.filter(
      (p) => p.status === 'IN_RAID' || p.status === 'DOWNED' || p.status === 'DISCONNECTED',
    ).length;

    if (activeCount === 0) {
      for (const p of this.players) {
        if (!p.settled) {
          p.settled = true;
          this.callbacks.onPlayerSettled?.({
            token: p.token,
            extracted: false,
            hpAfter: 50,
            kills: p.kills,
            finalProfile: cloneProfile(p.profile),
          });
        }
      }
      this.phase = 'POST_RAID_SETTLEMENT';
      this.callbacks.onRaidFinished?.();
    }
  }

  forceFinishAbandoned(): void {
    for (const p of this.players) {
      if (!p.settled) {
        p.settled = true;
        this.callbacks.onPlayerSettled?.({
          token: p.token,
          extracted: false,
          hpAfter: 50,
          kills: p.kills,
          finalProfile: cloneProfile(p.profile),
        });
      }
    }
    this.phase = 'POST_RAID_SETTLEMENT';
  }

  buildSnapshotForPlayer(playerId: number, full: boolean): SimSnapshot {
    const viewer = this.players.find((p) => p.id === playerId) ?? this.players[0];

    const playersSnap: PlayerSnapshot[] = this.players.map((p) => {
      const w = p.profile.equipment.primary;
      const wDef = w ? ITEMS[w.itemId]?.weapon : undefined;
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
        hp: p.hp,
        maxHp: p.maxHp,
        stamina: Math.round(p.stamina),
        battery: Math.round(p.battery),
        maxBattery: p.maxBattery,
        flashlightOn: p.flashlightOn,
        status: p.status,
        activeSlot: p.activeSlot,
        primaryId: w ? w.itemId : null,
        meleeId: p.profile.equipment.melee?.itemId ?? null,
        armorId: p.profile.equipment.armor?.itemId ?? null,
        armorDurability: p.profile.equipment.armor?.durability ?? 0,
        quickHealId: p.profile.equipment.quickHeal?.itemId ?? null,
        quickHealQty: p.profile.equipment.quickHeal?.qty ?? 0,
        magAmmo: w?.ammoInMag ?? 0,
        reserveAmmo: wDef ? countItemInSlots(p.profile.backpack, wDef.ammoItemId) : 0,
        flareCount: countItemInSlots(p.profile.backpack, 'flare'),
        reloadLeftMs: p.reloadLeftMs,
        interactProgress: Math.round(p.interactProgress * 100) / 100,
        interactLabel: p.id === viewer?.id ? p.interactLabel : '',
        bleedoutLeftSec: Math.ceil(p.bleedoutLeftSec),
        echoCooldownSec: Math.ceil(p.echoCooldownSec),
        extractProgressSec: Math.round(p.extractProgressSec * 10) / 10,
        spectateId: p.spectateId,
        kills: p.kills,
        backpack: p.id === viewer?.id ? p.profile.backpack : [],
      };
    });

    const squadAnchors = this.players.filter((p) => p.status === 'IN_RAID' || p.status === 'DOWNED');
    const enemiesSnap = this.enemies
      .filter((e) => {
        if (e.hp <= 0) return false;
        return squadAnchors.some((a) => Math.hypot(a.x - e.x, a.y - e.y) <= SNAPSHOT_CULL_RADIUS);
      })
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
      }));

    const flaresSnap: FlareSnapshot[] = this.flares.map((f) => ({
      id: f.id,
      x: Math.round(f.x),
      y: Math.round(f.y),
      lifeLeftSec: Math.round(f.lifeLeftSec * 10) / 10,
    }));

    const containersSnap: ContainerSnapshot[] = this.map.containers.map((c) => ({
      id: c.id,
      x: c.x,
      y: c.y,
      kind: c.kind,
      searched: this.searchedContainers.has(c.id),
      itemCount: c.items.filter(Boolean).length,
      locked: false,
    }));

    let openContainer: SimSnapshot['openContainer'] = null;
    if (viewer && viewer.openContainerId !== null && this.searchedContainers.has(viewer.openContainerId)) {
      const c = this.map.containers.find((x) => x.id === viewer.openContainerId);
      if (c && Math.hypot(c.x - viewer.x, c.y - viewer.y) <= 40) {
        openContainer = { containerId: c.id, items: c.items };
      } else {
        viewer.openContainerId = null;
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
      districtId: this.districtId,
      raidSeed: this.raidSeed,
      raidTimeSec: Math.round(this.raidTimeSec * 10) / 10,
      surgeStartsSec: this.surgeStartsSec,
      surgeActive: this.surgeActive,
      beaconCooldownSec: Math.ceil(this.beaconCooldownSec),
      revealLootHints: this.revealLootHints,
      extraExtractUnlocked: this.extraExtractUnlocked,
      players: playersSnap,
      enemies: enemiesSnap,
      flares: flaresSnap,
      containers: containersSnap,
      openContainer,
      tileDiffs: [...this.tileDiffs.entries()],
      lobby: null,
      myProfile: viewer ? viewer.profile : null,
      lastRaidSummary: null,
    };
  }
}
