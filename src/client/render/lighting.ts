import { TILE_SIZE } from '../../protocol';
import { castRayGridDDA } from '../../sim';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

function makeRadialSprite(size: number, stops: [number, string][]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size * 0.5;
  const g = ctx.createRadialGradient(half, half, 2, half, half, half);
  for (const [pos, col] of stops) g.addColorStop(pos, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

/**
 * 0.5x offscreen lighting & visibility compositor + pooled atmospheric weather particles.
 * Zero per-frame createRadialGradient allocations!
 */
export class LightingAndWeatherRenderer {
  private lightCanvas = document.createElement('canvas');
  private lightCtx = this.lightCanvas.getContext('2d')!;

  private cutWhite = makeRadialSprite(256, [
    [0, 'rgba(255,255,255,1)'],
    [0.5, 'rgba(255,255,255,0.65)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  private warmTint = makeRadialSprite(256, [
    [0, 'rgba(255, 195, 115, 0.36)'],
    [0.55, 'rgba(220, 140, 60, 0.14)'],
    [1, 'rgba(220, 140, 60, 0)'],
  ]);
  private emergencyTint = makeRadialSprite(256, [
    [0, 'rgba(235, 110, 60, 0.32)'],
    [0.6, 'rgba(180, 65, 35, 0.12)'],
    [1, 'rgba(180, 65, 35, 0)'],
  ]);
  private flareTint = makeRadialSprite(256, [
    [0, 'rgba(255, 105, 70, 0.50)'],
    [0.5, 'rgba(215, 65, 45, 0.22)'],
    [1, 'rgba(215, 65, 45, 0)'],
  ]);
  private radTint = makeRadialSprite(256, [
    [0, 'rgba(130, 200, 75, 0.25)'],
    [0.7, 'rgba(110, 180, 65, 0.09)'],
    [1, 'rgba(110, 180, 65, 0)'],
  ]);

  private particles: Particle[] = Array.from({ length: 140 }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 1,
    size: 1,
  }));

  private stormFlash = 0;

  render(
    mainCtx: CanvasRenderingContext2D,
    cssW: number,
    cssH: number,
    camX: number,
    camY: number,
    zoom: number,
    tiles: Uint8Array,
    opts: {
      mode: 'bunker' | 'raid';
      viewerX: number;
      viewerY: number;
      aimAngle: number;
      flashlightOn: boolean;
      batteryPct: number;
      surgeActive: boolean;
      weather: 'clear' | 'fog' | 'rain' | 'storm';
      timeSec: number;
      dtSec: number;
      pointLights: { x: number; y: number; radius: number; kind: 'warm' | 'emergency' | 'flare' | 'rad' }[];
    },
  ): void {
    const scale = 0.5;
    const lw = Math.max(2, Math.floor(cssW * scale));
    const lh = Math.max(2, Math.floor(cssH * scale));
    if (this.lightCanvas.width !== lw || this.lightCanvas.height !== lh) {
      this.lightCanvas.width = lw;
      this.lightCanvas.height = lh;
    }

    // 1. Storm lightning pulse & ambient darkness strength
    if (opts.weather === 'storm' && Math.random() < opts.dtSec * 0.14) {
      this.stormFlash = 0.65;
    }
    this.stormFlash = Math.max(0, this.stormFlash - opts.dtSec * 2.4);

    let darkness = opts.mode === 'bunker' ? 0.42 : opts.surgeActive ? 0.72 : opts.weather === 'storm' ? 0.66 : 0.54;
    if (this.stormFlash > 0) darkness = Math.max(0.18, darkness - this.stormFlash * 0.45);

    const lctx = this.lightCtx;
    lctx.save();
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, lw, lh);
    lctx.fillStyle = opts.surgeActive
      ? `rgba(28, 12, 14, ${darkness})`
      : `rgba(8, 11, 16, ${darkness})`;
    lctx.fillRect(0, 0, lw, lh);

    // Transform lightCtx into scaled world space
    lctx.scale(zoom * scale, zoom * scale);
    lctx.translate(-camX, -camY);

    // 2. Cut visibility holes using destination-out
    lctx.globalCompositeOperation = 'destination-out';

    // Close player situational halo
    const haloR = opts.mode === 'bunker' ? 190 : 125;
    lctx.drawImage(this.cutWhite, opts.viewerX - haloR, opts.viewerY - haloR, haloR * 2, haloR * 2);

    // Raycasted 2D player vision/flashlight cone
    if (opts.flashlightOn || opts.mode === 'bunker') {
      const rayRange = opts.mode === 'bunker' ? 380 : opts.flashlightOn ? 460 * (0.65 + 0.35 * opts.batteryPct) : 165;
      const halfCone = opts.mode === 'bunker' ? 0.92 : opts.flashlightOn ? 0.52 : 0.42;
      const rays = 40;
      lctx.beginPath();
      lctx.moveTo(opts.viewerX, opts.viewerY);
      for (let i = 0; i <= rays; i++) {
        const a = opts.aimAngle - halfCone + (halfCone * 2 * i) / rays;
        const hit = castRayGridDDA(tiles, opts.viewerX, opts.viewerY, a, rayRange);
        lctx.lineTo(hit.x, hit.y);
      }
      lctx.closePath();
      lctx.fillStyle = 'rgba(255,255,255,0.92)';
      lctx.fill();
    }

    // Cut holes for point lights (streetlamps, bunker lights, burning fires, flares)
    for (const pl of opts.pointLights) {
      if (pl.kind === 'rad') continue;
      lctx.drawImage(this.cutWhite, pl.x - pl.radius, pl.y - pl.radius, pl.radius * 2, pl.radius * 2);
    }
    lctx.restore();

    // 3. Composite shadow mask over world canvas
    mainCtx.save();
    mainCtx.drawImage(this.lightCanvas, 0, 0, cssW, cssH);

    // 4. Additive warm color tints for lamps, fires, flares & rad zones
    mainCtx.scale(zoom, zoom);
    mainCtx.translate(-camX, -camY);
    mainCtx.globalCompositeOperation = 'lighter';
    for (const pl of opts.pointLights) {
      const sprite =
        pl.kind === 'flare'
          ? this.flareTint
          : pl.kind === 'emergency'
            ? this.emergencyTint
            : pl.kind === 'rad'
              ? this.radTint
              : this.warmTint;
      const r = pl.kind === 'flare' ? pl.radius * (0.94 + Math.sin(opts.timeSec * 15) * 0.06) : pl.radius;
      mainCtx.drawImage(sprite, pl.x - r, pl.y - r, r * 2, r * 2);
    }

    // 5. Weather particles (pooled, single batched stroke!)
    mainCtx.globalCompositeOperation = 'source-over';
    this.stepAndDrawWeather(mainCtx, camX, camY, cssW / zoom, cssH / zoom, opts.weather, opts.dtSec);
    mainCtx.restore();
  }

  private stepAndDrawWeather(
    ctx: CanvasRenderingContext2D,
    camX: number,
    camY: number,
    viewW: number,
    viewH: number,
    weather: 'clear' | 'fog' | 'rain' | 'storm',
    dtSec: number,
  ): void {
    if (weather === 'clear') return;

    if (weather === 'fog') {
      ctx.fillStyle = 'rgba(130, 146, 155, 0.08)';
      ctx.fillRect(camX, camY, viewW, viewH);
      return;
    }

    const activeTarget = weather === 'storm' ? 135 : 85;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (i < activeTarget) {
        if (!p.active || p.life <= 0 || p.x < camX - 40 || p.y > camY + viewH + 40) {
          p.active = true;
          p.x = camX + Math.random() * (viewW + 160);
          p.y = camY - 20 - Math.random() * 60;
          p.vx = weather === 'storm' ? -240 : -110;
          p.vy = weather === 'storm' ? 780 : 540;
          p.maxLife = 1.4;
          p.life = 0.2 + Math.random() * 1.1;
          p.size = 12 + Math.random() * 12;
        } else {
          p.x += p.vx * dtSec;
          p.y += p.vy * dtSec;
          p.life -= dtSec;
        }
      } else {
        p.active = false;
      }
    }

    ctx.strokeStyle = weather === 'storm' ? 'rgba(175, 200, 220, 0.36)' : 'rgba(165, 190, 210, 0.25)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let i = 0; i < activeTarget; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + p.vx * 0.025, p.y + p.size);
    }
    ctx.stroke();
  }
}

export function tileCoordCenter(tx: number, ty: number): { x: number; y: number } {
  return { x: tx * TILE_SIZE + TILE_SIZE * 0.5, y: ty * TILE_SIZE + TILE_SIZE * 0.5 };
}
