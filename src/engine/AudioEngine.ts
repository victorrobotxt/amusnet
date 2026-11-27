import type { ChaosLevel, LevelNumber, PowerUpKind, TriggerType } from '../types';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private unlocked = false;
  private chaosLevel: ChaosLevel = 0;
  private level: LevelNumber = 1;
  private musicActive = false;

  private schedulerId: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;

  private readonly bpm = 116;

  private readonly majorArp = [
    261.63, 329.63, 392.0, 440.0, 523.25, 440.0, 392.0, 329.63,
    293.66, 392.0, 440.0, 587.33, 523.25, 440.0, 392.0, 329.63,
  ];

  private readonly minorArp = [
    293.66, 349.23, 440.0, 466.16, 587.33, 466.16, 440.0, 349.23,
    277.18, 349.23, 440.0, 554.37, 587.33, 523.25, 466.16, 440.0,
  ];

  private readonly majorBass = [130.81, 130.81, 146.83, 196.0];
  private readonly minorBass = [73.42, 73.42, 87.31, 69.3];

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();

      this.masterGain.gain.value = this.muted ? 0.0001 : 0.72;
      this.musicGain.gain.value = 0.4;
      this.sfxGain.gain.value = 0.88;

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 2.0);

      // iOS Safari only fully unlocks output once a source starts inside a gesture
      const silent = this.ctx.createBufferSource();
      silent.buffer = this.ctx.createBuffer(1, 1, 22050);
      silent.connect(this.ctx.destination);
      silent.start(0);
    }

    // 'interrupted' is iOS-specific (calls, backgrounding)
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
      void this.ctx.resume().catch(() => undefined);
    }

    this.unlocked = true;
    if (this.musicActive && this.schedulerId === null) {
      this.startScheduler();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0.0001 : 0.72,
        now,
        0.025
      );
    }
    return this.muted;
  }

  public setChaosLevel(level: ChaosLevel): void {
    this.chaosLevel = level;
  }

  public setLevel(level: LevelNumber): void {
    this.level = level;
  }

  public setMusicActive(active: boolean): void {
    this.musicActive = active;
    if (active) {
      if (this.unlocked && this.schedulerId === null) {
        this.startScheduler();
      }
    } else {
      this.stopScheduler();
    }
  }

  public resetRunAudio(): void {
    this.chaosLevel = 0;
    this.level = 1;
    this.stepIndex = 0;
  }

  private startScheduler(): void {
    if (!this.ctx || this.schedulerId !== null) return;
    this.nextStepTime = this.ctx.currentTime + 0.05;
    this.schedulerId = window.setInterval(() => this.scheduleSteps(), 25);
  }

  private stopScheduler(): void {
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
  }

  private scheduleSteps(): void {
    if (!this.ctx || !this.musicActive || this.ctx.state !== 'running') return;

    const effectiveBpm =
      this.level === 3 || this.chaosLevel === 3
        ? 128
        : this.level === 2
          ? 122
          : this.bpm;
    const stepDur = 60 / effectiveBpm / 4;

    while (this.nextStepTime < this.ctx.currentTime + 0.11) {
      this.scheduleMusicStep(this.stepIndex, this.nextStepTime, stepDur);
      this.nextStepTime += stepDur;
      this.stepIndex = (this.stepIndex + 1) % 32;
    }
  }

  private scheduleMusicStep(step: number, time: number, stepDur: number): void {
    if (!this.ctx || !this.musicGain) return;

    const chaos = this.chaosLevel;
    const arpScale = chaos >= 2 ? this.minorArp : this.majorArp;
    const bassScale = chaos >= 2 ? this.minorBass : this.majorBass;

    const playArp = chaos === 3 ? true : step % 2 === 0;
    if (playArp) {
      const noteIdx =
        chaos === 3
          ? step % arpScale.length
          : Math.floor(step / 2) % arpScale.length;
      const freq = arpScale[noteIdx];
      this.playMarimbaNote(
        freq,
        time,
        chaos === 3 ? 0.14 : 0.22,
        chaos >= 2 ? 0.13 : 0.16,
        chaos >= 3
      );
    }

    if (chaos >= 1) {
      if (step % 2 === 0 || (chaos >= 2 && step % 4 === 3)) {
        const accent = step % 4 === 2 ? 0.085 : 0.045;
        this.playHiHat(time, accent, step % 4 === 2 ? 0.055 : 0.03);
      }

      if (step % 4 === 0 || (chaos >= 2 && step % 4 === 2)) {
        const barIdx = Math.floor(step / 8) % bassScale.length;
        const bassFreq = bassScale[barIdx] * (step % 4 === 2 ? 1.5 : 1);
        this.playBassPulse(time, bassFreq, stepDur * 1.8, chaos >= 2 ? 0.2 : 0.14);
      }
    }

    if (chaos >= 2) {
      if (step === 0 || step === 16) {
        const padFreq = step === 0 ? 146.83 : 138.59;
        this.playDarkPad(time, padFreq, stepDur * 15.5, 0.09);
      }
      if (step === 24 && Math.random() < 0.5) {
        this.playDistantThunder(time);
      }
    }

    if (chaos === 3) {
      if (step % 4 === 0) {
        this.playSubKick(time, 0.28);
      }
      if (step === 0) {
        this.playSirenSwell(time, stepDur * 16);
      }
    }
  }

  private playMarimbaNote(
    freq: number,
    time: number,
    dur: number,
    vol: number,
    sharpSynth: boolean
  ): void {
    if (!this.ctx || !this.musicGain) return;

    const osc = this.ctx.createOscillator();
    const harm = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const harmGain = this.ctx.createGain();

    osc.type = sharpSynth ? 'sawtooth' : 'triangle';
    harm.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    harm.frequency.setValueAtTime(freq * 2, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(sharpSynth ? 2400 : 1700, time);
    filter.frequency.exponentialRampToValueAtTime(420, time + dur);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    harmGain.gain.setValueAtTime(vol * 0.28, time);
    harmGain.gain.exponentialRampToValueAtTime(0.0001, time + dur * 0.45);

    osc.connect(filter);
    harm.connect(harmGain);
    harmGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);

    osc.start(time);
    harm.start(time);
    osc.stop(time + dur + 0.02);
    harm.stop(time + dur + 0.02);
  }

  private playHiHat(time: number, vol: number, dur: number): void {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(7500, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.musicGain);

    src.start(time, Math.random() * 1.2, dur + 0.02);
  }

  private playBassPulse(time: number, freq: number, dur: number, vol: number): void {
    if (!this.ctx || !this.musicGain) return;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(480, time);
    lp.frequency.exponentialRampToValueAtTime(140, time + dur);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.musicGain);

    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private playDarkPad(time: number, freq: number, dur: number, vol: number): void {
    if (!this.ctx || !this.musicGain) return;

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(freq * 1.006, time);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(380, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.35);
    gain.gain.linearRampToValueAtTime(vol * 0.7, time + dur * 0.75);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc1.connect(lp);
    osc2.connect(lp);
    lp.connect(gain);
    gain.connect(this.musicGain);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + dur + 0.03);
    osc2.stop(time + dur + 0.03);
  }

  private playSubKick(time: number, vol: number): void {
    if (!this.ctx || !this.musicGain) return;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, time);
    osc.frequency.exponentialRampToValueAtTime(36, time + 0.16);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);

    osc.connect(gain);
    gain.connect(this.musicGain);

    osc.start(time);
    osc.stop(time + 0.24);
  }

  private playSirenSwell(time: number, dur: number): void {
    if (!this.ctx || !this.musicGain) return;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(360, time);
    osc.frequency.linearRampToValueAtTime(540, time + dur * 0.48);
    osc.frequency.linearRampToValueAtTime(340, time + dur);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, time);
    bp.Q.value = 3.0;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.055, time + dur * 0.45);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(bp);
    bp.connect(gain);
    gain.connect(this.musicGain);

    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  private playDistantThunder(time: number): void {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(170, time);
    lp.frequency.exponentialRampToValueAtTime(55, time + 0.9);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.14, time + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.95);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.musicGain);
    src.start(time, 0, 1.0);
  }

  // ==================== FOLEY & EVENT SFX ====================

  public playJump(isDouble: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = isDouble ? 'triangle' : 'sine';
    const startFreq = isDouble ? 390 : 250;
    const endFreq = isDouble ? 780 : 520;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.13);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playSlide(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1500, now);
    bp.frequency.exponentialRampToValueAtTime(450, now + 0.16);
    bp.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now, 0.2, 0.2);
  }

  public playNetDash(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900, now);
    bp.frequency.exponentialRampToValueAtTime(3400, now + 0.08);
    bp.frequency.exponentialRampToValueAtTime(1100, now + 0.18);
    bp.Q.value = 2.0;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now, 0.1, 0.21);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.11);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.09, now);
    oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    osc.connect(oGain);
    oGain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playNetThrow(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Spinning golden lasso-net whoosh!
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.24);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.28);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.frequency.exponentialRampToValueAtTime(3600, now + 0.22);
    bp.Q.value = 1.8;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.2, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    src.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    src.start(now, 0.05, 0.28);
  }

  public playNetSnag(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // Satisfying metallic-golden snag + reel-in chime!
    const notes = [587.33, 880, 1174.66, 1318.51];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.24, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playMischiefSpark(type: TriggerType): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Cheeky high red-mischief sting
    const osc = this.ctx.createOscillator();
    osc.type = type === 'wire' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(type === 'fire' ? 780 : type === 'hydrant' ? 620 : type === 'brick' ? 320 : 1280, now);
    osc.frequency.exponentialRampToValueAtTime(type === 'brick' ? 120 : 1480, now + 0.14);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.2);

    // Distinct micro-disaster burst sound immediately on boop!
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(
      type === 'fire' ? 650 : type === 'hydrant' ? 1200 : type === 'brick' ? 280 : 2800,
      now
    );
    filt.Q.value = type === 'wire' ? 3.5 : 1.2;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.24, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    src.connect(filt);
    filt.connect(nGain);
    nGain.connect(this.sfxGain);
    src.start(now, Math.random() * 0.6, 0.34);
  }

  public playFix(streak: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const semitoneBoost = Math.min(streak - 1, 10);
    const mult = Math.pow(2, semitoneBoost / 12);
    const chord = [523.25 * mult, 659.25 * mult, 783.99 * mult];

    chord.forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.038;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.22, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);

      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  public playDisaster(type: TriggerType): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    if (type === 'fire') {
      // Roaring Wildfire Whoosh + Crackling Flame Ignition!
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(950, now);
      lp.frequency.exponentialRampToValueAtTime(280, now + 1.1);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.46, now + 0.09);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);
      src.connect(lp);
      lp.connect(gain);
      gain.connect(this.sfxGain);
      src.start(now, 0.1, 1.2);

      // Flame crackle pops
      for (let i = 0; i < 4; i++) {
        const t = now + i * 0.11;
        const pop = this.ctx.createOscillator();
        pop.type = 'sawtooth';
        pop.frequency.setValueAtTime(240 + i * 95, t);
        pop.frequency.exponentialRampToValueAtTime(70, t + 0.09);
        const pGain = this.ctx.createGain();
        pGain.gain.setValueAtTime(0.18, t);
        pGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
        pop.connect(pGain);
        pGain.connect(this.sfxGain);
        pop.start(t);
        pop.stop(t + 0.12);
      }
    } else if (type === 'hydrant') {
      // Rushing Flash Flood roar
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(320, now);
      bp.frequency.exponentialRampToValueAtTime(1250, now + 0.35);
      bp.frequency.exponentialRampToValueAtTime(420, now + 1.15);
      bp.Q.value = 0.9;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.45, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.sfxGain);
      src.start(now, 0, 1.3);
    } else if (type === 'brick') {
      // Seismic Earthquake Rumble
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(58, now);
      osc.frequency.linearRampToValueAtTime(36, now + 1.1);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(160, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.45, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 1.25);

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const nLp = this.ctx.createBiquadFilter();
      nLp.type = 'lowpass';
      nLp.frequency.setValueAtTime(320, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.32, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
      src.connect(nLp);
      nLp.connect(nGain);
      nGain.connect(this.sfxGain);
      src.start(now, 0.3, 1.05);
    } else {
      // Electric Crack + Thunder Boom (wire)
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1600, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.22);
      const oGain = this.ctx.createGain();
      oGain.gain.setValueAtTime(0.28, now);
      oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
      osc.connect(oGain);
      oGain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.27);

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1800, now + 0.06);
      lp.frequency.exponentialRampToValueAtTime(110, now + 1.15);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.42, now + 0.08);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
      src.connect(lp);
      lp.connect(nGain);
      nGain.connect(this.sfxGain);
      src.start(now, 0.1, 1.25);
    }
  }

  public playLightningStrike(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, now);
    bp.frequency.exponentialRampToValueAtTime(160, now + 0.38);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now, 0.2, 0.45);
  }

  public playHit(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.22);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  public playSpringJump(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.22);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.28);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  public playPowerUp(kind: PowerUpKind): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes =
      kind === 'speed'
        ? [440, 554.37, 659.25, 880, 1108.73]
        : kind === 'jump'
          ? [392, 523.25, 659.25, 783.99, 1046.5]
          : [523.25, 659.25, 783.99, 987.77, 1318.51];

    notes.forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.045;
      const osc = this.ctx.createOscillator();
      osc.type = kind === 'speed' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2600, t);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.2, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.27);
    });
  }

  public playShieldBlock(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [880, 1318.5].forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.03;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.25, t + 0.14);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);

      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.22);
    });
  }

  public playPitFall(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const fall = this.ctx.createOscillator();
    fall.type = 'sine';
    fall.frequency.setValueAtTime(640, now);
    fall.frequency.exponentialRampToValueAtTime(140, now + 0.24);

    const fGain = this.ctx.createGain();
    fGain.gain.setValueAtTime(0.22, now);
    fGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

    fall.connect(fGain);
    fGain.connect(this.sfxGain);
    fall.start(now);
    fall.stop(now + 0.28);

    const boing = this.ctx.createOscillator();
    boing.type = 'triangle';
    boing.frequency.setValueAtTime(200, now + 0.16);
    boing.frequency.exponentialRampToValueAtTime(520, now + 0.34);

    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, now + 0.16);
    bGain.gain.linearRampToValueAtTime(0.24, now + 0.19);
    bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

    boing.connect(bGain);
    bGain.connect(this.sfxGain);
    boing.start(now + 0.16);
    boing.stop(now + 0.4);
  }

  public playLevelClear(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.075;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.24, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);

      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  public playButterflyEscape(withZap: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const trill = [880, 1174.66, 1396.91, 1760];
    trill.forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.05;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.17);
    });

    if (withZap) {
      this.playDisaster('wire');
    }
  }

  public playCheekyDodge(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes = [987.77, 1318.51, 1046.5, 1567.98];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.05;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  public playGameOver(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes = [392.0, 369.99, 349.23, 293.66];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.16;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      if (i === 3) {
        osc.frequency.exponentialRampToValueAtTime(246.94, t + 0.42);
      }

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.22, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + (i === 3 ? 0.52 : 0.19));

      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.55);
    });
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public dispose(): void {
    this.stopScheduler();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
