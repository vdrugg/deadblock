export const PROTOCOL_VERSION = 2;
export const SCHEMA_VERSION = 1;
export const TICK_RATE = 20;
export const TICK_MS = 50;
export const TICK_DT = 1 / TICK_RATE;

export const VIRTUAL_W = 520;
export const VIRTUAL_H = 300;
export const TILE_SIZE = 16;
export const MAP_SIZE = 64;
export const WORLD_PX = MAP_SIZE * TILE_SIZE; // 1024 px

export const PLAYER_RADIUS = 5.5;
export const ENEMY_RADIUS = 5.5;
export const BACKPACK_SLOTS = 8;
export const STASH_SLOTS = 32;
export const RECONNECT_GRACE_MS = 90_000;
export const SNAPSHOT_CULL_RADIUS = 520;
export const HIT_REWIND_MAX_TICKS = 6;

export const TileKind = {
  FLOOR_EXT: 0,
  FLOOR_INT: 1,
  WALL_SOLID: 2,
  WINDOW: 3,
  WINDOW_BROKEN: 4,
  DOOR_CLOSED: 5,
  DOOR_OPEN: 6,
  DOOR_LOCKED: 7,
  LOW_COVER: 8,
  EXTRACT_ZONE: 9,
  REVIVE_BEACON: 10,
} as const;
export type TileKind = (typeof TileKind)[keyof typeof TileKind];

export const InputMask = {
  SPRINT: 1 << 0,
  SNEAK: 1 << 1,
  FIRE: 1 << 2,
  MELEE: 1 << 3,
  FLASHLIGHT: 1 << 4,
  INTERACT: 1 << 5,
  RELOAD: 1 << 6,
  USE_HEAL: 1 << 7,
  ECHO_DECOY: 1 << 8,
  THROW_FLARE: 1 << 9,
} as const;

export type DistrictId = 'suburb_01' | 'clinic_01' | 'depot_01' | 'checkpoint_01';
export type StationId = 'workbench' | 'medbay' | 'generator' | 'radio';
export type BaseInteractId = StationId | 'stash' | 'map_gate';
export type EnemyKind = 'infected' | 'runner' | 'beast' | 'mutant';
export type EnemyAlertState = 'patrol' | 'investigate' | 'chase' | 'search';
export type ContainerArchetype = 'kitchen' | 'med' | 'armory' | 'industrial' | 'death_bag';

export type PlayerRaidStatus =
  | 'IN_RAID'
  | 'DOWNED'
  | 'ECHO_PING'
  | 'EXTRACTED_SPECTATING'
  | 'DEAD_SPECTATING'
  | 'DISCONNECTED';

export type MatchPhase = 'LOBBY_BASE' | 'RAID_ACTIVE' | 'POST_RAID_SETTLEMENT';

export type ItemCategory = 'weapon' | 'melee' | 'armor' | 'med' | 'ammo' | 'tool' | 'resource';

export interface WeaponStats {
  damage: number;
  pellets: number;
  cooldownMs: number;
  magSize: number;
  reloadMs: number;
  rangePx: number;
  spreadDeg: number;
  noisePx: number;
  ammoItemId: string;
  autoFire?: boolean;
}

export interface MeleeStats {
  damage: number;
  rangePx: number;
  arcDeg: number;
  cooldownMs: number;
  knockbackPx: number;
  noisePx: number;
}

export interface ArmorStats {
  mitigation: number;
  maxDurability: number;
}

export interface HealStats {
  healAmount: number;
  channelMs: number;
  reviveHp?: number;
  reviveMs?: number;
  noisePx: number;
}

export interface ItemDef {
  id: string;
  name: string;
  shortName: string;
  category: ItemCategory;
  maxStack: number;
  color: string;
  description: string;
  weapon?: WeaponStats;
  melee?: MeleeStats;
  armor?: ArmorStats;
  heal?: HealStats;
}

export interface RecipeDef {
  id: string;
  name: string;
  station: StationId;
  stationLevel: number;
  ingredients: { itemId: string; qty: number }[];
  output: { itemId: string; qty: number };
}

export interface StationLevelDef {
  level: number;
  cost: { itemId: string; qty: number }[];
  summary: string;
}

export interface StationDef {
  id: StationId;
  name: string;
  role: string;
  levels: StationLevelDef[];
}

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  hp: number;
  walkSpeed: number;
  chaseSpeed: number;
  sightConeDeg: number;
  sightDarkPx: number;
  sightLightPx: number;
  hearingMult: number;
  minNoiseTriggerPx: number;
  damage: number;
  attackRangePx: number;
  attackCooldownMs: number;
  breaksDoors: boolean;
}

export interface DistrictDef {
  id: DistrictId;
  name: string;
  threatLabel: string;
  threatStars: number;
  mapX: number; // 0..100 visual zone map %
  mapY: number;
  description: string;
  lootTags: string[];
  surgeTimeBaseSec: number;
  containerCount: number;
  enemyCounts: Record<EnemyKind, number>;
}

export interface InventoryEntry {
  itemId: string;
  qty: number;
  ammoInMag?: number;
  durability?: number;
}

export interface PlayerEquipment {
  primary: InventoryEntry | null;
  melee: InventoryEntry | null;
  armor: InventoryEntry | null;
  quickHeal: InventoryEntry | null;
}

export interface PlayerProfile {
  token: string;
  name: string;
  hp: number;
  maxHp: number;
  equipment: PlayerEquipment;
  backpack: (InventoryEntry | null)[];
}

export interface BaseState {
  stations: Record<StationId, number>;
  stash: (InventoryEntry | null)[];
  stats: {
    raidsPlayed: number;
    extractions: number;
    kills: number;
  };
}

export interface RaidEscrow {
  raidId: string;
  districtId: DistrictId;
  preRaidProfiles: Record<string, PlayerProfile>;
  settledTokens: string[];
}

export interface SaveEnvelope {
  schemaVersion: number;
  updatedAt: number;
  baseState: BaseState;
  profiles: Record<string, PlayerProfile>;
  activeRaidEscrow: RaidEscrow | null;
}

export interface RaidOutcomeDelta {
  token: string;
  extracted: boolean;
  hpAfter: number;
  kills: number;
  finalProfile: PlayerProfile;
}

export interface RaidLaunchManifest {
  raidId: string;
  districtId: DistrictId;
  raidSeed: number;
  surgeDelaySec: number;
  batteryMaxSec: number;
  echoCooldownSec: number;
  downedBonusSec: number;
  extraExtractUnlocked: boolean;
  revealLootHints: boolean;
  players: {
    id: number;
    token: string;
    name: string;
    profile: PlayerProfile;
  }[];
}

export interface ClientInputCmd {
  t: 'input';
  inputSeq: number;
  viewTick: number;
  sentAt: number;
  moveX: number;
  moveY: number;
  aimAngle: number;
  activeSlot: 0 | 1;
  mask: number;
}

export type InventoryArea = 'stash' | 'backpack' | 'equip';
export type EquipSlotKey = keyof PlayerEquipment;

export type ClientActionMsg =
  | { t: 'action'; action: 'SET_NAME'; name: string }
  | { t: 'action'; action: 'SELECT_DISTRICT'; districtId: DistrictId }
  | { t: 'action'; action: 'SET_READY'; ready: boolean }
  | { t: 'action'; action: 'START_RAID' }
  | { t: 'action'; action: 'CRAFT'; recipeId: string }
  | { t: 'action'; action: 'UPGRADE_STATION'; stationId: StationId }
  | {
      t: 'action';
      action: 'MOVE_ITEM';
      fromArea: InventoryArea;
      fromSlot: number | EquipSlotKey;
      toArea: InventoryArea;
      toSlot: number | EquipSlotKey;
    }
  | { t: 'action'; action: 'CLAIM_PROFILE'; oldToken: string }
  | { t: 'action'; action: 'LOOT_TAKE'; containerId: number; slotIndex: number }
  | { t: 'action'; action: 'LOOT_CLOSE' }
  | { t: 'action'; action: 'DROP_BACKPACK_ITEM'; slotIndex: number }
  | { t: 'action'; action: 'SWITCH_SPECTATE' };

export interface PlayerSnapshot {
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
  battery: number;
  maxBattery: number;
  flashlightOn: boolean;
  status: PlayerRaidStatus;
  activeSlot: 0 | 1;
  primaryId: string | null;
  meleeId: string | null;
  armorId: string | null;
  armorDurability: number;
  quickHealId: string | null;
  quickHealQty: number;
  magAmmo: number;
  reserveAmmo: number;
  flareCount: number;
  reloadLeftMs: number;
  interactProgress: number;
  interactLabel: string;
  bleedoutLeftSec: number;
  echoCooldownSec: number;
  extractProgressSec: number;
  spectateId: number;
  kills: number;
  backpack: (InventoryEntry | null)[];
}

export interface EnemySnapshot {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  angle: number;
  moving: boolean;
  hp: number;
  maxHp: number;
  alert: EnemyAlertState;
}

export interface FlareSnapshot {
  id: number;
  x: number;
  y: number;
  lifeLeftSec: number;
}

export interface ContainerSnapshot {
  id: number;
  x: number;
  y: number;
  kind: ContainerArchetype;
  searched: boolean;
  itemCount: number;
  locked: boolean;
}

export interface LobbyPlayerSummary {
  id: number;
  token: string;
  name: string;
  ready: boolean;
  isHost: boolean;
  hp: number;
  gearCount: number;
  connected: boolean;
  x: number;
  y: number;
  aimAngle: number;
  moving: boolean;
  primaryId: string | null;
  meleeId: string | null;
  nearInteract: BaseInteractId | null;
}

export interface ClaimableProfileSummary {
  token: string;
  name: string;
  gearCount: number;
}

export interface LobbySnapshot {
  districtId: DistrictId;
  pin: string;
  hostToken: string;
  baseState: BaseState;
  players: LobbyPlayerSummary[];
  claimableProfiles: ClaimableProfileSummary[];
}

export interface SimSnapshot {
  t: 'snapshot';
  full: boolean;
  tick: number;
  serverTimeMs: number;
  echoSentAt: number;
  phase: MatchPhase;
  myPlayerId: number;
  ackInputSeq: number;
  districtId: DistrictId;
  raidSeed: number;
  raidTimeSec: number;
  surgeStartsSec: number;
  surgeActive: boolean;
  beaconCooldownSec: number;
  revealLootHints: boolean;
  extraExtractUnlocked: boolean;
  players: PlayerSnapshot[];
  enemies: EnemySnapshot[];
  flares: FlareSnapshot[];
  containers: ContainerSnapshot[];
  openContainer: { containerId: number; items: (InventoryEntry | null)[] } | null;
  tileDiffs: [number, TileKind][];
  lobby: LobbySnapshot | null;
  myProfile: PlayerProfile | null;
  lastRaidSummary: {
    extracted: boolean;
    kills: number;
    lootGained: number;
    reason: string;
  } | null;
}

export type SimEvent =
  | { seq: number; tick: number; type: 'SHOT_FIRED'; x1: number; y1: number; x2: number; y2: number; weaponId: string; hit: boolean }
  | { seq: number; tick: number; type: 'MELEE_SWING'; x: number; y: number; angle: number; range: number }
  | { seq: number; tick: number; type: 'NOISE'; x: number; y: number; radius: number; source: 'self' | 'ally' | 'decoy' | 'enemy'; playerId?: number }
  | { seq: number; tick: number; type: 'DOOR_TOGGLED'; tx: number; ty: number; tile: TileKind }
  | { seq: number; tick: number; type: 'HIT'; x: number; y: number; targetType: 'player' | 'enemy'; targetId: number; dmg: number }
  | { seq: number; tick: number; type: 'LOOT_TAKEN'; playerId: number; itemId: string; qty: number }
  | { seq: number; tick: number; type: 'PLAYER_STATUS'; playerId: number; status: PlayerRaidStatus; reason?: string }
  | { seq: number; tick: number; type: 'SURGE_STARTED' }
  | { seq: number; tick: number; type: 'TOAST'; text: string; tone: 'info' | 'warn' | 'danger' | 'ok' };

export interface ClientHelloMsg {
  t: 'hello';
  protocolVersion: number;
  contentHash: string;
  pin: string;
  playerToken: string;
  name: string;
}

export interface ServerWelcomeMsg {
  t: 'welcome';
  protocolVersion: number;
  contentHash: string;
  playerId: number;
  playerToken: string;
  isHost: boolean;
}

export interface ServerRejectMsg {
  t: 'reject';
  code: 'BAD_PROTOCOL' | 'BAD_PIN' | 'LOBBY_FULL' | 'RAID_LOCKED' | 'BAD_HELLO';
  reason: string;
}

export interface ServerEventsMsg {
  t: 'events';
  events: SimEvent[];
}

export type ClientWireMsg = ClientHelloMsg | ClientInputCmd | ClientActionMsg | { t: 'ping'; sentAt: number };
export type ServerWireMsg = ServerWelcomeMsg | ServerRejectMsg | SimSnapshot | ServerEventsMsg | { t: 'pong'; sentAt: number };

export interface HealthzResponse {
  game: 'DEADBLOCK';
  version: string;
  protocolVersion: number;
  contentHash: string;
  phase: MatchPhase;
  players: number;
  maxPlayers: number;
}

export interface LanInterfaceInfo {
  name: string;
  address: string;
  netmask: string;
  kind: 'hotspot' | 'wifi' | 'ethernet' | 'vpn' | 'virtual';
  label: string;
}

export interface LanBeaconGame {
  protocol: string;
  port: number;
  address: string;
  hostName: string;
  districtId: DistrictId;
  players: number;
  maxPlayers: number;
  phase: MatchPhase;
  protocolVersion: number;
  seen: number;
}

export type TransportConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface TelemetryStats {
  fps: number;
  rttMs: number;
  jitterMs: number;
  snapshotHz: number;
  simStepMs: number;
  modeLabel: string;
}

export interface SessionTransport {
  readonly mode: 'SOLO_WEB' | 'LAN_WEB' | 'ELECTRON_HOST' | 'ELECTRON_CLIENT';
  connect(): Promise<void>;
  disconnect(): void;
  sendInput(cmd: ClientInputCmd): void;
  sendAction(action: ClientActionMsg): void;
  onSnapshot(fn: (snap: SimSnapshot) => void): () => void;
  onEvents(fn: (events: SimEvent[]) => void): () => void;
  onStatus(fn: (state: TransportConnectionState, detail?: string) => void): () => void;
  getTelemetry(): Partial<TelemetryStats>;
}
