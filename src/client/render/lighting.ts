import type { FlareSnapshot, PlayerSnapshot } from '../../protocol';
import { castRayGridDDA } from '../../sim';

export interface LightBeamSource {
  x: number;
  y: number;
  angle: number;
  flashlightOn: boolean;
  battery: number;
}

export class LightingSystem {
  private lightCanvas: HTMLCanvasElement;
  private lctx: CanvasRenderingContext2D;

  constructor(width: number, height: number) {
    this.lightCanvas = document.createElement('canvas');
    this.lightCanvas.width = width;
    this.lightCanvas.height = height;
    this.lctx = this.lightCanvas.getContext('2d')!;
  }

  resize(width: number, height: number): void {
    if (this.lightCanvas.width !== width || this.lightCanvas.height !== height) {
      this.lightCanvas.width = width;
      this.lightCanvas.height = height;
    }
  }

  private punchRadial(x: number, y: number, r: number, innerAlpha = 1): void {
    const g = this.lctx.createRadialGradient(x, y, Math.max(1, r * 0.14), x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${innerAlpha})`);
    g.addColorStop(0.55, `rgba(255,255,255,${innerAlpha * 0.72})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    this.lctx.fillStyle = g;
    this.lctx.beginPath();
    this.lctx.arc(x, y, r, 0, Math.PI * 2);
    this.lctx.fill();
  }

  private drawRaycastCone(
    tiles: Uint8Array,
    ox: number,
    oy: number,
    camX: number,
    camY: number,
    angle: number,
    rangePx: number,
    halfConeRad: number,
  ): void {
    const steps = 28;
    const polyX: number[] = [ox - camX];
    const polyY: number[] = [oy - camY];

    for (let i = 0; i <= steps; i++) {
      const a = angle - halfConeRad + (2 * halfConeRad * i) / steps;
      const hit = castRayGridDDA(tiles, ox, oy, a, rangePx);
      polyX.push(hit.x - camX);
      polyY.push(hit.y - camY);
    }

    const sx0 = ox - camX;
    const sy0 = oy - camY;
    const grad = this.lctx.createRadialGradient(sx0, sy0, 4, sx0, sy0, rangePx);
    grad.addColorStop(0, 'rgba(255,255,255,0.98)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.82)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');

    this.lctx.fillStyle = grad;
    this.lctx.beginPath();
    this.lctx.moveTo(polyX[0], polyY[0]);
    for (let i = 1; i < polyX.length; i++) {
      this.lctx.lineTo(polyX[i], polyY[i]);
    }
    this.lctx.closePath();
    this.lctx.fill();
  }

  renderRaidLighting(
    mainCtx: CanvasRenderingContext2D,
    tiles: Uint8Array,
    camX: number,
    camY: number,
    players: PlayerSnapshot[],
    myId: number,
    aimOverride: number | undefined,
    streetLamps: { x: number; y: number }[],
    flares: FlareSnapshot[],
    extracts: { x: number; y: number; bonus: boolean }[],
    beacon: { x: number; y: number },
    surgeActive: boolean,
    timeSec: number,
  ): void {
    const w = this.lightCanvas.width;
    const h = this.lightCanvas.height;
    const lc = this.lctx;

    lc.globalCompositeOperation = 'source-over';
    lc.clearRect(0, 0, w, h);

    // Readable atmospheric dusk by default; deep midnight terror when Night Surge starts
    lc.fillStyle = surgeActive ? 'rgba(6, 9, 14, 0.80)' : 'rgba(10, 15, 22, 0.50)';
    lc.fillRect(0, 0, w, h);

    lc.globalCompositeOperation = 'destination-out';

    for (const lamp of streetLamps) {
      this.punchRadial(lamp.x - camX, lamp.y - camY, 68, 0.92);
    }
    for (const ex of extracts) {
      this.punchRadial(ex.x - camX, ex.y - camY, 44, 0.68);
    }
    this.punchRadial(beacon.x - camX, beacon.y - camY, 34, 0.65);

    for (const f of flares) {
      const flicker = 115 + Math.sin(timeSec * 18 + f.id) * 10;
      this.punchRadial(f.x - camX, f.y - camY, flicker, 0.98);
    }

    for (const p of players) {
      if (p.status !== 'IN_RAID' && p.status !== 'DOWNED') continue;
      const sx = p.x - camX;
      const sy = p.y - camY;
      this.punchRadial(sx, sy, 46, 0.88);
      if (p.flashlightOn && p.battery > 0 && p.status === 'IN_RAID') {
        const ang = p.id === myId && aimOverride !== undefined ? aimOverride : p.aimAngle;
        this.drawRaycastCone(tiles, p.x, p.y, camX, camY, ang, 188, 0.48);
      }
    }

    // Apply atmospheric shadow mask onto main world buffer
    mainCtx.drawImage(this.lightCanvas, 0, 0);

    // Subtle warm color pools over lamps, flares, and extract beacons
    mainCtx.save();
    mainCtx.globalCompositeOperation = 'lighter';
    for (const lamp of streetLamps) {
      const lx = lamp.x - camX;
      const ly = lamp.y - camY;
      if (lx < -80 || ly < -80 || lx > w + 80 || ly > h + 80) continue;
      const g = mainCtx.createRadialGradient(lx, ly, 2, lx, ly, 58);
      g.addColorStop(0, 'rgba(255, 200, 115, 0.22)');
      g.addColorStop(1, 'rgba(255, 180, 90, 0)');
      mainCtx.fillStyle = g;
      mainCtx.beginPath();
      mainCtx.arc(lx, ly, 58, 0, Math.PI * 2);
      mainCtx.fill();
    }
    for (const f of flares) {
      const fx = f.x - camX;
      const fy = f.y - camY;
      const r = 92 + Math.sin(timeSec * 22 + f.id) * 7;
      const g = mainCtx.createRadialGradient(fx, fy, 3, fx, fy, r);
      g.addColorStop(0, 'rgba(255, 82, 54, 0.34)');
      g.addColorStop(0.5, 'rgba(235, 65, 38, 0.14)');
      g.addColorStop(1, 'rgba(200, 40, 20, 0)');
      mainCtx.fillStyle = g;
      mainCtx.beginPath();
      mainCtx.arc(fx, fy, r, 0, Math.PI * 2);
      mainCtx.fill();
    }
    mainCtx.restore();
  }

  renderBaseLighting(
    mainCtx: CanvasRenderingContext2D,
    camX: number,
    camY: number,
    lights: { x: number; y: number; radius: number }[],
  ): void {
    const w = this.lightCanvas.width;
    const h = this.lightCanvas.height;
    const lc = this.lctx;

    lc.globalCompositeOperation = 'source-over';
    lc.clearRect(0, 0, w, h);
    lc.fillStyle = 'rgba(11, 14, 18, 0.28)';
    lc.fillRect(0, 0, w, h);

    lc.globalCompositeOperation = 'destination-out';
    for (const l of lights) {
      this.punchRadial(l.x - camX, l.y - camY, l.radius, 0.95);
    }
    mainCtx.drawImage(this.lightCanvas, 0, 0);

    mainCtx.save();
    mainCtx.globalCompositeOperation = 'lighter';
    for (const l of lights) {
      const lx = l.x - camX;
      const ly = l.y - camY;
      const g = mainCtx.createRadialGradient(lx, ly, 2, lx, ly, l.radius * 0.72);
      g.addColorStop(0, 'rgba(248, 212, 148, 0.10)');
      g.addColorStop(1, 'rgba(248, 212, 148, 0)');
      mainCtx.fillStyle = g;
      mainCtx.beginPath();
      mainCtx.arc(lx, ly, l.radius * 0.72, 0, Math.PI * 2);
      mainCtx.fill();
    }
    mainCtx.restore();
  }
}
