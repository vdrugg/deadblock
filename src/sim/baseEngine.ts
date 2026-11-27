import {
  BASE_SPRINT_SPEED,
  BASE_STATION_RADIUS,
  BASE_WALK_SPEED,
  InputMask,
  PLAYER_RADIUS,
  TICK_DT,
  type BaseInteractId,
  type ClientInputCmd,
  type InventoryEntry,
  type RubbleZoneId,
  type SimEvent,
} from '../protocol';
import { applyBaseRubbleToTiles, buildBaseHubMap, type BaseHubMap } from './maps';
import { stepPlayerMove } from './pathfinding';
import { Rng } from './rng';
import { castRayGridDDA, raySegmentCircleHit } from './vision';
import { computeArmorPenetratedDamage, computeEffectiveWeaponStats } from './weapons';

export * from './base/inventory';
export * from './base/actions';
export * from './base/settlement';

interface HubPlayer {
  x: number;
  y: number;
  aimAngle: number;
  moving: boolean;
  lastMask: number;
  fireCdMs: number;
  activeSlot: 0 | 1 | 2;
}

/** Shared walkable Base Hub simulation (Solo & LAN Co-op, plus live Shooting Range!). */
export class BaseHubSim {
  readonly map: BaseHubMap = buildBaseHubMap([]);
  private players = new Map<number, HubPlayer>();
  private rng = new Rng(1337);
  private seq = 1;
  private syncedRubbleKey = '';

  syncRubble(cleared: readonly RubbleZoneId[]): void {
    const key = [...cleared].sort().join(',');
    if (key === this.syncedRubbleKey) return;
    this.syncedRubbleKey = key;
    applyBaseRubbleToTiles(this.map.tiles, cleared);
  }

  ensurePlayer(
    id: number,
    slotIndex: number,
  ): { x: number; y: number; aimAngle: number; moving: boolean; activeSlot: 0 | 1 | 2; nearInteract: BaseInteractId | null } {
    let p = this.players.get(id);
    if (!p) {
      const sp = this.map.spawnPoints[slotIndex % this.map.spawnPoints.length];
      p = { x: sp.x, y: sp.y, aimAngle: 0, moving: false, lastMask: 0, fireCdMs: 0, activeSlot: 0 };
      this.players.set(id, p);
    }
    return { ...p, nearInteract: this.findNearStation(p.x, p.y) };
  }

  removePlayer(id: number): void {
    this.players.delete(id);
  }

  private isInsideRange(x: number, y: number): boolean {
    const r = this.map.rangeZone;
    return x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY;
  }

  stepPlayer(
    id: number,
    cmd: ClientInputCmd,
    rangeAllowed = false,
    equippedGun: InventoryEntry | null = null,
    emitEvent?: (ev: SimEvent) => void,
  ): void {
    const cur = this.ensurePlayer(id, id - 1);
    const prev = this.players.get(id)!;
    const moving = Math.hypot(cmd.moveX, cmd.moveY) > 0.1;
    const speed = cmd.mask & InputMask.SPRINT ? BASE_SPRINT_SPEED : BASE_WALK_SPEED;
    const next = stepPlayerMove(this.map.tiles, cur.x, cur.y, cmd.moveX, cmd.moveY, speed, TICK_DT, PLAYER_RADIUS);
    const fireCdMs = Math.max(0, prev.fireCdMs - 50);

    // Live Base Shooting Range test fire (unlimited simulation rounds!)
    if (rangeAllowed && emitEvent && this.isInsideRange(next.x, next.y) && cmd.activeSlot !== 2 && equippedGun) {
      const eff = computeEffectiveWeaponStats(equippedGun);
      const fireHeld = Boolean(cmd.mask & InputMask.FIRE);
      const fireEdge = fireHeld && !(prev.lastMask & InputMask.FIRE);
      const wantsFire = eff && (eff.autoFire ? fireHeld : fireEdge);
      if (wantsFire && fireCdMs <= 0) {
        const rangeCd = eff.cooldownMs;
        for (let i = 0; i < eff.pellets; i++) {
          const spreadRad = ((eff.spreadDeg * Math.PI) / 180) * (this.rng.next() - 0.5);
          const ang = cmd.aimAngle + spreadRad;
          const wallHit = castRayGridDDA(this.map.tiles, next.x, next.y, ang, eff.rangePx, { stopOnBulletBlock: true });
          let bestT = 1.0;
          let hitTgt: (typeof this.map.targets)[number] | null = null;
          for (const t of this.map.targets) {
            const hit = raySegmentCircleHit(next.x, next.y, wallHit.x, wallHit.y, t.x, t.y, 20);
            if (hit !== null && hit < bestT) {
              bestT = hit;
              hitTgt = t;
            }
          }
          const ex = next.x + (wallHit.x - next.x) * bestT;
          const ey = next.y + (wallHit.y - next.y) * bestT;
          emitEvent({
            seq: this.seq++,
            tick: 0,
            type: 'SHOT_FIRED',
            playerId: id,
            x1: next.x,
            y1: next.y,
            x2: ex,
            y2: ey,
            weaponId: equippedGun.itemId,
            hit: hitTgt !== null,
            suppressed: eff.hasSuppressor,
          });
          if (hitTgt) {
            const dmg = computeArmorPenetratedDamage(eff.damage, eff.armorPen, hitTgt.mitigation);
            emitEvent({
              seq: this.seq++,
              tick: 0,
              type: 'HIT',
              x: hitTgt.x,
              y: hitTgt.y,
              targetType: 'enemy',
              targetId: hitTgt.id,
              dmg: dmg.damage,
              armored: dmg.blockedFrac > 0.25,
            });
          }
        }
        this.players.set(id, {
          x: next.x,
          y: next.y,
          aimAngle: cmd.aimAngle,
          moving,
          lastMask: cmd.mask,
          fireCdMs: rangeCd,
          activeSlot: cmd.activeSlot,
        });
        return;
      }
    }

    this.players.set(id, {
      x: next.x,
      y: next.y,
      aimAngle: cmd.aimAngle,
      moving,
      lastMask: cmd.mask,
      fireCdMs,
      activeSlot: cmd.activeSlot,
    });
  }

  findNearStation(x: number, y: number): BaseInteractId | null {
    let best: { id: BaseInteractId; d: number } | null = null;
    for (const s of this.map.stations) {
      if (s.id.startsWith('rubble_')) {
        const zone = s.id.replace('rubble_', '') as RubbleZoneId;
        if (this.syncedRubbleKey.includes(zone)) continue;
      }
      const d = Math.hypot(s.x - x, s.y - y);
      if (d <= BASE_STATION_RADIUS && (!best || d < best.d)) best = { id: s.id, d };
    }
    return best ? best.id : null;
  }
}
