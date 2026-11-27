// Procedural Web Audio API synthesizer with 48px-scaled spatial stereo panning.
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
    maxDist = 1020,
  ): { gain: number; pan: number } {
    const dx = sx - lx;
    const dy = sy - ly;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDist) return { gain: 0, pan: 0 };
    const gain = Math.max(0.05, 1 - dist / maxDist);
    const pan = Math.max(-0.85, Math.min(0.85, dx / 540));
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

  playShot(weaponId: string, sx: number, sy: number, lx: number, ly: number, suppressed = false): void {
    const isSupp = suppressed || weaponId === 'silenced_pistol' || weaponId === 'as_val';
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, isSupp ? 780 : 1350);
    if (gain <= 0) return;

    if (isSupp) {
      this.playNoise(0.08, 'bandpass', 2100, 0.22 * gain, pan);
      this.playTone(250, 75, 0.07, 'triangle', 0.14 * gain, pan);
      return;
    }

    if (weaponId === 'sawed_off' || weaponId === 'toz106' || weaponId === 'pump_shotgun' || weaponId === 'saiga12') {
      this.playNoise(0.28, 'lowpass', 1050, 0.65 * gain, pan);
      this.playTone(125, 30, 0.19, 'sawtooth', 0.4 * gain, pan);
      return;
    }

    if (weaponId === 'svd' || weaponId === 'mosin' || weaponId === 'vpo215' || weaponId === 'scar_h' || weaponId === 'akm') {
      this.playNoise(0.21, 'bandpass', 1550, 0.58 * gain, pan);
      this.playTone(230, 40, 0.16, 'sawtooth', 0.36 * gain, pan);
      return;
    }

    this.playNoise(0.14, 'bandpass', 1450, 0.45 * gain, pan);
    this.playTone(190, 52, 0.11, 'sawtooth', 0.28 * gain, pan);
  }

  playMelee(sx: number, sy: number, lx: number, ly: number): void {
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 720);
    if (gain <= 0) return;
    this.playNoise(0.08, 'bandpass', 900, 0.22 * gain, pan);
    this.playTone(165, 62, 0.08, 'triangle', 0.15 * gain, pan);
  }

  playFootstep(sx: number, sy: number, lx: number, ly: number, radius: number): void {
    if (!this.throttle('step', 120)) return;
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 570);
    if (gain <= 0) return;
    const scale = radius > 240 ? 0.14 : radius < 75 ? 0.03 : 0.075;
    this.playNoise(0.045, 'lowpass', 480, scale * gain, pan);
  }

  playDoor(sx: number, sy: number, lx: number, ly: number, glass: boolean): void {
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 960);
    if (gain <= 0) return;
    if (glass) {
      this.playNoise(0.24, 'highpass', 2700, 0.36 * gain, pan);
      this.playTone(1120, 420, 0.13, 'square', 0.08 * gain, pan);
    } else {
      this.playTone(145, 92, 0.14, 'triangle', 0.18 * gain, pan);
    }
  }

  playHit(isPlayer: boolean, sx: number, sy: number, lx: number, ly: number, armored = false): void {
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 960);
    if (gain <= 0) return;
    if (isPlayer) {
      this.playTone(92, 36, 0.19, 'sawtooth', 0.35 * gain, pan);
    } else if (armored) {
      this.playTone(1850, 740, 0.09, 'triangle', 0.18 * gain, pan);
      this.playNoise(0.05, 'highpass', 2400, 0.16 * gain, pan);
    } else {
      this.playNoise(0.075, 'lowpass', 780, 0.24 * gain, pan);
    }
  }

  playExplosion(sx: number, sy: number, lx: number, ly: number, kind: 'frag' | 'flashbang' | 'molotov'): void {
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 1650);
    if (gain <= 0) return;
    if (kind === 'molotov') {
      this.playNoise(0.26, 'highpass', 1800, 0.38 * gain, pan);
      this.playNoise(0.42, 'lowpass', 420, 0.45 * gain, pan);
    } else {
      this.playNoise(0.48, 'lowpass', 380, 0.85 * gain, pan);
      this.playTone(110, 24, 0.35, 'sawtooth', 0.55 * gain, pan);
    }
  }

  playJamClick(sx: number, sy: number, lx: number, ly: number): void {
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 600);
    if (gain <= 0) return;
    this.playTone(1450, 920, 0.045, 'square', 0.14 * gain, pan);
  }

  playLockpick(success: boolean): void {
    if (success) {
      this.playTone(620, 980, 0.11, 'triangle', 0.18, 0);
    } else {
      this.playTone(210, 140, 0.12, 'sawtooth', 0.15, 0);
    }
  }

  playGeigerTick(): void {
    if (!this.throttle('geiger', 95)) return;
    this.playNoise(0.018, 'highpass', 3600, 0.12, 0);
  }

  playDecoyPing(sx: number, sy: number, lx: number, ly: number): void {
    const { gain, pan } = this.spatialGainAndPan(sx, sy, lx, ly, 1140);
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
