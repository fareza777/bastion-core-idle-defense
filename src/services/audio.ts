import { SettingsState } from '../types/game';

/**
 * Clean Procedural Mechanical / Sci-Fi Audio Engine (Web Audio API)
 * STRICTLY NO MUSICAL INSTRUMENTS OR INSTRUMENTAL BGM (Manhaj Salaf compliant):
 * Only subtle outpost wind/reactor ambience + crisp mechanical/sci-fi SFX.
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambienceRunning = false;
  private settings: SettingsState = {
    theme: 'light',
    sfxVolume: 0.75,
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
      this.sfxGain.gain.setTargetAtTime(s.muted ? 0 : s.sfxVolume * 0.6, this.ctx.currentTime, 0.03);
    }
    if (this.ambienceGain && this.ctx) {
      this.ambienceGain.gain.setTargetAtTime(s.muted ? 0 : s.ambienceVolume * 0.14, this.ctx.currentTime, 0.08);
    }
  }

  public unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.connect(this.ctx.destination);
      this.ambienceGain = this.ctx.createGain();
      this.ambienceGain.connect(this.ctx.destination);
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

    // Gentle filtered desert/outpost wind (pink-like bandpass noise, zero musical pitch)
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 320;
    filter.Q.value = 1.4;

    // Subtle slow air-current modulation
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.11;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 95;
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

  public playAutocannon(isCrit = false): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastShotTime < 0.055) return;
    this.lastShotTime = now;

    // Short mechanical punch burst (filtered noise + rapid pitch-drop impulse)
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const nFilter = this.ctx.createBiquadFilter();
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime(isCrit ? 1900 : 1250, now);
    nFilter.Q.value = 1.6;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(isCrit ? 0.24 : 0.16, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);

    nSrc.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(this.sfxGain);
    nSrc.start(now);
    nSrc.stop(now + 0.055);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isCrit ? 320 : 220, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.042);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.18, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(oGain);
    oGain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playHit(shielded = false): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHitTime < 0.06) return;
    this.lastHitTime = now;

    const osc = this.ctx.createOscillator();
    osc.type = shielded ? 'sine' : 'square';
    osc.frequency.setValueAtTime(shielded ? 620 : 170, now);
    osc.frequency.exponentialRampToValueAtTime(shielded ? 980 : 75, now + 0.04);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playExplosion(isBoss = false): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = isBoss ? 0.52 : 0.20;

    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isBoss ? 750 : 620, now);
    filter.frequency.exponentialRampToValueAtTime(90, now + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isBoss ? 0.45 : 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    nSrc.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    nSrc.start(now);
    nSrc.stop(now + dur + 0.02);
  }

  public playLaser(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.42);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1100;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.46);
  }

  public playMissile(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(2100, now + 0.24);
    filter.Q.value = 3.0;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.28);
  }

  public playEmpShockwave(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.36);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playBossWarning(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.28;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(340, t);
      osc.frequency.linearRampToValueAtTime(520, t + 0.18);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.25);
    }
  }

  public playCoin(): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCoinTime < 0.08) return;
    this.lastCoinTime = now;

    // Crisp metallic clink/ping (high-Q short impulse)
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1480, now);
    osc.frequency.exponentialRampToValueAtTime(2080, now + 0.065);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  public playUiClick(heavy = false): void {
    if (!this.canPlay() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(heavy ? 480 : 720, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 180 : 340, now + 0.032);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.16 : 0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.04);
  }
}

export const audioEngine = new AudioEngine();
