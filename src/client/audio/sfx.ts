// Procedural Web Audio API synthesizer with spatial stereo panning and click-to-unlock gate.
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = false;
  private lastPlayed = new Map<string, number>();

  unlock(): void {
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.connect(this.ctx.destination);
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.45;
      this.master.connect(comp);

      this.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate * 1.5, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(mute ? 0 : 0.45, this.ctx.currentTime, 0.02);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  private throttle(key: string, minMs: number): boolean {
    const now = performance.now();
    const prev = this.lastPlayed.get(key) ?? 0;
    if (now - prev < minMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  private spatialGainAndPan(
    sx: number,
    sy: number,
    lx: number,
    ly: number,
    maxDist = 340,
  ): { gain: number; pan: number } {
    const dx = sx - lx;
    const dy = sy - ly;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDist) return { gain: 0, pan: 0 };
    const gain = Math.max(0.05, 1 - dist / maxDist);
    const pan = Math.max(-0.85, Math.min(0.85, dx / 180));
    return { gain, pan };
  }

  private playNoise(
    duration: number,
    filterType: BiquadFilterType,
    freq: number,
    volume: number,
    pan = 0,
  ): void {
    if (!this.ctx || !this.master || !this.noiseBuf || this.muted || volume <= 0.01) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, now);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(this.master);

    src.start(now);
    src.stop(now + duration + 0.02);
  }

  private playTone(
    f0: number,
    f1: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    pan = 0,
  ): void {
    if (!this.ctx || !this.master || this.muted || volume <= 0.01) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, now);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.015, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, now);

    osc.connect(gain);
    gain.connect(panner);
    panner.connect(this.master);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playShot(weaponId: string, sx: number, sy: number, lx: number, ly: number): void {
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 440);
    if (gain <= 0) return;
    if (weaponId === 'silenced_pistol') {
      this.playNoise(0.09, 'bandpass', 1800, 0.25 * gain, pan);
      this.playTone(220, 70, 0.07, 'triangle', 0.16 * gain, pan);
    } else if (weaponId === 'shotgun') {
      this.playNoise(0.28, 'lowpass', 1100, 0.65 * gain, pan);
      this.playTone(130, 32, 0.18, 'sawtooth', 0.4 * gain, pan);
    } else {
      this.playNoise(0.16, 'bandpass', 1400, 0.5 * gain, pan);
      this.playTone(190, 48, 0.12, 'sawtooth', 0.3 * gain, pan);
    }
  }

  playMelee(sx: number, sy: number, lx: number, ly: number): void {
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 240);
    if (gain <= 0) return;
    this.playNoise(0.08, 'bandpass', 900, 0.2 * gain, pan);
    this.playTone(160, 60, 0.08, 'triangle', 0.14 * gain, pan);
  }

  playFootstep(sx: number, sy: number, lx: number, ly: number, radius: number): void {
    if (!this.throttle('step', 120)) return;
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 190);
    if (gain <= 0) return;
    const scale = radius > 80 ? 0.14 : radius < 25 ? 0.03 : 0.07;
    this.playNoise(0.045, 'lowpass', 480, scale * gain, pan);
  }

  playDoor(sx: number, sy: number, lx: number, ly: number, glass: boolean): void {
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 320);
    if (gain <= 0) return;
    if (glass) {
      this.playNoise(0.22, 'highpass', 2600, 0.35 * gain, pan);
      this.playTone(1100, 420, 0.12, 'square', 0.08 * gain, pan);
    } else {
      this.playTone(140, 95, 0.14, 'triangle', 0.18 * gain, pan);
    }
  }

  playHit(isPlayer: boolean, sx: number, sy: number, lx: number, ly: number): void {
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 320);
    if (gain <= 0) return;
    if (isPlayer) {
      this.playTone(95, 38, 0.18, 'sawtooth', 0.35 * gain, pan);
    } else {
      this.playNoise(0.07, 'lowpass', 750, 0.22 * gain, pan);
    }
  }

  playDecoyPing(sx: number, sy: number, lx: number, ly: number): void {
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 380);
    if (gain <= 0) return;
    this.playTone(980, 1340, 0.14, 'sine', 0.22 * gain, pan);
  }

  playSurgeAlarm(): void {
    if (!this.throttle('surge', 2000)) return;
    this.playTone(320, 520, 0.55, 'sawtooth', 0.18, 0);
  }

  playLoot(): void {
    this.playTone(540, 760, 0.07, 'triangle', 0.12, 0);
  }

  playUiClick(): void {
    this.playTone(620, 480, 0.04, 'sine', 0.08, 0);
  }
}
