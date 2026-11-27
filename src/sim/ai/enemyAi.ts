import {
  ENEMIES,
  ENEMY_RADIUS,
  MAP_SIZE,
  TILE_SIZE,
  TileKind,
  type EnemyAlertState,
  type EnemyKind,
} from '../../protocol';
import {
  computeFlowField,
  findNextStepAStar,
  resolveCircleTileCollisions,
  sampleFlowDirection,
  type FlowField,
} from '../pathfinding';
import type { Rng } from '../rng';
import { attenuatedSoundRadius, hasLineOfSight } from '../vision';
import { evaluateBossBehavior } from './bossAi';

export interface SimEnemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  angle: number;
  moving: boolean;
  hp: number;
  maxHp: number;
  alert: EnemyAlertState;
  targetPlayerId: number | null;
  investigateX: number;
  investigateY: number;
  investigateIsDecoy: boolean;
  timerSec: number;
  attackCooldownMs: number;
  patrolAngle: number;
  bossWindupSec?: number;
}

export interface EnemyTargetPlayer {
  id: number;
  x: number;
  y: number;
  flashlightOn: boolean;
  alive: boolean;
}

export interface SimNoise {
  x: number;
  y: number;
  radius: number;
  isDecoy: boolean;
}

export interface SmokeCloudArea {
  x: number;
  y: number;
  radiusPx: number;
}

export interface EnemyStepContext {
  tiles: Uint8Array;
  tick: number;
  dtSec: number;
  dtMs: number;
  rng: Rng;
  enemies: SimEnemy[];
  players: EnemyTargetPlayer[];
  noises: SimNoise[];
  smokeClouds: SmokeCloudArea[];
  cachedNormalField: FlowField | null;
  cachedMutantField: FlowField | null;
  scratchNormalDist?: Int16Array;
  scratchMutantDist?: Int16Array;
  scratchQueue?: Int32Array;
  onDoorSmashed: (tx: number, ty: number) => void;
  onAttackPlayer: (playerId: number, enemy: SimEnemy, dmg: number) => void;
  onRangedAttack?: (enemy: SimEnemy, targetX: number, targetY: number, dmg: number, isAcid: boolean) => void;
}

const PROXIMITY_SENSE_PX = 66;
const ARRIVE_INVESTIGATE_PX = 36;
const PATROL_TETHER_PX = 126;

function angleDiff(a: number, b: number): number {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function isInSmoke(x: number, y: number, smokeClouds: readonly SmokeCloudArea[]): boolean {
  for (const s of smokeClouds) {
    if (Math.hypot(x - s.x, y - s.y) <= s.radiusPx) return true;
  }
  return false;
}

export function stepEnemies(ctx: EnemyStepContext): {
  normalField: FlowField;
  mutantField: FlowField;
} {
  const { tiles, tick, dtSec, dtMs, rng, enemies, players, noises, smokeClouds } = ctx;
  const alivePlayers = players.filter((p) => p.alive);

  let normalField = ctx.cachedNormalField;
  let mutantField = ctx.cachedMutantField;
  if (!normalField || tick % 4 === 0) {
    normalField = computeFlowField(tiles, alivePlayers, false, ctx.scratchNormalDist, ctx.scratchQueue, 42);
  }
  if (!mutantField || tick % 4 === 2) {
    mutantField = computeFlowField(tiles, alivePlayers, true, ctx.scratchMutantDist, ctx.scratchQueue, 42);
  }

  for (const e of enemies) {
    if (e.hp <= 0) continue;
    const def = ENEMIES[e.kind];
    const enemyRadius = def.radiusPx ?? ENEMY_RADIUS;
    if (e.attackCooldownMs > 0) e.attackCooldownMs = Math.max(0, e.attackCooldownMs - dtMs);

    // 1. Vision Check (blind mutant has sightConeDeg=0; smoke blinds enemies beyond 68px)
    let spottedPlayer: EnemyTargetPlayer | null = null;
    let spottedDist = 1e9;
    if (def.sightConeDeg > 0 && alivePlayers.length > 0) {
      const halfCone = ((def.sightConeDeg * Math.PI) / 180) * 0.5;
      const eInSmoke = isInSmoke(e.x, e.y, smokeClouds);
      for (const p of alivePlayers) {
        const dx = p.x - e.x;
        const dy = p.y - e.y;
        const dist = Math.hypot(dx, dy);
        const pInSmoke = eInSmoke || isInSmoke(p.x, p.y, smokeClouds);
        const maxSight = pInSmoke ? 68 : p.flashlightOn ? def.sightLightPx : def.sightDarkPx;
        if (dist > maxSight) continue;
        const ang = Math.atan2(dy, dx);
        if (dist > PROXIMITY_SENSE_PX && Math.abs(angleDiff(e.angle, ang)) > halfCone) continue;
        if (hasLineOfSight(tiles, e.x, e.y, p.x, p.y) && dist < spottedDist) {
          spottedDist = dist;
          spottedPlayer = p;
        }
      }
    }

    if (spottedPlayer) {
      e.alert = 'chase';
      e.targetPlayerId = spottedPlayer.id;
      e.investigateX = spottedPlayer.x;
      e.investigateY = spottedPlayer.y;
      e.investigateIsDecoy = false;
      e.timerSec = 6.0;
    }

    // 2. Hearing Check (decoy flares prioritize nearby idle/investigating foes)
    if (!spottedPlayer && noises.length > 0) {
      for (const n of noises) {
        const dist = Math.hypot(n.x - e.x, n.y - e.y);
        if (dist > n.radius * def.hearingMult) continue;
        const effective = attenuatedSoundRadius(tiles, n.x, n.y, e.x, e.y, n.radius) * def.hearingMult;
        if (dist <= effective && n.radius >= def.minNoiseTriggerPx) {
          if (n.isDecoy) {
            e.investigateX = n.x;
            e.investigateY = n.y;
            e.investigateIsDecoy = true;
            e.targetPlayerId = null;
            e.alert = 'investigate';
            e.timerSec = 6.0;
            break;
          }
          if (e.alert === 'patrol' || e.alert === 'search' || (e.kind === 'mutant' && e.alert !== 'chase')) {
            e.investigateX = n.x;
            e.investigateY = n.y;
            e.investigateIsDecoy = false;
            e.timerSec = 5.0;
            if (e.kind === 'mutant' && n.radius >= 380) {
              e.alert = 'chase';
            } else {
              e.alert = 'investigate';
            }
          }
        }
      }
    }

    // 3. Evaluate movement vector + Boss / Ranged behaviors
    let moveDx = 0;
    let moveDy = 0;
    let speed = def.walkSpeed;

    if (e.alert === 'chase') {
      speed = def.chaseSpeed;
      e.timerSec -= dtSec;
      const target =
        (e.targetPlayerId !== null ? alivePlayers.find((p) => p.id === e.targetPlayerId) : undefined) ??
        alivePlayers[0];

      if (target) {
        const distToTarget = Math.hypot(target.x - e.x, target.y - e.y);
        const los = !isInSmoke(target.x, target.y, smokeClouds) && hasLineOfSight(tiles, e.x, e.y, target.x, target.y);

        if (def.isBoss) {
          const bossRes = evaluateBossBehavior(e, def, target, distToTarget, los, dtSec);
          speed *= bossRes.speedMult;
          if (bossRes.rangedAttack && ctx.onRangedAttack) {
            ctx.onRangedAttack(
              e,
              bossRes.rangedAttack.targetX,
              bossRes.rangedAttack.targetY,
              bossRes.rangedAttack.damage,
              bossRes.rangedAttack.isAcid,
            );
          }
          if (bossRes.chargeBurst) {
            moveDx = bossRes.chargeBurst.dx;
            moveDy = bossRes.chargeBurst.dy;
            speed = bossRes.chargeBurst.speed;
          }
        } else if (def.isRanged && los && distToTarget <= def.attackRangePx && distToTarget >= 110) {
          // Acid spitter pauses at optimal distance to spit
          e.angle = Math.atan2(target.y - e.y, target.x - e.x);
          speed = 0;
          if (e.attackCooldownMs <= 0 && ctx.onRangedAttack) {
            ctx.onRangedAttack(e, target.x, target.y, def.damage, Boolean(def.spitRad));
            e.attackCooldownMs = def.attackCooldownMs;
          }
        }

        if (moveDx === 0 && moveDy === 0 && speed > 0) {
          const field = def.breaksDoors ? mutantField : normalField;
          const fDir = sampleFlowDirection(field, e.x, e.y);
          if (los) {
            moveDx = (target.x - e.x) / Math.max(1, distToTarget);
            moveDy = (target.y - e.y) / Math.max(1, distToTarget);
            e.investigateX = target.x;
            e.investigateY = target.y;
          } else if (fDir) {
            moveDx = fDir.dx;
            moveDy = fDir.dy;
          }
        }

        if (distToTarget <= def.attackRangePx && e.attackCooldownMs <= 0 && los) {
          ctx.onAttackPlayer(target.id, e, def.damage);
          e.attackCooldownMs = def.attackCooldownMs;
        }
      }

      if (e.timerSec <= 0) {
        e.alert = 'search';
        e.timerSec = 3.5;
        e.targetPlayerId = null;
      }
    } else if (e.alert === 'investigate') {
      speed = def.walkSpeed * 1.15;
      e.timerSec -= dtSec;
      const dist = Math.hypot(e.investigateX - e.x, e.investigateY - e.y);
      if (dist > ARRIVE_INVESTIGATE_PX) {
        if (hasLineOfSight(tiles, e.x, e.y, e.investigateX, e.investigateY)) {
          moveDx = (e.investigateX - e.x) / dist;
          moveDy = (e.investigateY - e.y) / dist;
        } else {
          const step = findNextStepAStar(tiles, e.x, e.y, e.investigateX, e.investigateY, def.breaksDoors);
          if (step) {
            moveDx = step.dx;
            moveDy = step.dy;
          }
        }
      } else if (e.investigateIsDecoy) {
        e.angle += dtSec * 3.2;
      }
      if (e.timerSec <= 0) {
        e.alert = 'patrol';
        e.investigateIsDecoy = false;
      }
    } else if (e.alert === 'search') {
      speed = def.walkSpeed * 0.7;
      e.timerSec -= dtSec;
      e.angle += dtSec * 1.8;
      if (e.timerSec <= 0) {
        e.alert = 'patrol';
      }
    } else {
      // Idle Patrol around home
      e.timerSec -= dtSec;
      if (e.timerSec <= 0) {
        e.timerSec = 2.0 + rng.next() * 2.5;
        e.patrolAngle = rng.next() * Math.PI * 2;
      }
      const homeDist = Math.hypot(e.homeX - e.x, e.homeY - e.y);
      if (homeDist > PATROL_TETHER_PX) {
        e.patrolAngle = Math.atan2(e.homeY - e.y, e.homeX - e.x);
      }
      moveDx = Math.cos(e.patrolAngle) * 0.65;
      moveDy = Math.sin(e.patrolAngle) * 0.65;
      speed = def.walkSpeed;
    }

    // 4. Door smashing & collision
    if (moveDx !== 0 || moveDy !== 0) {
      e.moving = true;
      e.angle = Math.atan2(moveDy, moveDx);
      const nextX = e.x + moveDx * speed * dtSec;
      const nextY = e.y + moveDy * speed * dtSec;

      if (def.breaksDoors) {
        const probeDist = enemyRadius + 8;
        const probeTx = Math.floor((e.x + moveDx * probeDist) / TILE_SIZE);
        const probeTy = Math.floor((e.y + moveDy * probeDist) / TILE_SIZE);
        if (probeTx >= 0 && probeTy >= 0 && probeTx < MAP_SIZE && probeTy < MAP_SIZE) {
          const tile = tiles[probeTy * MAP_SIZE + probeTx] as TileKind;
          if (tile === TileKind.DOOR_CLOSED || tile === TileKind.DOOR_LOCKED) {
            ctx.onDoorSmashed(probeTx, probeTy);
          }
        }
      }

      const res = resolveCircleTileCollisions(tiles, nextX, nextY, enemyRadius);
      e.x = res.x;
      e.y = res.y;
    } else {
      e.moving = false;
    }
  }

  return { normalField, mutantField };
}
