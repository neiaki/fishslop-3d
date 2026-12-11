interface ToneOpts {
  freq: number;
  endFreq?: number;
  dur: number;
  type?: OscillatorType;
  vol?: number;
  delay?: number;
}

/**
 * Efek suara synth WebAudio — tanpa file audio sama sekali, jadi game tetap
 * jalan offline dan ringan. Context dibuat malas saat interaksi pertama.
 */
const MUTE_KEY = "fishslop-muted-v1";

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  muted = false;
  private lastCoinAt = 0;
  private lastGrowAt = 0;
  private lastJuvenileAt = 0;
  private lastDeniedAt = 0;

  constructor() {
    // Preferensi mute persisten antar sesi.
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === "1";
    } catch {
      // Storage tidak tersedia: mulai dengan suara menyala.
      this.muted = false;
    }
  }

  ensure(): void {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.4;
      this.master.connect(this.ctx.destination);
      // Satu buffer noise dipakai ulang untuk semua efek berbasis noise.
      const len = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      // Lapis mesin/propeller kontinu, gain mengikuti kecepatan sub (setEngine).
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = "sawtooth";
      this.engineOsc.frequency.value = 52;
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = "lowpass";
      this.engineFilter.frequency.value = 160;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(this.engineFilter).connect(this.engineGain).connect(this.master);
      this.engineOsc.start();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {
        // Resume ditolak browser; dicoba lagi pada gesture berikutnya.
      });
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    try {
      localStorage.setItem(MUTE_KEY, m ? "1" : "0");
    } catch {
      // abaikan bila storage tidak tersedia
    }
    if (this.master && this.ctx) {
      this.master.gain.setValueAtTime(m ? 0 : 0.4, this.ctx.currentTime);
    }
  }

  /** Volume & nada mesin mengikuti kecepatan sub (0..1). */
  setEngine(norm: number): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain || !this.engineFilter) return;
    const n = Math.min(1, Math.max(0, norm));
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(this.muted ? 0 : n * 0.055, t, 0.12);
    this.engineOsc.frequency.setTargetAtTime(52 + n * 95, t, 0.12);
    this.engineFilter.frequency.setTargetAtTime(160 + n * 260, t, 0.12);
  }

  private tone({ freq, endFreq, dur, type = "sine", vol = 0.5, delay = 0 }: ToneOpts): void {
    if (!this.ctx || !this.master || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = freq;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t0, Math.random() * 0.5, dur + 0.05);
  }

  /** Ding coin. Tier menaikkan nada; dibatasi 50ms antar bunyi agar tidak sumbang. */
  coin(tier: number): void {
    const now = performance.now();
    if (now - this.lastCoinAt < 50) return;
    this.lastCoinAt = now;
    const base = 740 + tier * 220;
    this.tone({ freq: base, dur: 0.12, type: "triangle", vol: 0.35 });
    this.tone({ freq: base * 1.5, dur: 0.18, type: "sine", vol: 0.3, delay: 0.05 });
  }

  dropPellet(): void {
    this.tone({ freq: 480 * (0.9 + Math.random() * 0.2), endFreq: 220, dur: 0.09, type: "triangle", vol: 0.25 });
  }

  eat(): void {
    this.tone({ freq: 620 * (0.92 + Math.random() * 0.16), endFreq: 900, dur: 0.06, type: "sine", vol: 0.12 });
  }

  growJuvenile(): void {
    const now = performance.now();
    if (now - this.lastJuvenileAt < 150) return;
    this.lastJuvenileAt = now;
    this.tone({ freq: 660, endFreq: 880, dur: 0.08, type: "triangle", vol: 0.16 });
  }

  grow(): void {
    const now = performance.now();
    if (now - this.lastGrowAt < 150) return;
    this.lastGrowAt = now;
    this.tone({ freq: 523, dur: 0.09, type: "triangle", vol: 0.25 });
    this.tone({ freq: 659, dur: 0.09, type: "triangle", vol: 0.25, delay: 0.07 });
    this.tone({ freq: 784, dur: 0.14, type: "triangle", vol: 0.25, delay: 0.14 });
  }

  laser(): void {
    this.tone({ freq: 1500 * (0.94 + Math.random() * 0.12), endFreq: 140, dur: 0.14, type: "sawtooth", vol: 0.22 });
    this.noise(0.1, 0.12, 4000);
  }

  /** Thud hitmarker — berbeda jelas dari suara tembakan meleset. */
  hit(): void {
    this.tone({ freq: 190, endFreq: 70, dur: 0.09, type: "square", vol: 0.3 });
    this.noise(0.06, 0.18, 1200);
  }

  explosion(): void {
    this.noise(0.5, 0.6, 500);
    this.tone({ freq: 160, endFreq: 40, dur: 0.5, type: "sine", vol: 0.6 });
  }

  alarm(): void {
    this.tone({ freq: 392, dur: 0.16, type: "square", vol: 0.18 });
    this.tone({ freq: 392, dur: 0.16, type: "square", vol: 0.18, delay: 0.2 });
    this.tone({ freq: 311, dur: 0.3, type: "square", vol: 0.18, delay: 0.4 });
  }

  gulp(): void {
    this.tone({ freq: 300, endFreq: 80, dur: 0.25, type: "sine", vol: 0.5 });
    this.tone({ freq: 500, endFreq: 120, dur: 0.2, type: "triangle", vol: 0.3, delay: 0.08 });
  }

  buy(): void {
    this.coin(1);
    this.tone({ freq: 1046, dur: 0.15, type: "triangle", vol: 0.2, delay: 0.09 });
  }

  denied(): void {
    const now = performance.now();
    if (now - this.lastDeniedAt < 180) return;
    this.lastDeniedAt = now;
    this.tone({ freq: 150, dur: 0.15, type: "square", vol: 0.2 });
  }

  eggReady(): void {
    [880, 1108, 1318, 1760].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.16, type: "sine", vol: 0.25, delay: i * 0.07 }),
    );
  }

  levelUp(): void {
    [523, 659, 784, 1046, 1318].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.22, type: "triangle", vol: 0.3, delay: i * 0.09 }),
    );
  }
}
