export class RescueAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenOscSub: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private paused = false;
  private unlocked = false;
  private sirenPhase = 0;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  public unlock(fromUserGesture = true): void {
    if (typeof window === 'undefined') return;
    if (!fromUserGesture && !this.ctx) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.48;
      this.masterGain.connect(this.ctx.destination);

      // Noise buffer for crashes, puddles, and nitro whoosh
      const len = this.ctx.sampleRate * 1.2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;

      // Engine hum
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 58;
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 180;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineOsc.start();

      // Two-tone ambulance siren
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.value = 660;
      this.sirenOscSub = this.ctx.createOscillator();
      this.sirenOscSub.type = 'sine';
      this.sirenOscSub.frequency.value = 660;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;

      const sirenFilter = this.ctx.createBiquadFilter();
      sirenFilter.type = 'bandpass';
      sirenFilter.frequency.value = 920;
      sirenFilter.Q.value = 1.4;

      this.sirenOsc.connect(sirenFilter);
      this.sirenOscSub.connect(sirenFilter);
      sirenFilter.connect(this.sirenGain);
      this.sirenGain.connect(this.masterGain);
      this.sirenOsc.start();
      this.sirenOscSub.start();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.48, now, 0.04);
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused && this.ctx) {
      const now = this.ctx.currentTime;
      this.engineGain?.gain.setTargetAtTime(0, now, 0.05);
      this.sirenGain?.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  public updateLoops(
    dt: number,
    active: boolean,
    speedRatio: number,
    sirenOn: boolean,
    nitroActive: boolean,
    sirenLevel: number,
    vehicleMode: 'ambulance_1122' | 'edhi_turbo' | 'helicopter_1122' | 'drone_1122' = 'ambulance_1122'
  ): void {
    if (!this.unlocked || !this.ctx || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    if (!active) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.08);
      this.sirenGain?.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    // Engine / rotor frequency & filter follow vehicle mode + speed
    const clampedSpeed = Math.max(0, Math.min(1.8, speedRatio));
    let targetFreq = 52 + clampedSpeed * 98 + (nitroActive ? 34 : 0);
    let targetFilter = 160 + clampedSpeed * 280 + (nitroActive ? 240 : 0);
    let engineVol = 0.085 + clampedSpeed * 0.06;

    if (vehicleMode === 'edhi_turbo') {
      targetFreq = 66 + clampedSpeed * 135 + (nitroActive ? 56 : 0);
      targetFilter = 260 + clampedSpeed * 420 + (nitroActive ? 380 : 0);
      engineVol = 0.115 + clampedSpeed * 0.075;
    } else if (vehicleMode === 'helicopter_1122') {
      const thump = Math.sin(performance.now() * 0.055) * 14;
      targetFreq = 42 + thump + clampedSpeed * 18;
      targetFilter = 190 + clampedSpeed * 90;
      engineVol = 0.11;
    } else if (vehicleMode === 'drone_1122') {
      targetFreq = 165 + clampedSpeed * 120 + (nitroActive ? 70 : 0);
      targetFilter = 420 + clampedSpeed * 240;
      engineVol = 0.065 + clampedSpeed * 0.03;
    }

    this.engineOsc?.frequency.setTargetAtTime(targetFreq, now, 0.05);
    this.engineFilter?.frequency.setTargetAtTime(targetFilter, now, 0.05);
    this.engineGain?.gain.setTargetAtTime(engineVol, now, 0.07);

    // Classic Rescue 1122 hi-lo two-tone siren (faster subtle yelp when upgraded or Edhi Turbo)
    if (sirenOn) {
      const rate = vehicleMode === 'edhi_turbo' || sirenLevel >= 3 ? 2.65 : 1.75;
      this.sirenPhase = (this.sirenPhase + dt * rate) % 1;
      const hi = this.sirenPhase < 0.5;
      const baseFreq = vehicleMode === 'edhi_turbo' ? (hi ? 930 : 698) : hi ? 880 : 659;
      const sweep = sirenLevel >= 3 || vehicleMode === 'edhi_turbo'
        ? (hi ? 40 : -30) * Math.sin(this.sirenPhase * Math.PI * 2)
        : 0;
      const f = baseFreq + sweep;
      this.sirenOsc?.frequency.setTargetAtTime(f, now, 0.025);
      this.sirenOscSub?.frequency.setTargetAtTime(f * 0.5, now, 0.025);
      this.sirenGain?.gain.setTargetAtTime(0.15, now, 0.05);
    } else {
      this.sirenGain?.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  public playCrash(intensity = 1): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(1, Math.max(0.3, intensity));

    // Low thud
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140 * vol, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    g.gain.setValueAtTime(0.5 * vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.27);

    // Metallic crunch noise
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 950;
      filter.Q.value = 0.8;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.32 * vol, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.22);
    }
  }

  public playPothole(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playSplash(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200, now);
    filter.frequency.exponentialRampToValueAtTime(700, now + 0.22);
    filter.Q.value = 0.9;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.25);
  }

  public playHorn(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const pitch = 0.94 + Math.random() * 0.14;
    [390 * pitch, 492 * pitch].forEach((freq) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      const filter = this.ctx!.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1400;
      g.gain.setValueAtTime(0.06, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 0.19);
    });
  }

  public playNearMiss(multiplier: number): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const base = 520 + Math.min(5, multiplier) * 85;
    [base, base * 1.25].forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.055);
      g.gain.setValueAtTime(0.16, now + idx * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.14);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.16);
    });
  }

  public playEcgBeep(critical: boolean): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(critical ? 1280 : 980, now);
    g.gain.setValueAtTime(critical ? 0.12 : 0.035, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (critical ? 0.08 : 0.055));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playUpgrade(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [440, 554, 659].forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.05);
      g.gain.setValueAtTime(0.18, now + idx * 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.05 + 0.16);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + idx * 0.05);
      osc.stop(now + idx * 0.05 + 0.18);
    });
  }

  public playVictory(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [523, 659, 784, 1046].forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.09);
      g.gain.setValueAtTime(0.22, now + idx * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.34);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.36);
    });
  }

  public playDefeat(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Brief flatline tone
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(790, now + 0.85);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.92);
  }

  public dispose(): void {
    try {
      this.engineOsc?.stop();
      this.sirenOsc?.stop();
      this.sirenOscSub?.stop();
      this.ctx?.close();
    } catch {
      // ignore audio shutdown issues
    }
    this.ctx = null;
  }
}
