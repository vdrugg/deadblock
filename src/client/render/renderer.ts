import {
  MAP_SIZE,
  TILE_SIZE,
  TileKind,
  VIRTUAL_H,
  VIRTUAL_W,
  type SimEvent,
  type SimSnapshot,
} from '../../protocol';
import {
  buildBaseHubMap,
  buildDistrictMap,
  hasLineOfSight,
  type BaseHubMap,
  type DistrictMap,
} from '../../sim';
import { TileAtlas, drawBaseStation, drawContainerProp, drawWorldProp } from './atlas';
import { LightingSystem } from './lighting';
import { PALETTE } from './palette';
import { drawEnemySprite, drawSurvivorSprite, drawWorldFlare } from './sprites';

interface TracerFx {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
  maxLife: number;
}

interface NoiseRingFx {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  color: string;
}

interface SlashFx {
  x: number;
  y: number;
  angle: number;
  range: number;
  life: number;
}

interface HitSparkFx {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  life: number;
}

export class GameRenderer {
  private displayCtx: CanvasRenderingContext2D;
  private pixelCanvas: HTMLCanvasElement;
  private pctx: CanvasRenderingContext2D;
  private atlas = new TileAtlas();
  private lighting = new LightingSystem(VIRTUAL_W, VIRTUAL_H);
  private viewW = VIRTUAL_W;
  private viewH = VIRTUAL_H;

  private mapCache: { key: string; map: DistrictMap } | null = null;
  private baseMap: BaseHubMap = buildBaseHubMap();
  private roofAlpha = new Map<number, number>();
  private camX = 0;
  private camY = 0;
  private animTimeSec = 0;

  private tracers: TracerFx[] = [];
  private noiseRings: NoiseRingFx[] = [];
  private slashes: SlashFx[] = [];
  private sparks: HitSparkFx[] = [];
  private playerRecoil = new Map<number, number>();
  private playerMeleeSwing = new Map<number, number>();
  private lastMyId = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.displayCtx = canvas.getContext('2d', { alpha: false })!;
    this.pixelCanvas = document.createElement('canvas');
    this.pixelCanvas.width = VIRTUAL_W;
    this.pixelCanvas.height = VIRTUAL_H;
    this.pctx = this.pixelCanvas.getContext('2d', { alpha: false })!;
    this.resize();
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    const cw = parent ? parent.clientWidth : window.innerWidth;
    const ch = parent ? parent.clientHeight : window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.max(640, Math.round(cw * dpr));
    this.canvas.height = Math.max(360, Math.round(ch * dpr));

    // Crisp ~3x integer-friendly virtual resolution so 400px Shelter & Raid world fill screen cleanly
    const scale = Math.max(2, Math.floor(Math.min((cw * dpr) / 400, (ch * dpr) / 230)));
    this.viewW = Math.max(340, Math.min(480, Math.ceil((cw * dpr) / scale)));
    this.viewH = Math.max(210, Math.min(310, Math.ceil((ch * dpr) / scale)));

    this.pixelCanvas.width = this.viewW;
    this.pixelCanvas.height = this.viewH;
    this.lighting.resize(this.viewW, this.viewH);
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const nx = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
    const ny = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
    return {
      x: this.camX + nx * this.viewW,
      y: this.camY + ny * this.viewH,
    };
  }

  private drawCrispPill(
    wx: number,
    wy: number,
    cx: number,
    cy: number,
    text: string,
    fgColor = '#eae2cf',
    borderColor = '#3a4654',
    bgColor = 'rgba(13, 17, 22, 0.88)',
    fontPx = 11,
  ): void {
    const dctx = this.displayCtx;
    const sxRatio = this.canvas.width / this.viewW;
    const syRatio = this.canvas.height / this.viewH;
    const px = Math.round((wx - cx) * sxRatio);
    const py = Math.round((wy - cy) * syRatio);
    const scaledFont = Math.round(fontPx * Math.max(1, Math.min(1.45, syRatio / 3)));

    dctx.save();
    dctx.font = `700 ${scaledFont}px "Segoe UI", Consolas, sans-serif`;
    const m = dctx.measureText(text);
    const padX = 7;
    const padY = 3;
    const boxW = Math.ceil(m.width) + padX * 2;
    const boxH = scaledFont + padY * 2;
    const rx = Math.round(px - boxW / 2);
    const ry = Math.round(py - boxH / 2);

    dctx.fillStyle = bgColor;
    dctx.fillRect(rx, ry, boxW, boxH);
    dctx.strokeStyle = borderColor;
    dctx.lineWidth = 1;
    dctx.strokeRect(rx + 0.5, ry + 0.5, boxW - 1, boxH - 1);

    dctx.fillStyle = fgColor;
    dctx.textAlign = 'center';
    dctx.textBaseline = 'middle';
    dctx.fillText(text, px, py + 0.5);
    dctx.restore();
  }

  private flushPixelToDisplay(): void {
    const dctx = this.displayCtx;
    dctx.imageSmoothingEnabled = false;
    dctx.drawImage(this.pixelCanvas, 0, 0, this.canvas.width, this.canvas.height);
  }

  pushEvents(events: SimEvent[], myId: number, players?: { id: number; x: number; y: number }[]): void {
    this.lastMyId = myId;
    for (const ev of events) {
      if (ev.type === 'SHOT_FIRED') {
        if (players) {
          for (const p of players) {
            if (Math.hypot(p.x - ev.x1, p.y - ev.y1) <= 10) {
              this.playerRecoil.set(p.id, 1);
            }
          }
        }
        this.tracers.push({
          x1: ev.x1,
          y1: ev.y1,
          x2: ev.x2,
          y2: ev.y2,
          color: ev.hit ? '#ffe082' : '#d6c294',
          life: 0.10,
          maxLife: 0.10,
        });
        const ang = Math.atan2(ev.y2 - ev.y1, ev.x2 - ev.x1) + Math.PI / 2;
        this.sparks.push({
          x: ev.x1,
          y: ev.y1,
          vx: Math.cos(ang) * 28 + (Math.random() - 0.5) * 14,
          vy: Math.sin(ang) * 28 + (Math.random() - 0.5) * 14,
          color: '#e0b34c',
          life: 0.35,
        });
      } else if (ev.type === 'MELEE_SWING') {
        if (players) {
          for (const p of players) {
            if (Math.hypot(p.x - ev.x, p.y - ev.y) <= 10) {
              this.playerMeleeSwing.set(p.id, 0.22);
            }
          }
        }
        this.slashes.push({ x: ev.x, y: ev.y, angle: ev.angle, range: ev.range, life: 0.15 });
      } else if (ev.type === 'HIT') {
        const count = ev.targetType === 'enemy' ? 5 : 4;
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 20 + Math.random() * 45;
          this.sparks.push({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            color: ev.targetType === 'player' ? '#d9483b' : '#809e65',
            life: 0.28,
          });
        }
      } else if (ev.type === 'NOISE') {
        if (ev.source === 'self' && ev.playerId === this.lastMyId && ev.radius < 120) continue;
        this.noiseRings.push({
          x: ev.x,
          y: ev.y,
          radius: ev.radius,
          life: ev.source === 'decoy' ? 0.9 : 0.55,
          maxLife: ev.source === 'decoy' ? 0.9 : 0.55,
          color: ev.source === 'decoy' ? '#58c9e0' : ev.source === 'enemy' ? '#de6555' : '#dfd2b5',
        });
      }
    }
  }

  private getMap(snap: SimSnapshot): DistrictMap {
    const key = `${snap.districtId}:${snap.raidSeed}:${snap.extraExtractUnlocked ? 1 : 0}`;
    if (!this.mapCache || this.mapCache.key !== key) {
      this.mapCache = {
        key,
        map: buildDistrictMap(snap.districtId, snap.raidSeed, snap.extraExtractUnlocked),
      };
      this.roofAlpha.clear();
    }
    for (const [idx, tile] of snap.tileDiffs) {
      this.mapCache.map.tiles[idx] = tile;
    }
    return this.mapCache.map;
  }

  private stepFx(dtSec: number): void {
    this.animTimeSec += dtSec;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      this.tracers[i].life -= dtSec;
      if (this.tracers[i].life <= 0) this.tracers.splice(i, 1);
    }
    for (let i = this.noiseRings.length - 1; i >= 0; i--) {
      this.noiseRings[i].life -= dtSec;
      if (this.noiseRings[i].life <= 0) this.noiseRings.splice(i, 1);
    }
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].life -= dtSec;
      if (this.slashes[i].life <= 0) this.slashes.splice(i, 1);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.x += sp.vx * dtSec;
      sp.y += sp.vy * dtSec;
      sp.vx *= 0.88;
      sp.vy *= 0.88;
      sp.life -= dtSec;
      if (sp.life <= 0) this.sparks.splice(i, 1);
    }
    for (const [pid, val] of this.playerRecoil) {
      const next = Math.max(0, val - dtSec * 7);
      if (next === 0) this.playerRecoil.delete(pid);
      else this.playerRecoil.set(pid, next);
    }
    for (const [pid, val] of this.playerMeleeSwing) {
      const next = Math.max(0, val - dtSec);
      if (next === 0) this.playerMeleeSwing.delete(pid);
      else this.playerMeleeSwing.set(pid, next);
    }
  }

  renderBaseHub(snap: SimSnapshot, dtSec: number, aimOverride?: number): void {
    if (!snap.lobby) return;
    this.stepFx(dtSec);
    const ctx = this.pctx;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0c1014';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    const me = snap.lobby.players.find((p) => p.id === snap.myPlayerId) ?? snap.lobby.players[0];
    const focusX = me ? me.x : (this.baseMap.w * TILE_SIZE) / 2;
    const focusY = me ? me.y : (this.baseMap.h * TILE_SIZE) / 2;

    // Bunker span in pixels: tx 2..27 -> [32..432] (400px wide), ty 2..17 -> [32..272] (240px tall)
    const bunkerMinX = 2 * TILE_SIZE;
    const bunkerMaxX = (this.baseMap.w - 1) * TILE_SIZE;
    const bunkerMinY = 2 * TILE_SIZE;
    const bunkerMaxY = (this.baseMap.h - 1) * TILE_SIZE;
    const bunkerW = bunkerMaxX - bunkerMinX;
    const bunkerH = bunkerMaxY - bunkerMinY;

    const targetCamX =
      this.viewW >= bunkerW + 16
        ? bunkerMinX + (bunkerW - this.viewW) / 2
        : Math.max(bunkerMinX - 8, Math.min(bunkerMaxX + 8 - this.viewW, focusX - this.viewW / 2));
    const targetCamY =
      this.viewH >= bunkerH + 16
        ? bunkerMinY + (bunkerH - this.viewH) / 2
        : Math.max(bunkerMinY - 12, Math.min(bunkerMaxY + 12 - this.viewH, focusY - this.viewH / 2));

    this.camX += (targetCamX - this.camX) * Math.min(1, dtSec * 14);
    this.camY += (targetCamY - this.camY) * Math.min(1, dtSec * 14);

    const cx = Math.round(this.camX);
    const cy = Math.round(this.camY);

    ctx.save();
    ctx.translate(-cx, -cy);

    for (let ty = 2; ty < this.baseMap.h - 1; ty++) {
      for (let tx = 2; tx < this.baseMap.w - 1; tx++) {
        const tile = this.baseMap.tiles[ty * MAP_SIZE + tx] as TileKind;
        const img = this.atlas.getTile(tile, tx, ty, tile === TileKind.FLOOR_INT ? 99 : 0);
        ctx.drawImage(img, tx * TILE_SIZE, ty * TILE_SIZE);
      }
    }

    // Subtle woven shelter rug under briefing table (never flat muddy rectangle)
    const rugX = 11 * TILE_SIZE + 4;
    const rugY = 8 * TILE_SIZE + 6;
    const rugW = 4 * TILE_SIZE + 8;
    const rugH = 2 * TILE_SIZE + 6;
    ctx.fillStyle = '#2d2420';
    ctx.fillRect(rugX, rugY, rugW, rugH);
    ctx.fillStyle = '#47362e';
    ctx.fillRect(rugX + 2, rugY + 2, rugW - 4, rugH - 4);
    ctx.fillStyle = '#5c4338';
    ctx.fillRect(rugX + 4, rugY + 4, rugW - 8, rugH - 8);
    ctx.fillStyle = '#735446';
    ctx.fillRect(rugX + 6, rugY + 5, rugW - 12, 1);
    ctx.fillRect(rugX + 6, rugY + rugH - 6, rugW - 12, 1);
    for (let y = 9 * TILE_SIZE; y < 11 * TILE_SIZE; y += 6) {
      ctx.fillStyle = '#c48f33';
      ctx.fillRect(25 * TILE_SIZE + 10, y, 4, 3);
    }

    const drawList: { y: number; draw: () => void }[] = [];
    for (const prop of this.baseMap.props) {
      drawList.push({ y: prop.y, draw: () => drawWorldProp(ctx, prop, this.animTimeSec) });
    }
    for (const st of this.baseMap.stations) {
      const level = st.id === 'stash' || st.id === 'map_gate' ? 1 : snap.lobby.baseState.stations[st.id];
      const near = me?.nearInteract === st.id;
      drawList.push({
        y: st.y + 4,
        draw: () => drawBaseStation(ctx, st, level, near, this.animTimeSec),
      });
    }
    snap.lobby.players.forEach((p, idx) => {
      const isMe = p.id === snap.myPlayerId;
      const aim = isMe && aimOverride !== undefined ? aimOverride : p.aimAngle;
      drawList.push({
        y: p.y + 5,
        draw: () =>
          drawSurvivorSprite(ctx, {
            x: p.x,
            y: p.y,
            aimAngle: aim,
            moving: p.moving,
            sneaking: false,
            downed: false,
            dead: false,
            armorId: isMe ? snap.myProfile?.equipment.armor?.itemId ?? null : null,
            heldWeaponId: p.primaryId || p.meleeId,
            reloading: false,
            recoil: 0,
            meleeSwingTimer: 0,
            playerIndex: idx,
            name: p.name,
            isMe,
            hp: p.hp,
            maxHp: 100,
            animTimeSec: this.animTimeSec,
            showOverheadName: false,
          }),
      });
    });

    drawList.sort((a, b) => a.y - b.y);
    for (const item of drawList) item.draw();

    ctx.restore();
    this.lighting.renderBaseLighting(ctx, cx, cy, this.baseMap.lights);
    this.flushPixelToDisplay();

    // Hi-DPI crisp station pills & survivor names
    for (const st of this.baseMap.stations) {
      const level = st.id === 'stash' || st.id === 'map_gate' ? 1 : snap.lobby.baseState.stations[st.id];
      const near = me?.nearInteract === st.id;
      const caption = st.id === 'stash' || st.id === 'map_gate' ? st.label : `${st.label} · ур.${level}`;
      this.drawCrispPill(
        st.x,
        st.y + 16,
        cx,
        cy,
        caption,
        near ? '#ffe49e' : '#ddd5c2',
        near ? '#d9a441' : '#35414d',
        near ? 'rgba(34, 28, 16, 0.94)' : 'rgba(13, 17, 22, 0.86)',
        11,
      );
      if (near) {
        this.drawCrispPill(st.x, st.y - 18, cx, cy, '[E] Открыть', '#101419', '#ffe49e', '#d9a441', 11);
      }
    }

    for (const p of snap.lobby.players) {
      const isMe = p.id === snap.myPlayerId;
      this.drawCrispPill(
        p.x,
        p.y - 17,
        cx,
        cy,
        p.name,
        isMe ? '#fff2d1' : '#85d6f2',
        isMe ? '#526273' : '#3b6a80',
        'rgba(12, 16, 20, 0.82)',
        10,
      );
    }
  }

  render(snap: SimSnapshot, dtSec: number, showMinimap: boolean, aimOverride?: number): void {
    this.stepFx(dtSec);
    const map = this.getMap(snap);
    const ctx = this.pctx;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = PALETTE.bgDeep;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    const me = snap.players.find((p) => p.id === snap.myPlayerId);
    const viewer =
      me && me.spectateId !== 0
        ? snap.players.find((p) => p.id === me.spectateId) ?? me
        : me ?? snap.players[0];

    const targetCamX = Math.max(
      0,
      Math.min(MAP_SIZE * TILE_SIZE - this.viewW, (viewer?.x ?? 256) - this.viewW / 2),
    );
    const targetCamY = Math.max(
      0,
      Math.min(MAP_SIZE * TILE_SIZE - this.viewH, (viewer?.y ?? 256) - this.viewH / 2),
    );
    this.camX += (targetCamX - this.camX) * Math.min(1, dtSec * 14);
    this.camY += (targetCamY - this.camY) * Math.min(1, dtSec * 14);

    const cx = Math.round(this.camX);
    const cy = Math.round(this.camY);

    ctx.save();
    ctx.translate(-cx, -cy);

    const startTx = Math.max(0, Math.floor(cx / TILE_SIZE) - 1);
    const endTx = Math.min(MAP_SIZE - 1, Math.ceil((cx + this.viewW) / TILE_SIZE) + 1);
    const startTy = Math.max(0, Math.floor(cy / TILE_SIZE) - 1);
    const endTy = Math.min(MAP_SIZE - 1, Math.ceil((cy + this.viewH) / TILE_SIZE) + 1);

    for (let ty = startTy; ty <= endTy; ty++) {
      for (let tx = startTx; tx <= endTx; tx++) {
        const idx = ty * MAP_SIZE + tx;
        const t = map.tiles[idx] as TileKind;
        let vKey = 0;
        if (t === TileKind.FLOOR_EXT) {
          const isRoadBand = (tx >= 28 && tx <= 35) || (ty >= 29 && ty <= 34);
          if (isRoadBand) {
            const isCenter =
              ((tx === 31 || tx === 32) && ty % 4 === 1 && (ty < 29 || ty > 34)) ||
              ((ty === 31 || ty === 32) && tx % 4 === 1);
            vKey = isCenter ? 21 : 20;
          }
        }
        const img = this.atlas.getTile(t, tx, ty, vKey);
        ctx.drawImage(img, tx * TILE_SIZE, ty * TILE_SIZE);
      }
    }

    for (const ex of map.extractCenters) {
      if (ex.bonus && !snap.extraExtractUnlocked) continue;
      ctx.fillStyle = ex.bonus ? 'rgba(209, 157, 61, 0.25)' : 'rgba(70, 158, 92, 0.22)';
      ctx.fillRect(ex.x - 24, ex.y - 24, 48, 48);
    }

    const vx = viewer?.x ?? 256;
    const vy = viewer?.y ?? 256;
    const drawList: { y: number; draw: () => void }[] = [];

    for (const prop of map.props) {
      if (prop.x < cx - 40 || prop.y < cy - 40 || prop.x > cx + this.viewW + 40 || prop.y > cy + this.viewH + 40) {
        continue;
      }
      drawList.push({ y: prop.y, draw: () => drawWorldProp(ctx, prop, this.animTimeSec) });
    }

    for (const c of snap.containers) {
      drawList.push({
        y: c.y + 3,
        draw: () => drawContainerProp(ctx, c.x, c.y, c.kind, c.searched, c.locked),
      });
    }

    for (const f of snap.flares) {
      drawList.push({ y: f.y, draw: () => drawWorldFlare(ctx, f.x, f.y, this.animTimeSec) });
    }

    for (const e of snap.enemies) {
      const dist = Math.hypot(e.x - vx, e.y - vy);
      const visible = dist < 44 || hasLineOfSight(map.tiles, vx, vy, e.x, e.y);
      if (!visible) continue;
      drawList.push({
        y: e.y + 5,
        draw: () =>
          drawEnemySprite(ctx, {
            kind: e.kind,
            x: e.x,
            y: e.y,
            angle: e.angle,
            moving: e.moving,
            hp: e.hp,
            maxHp: e.maxHp,
            alert: e.alert,
            animTimeSec: this.animTimeSec,
          }),
      });
    }

    snap.players.forEach((p, idx) => {
      if (p.status === 'ECHO_PING' || p.status === 'EXTRACTED_SPECTATING') return;
      const isMe = p.id === snap.myPlayerId;
      const ang = isMe && aimOverride !== undefined ? aimOverride : p.aimAngle;
      const heldWeapon =
        p.activeSlot === 0 ? p.primaryId || p.meleeId : p.meleeId || p.primaryId;
      drawList.push({
        y: p.y + 5,
        draw: () =>
          drawSurvivorSprite(ctx, {
            x: p.x,
            y: p.y,
            aimAngle: ang,
            moving: p.moving,
            sneaking: p.sneaking,
            downed: p.status === 'DOWNED',
            dead: p.status === 'DEAD_SPECTATING',
            armorId: p.armorId,
            heldWeaponId: heldWeapon,
            reloading: p.reloadLeftMs > 0,
            recoil: this.playerRecoil.get(p.id) ?? 0,
            meleeSwingTimer: this.playerMeleeSwing.get(p.id) ?? 0,
            playerIndex: idx,
            name: p.name,
            isMe,
            hp: p.hp,
            maxHp: p.maxHp,
            animTimeSec: this.animTimeSec,
            showOverheadName: true,
          }),
      });
    });

    drawList.sort((a, b) => a.y - b.y);
    for (const item of drawList) item.draw();

    const viewerTx = Math.floor(vx / TILE_SIZE);
    const viewerTy = Math.floor(vy / TILE_SIZE);
    const insideBid =
      viewerTx >= 0 && viewerTx < MAP_SIZE && viewerTy >= 0 && viewerTy < MAP_SIZE
        ? map.buildingIds[viewerTy * MAP_SIZE + viewerTx]
        : -1;

    const visibleRoofLabels: { name: string; x: number; y: number; alpha: number }[] = [];
    for (const b of map.buildings) {
      const target = b.id === insideBid ? 0.05 : 1;
      const cur = this.roofAlpha.get(b.id) ?? 1;
      const next = cur + (target - cur) * Math.min(1, dtSec / 0.15);
      this.roofAlpha.set(b.id, next);
      if (next <= 0.06) continue;

      ctx.save();
      ctx.globalAlpha = next;
      ctx.fillStyle = PALETTE.roofBase;
      ctx.fillRect(b.x * TILE_SIZE, b.y * TILE_SIZE, b.w * TILE_SIZE, b.h * TILE_SIZE);
      ctx.strokeStyle = PALETTE.roofEdge;
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x * TILE_SIZE + 1, b.y * TILE_SIZE + 1, b.w * TILE_SIZE - 2, b.h * TILE_SIZE - 2);
      ctx.restore();
      if (next > 0.5) {
        visibleRoofLabels.push({
          name: b.name,
          x: (b.x + b.w / 2) * TILE_SIZE,
          y: (b.y + b.h / 2) * TILE_SIZE,
          alpha: next,
        });
      }
    }

    for (const tr of this.tracers) {
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, tr.life / tr.maxLife);
      ctx.strokeStyle = tr.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tr.x1, tr.y1);
      ctx.lineTo(tr.x2, tr.y2);
      ctx.stroke();
      ctx.restore();
    }
    for (const sl of this.slashes) {
      ctx.save();
      ctx.globalAlpha = sl.life / 0.15;
      ctx.strokeStyle = '#d4e2ec';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sl.x, sl.y, sl.range * 0.72, sl.angle - 0.65, sl.angle + 0.65);
      ctx.stroke();
      ctx.restore();
    }
    for (const sp of this.sparks) {
      ctx.fillStyle = sp.color;
      ctx.fillRect(Math.round(sp.x), Math.round(sp.y), 2, 2);
    }

    ctx.restore();

    this.lighting.renderRaidLighting(
      ctx,
      map.tiles,
      cx,
      cy,
      snap.players,
      snap.myPlayerId,
      aimOverride,
      map.streetLamps,
      snap.flares,
      map.extractCenters,
      map.beaconTile,
      snap.surgeActive,
      this.animTimeSec,
    );

    ctx.save();
    ctx.translate(-cx, -cy);
    for (const nr of this.noiseRings) {
      const progress = 1 - nr.life / nr.maxLife;
      const r = Math.max(4, nr.radius * progress);
      ctx.strokeStyle = nr.color;
      ctx.globalAlpha = Math.max(0, (1 - progress) * 0.65);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(nr.x, nr.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    this.flushPixelToDisplay();

    // Hi-DPI crisp overlays: building captions, extract banners, player nameplates, minimap
    for (const rb of visibleRoofLabels) {
      if (rb.x > cx && rb.x < cx + this.viewW && rb.y > cy && rb.y < cy + this.viewH) {
        this.drawCrispPill(rb.x, rb.y, cx, cy, rb.name, '#dcd4c0', '#3d4754', 'rgba(20, 25, 31, 0.78)', 11);
      }
    }
    for (const ex of map.extractCenters) {
      if (ex.bonus && !snap.extraExtractUnlocked) continue;
      if (ex.x > cx - 40 && ex.x < cx + this.viewW + 40 && ex.y > cy - 40 && ex.y < cy + this.viewH + 40) {
        this.drawCrispPill(
          ex.x,
          ex.y - 28,
          cx,
          cy,
          ex.bonus ? 'ДОП. ВЫХОД' : 'ЭВАКУАЦИЯ',
          ex.bonus ? '#ffd985' : '#9be8b0',
          ex.bonus ? '#d19d3d' : '#469e5c',
          'rgba(13, 19, 16, 0.88)',
          10,
        );
      }
    }
    for (const p of snap.players) {
      if (p.status === 'ECHO_PING') {
        this.drawCrispPill(p.x, p.y - 12, cx, cy, `${p.name} [ЭХО]`, '#bceefa', '#57b8cf', 'rgba(13,18,22,0.85)', 10);
      } else if (p.status === 'IN_RAID' || p.status === 'DOWNED') {
        const isMe = p.id === snap.myPlayerId;
        this.drawCrispPill(
          p.x,
          p.y - 17,
          cx,
          cy,
          p.status === 'DOWNED' ? `${p.name} [SOS]` : p.name,
          p.status === 'DOWNED' ? '#ff9b96' : isMe ? '#fff2d1' : '#9ee0b0',
          p.status === 'DOWNED' ? '#cc4c44' : '#35414d',
          'rgba(12, 16, 20, 0.78)',
          10,
        );
      }
    }

    if (showMinimap) {
      this.drawMinimap(map, snap, viewer);
    }
  }

  private drawMinimap(map: DistrictMap, snap: SimSnapshot, viewer?: { x: number; y: number }): void {
    const ctx = this.displayCtx;
    const size = Math.round(Math.min(220, this.canvas.height * 0.28));
    const pad = 16;
    const mx = this.canvas.width - size - pad;
    const my = this.canvas.height - size - 110;
    const scale = size / MAP_SIZE;

    ctx.save();
    ctx.fillStyle = 'rgba(13, 17, 22, 0.90)';
    ctx.fillRect(mx - 3, my - 3, size + 6, size + 6);
    ctx.strokeStyle = '#3a4654';
    ctx.lineWidth = 1;
    ctx.strokeRect(mx - 3, my - 3, size + 6, size + 6);

    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = map.tiles[y * MAP_SIZE + x];
        if (t === TileKind.WALL_SOLID) ctx.fillStyle = '#58626e';
        else if (t === TileKind.FLOOR_INT) ctx.fillStyle = '#383028';
        else if (t === TileKind.EXTRACT_ZONE) ctx.fillStyle = PALETTE.extractGreen;
        else continue;
        ctx.fillRect(mx + x * scale, my + y * scale, Math.ceil(scale), Math.ceil(scale));
      }
    }

    if (snap.revealLootHints) {
      ctx.fillStyle = '#d9a441';
      for (const c of snap.containers) {
        if (!c.searched) {
          ctx.fillRect(mx + (c.x / TILE_SIZE) * scale - 2, my + (c.y / TILE_SIZE) * scale - 2, 4, 4);
        }
      }
    }

    for (const p of snap.players) {
      if (p.status === 'DEAD_SPECTATING') continue;
      ctx.fillStyle = p.id === snap.myPlayerId ? '#ffffff' : '#65c47a';
      ctx.fillRect(mx + (p.x / TILE_SIZE) * scale - 2, my + (p.y / TILE_SIZE) * scale - 2, 5, 5);
    }
    if (viewer) {
      ctx.strokeStyle = '#e0a944';
      ctx.strokeRect(
        mx + (viewer.x / TILE_SIZE) * scale - 5,
        my + (viewer.y / TILE_SIZE) * scale - 5,
        10,
        10,
      );
    }
    ctx.restore();
  }
}
