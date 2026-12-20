/**
 * Procedural Web Audio API sound synthesizer for engine RPM, tire drift screech,
 * nitro boost whoosh, checkpoint chime, lap fanfare, and barrier impact thuds.
 */
export class DrivingAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private driftGain: GainNode | null = null;
  private boostGain: GainNode | null = null;
  private muted = false;
  private initialized = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.initialized) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.32;
        this.masterGain.connect(this.ctx.destination);

        // Twin-oscillator GT engine synth
        const engFilter = this.ctx.createBiquadFilter();
        engFilter.type = 'lowpass';
        engFilter.frequency.value = 420;

        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0.0;

        this.engineOsc1 = this.ctx.createOscillator();
        this.engineOsc1.type = 'sawtooth';
        this.engineOsc1.frequency.value = 55;

        this.engineOsc2 = this.ctx.createOscillator();
        this.engineOsc2.type = 'triangle';
        this.engineOsc2.frequency.value = 110;

        this.engineOsc1.connect(engFilter);
        this.engineOsc2.connect(engFilter);
        engFilter.connect(this.engineGain);
        this.engineGain.connect(this.masterGain);

        this.engineOsc1.start();
        this.engineOsc2.start();

        // Noise buffer for tire drift screech + nitro boost whoosh
        const bufLen = this.ctx.sampleRate * 1.5;
        const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < bufLen; i++) {
          data[i] = Math.random() * 2 - 1;
        }

        const driftNoise = this.ctx.createBufferSource();
        driftNoise.buffer = noiseBuf;
        driftNoise.loop = true;
        const driftFilter = this.ctx.createBiquadFilter();
        driftFilter.type = 'bandpass';
        driftFilter.frequency.value = 1450;
        driftFilter.Q.value = 4.2;
        this.driftGain = this.ctx.createGain();
        this.driftGain.gain.value = 0;
        driftNoise.connect(driftFilter);
        driftFilter.connect(this.driftGain);
        this.driftGain.connect(this.masterGain);
        driftNoise.start();

        const boostNoise = this.ctx.createBufferSource();
        boostNoise.buffer = noiseBuf;
        boostNoise.loop = true;
        const boostFilter = this.ctx.createBiquadFilter();
        boostFilter.type = 'bandpass';
        boostFilter.frequency.value = 540;
        boostFilter.Q.value = 1.4;
        this.boostGain = this.ctx.createGain();
        this.boostGain.gain.value = 0;
        boostNoise.connect(boostFilter);
        boostFilter.connect(this.boostGain);
        this.boostGain.connect(this.masterGain);
        boostNoise.start();

        this.initialized = true;
      } catch {
        // Ignore autoplay restrictions until user gesture
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.32, this.ctx.currentTime, 0.03);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateContinuous(
    active: boolean,
    rpmRatio: number,
    isDrifting: boolean,
    isBoosting: boolean
  ): void {
    if (!this.initialized || !this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.06);
      this.driftGain?.gain.setTargetAtTime(0, now, 0.05);
      this.boostGain?.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    const baseFreq = 48 + rpmRatio * 145 + (isBoosting ? 24 : 0);
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.99, now, 0.04);
    this.engineGain.gain.setTargetAtTime(0.14 + rpmRatio * 0.14, now, 0.05);

    this.driftGain?.gain.setTargetAtTime(isDrifting ? 0.12 : 0, now, 0.05);
    this.boostGain?.gain.setTargetAtTime(isBoosting ? 0.16 : 0, now, 0.05);
  }

  public playImpact(intensity: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const startFreq = 115 + intensity * 45;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.18);
    gain.gain.setValueAtTime(0.32 * Math.min(1, intensity + 0.25), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playCheckpoint(isLapComplete: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const notes = isLapComplete ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880.0];
    const now = this.ctx.currentTime;
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const t0 = now + idx * 0.075;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.18, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.26);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.28);
    });
  }

  public playBoostPad(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.22);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}
