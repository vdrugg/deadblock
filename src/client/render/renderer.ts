import {
  BASE_H,
  BASE_W,
  CONTAINER_REACH_RADIUS,
  MAP_SIZE,
  TILE_SIZE,
  TileKind,
  VIEWPORT_WORLD_H,
  WeaponVisualFlag,
  type SimEvent,
  type SimSnapshot,
} from '../../protocol';
import {
  buildBaseHubMap,
  applyBaseRubbleToTiles,
  buildDistrictMap,
  castRayGridDDA,
  raySegmentCircleHit,
  type BaseHubMap,
  type DistrictMap,
} from '../../sim';
import { drawBunkerStation, drawContainerProp, drawWorldProp } from './atlas';
import { TerrainChunkCache } from './chunks';
import { LightingAndWeatherRenderer } from './lighting';
import { PALETTE } from './palette';
import { drawEnemy, drawSurvivor } from './sprites';

interface TracerFx {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  hit: boolean;
  suppressed: boolean;
}

interface SlashFx {
  x: number;
  y: number;
  angle: number;
  range: number;
  life: number;
  maxLife: number;
}

interface ExplosionFx {
  x: number;
  y: number;
  radius: number;
  kind: 'frag' | 'flashbang' | 'molotov';
  life: number;
  maxLife: number;
}

interface FloatingNumFx {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export class GameRenderer {
  private ctx: CanvasRenderingContext2D;
  private chunks = new TerrainChunkCache();
  private lighting = new LightingAndWeatherRenderer();

  private cachedBunkerMap: BaseHubMap | null = null;
  private cachedBunkerRubbleKey = '';
  private cachedDistrictMap: DistrictMap | null = null;
  private cachedDistrictKey = '';

  private minimapCanvas = document.createElement('canvas');
  private minimapKey = '';

  private camX = 0;
  private camY = 0;
  private peekX = 0;
  private peekY = 0;
  private zoom = 1;
  private cssW = 1280;
  private cssH = 720;
  private shakeAmp = 0;
  private timeSec = 0;

  private tracers: TracerFx[] = [];
  private slashes: SlashFx[] = [];
  private explosions: ExplosionFx[] = [];
  private floaters: FloatingNumFx[] = [];

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.minimapCanvas.width = 160;
    this.minimapCanvas.height = 160;
  }

  resize(cssWidth: number, cssHeight: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cssW = Math.max(320, cssWidth);
    this.cssH = Math.max(200, cssHeight);
    this.canvas.width = Math.floor(this.cssW * dpr);
    this.canvas.height = Math.floor(this.cssH * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Normalize vertical FOV to 18 tiles (864px) across all screen resolutions
    this.zoom = this.cssH / VIEWPORT_WORLD_H;
  }

  screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    return {
      x: this.camX + screenX / this.zoom,
      y: this.camY + screenY / this.zoom,
    };
  }

  getActiveTiles(): Uint8Array | null {
    return this.cachedDistrictMap?.tiles ?? this.cachedBunkerMap?.tiles ?? null;
  }

  onSimEvents(events: SimEvent[], _myPlayerId: number): void {
    for (const ev of events) {
      if (ev.type === 'SHOT_FIRED') {
        this.tracers.push({
          x1: ev.x1,
          y1: ev.y1,
          x2: ev.x2,
          y2: ev.y2,
          life: 0.11,
          maxLife: 0.11,
          hit: ev.hit,
          suppressed: Boolean(ev.suppressed),
        });
        // Stamp spent brass casing near shooter + scorch spark
        this.chunks.stampDecal(
          ev.x1 + (Math.random() - 0.5) * 14,
          ev.y1 + (Math.random() - 0.5) * 14,
          'casing',
          Math.random() * Math.PI * 2,
        );
        if (ev.playerId > 0) this.shakeAmp = Math.max(this.shakeAmp, ev.suppressed ? 1.5 : 3.2);
      } else if (ev.type === 'MELEE_SWING') {
        this.slashes.push({ x: ev.x, y: ev.y, angle: ev.angle, range: ev.range, life: 0.16, maxLife: 0.16 });
      } else if (ev.type === 'EXPLOSION') {
        this.explosions.push({ x: ev.x, y: ev.y, radius: ev.radiusPx, kind: ev.kind, life: 0.45, maxLife: 0.45 });
        this.chunks.stampDecal(ev.x, ev.y, 'scorch', 0);
        this.shakeAmp = Math.max(this.shakeAmp, 9);
      } else if (ev.type === 'HIT') {
        if (ev.targetType === 'enemy' && ev.dmg > 0) {
          this.chunks.stampDecal(ev.x, ev.y, 'blood', Math.random() * Math.PI * 2);
        }
        this.floaters.push({
          x: ev.x + (Math.random() - 0.5) * 10,
          y: ev.y - 16,
          text: ev.armored ? `${ev.dmg} БР` : `${ev.dmg}`,
          color: ev.targetType === 'player' ? '#e05348' : ev.armored ? '#d9a441' : '#eae2cf',
          life: 0.72,
          maxLife: 0.72,
        });
      } else if (ev.type === 'DOOR_TOGGLED') {
        if (this.cachedDistrictMap) {
          this.cachedDistrictMap.tiles[ev.ty * MAP_SIZE + ev.tx] = ev.tile;
        }
        this.chunks.invalidateTile(ev.tx, ev.ty);
      }
    }
  }

  private ensureBunkerMap(snap: SimSnapshot): BaseHubMap {
    const cleared = snap.lobby?.baseState?.rubbleCleared ?? [];
    const rKey = [...cleared].sort().join(',');
    if (!this.cachedBunkerMap) {
      this.cachedBunkerMap = buildBaseHubMap(cleared);
      this.cachedBunkerRubbleKey = rKey;
    } else if (this.cachedBunkerRubbleKey !== rKey) {
      this.cachedBunkerRubbleKey = rKey;
      applyBaseRubbleToTiles(this.cachedBunkerMap.tiles, cleared);
      this.chunks.clearAllChunks();
    }
    this.chunks.syncMap(`bunker:${rKey}`, 'bunker', 'suburb_01', this.cachedBunkerMap.tiles, BASE_W, BASE_H);
    return this.cachedBunkerMap;
  }

  private ensureRaidMap(snap: SimSnapshot): DistrictMap {
    const key = `${snap.districtId}:${snap.raidSeed}:${snap.extraExtractUnlocked ? 1 : 0}`;
    if (!this.cachedDistrictMap || this.cachedDistrictKey !== key) {
      this.cachedDistrictKey = key;
      this.cachedDistrictMap = buildDistrictMap(snap.districtId, snap.raidSeed, snap.extraExtractUnlocked);
      for (const [idx, tile] of snap.tileDiffs) {
        if (idx >= 0 && idx < this.cachedDistrictMap.tiles.length) {
          this.cachedDistrictMap.tiles[idx] = tile;
        }
      }
    }
    this.chunks.syncMap(`raid:${key}`, 'raid', snap.districtId, this.cachedDistrictMap.tiles, MAP_SIZE, MAP_SIZE);
    return this.cachedDistrictMap;
  }

  render(
    snap: SimSnapshot,
    dtSec: number,
    predictedPos?: { x: number; y: number } | null,
    localAimAngle?: number,
  ): void {
    this.timeSec += dtSec;
    this.shakeAmp = Math.max(0, this.shakeAmp - dtSec * 24);
    this.stepFx(dtSec);

    const ctx = this.ctx;
    ctx.fillStyle = PALETTE.bgDeep;
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    if (snap.phase === 'LOBBY_BASE') {
      this.renderBunker(snap, dtSec, predictedPos, localAimAngle);
      return;
    }
    this.renderRaid(snap, dtSec, predictedPos, localAimAngle);
  }

  private renderBunker(
    snap: SimSnapshot,
    dtSec: number,
    predictedPos?: { x: number; y: number } | null,
    localAimAngle?: number,
  ): void {
    const map = this.ensureBunkerMap(snap);
    const players = snap.lobby?.players ?? [];
    const me = players.find((p) => p.id === snap.myPlayerId) ?? players[0];
    const focusX = predictedPos?.x ?? me?.x ?? BASE_W * TILE_SIZE * 0.5;
    const focusY = predictedPos?.y ?? me?.y ?? BASE_H * TILE_SIZE * 0.5;
    const viewW = this.cssW / this.zoom;
    const viewH = this.cssH / this.zoom;

    const targetCamX = focusX - viewW * 0.5;
    const targetCamY = focusY - viewH * 0.5;
    this.camX += (targetCamX - this.camX) * Math.min(1, dtSec * 12);
    this.camY += (targetCamY - this.camY) * Math.min(1, dtSec * 12);

    const sx = (Math.random() - 0.5) * this.shakeAmp;
    const sy = (Math.random() - 0.5) * this.shakeAmp;
    const cx = this.camX + sx;
    const cy = this.camY + sy;

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-cx, -cy);

    this.chunks.drawVisible(ctx, cx, cy, viewW, viewH);

    const baseState = snap.lobby?.baseState ?? null;
    const genMod = baseState?.modules.generator;
    const powerOn = Boolean(baseState?.power.running && genMod && genMod.level > 0 && !genMod.destroyed);

    for (const prop of map.props) {
      drawWorldProp(ctx, prop, this.timeSec);
    }

    for (const st of map.stations) {
      drawBunkerStation(ctx, st, baseState?.modules ?? null, powerOn, me?.nearInteract === st.id, this.timeSec);
    }

    // Bunker survivors
    for (const p of players) {
      const isMe = p.id === snap.myPlayerId;
      const px = isMe && predictedPos ? predictedPos.x : p.x;
      const py = isMe && predictedPos ? predictedPos.y : p.y;
      const ang = isMe && localAimAngle !== undefined ? localAimAngle : p.aimAngle;
      drawSurvivor(ctx, {
        x: px,
        y: py,
        aimAngle: ang,
        moving: p.moving,
        sneaking: false,
        sprinting: false,
        downed: false,
        timeSec: this.timeSec,
        name: p.name,
        isMe,
        hp: p.hp,
        maxHp: 100,
        heldWeaponId: p.heldWeaponId,
        wFlags: p.wFlags,
        armorId: p.armorId,
        helmetId: p.helmetId,
        maskId: null,
        backpackGearId: p.backpackGearId,
      });
    }

    this.drawFx(ctx);

    // Subtle compact [E] indicator above nearby station (full label stays in bottom pill)
    if (me?.nearInteract) {
      const st = map.stations.find((s) => s.id === me.nearInteract);
      if (st) {
        this.drawWorldPrompt(ctx, st.x, st.y - 34, '[E]');
      }
    }

    ctx.restore();

    // Lighting pass (power OFF leaves bunker atmospheric & dark near barrel fire + emergency lights)
    const pointLights = map.lights
      .filter((l) => l.emergency || powerOn)
      .map((l) => ({
        x: l.x,
        y: l.y,
        radius: l.radius,
        kind: l.emergency && !powerOn ? ('emergency' as const) : ('warm' as const),
      }));

    this.lighting.render(ctx, this.cssW, this.cssH, cx, cy, this.zoom, map.tiles, {
      mode: 'bunker',
      viewerX: focusX,
      viewerY: focusY,
      aimAngle: localAimAngle ?? me?.aimAngle ?? 0,
      flashlightOn: true,
      batteryPct: 1,
      surgeActive: false,
      weather: 'clear',
      timeSec: this.timeSec,
      dtSec,
      pointLights,
    });
  }

  private renderRaid(
    snap: SimSnapshot,
    dtSec: number,
    predictedPos?: { x: number; y: number } | null,
    localAimAngle?: number,
  ): void {
    const map = this.ensureRaidMap(snap);
    const me = snap.players.find((p) => p.id === snap.myPlayerId);
    const spectateTarget =
      me && me.status !== 'IN_RAID' && me.status !== 'DOWNED' && me.spectateId
        ? snap.players.find((p) => p.id === me.spectateId)
        : me;

    const focusX = spectateTarget
      ? spectateTarget.id === snap.myPlayerId && predictedPos
        ? predictedPos.x
        : spectateTarget.x
      : 1920;
    const focusY = spectateTarget
      ? spectateTarget.id === snap.myPlayerId && predictedPos
        ? predictedPos.y
        : spectateTarget.y
      : 1920;
    const aim =
      spectateTarget?.id === snap.myPlayerId && localAimAngle !== undefined
        ? localAimAngle
        : (spectateTarget?.aimAngle ?? 0);

    // Smooth Optic ADS Peek camera shift
    let targetPeekDist = 0;
    if (spectateTarget?.aimingOptic) {
      targetPeekDist = spectateTarget.wFlags & WeaponVisualFlag.OPTIC ? 210 : 120;
    }
    const tpX = Math.cos(aim) * targetPeekDist;
    const tpY = Math.sin(aim) * targetPeekDist;
    this.peekX += (tpX - this.peekX) * Math.min(1, dtSec * 8);
    this.peekY += (tpY - this.peekY) * Math.min(1, dtSec * 8);

    const viewW = this.cssW / this.zoom;
    const viewH = this.cssH / this.zoom;
    const targetCamX = focusX + this.peekX - viewW * 0.5;
    const targetCamY = focusY + this.peekY - viewH * 0.5;
    this.camX += (targetCamX - this.camX) * Math.min(1, dtSec * 14);
    this.camY += (targetCamY - this.camY) * Math.min(1, dtSec * 14);

    const sx = (Math.random() - 0.5) * this.shakeAmp;
    const sy = (Math.random() - 0.5) * this.shakeAmp;
    const cx = this.camX + sx;
    const cy = this.camY + sy;

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-cx, -cy);

    this.chunks.drawVisible(ctx, cx, cy, viewW, viewH);

    // Containers & Props (culled lightly to viewport + pad)
    for (const c of snap.containers) {
      if (c.x < cx - 80 || c.x > cx + viewW + 80 || c.y < cy - 80 || c.y > cy + viewH + 80) continue;
      const near = me ? Math.hypot(c.x - focusX, c.y - focusY) <= CONTAINER_REACH_RADIUS : false;
      drawContainerProp(ctx, c, snap.revealLootHints, near, this.timeSec);
    }

    for (const prop of map.props) {
      if (prop.kind === 'tree' || prop.kind === 'bush') continue; // Draw foliage above players for depth!
      if (prop.x < cx - 140 || prop.x > cx + viewW + 140 || prop.y < cy - 140 || prop.y > cy + viewH + 140) continue;
      drawWorldProp(ctx, prop, this.timeSec);
    }

    // Hazards (Smoke, Fire, Flares, Radiation zones)
    for (const h of snap.hazards) {
      if (h.kind === 'rad') {
        ctx.strokeStyle = 'rgba(117, 184, 88, 0.35)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.radiusPx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (h.kind === 'fire') {
        const fl = 0.78 + Math.sin(this.timeSec * 18 + h.id) * 0.22;
        ctx.fillStyle = `rgba(225, 95, 35, ${0.28 * fl})`;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.radiusPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(245, 190, 65, ${0.42 * fl})`;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.radiusPx * 0.55, 0, Math.PI * 2);
        ctx.fill();
      } else if (h.kind === 'flare') {
        ctx.fillStyle = '#d94436';
        ctx.beginPath();
        ctx.arc(h.x, h.y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Enemies
    for (const e of snap.enemies) {
      drawEnemy(ctx, e, this.timeSec);
    }

    // Players + laser raycast
    for (const p of snap.players) {
      if (p.status !== 'IN_RAID' && p.status !== 'DOWNED') continue;
      const isMe = p.id === snap.myPlayerId;
      const px = isMe && predictedPos ? predictedPos.x : p.x;
      const py = isMe && predictedPos ? predictedPos.y : p.y;
      const pAng = isMe && localAimAngle !== undefined ? localAimAngle : p.aimAngle;

      let laserEnd: { x: number; y: number } | null = null;
      if (p.status === 'IN_RAID' && p.wFlags & WeaponVisualFlag.LASER_ON) {
        const wall = castRayGridDDA(map.tiles, px, py, pAng, 640);
        let bestT = 1;
        for (const e of snap.enemies) {
          const t = raySegmentCircleHit(px, py, wall.x, wall.y, e.x, e.y, 18);
          if (t !== null && t < bestT) bestT = t;
        }
        laserEnd = { x: px + (wall.x - px) * bestT, y: py + (wall.y - py) * bestT };
      }

      drawSurvivor(ctx, {
        x: px,
        y: py,
        aimAngle: pAng,
        moving: p.moving,
        sneaking: p.sneaking,
        sprinting: p.sprinting,
        downed: p.status === 'DOWNED',
        timeSec: this.timeSec,
        name: p.name,
        isMe,
        hp: p.hp,
        maxHp: p.maxHp,
        heldWeaponId: p.heldItemId,
        wFlags: p.wFlags,
        armorId: p.armorId,
        helmetId: p.helmetId,
        maskId: p.maskId,
        backpackGearId: p.backpackGearId,
        laserEnd,
      });
    }

    // Foliage & Lamps on top of units for cover ambiance
    for (const prop of map.props) {
      if (prop.kind !== 'tree' && prop.kind !== 'bush') continue;
      if (prop.x < cx - 140 || prop.x > cx + viewW + 140 || prop.y < cy - 140 || prop.y > cy + viewH + 140) continue;
      drawWorldProp(ctx, prop, this.timeSec);
    }

    // Smoke clouds render semi-opaque cover
    for (const h of snap.hazards) {
      if (h.kind !== 'smoke') continue;
      ctx.fillStyle = 'rgba(130, 140, 148, 0.78)';
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.radiusPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(170, 180, 188, 0.45)';
      ctx.beginPath();
      ctx.arc(h.x - 20, h.y - 16, h.radiusPx * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Building roofs fade smoothly when viewer stands inside that building
    const viewerTx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(focusX / TILE_SIZE)));
    const viewerTy = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(focusY / TILE_SIZE)));
    const insideBId = map.buildingIds[viewerTy * MAP_SIZE + viewerTx];
    for (const b of map.buildings) {
      if (b.id === insideBId) continue;
      const bx = b.x * TILE_SIZE;
      const by = b.y * TILE_SIZE;
      const bw = b.w * TILE_SIZE;
      const bh = b.h * TILE_SIZE;
      if (bx + bw < cx || bx > cx + viewW || by + bh < cy || by > cy + viewH) continue;
      ctx.fillStyle = PALETTE.roofBase;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = PALETTE.roofEdge;
      ctx.lineWidth = 3;
      ctx.strokeRect(bx + 1.5, by + 1.5, bw - 3, bh - 3);
      ctx.fillStyle = PALETTE.roofShingle;
      for (let ry = by + 12; ry < by + bh - 8; ry += 16) {
        ctx.fillRect(bx + 6, ry, bw - 12, 3);
      }
      ctx.fillStyle = 'rgba(234, 226, 207, 0.35)';
      ctx.font = '700 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(b.name, bx + bw * 0.5, by + bh * 0.5);
    }

    this.drawFx(ctx);

    // Container / Extract / Interact progress prompts
    if (me && me.interactLabel) {
      this.drawWorldPrompt(ctx, focusX, focusY - 48, me.interactLabel, me.interactProgress);
    } else if (me && me.extractProgressSec > 0) {
      this.drawWorldPrompt(ctx, focusX, focusY - 48, 'ЭВАКУАЦИЯ...', Math.min(1, me.extractProgressSec / 3));
    }

    ctx.restore();

    // Lighting + Weather pass
    const pointLights: { x: number; y: number; radius: number; kind: 'warm' | 'emergency' | 'flare' | 'rad' }[] = [];
    for (const sl of map.streetLamps) {
      if (sl.x < cx - 320 || sl.x > cx + viewW + 320 || sl.y < cy - 320 || sl.y > cy + viewH + 320) continue;
      pointLights.push({ x: sl.x, y: sl.y, radius: 220, kind: 'warm' });
    }
    for (const h of snap.hazards) {
      if (h.kind === 'flare') pointLights.push({ x: h.x, y: h.y, radius: h.radiusPx, kind: 'flare' });
      else if (h.kind === 'fire') pointLights.push({ x: h.x, y: h.y, radius: h.radiusPx * 1.4, kind: 'warm' });
      else if (h.kind === 'rad') pointLights.push({ x: h.x, y: h.y, radius: h.radiusPx, kind: 'rad' });
    }

    this.lighting.render(ctx, this.cssW, this.cssH, cx, cy, this.zoom, map.tiles, {
      mode: 'raid',
      viewerX: focusX,
      viewerY: focusY,
      aimAngle: aim,
      flashlightOn: spectateTarget?.flashlightOn ?? false,
      batteryPct: spectateTarget ? spectateTarget.battery / Math.max(1, spectateTarget.maxBattery) : 1,
      surgeActive: snap.surgeActive,
      weather: snap.weather,
      timeSec: this.timeSec,
      dtSec,
      pointLights,
    });

    // Cached Tactical Minimap (top-right inside safe margin)
    this.drawMinimap(ctx, snap, map, focusX, focusY);
  }

  private stepFx(dtSec: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      this.tracers[i].life -= dtSec;
      if (this.tracers[i].life <= 0) this.tracers.splice(i, 1);
    }
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].life -= dtSec;
      if (this.slashes[i].life <= 0) this.slashes.splice(i, 1);
    }
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      this.explosions[i].life -= dtSec;
      if (this.explosions[i].life <= 0) this.explosions.splice(i, 1);
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      this.floaters[i].y -= dtSec * 28;
      this.floaters[i].life -= dtSec;
      if (this.floaters[i].life <= 0) this.floaters.splice(i, 1);
    }
  }

  private drawFx(ctx: CanvasRenderingContext2D): void {
    for (const tr of this.tracers) {
      const a = tr.life / tr.maxLife;
      ctx.strokeStyle = tr.suppressed
        ? `rgba(210, 210, 195, ${0.45 * a})`
        : `rgba(245, 200, 95, ${0.85 * a})`;
      ctx.lineWidth = tr.suppressed ? 1.5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(tr.x1, tr.y1);
      ctx.lineTo(tr.x2, tr.y2);
      ctx.stroke();

      if (tr.hit) {
        ctx.fillStyle = `rgba(255, 160, 75, ${a})`;
        ctx.beginPath();
        ctx.arc(tr.x2, tr.y2, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (const sl of this.slashes) {
      const a = sl.life / sl.maxLife;
      ctx.strokeStyle = `rgba(230, 236, 240, ${0.72 * a})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(sl.x, sl.y, sl.range * 0.72, sl.angle - 0.8, sl.angle + 0.8);
      ctx.stroke();
    }

    for (const ex of this.explosions) {
      const p = 1 - ex.life / ex.maxLife;
      const r = ex.radius * (0.35 + p * 0.65);
      ctx.strokeStyle = `rgba(240, 150, 60, ${(1 - p) * 0.9})`;
      ctx.lineWidth = 6 * (1 - p);
      ctx.beginPath();
      ctx.arc(ex.x, ex.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.font = '700 13px monospace';
    ctx.textAlign = 'center';
    for (const fl of this.floaters) {
      ctx.globalAlpha = Math.max(0, fl.life / fl.maxLife);
      ctx.fillStyle = '#0e1115';
      ctx.fillText(fl.text, fl.x + 1, fl.y + 1);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;
  }

  private drawWorldPrompt(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, progress = 0): void {
    ctx.save();
    ctx.font = '700 12px monospace';
    const w = Math.max(120, ctx.measureText(label).width + 20);
    ctx.fillStyle = 'rgba(13, 17, 21, 0.88)';
    ctx.fillRect(x - w * 0.5, y - 14, w, progress > 0 ? 28 : 22);
    ctx.strokeStyle = '#525d69';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - w * 0.5, y - 14, w, progress > 0 ? 28 : 22);
    ctx.fillStyle = '#eae2cf';
    ctx.textAlign = 'center';
    ctx.fillText(label, x, y + 1);
    if (progress > 0) {
      ctx.fillStyle = '#252b31';
      ctx.fillRect(x - w * 0.5 + 8, y + 6, w - 16, 4);
      ctx.fillStyle = '#d9a441';
      ctx.fillRect(x - w * 0.5 + 8, y + 6, (w - 16) * Math.min(1, progress), 4);
    }
    ctx.restore();
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    snap: SimSnapshot,
    map: DistrictMap,
    px: number,
    py: number,
  ): void {
    const key = `${snap.districtId}:${snap.raidSeed}`;
    if (this.minimapKey !== key) {
      this.minimapKey = key;
      const mctx = this.minimapCanvas.getContext('2d')!;
      mctx.fillStyle = '#14191f';
      mctx.fillRect(0, 0, 160, 160);
      for (let ty = 0; ty < MAP_SIZE; ty++) {
        for (let tx = 0; tx < MAP_SIZE; tx++) {
          const t = map.tiles[ty * MAP_SIZE + tx];
          if (t === TileKind.WALL_SOLID) mctx.fillStyle = '#5b6570';
          else if (t === TileKind.ROAD) mctx.fillStyle = '#2e343b';
          else if (t === TileKind.FLOOR_INT) mctx.fillStyle = '#4a3d30';
          else if (t === TileKind.EXTRACT_ZONE) mctx.fillStyle = '#469e5c';
          else continue;
          mctx.fillRect(tx * 2, ty * 2, 2, 2);
        }
      }
    }

    const mx = this.cssW - 174;
    const my = 62;
    ctx.save();
    ctx.fillStyle = 'rgba(13, 17, 21, 0.85)';
    ctx.fillRect(mx - 4, my - 4, 168, 168);
    ctx.strokeStyle = '#35414c';
    ctx.strokeRect(mx - 4, my - 4, 168, 168);
    ctx.drawImage(this.minimapCanvas, mx, my);

    // Extracts
    ctx.fillStyle = '#59b26a';
    for (const ex of map.extractCenters) {
      ctx.fillRect(mx + (ex.x / TILE_SIZE) * 2 - 2, my + (ex.y / TILE_SIZE) * 2 - 2, 4, 4);
    }

    // Viewer radar ring + Allies
    ctx.strokeStyle = 'rgba(217, 164, 65, 0.5)';
    ctx.beginPath();
    ctx.arc(mx + (px / TILE_SIZE) * 2, my + (py / TILE_SIZE) * 2, 7, 0, Math.PI * 2);
    ctx.stroke();

    for (const p of snap.players) {
      if (p.status !== 'IN_RAID' && p.status !== 'DOWNED') continue;
      ctx.fillStyle = p.id === snap.myPlayerId ? '#eae2cf' : '#59b26a';
      ctx.beginPath();
      ctx.arc(mx + (p.x / TILE_SIZE) * 2, my + (p.y / TILE_SIZE) * 2, p.id === snap.myPlayerId ? 3.2 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
