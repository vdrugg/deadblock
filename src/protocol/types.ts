import type { TileKind } from './constants';

export type DistrictId = 'suburb_01' | 'clinic_01' | 'depot_01' | 'checkpoint_01';

export type BaseModuleId =
  | 'generator'
  | 'campfire'
  | 'water_filter'
  | 'stash_vault'
  | 'workbench'
  | 'gunsmith'
  | 'tailor'
  | 'medbay'
  | 'greenhouse'
  | 'air_scrubber'
  | 'shooting_range'
  | 'radio';

export type RubbleZoneId = 'west_wing' | 'east_wing' | 'range_bay' | 'vault_alcove';

export type BaseInteractId =
  | BaseModuleId
  | 'stash'
  | 'map_gate'
  | `rubble_${RubbleZoneId}`;

export type EnemyKind =
  | 'crawler'
  | 'infected'
  | 'runner'
  | 'spitter'
  | 'beast'
  | 'raider'
  | 'mutant'
  | 'boss_warden'
  | 'boss_chemist';

export type EnemyAlertState = 'patrol' | 'investigate' | 'chase' | 'search';

export type ContainerArchetype =
  | 'kitchen'
  | 'med'
  | 'armory'
  | 'industrial'
  | 'safe'
  | 'airdrop'
  | 'boss_chest'
  | 'death_bag';

export type PlayerRaidStatus =
  | 'IN_RAID'
  | 'DOWNED'
  | 'ECHO_PING'
  | 'EXTRACTED_SPECTATING'
  | 'DEAD_SPECTATING'
  | 'DISCONNECTED';

export type MatchPhase = 'LOBBY_BASE' | 'RAID_ACTIVE' | 'POST_RAID_SETTLEMENT';

export type ItemCategory =
  | 'weapon'
  | 'melee'
  | 'armor'
  | 'helmet'
  | 'mask'
  | 'backpack_gear'
  | 'med'
  | 'consumable'
  | 'ordnance'
  | 'ammo'
  | 'attachment'
  | 'tool'
  | 'keycard'
  | 'fuel'
  | 'resource';

export type AttachmentSlot = 'muzzle' | 'optic' | 'rail' | 'mag';
export type CaliberId = '9x18' | '762x25' | '12ga' | '545x39' | '762x39' | '556x45' | '9x39' | '762x54' | 'zip';
export type AmmoVariant = 'fmj' | 'ap' | 'hp' | 'buck' | 'slug';
export type OrdnanceKind = 'flare' | 'frag' | 'smoke' | 'flashbang' | 'molotov';

export interface WeaponStats {
  caliber: CaliberId;
  defaultAmmoId: string;
  damage: number;
  pellets: number;
  cooldownMs: number;
  magSize: number;
  reloadMs: number;
  rangePx: number;
  spreadDeg: number;
  noisePx: number;
  maxDurability: number;
  wearPerShot: number;
  baseJamChance: number;
  supportedModSlots: AttachmentSlot[];
  autoFire?: boolean;
  tier: 1 | 2 | 3 | 4;
}

export interface MeleeStats {
  damage: number;
  rangePx: number;
  arcDeg: number;
  cooldownMs: number;
  knockbackPx: number;
  noisePx: number;
  bleedChance?: number;
  backstabMult?: number;
}

export interface ArmorStats {
  mitigation: number;
  armorClass: 1 | 2 | 3 | 4;
  maxDurability: number;
}

export interface HelmetStats {
  mitigation: number;
  armorClass: 1 | 2 | 3 | 4;
  maxDurability: number;
  flashResist?: number;
}

export interface MaskStats {
  maxFilterSec: number;
  radProtect: number; // 0..1
  gasProtect: number; // 0..1
}

export interface BackpackGearStats {
  slots: 8 | 12 | 16 | 20;
  maxWeightBonusKg?: number;
}

export interface HealStats {
  healAmount: number;
  channelMs: number;
  curesBleed?: 1 | 2;
  curesFracture?: boolean;
  curesRad?: number;
  painkillerSec?: number;
  reviveHp?: number;
  reviveMs?: number;
  noisePx: number;
}

export interface ConsumableStats {
  hungerDelta: number;
  thirstDelta: number;
  staminaBoost: number;
  radDelta?: number;
  healAmount?: number;
  channelMs: number;
}

export interface AttachmentStats {
  slot: AttachmentSlot;
  compatibleCalibers?: CaliberId[];
  compatibleWeapons?: string[];
  noiseMult?: number;
  spreadMult?: number;
  opticPeekPx?: number;
  magSizeMult?: number;
  reloadMult?: number;
  laserBeam?: boolean;
  tacLight?: boolean;
  suppressor?: boolean;
  weightKg: number;
}

export interface AmmoStats {
  caliber: CaliberId;
  variant: AmmoVariant;
  damageMult: number;
  armorPen: number; // 0..1
  bleedMult: number;
  wearMult: number;
  pelletsOverride?: number;
  spreadMult?: number;
}

export interface OrdnanceStats {
  kind: OrdnanceKind;
  fuseSec: number;
  radiusPx: number;
  damage: number;
  noisePx: number;
  durationSec: number;
}

export interface ItemDef {
  id: string;
  name: string;
  shortName: string;
  category: ItemCategory;
  maxStack: number;
  weightKg: number;
  valueRub: number;
  color: string;
  description: string;
  weapon?: WeaponStats;
  melee?: MeleeStats;
  armor?: ArmorStats;
  helmet?: HelmetStats;
  mask?: MaskStats;
  backpackGear?: BackpackGearStats;
  heal?: HealStats;
  consumable?: ConsumableStats;
  attachment?: AttachmentStats;
  ammo?: AmmoStats;
  ordnance?: OrdnanceStats;
  keycardDistrict?: DistrictId;
  fuelAmount?: number;
}

export interface RecipeDef {
  id: string;
  name: string;
  module: BaseModuleId;
  moduleLevel: number;
  requiresPower?: boolean;
  ingredients: { itemId: string; qty: number }[];
  output: { itemId: string; qty: number };
}

export interface BaseModuleLevelDef {
  level: number;
  cost: { itemId: string; qty: number }[];
  costRub: number;
  requiresRubble?: RubbleZoneId;
  requiresPower?: boolean;
  summary: string;
}

export interface BaseModuleDef {
  id: BaseModuleId;
  name: string;
  role: string;
  maxLevel: number;
  maxHp: number;
  levels: BaseModuleLevelDef[];
}

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  hp: number;
  radiusPx: number;
  armorClass: 0 | 1 | 2 | 3 | 4;
  armorMitigation: number;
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
  bleedChance: number;
  fractureChance?: number;
  isRanged?: boolean;
  spitRad?: boolean;
  isBoss?: boolean;
  radAuraRadiusPx?: number;
  radPerSec?: number;
}

export interface DistrictDef {
  id: DistrictId;
  name: string;
  threatLabel: string;
  threatStars: number;
  mapX: number;
  mapY: number;
  description: string;
  lootTags: string[];
  bossKind?: EnemyKind;
  hasAirdrop?: boolean;
  radHazardLevel: 0 | 1 | 2 | 3;
  surgeTimeBaseSec: number;
  containerCount: number;
  enemyCounts: Partial<Record<EnemyKind, number>>;
}

export type TraderId = 'mechanic' | 'medic' | 'prapor' | 'fence';

export interface TraderOfferDef {
  itemId: string;
  qty: number;
  priceRub: number;
  minLevel: 1 | 2 | 3 | 4;
  barter?: { itemId: string; qty: number }[];
}

export interface TraderDef {
  id: TraderId;
  name: string;
  title: string;
  description: string;
  buyMultiplier: number; // fraction of item.valueRub paid when selling to trader
  repThresholds: [number, number, number, number];
  offers: TraderOfferDef[];
}

export type QuestObjectiveType = 'kill_any' | 'kill_kind' | 'extract_district' | 'collect_item' | 'survive_surge';

export interface QuestDef {
  id: string;
  trader: TraderId;
  title: string;
  description: string;
  minLevel: 1 | 2 | 3 | 4;
  prerequisiteId?: string;
  objectiveType: QuestObjectiveType;
  targetId?: string; // EnemyKind / DistrictId / itemId
  targetCount: number;
  rewardRub: number;
  rewardRep: number;
  rewardItems: { itemId: string; qty: number }[];
}

export interface InventoryEntry {
  itemId: string;
  qty: number;
  ammoInMag?: number;
  durability?: number;
  loadedAmmoId?: string;
  jammed?: boolean;
  attachments?: Partial<Record<AttachmentSlot, string>>;
}

export interface TraumaState {
  bleed: 0 | 1 | 2;
  fracture: boolean;
  hunger: number; // 0..100
  thirst: number; // 0..100
  radiation: number; // 0..100
}

export interface PlayerEquipment {
  primary: InventoryEntry | null;
  secondary: InventoryEntry | null;
  melee: InventoryEntry | null;
  armor: InventoryEntry | null;
  helmet: InventoryEntry | null;
  mask: InventoryEntry | null;
  backpackGear: InventoryEntry | null;
}

export interface PrestigeState {
  tier: number;
  totalWipes: number;
  badges: string[];
  totemId: string | null;
}

export interface PlayerProfile {
  token: string;
  name: string;
  hp: number;
  maxHp: number;
  credits: number;
  trauma: TraumaState;
  equipment: PlayerEquipment;
  belt: (InventoryEntry | null)[];
  backpack: (InventoryEntry | null)[];
  safeBox: (InventoryEntry | null)[];
  traderRep: Record<TraderId, number>;
  quests: {
    active: Record<string, number>;
    completedIds: string[];
  };
  killsByKind: Partial<Record<EnemyKind, number>>;
  prestige: PrestigeState;
}

export interface BaseModuleState {
  level: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
}

export interface BaseState {
  modules: Record<BaseModuleId, BaseModuleState>;
  rubbleCleared: RubbleZoneId[];
  power: {
    fuel: number;
    maxFuel: number;
    running: boolean;
  };
  stashSlotsUnlocked: number;
  stash: (InventoryEntry | null)[];
  baseThreat: number;
  stats: {
    raidsPlayed: number;
    extractions: number;
    kills: number;
    bossKills: number;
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
  districtId: DistrictId;
  extracted: boolean;
  hpAfter: number;
  kills: number;
  killsByKind: Partial<Record<EnemyKind, number>>;
  bossKills: number;
  survivedSurge: boolean;
  traumaAfter: TraumaState;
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
  generatorPowered: boolean;
  scrubberBonus: number;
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
  activeSlot: 0 | 1 | 2;
  mask: number;
}

export type InventoryArea = 'stash' | 'backpack' | 'belt' | 'safeBox' | 'equip';
export type EquipSlotKey = keyof PlayerEquipment;

export type ClientActionMsg =
  | { t: 'action'; action: 'SET_NAME'; name: string }
  | { t: 'action'; action: 'SELECT_DISTRICT'; districtId: DistrictId }
  | { t: 'action'; action: 'SET_READY'; ready: boolean }
  | { t: 'action'; action: 'START_RAID' }
  | { t: 'action'; action: 'CRAFT'; recipeId: string }
  | { t: 'action'; action: 'BUILD_MODULE'; moduleId: BaseModuleId }
  | { t: 'action'; action: 'REPAIR_MODULE'; moduleId: BaseModuleId }
  | { t: 'action'; action: 'CLEAR_RUBBLE'; zoneId: RubbleZoneId }
  | { t: 'action'; action: 'TOGGLE_GENERATOR'; running: boolean }
  | { t: 'action'; action: 'REFUEL_GENERATOR'; area: InventoryArea; slot: number }
  | {
      t: 'action';
      action: 'MOVE_ITEM';
      fromArea: InventoryArea;
      fromSlot: number | EquipSlotKey;
      toArea: InventoryArea;
      toSlot: number | EquipSlotKey;
    }
  | {
      t: 'action';
      action: 'ATTACH_MOD';
      weaponArea: InventoryArea;
      weaponSlot: number | EquipSlotKey;
      modArea: InventoryArea;
      modSlot: number;
    }
  | {
      t: 'action';
      action: 'DETACH_MOD';
      weaponArea: InventoryArea;
      weaponSlot: number | EquipSlotKey;
      modSlot: AttachmentSlot;
    }
  | { t: 'action'; action: 'REPAIR_ITEM'; area: InventoryArea; slot: number | EquipSlotKey }
  | { t: 'action'; action: 'USE_BASE_ITEM'; area: InventoryArea; slot: number }
  | { t: 'action'; action: 'BUY_ITEM'; traderId: TraderId; offerIndex: number }
  | { t: 'action'; action: 'SELL_ITEM'; traderId: TraderId; area: InventoryArea; slot: number }
  | { t: 'action'; action: 'ACCEPT_QUEST'; questId: string }
  | { t: 'action'; action: 'CLAIM_QUEST'; questId: string }
  | { t: 'action'; action: 'TRIGGER_PRESTIGE'; wipeBunker: boolean; totemId: string | null }
  | { t: 'action'; action: 'CLAIM_PROFILE'; oldToken: string }
  | { t: 'action'; action: 'LOOT_TAKE'; containerId: number; slotIndex: number }
  | { t: 'action'; action: 'LOOT_CLOSE' }
  | { t: 'action'; action: 'DROP_BACKPACK_ITEM'; slotIndex: number }
  | { t: 'action'; action: 'USE_RAID_BELT'; beltIndex: number }
  | { t: 'action'; action: 'LOCKPICK_RESULT'; containerId: number; success: boolean; picksUsed: number }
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
  aimingOptic: boolean;
  hp: number;
  maxHp: number;
  stamina: number;
  battery: number;
  maxBattery: number;
  flashlightOn: boolean;
  status: PlayerRaidStatus;
  activeSlot: 0 | 1 | 2;
  heldItemId: string | null;
  primaryId: string | null;
  secondaryId: string | null;
  meleeId: string | null;
  armorId: string | null;
  armorDurability: number;
  helmetId: string | null;
  maskId: string | null;
  maskFilterSec: number;
  backpackGearId: string | null;
  wFlags: number;
  loadedAmmoId: string | null;
  weaponDurability: number;
  ordnanceId: string | null;
  ordnanceCount: number;
  magAmmo: number;
  reserveAmmo: number;
  reloadLeftMs: number;
  statusFlags: number;
  moveSpeedMult: number;
  radiation: number;
  hunger: number;
  thirst: number;
  weightKg: number;
  interactProgress: number;
  interactLabel: string;
  bleedoutLeftSec: number;
  echoCooldownSec: number;
  extractProgressSec: number;
  spectateId: number;
  kills: number;
  opticRangePx: number;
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
  isBoss?: boolean;
  windup?: boolean;
}

export interface HazardSnapshot {
  id: number;
  kind: 'flare' | 'smoke' | 'fire' | 'rad' | 'airdrop_beacon';
  x: number;
  y: number;
  radiusPx: number;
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
  lockLevel?: number;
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
  heldWeaponId: string | null;
  wFlags: number;
  armorId: string | null;
  helmetId: string | null;
  backpackGearId: string | null;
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
  baseRev: number;
  baseState: BaseState | null;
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
  profileRev: number;
  districtId: DistrictId;
  raidSeed: number;
  raidTimeSec: number;
  surgeStartsSec: number;
  surgeActive: boolean;
  weather: 'clear' | 'fog' | 'rain' | 'storm';
  airdropEtaSec: number;
  beaconCooldownSec: number;
  revealLootHints: boolean;
  extraExtractUnlocked: boolean;
  players: PlayerSnapshot[];
  enemies: EnemySnapshot[];
  hazards: HazardSnapshot[];
  containers: ContainerSnapshot[];
  openContainer: { containerId: number; items: (InventoryEntry | null)[]; isSafe?: boolean; lockLevel?: number } | null;
  lockpickPrompt: { containerId: number; level: number; seed: number } | null;
  tileDiffs: [number, TileKind][];
  lobby: LobbySnapshot | null;
  myProfile: PlayerProfile | null;
  lastRaidSummary: {
    extracted: boolean;
    kills: number;
    bossKills: number;
    lootGained: number;
    reason: string;
  } | null;
}

export type SimEvent =
  | { seq: number; tick: number; type: 'SHOT_FIRED'; playerId: number; x1: number; y1: number; x2: number; y2: number; weaponId: string; hit: boolean; suppressed?: boolean }
  | { seq: number; tick: number; type: 'MELEE_SWING'; playerId: number; x: number; y: number; angle: number; range: number }
  | { seq: number; tick: number; type: 'NOISE'; x: number; y: number; radius: number; source: 'self' | 'ally' | 'decoy' | 'enemy' | 'airdrop'; playerId?: number }
  | { seq: number; tick: number; type: 'DOOR_TOGGLED'; tx: number; ty: number; tile: TileKind }
  | { seq: number; tick: number; type: 'HIT'; x: number; y: number; targetType: 'player' | 'enemy'; targetId: number; dmg: number; armored?: boolean }
  | { seq: number; tick: number; type: 'EXPLOSION'; x: number; y: number; radiusPx: number; kind: 'frag' | 'flashbang' | 'molotov' }
  | { seq: number; tick: number; type: 'LOOT_TAKEN'; playerId: number; itemId: string; qty: number }
  | { seq: number; tick: number; type: 'CONTAINER_UPDATED'; container: ContainerSnapshot }
  | { seq: number; tick: number; type: 'WEAPON_JAMMED'; playerId: number }
  | { seq: number; tick: number; type: 'PLAYER_STATUS'; playerId: number; status: PlayerRaidStatus; reason?: string }
  | { seq: number; tick: number; type: 'SURGE_STARTED' }
  | { seq: number; tick: number; type: 'TOAST'; text: string; tone: 'info' | 'warn' | 'danger' | 'ok' };

export type SimEventPayload = SimEvent extends infer E ? (E extends SimEvent ? Omit<E, 'seq' | 'tick'> : never) : never;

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
