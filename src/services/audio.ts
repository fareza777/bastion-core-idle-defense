import { SettingsState } from '../types/game';

/**
 * Upgraded Layered Mechanical / Sci-Fi Audio Engine (Web Audio API)
 * STRICTLY ZERO MUSICAL INSTRUMENTS / NO INSTRUMENTAL BGM (Manhaj Salaf compliant):
 * Subtle outpost wind/reactor ambience + multi-layered punchy mechanical & sci-fi SFX
 * with subtle pitch micro-variation so rapid combat feels crisp and non-fatiguing.
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambienceRunning = false;
  private settings: SettingsState = {
    theme: 'light',
    sfxVolume: 0.78,
    ambienceVolume: 0.35,
    muted: false,
    haptics: true,
    screenShake: true,
    damageNumbers: true,
  };
  private lastShotTime = 0;
  private lastHitTime = 0;
  private lastCoinTime = 0;

  public applySettings(s: SettingsState): void {
    this.settings = { ...s };
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(s.muted ? 0 : s.sfxVolume * 0.68, this.ctx.currentTime, 0.03);
    }
    if (this.ambienceGain && this.ctx) {
      this.ambienceGain.gain.setTargetAtTime(s.muted ? 0 : s.ambienceVolume * 0.14, this.ctx.currentTime, 0.08);
    }
  }

  public unlock(): void {
    if (!this.ctx) {
      const AC =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      // Master dynamics compressor prevents harsh clipping during intense Mega Boss waves!
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 12;
      limiter.ratio.value = 8;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.12;
      limiter.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.connect(limiter);
      this.ambienceGain = this.ctx.createGain();
      this.ambienceGain.connect(limiter);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      this.applySettings(this.settings);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.ambienceRunning) {
      this.startOutpostAmbience();
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private startOutpostAmbience(): void {
    if (!this.ctx || !this.ambienceGain || !this.noiseBuffer) return;
    this.ambienceRunning = true;

    // Gentle filtered desert/outpost wind + faint distant turbine air rush (zero musical pitch)
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 1.5;

    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.12;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 105;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    src.connect(filter);
    filter.connect(this.ambienceGain);
    src.start();
    lfo.start();
  }

  private canPlay(): boolean {
    if (this.settings.muted || this.settings.sfxVolume <= 0.01) return false;
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return false;
    return true;
  }

  /** Multi-layered punchy Twin Autocannon with micro-pitch variance & metallic bolt snap */
  public playAutocannon(isCrit = false): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastShotTime < 0.048) return;
    this.lastShotTime = now;

    const jitter = 0.92 + Math.random() * 0.16;

    // Layer 1: Crisp mechanical transient snap
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const nFilter = this.ctx.createBiquadFilter();
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime((isCrit ? 2250 : 1480) * jitter, now);
    nFilter.Q.value = 1.8;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(isCrit ? 0.28 : 0.19, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.052);
    nSrc.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(this.sfxGain);
    nSrc.start(now);
    nSrc.stop(now + 0.06);

    // Layer 2: Punchy low-mid barrel thump
    const osc = this.ctx.createOscillator();
    osc.type = isCrit ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime((isCrit ? 360 : 240) * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.048);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(isCrit ? 0.24 : 0.19, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.052);
    osc.connect(oGain);
    oGain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.056);
  }

  public playHit(shielded = false, isCrit = false): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHitTime < 0.052) return;
    this.lastHitTime = now;

    const osc = this.ctx.createOscillator();
    osc.type = shielded ? 'sine' : isCrit ? 'sawtooth' : 'triangle';
    const startF = shielded ? 760 : isCrit ? 520 : 195;
    const endF = shielded ? 1240 : isCrit ? 110 : 72;
    osc.frequency.setValueAtTime(startF * (0.94 + Math.random() * 0.12), now);
    osc.frequency.exponentialRampToValueAtTime(endF, now + 0.055);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isCrit ? 0.15 : 0.10, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playShieldDeflect(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.11);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playShieldOnline(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(780, now + 0.32);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  public playExplosion(isBoss = false): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = isBoss ? 0.72 : 0.24;

    // Layer 1: Rumbling debris noise burst
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isBoss ? 1100 : 760, now);
    filter.frequency.exponentialRampToValueAtTime(75, now + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isBoss ? 0.52 : 0.25, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    nSrc.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    nSrc.start(now);
    nSrc.stop(now + dur + 0.03);

    // Layer 2: Sub-bass shock thump
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isBoss ? 130 : 98, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + (isBoss ? 0.48 : 0.16));
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(isBoss ? 0.48 : 0.22, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + (isBoss ? 0.50 : 0.18));
    sub.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + (isBoss ? 0.52 : 0.20));
  }

  public playLaser(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Charge whine + thermal beam roar
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.72);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1250;
    filter.Q.value = 2.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.76);
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.78);

    const ns = this.ctx.createBufferSource();
    ns.buffer = this.noiseBuffer;
    const nf = this.ctx.createBiquadFilter();
    nf.type = 'highpass';
    nf.frequency.value = 1400;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.14, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    ns.connect(nf);
    nf.connect(ng);
    ng.connect(this.sfxGain);
    ns.start(now);
    ns.stop(now + 0.7);
  }

  public playMissile(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Staggered triple booster whoosh
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.055;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(480, t);
      filter.frequency.exponentialRampToValueAtTime(2400, t + 0.22);
      filter.Q.value = 3.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      src.start(t);
      src.stop(t + 0.26);
    }
  }

  public playEmpShockwave(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.44);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  public playBossWarning(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.30;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, t);
      osc.frequency.linearRampToValueAtTime(560, t + 0.19);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 980;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.28);
    }
  }

  public playIntroRadarPing(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1280, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  /** Hydraulic mechanical servo lock-in clank on upgrade / evolution */
  public playUpgradeClank(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const o1 = this.ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.setValueAtTime(280, now);
    o1.frequency.exponentialRampToValueAtTime(620, now + 0.065);
    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.18, now);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    o1.connect(g1);
    g1.connect(this.sfxGain);
    o1.start(now);
    o1.stop(now + 0.08);

    const o2 = this.ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(860, now + 0.055);
    o2.frequency.exponentialRampToValueAtTime(1280, now + 0.12);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.14, now + 0.055);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    o2.connect(g2);
    g2.connect(this.sfxGain);
    o2.start(now + 0.055);
    o2.stop(now + 0.14);
  }

  public playCoin(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCoinTime < 0.07) return;
    this.lastCoinTime = now;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1520, now);
    osc.frequency.exponentialRampToValueAtTime(2180, now + 0.065);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playUiClick(heavy = false): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(heavy ? 520 : 760, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 190 : 350, now + 0.032);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.17 : 0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.042);
  }
}

export const audioEngine = new AudioEngine();
