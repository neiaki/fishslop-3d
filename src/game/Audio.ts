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
  private ambienceSrc: AudioBufferSourceNode | null = null;
  private ambienceFilter: BiquadFilterNode | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceLfo: OscillatorNode | null = null;
  private ambienceLfoGain: GainNode | null = null;
  muted = false;
  private lastCoinAt = 0;
  private coinComboCount = 0;
  private lastCoinComboAt = 0;
  private lastGrowlAt = 0;
  private lastHeartbeatAt = 0;
  private lastGrowAt = 0;
  private lastJuvenileAt = 0;
  private lastBirthAt = 0;
  private lastDeniedAt = 0;
  private lastBonusAt = 0;
  private lastGoldenCatchAt = 0;
  private lastDiamondAt = 0;
  private lastAchievementAt = 0;
  private lastPrestigeAt = 0;
  private lastKrakenGrabAt = 0;
  private lastKrakenEscapeAt = 0;
  private lastQuakeAt = 0;
  private lastBloomAt = 0;
  private lastRedTideAt = 0;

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
      // Ambience bawah air kontinu: loop noise yang sama lewat lowpass rendah
      // supaya terasa seperti air, bukan desis. LFO lambat menaik-turunkan
      // gain pelan-pelan agar tidak monoton. Node dibuat sekali di sini
      // (bukan per-frame); masuk ke master sehingga ikut 0 saat muted.
      if (this.noiseBuffer) {
        this.ambienceSrc = this.ctx.createBufferSource();
        this.ambienceSrc.buffer = this.noiseBuffer;
        this.ambienceSrc.loop = true;
        this.ambienceFilter = this.ctx.createBiquadFilter();
        this.ambienceFilter.type = "lowpass";
        this.ambienceFilter.frequency.value = 380;
        this.ambienceGain = this.ctx.createGain();
        this.ambienceGain.gain.value = 0.035;
        this.ambienceLfo = this.ctx.createOscillator();
        this.ambienceLfo.type = "sine";
        this.ambienceLfo.frequency.value = 0.08;
        this.ambienceLfoGain = this.ctx.createGain();
        this.ambienceLfoGain.gain.value = 0.012;
        this.ambienceSrc.connect(this.ambienceFilter).connect(this.ambienceGain).connect(this.master);
        this.ambienceLfo.connect(this.ambienceLfoGain).connect(this.ambienceGain.gain);
        this.ambienceSrc.start();
        this.ambienceLfo.start();
      }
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

  private lastEngineNorm = -1;
  private lastEngineMuted = false;
  private lastAmbienceLevel = -1;

  /** Volume & nada mesin mengikuti kecepatan sub (0..1). */
  setEngine(norm: number): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain || !this.engineFilter) return;
    const n = Math.min(1, Math.max(0, norm));
    // Dipanggil tiap step: lewati event timeline bila nilai praktis sama
    // (audio param sudah menghaluskan ke target sebelumnya).
    if (Math.abs(n - this.lastEngineNorm) < 0.02 && this.muted === this.lastEngineMuted) return;
    this.lastEngineNorm = n;
    this.lastEngineMuted = this.muted;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(this.muted ? 0 : n * 0.055, t, 0.12);
    this.engineOsc.frequency.setTargetAtTime(52 + n * 95, t, 0.12);
    this.engineFilter.frequency.setTargetAtTime(160 + n * 260, t, 0.12);
  }

  /** Level ambience bawah air 0..1 (0 = senyap saat pause/hidden). */
  setAmbience(level: number): void {
    if (!this.ctx || !this.ambienceGain || !this.ambienceLfoGain) return;
    const n = Math.min(1, Math.max(0, level));
    if (Math.abs(n - this.lastAmbienceLevel) < 0.02) return;
    this.lastAmbienceLevel = n;
    const t = this.ctx.currentTime;
    this.ambienceGain.gain.setTargetAtTime(0.035 * n, t, 0.25);
    this.ambienceLfoGain.gain.setTargetAtTime(0.012 * n, t, 0.25);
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

  /**
   * Ding coin. Tier menaikkan nada; dibatasi 50ms antar bunyi agar tidak sumbang.
   * Coin yang dikumpulkan beruntun dalam <1,2 dtk menaikkan nada bertingkat
   * (ladder, maks +32% pada combo ke-8) supaya rentetan terasa makin seru.
   */
  coin(tier: number): void {
    const now = performance.now();
    if (now - this.lastCoinAt < 50) return;
    this.lastCoinAt = now;
    if (now - this.lastCoinComboAt < 1200) {
      this.coinComboCount++;
    } else {
      this.coinComboCount = 0;
    }
    this.lastCoinComboAt = now;
    const ladder = 1 + Math.min(this.coinComboCount, 8) * 0.04;
    const base = (740 + tier * 220) * ladder;
    this.tone({ freq: base, dur: 0.12, type: "triangle", vol: 0.35 });
    this.tone({ freq: base * 1.5, dur: 0.18, type: "sine", vol: 0.3, delay: 0.05 });
  }

  dropPellet(): void {
    this.tone({ freq: 480 * (0.9 + Math.random() * 0.2), endFreq: 220, dur: 0.09, type: "triangle", vol: 0.25 });
  }

  /**
   * Bunyi gigitan. `stage` opsional (0 bayi, 1 remaja, 2 dewasa — sama
   * seperti growthStage): bayi sedikit lebih tinggi/lembut, dewasa sedikit
   * lebih rendah. Default 1 membuat panggilan lama eat() tetap kompatibel.
   */
  eat(stage = 1): void {
    const s = Number.isFinite(stage) ? Math.min(2, Math.max(0, Math.round(stage))) : 1;
    const stagePitch = 1.12 - s * 0.1;
    const stageVol = 0.1 + s * 0.02;
    this.tone({
      freq: 620 * (0.92 + Math.random() * 0.16) * stagePitch,
      endFreq: 900 * stagePitch,
      dur: 0.06,
      type: "sine",
      vol: stageVol,
    });
  }

  growJuvenile(): void {
    const now = performance.now();
    if (now - this.lastJuvenileAt < 150) return;
    this.lastJuvenileAt = now;
    this.tone({ freq: 660, endFreq: 880, dur: 0.08, type: "triangle", vol: 0.16 });
  }

  /** Ciup kecil dua nada saat bayi ikan lahir (di-throttle seperti grow). */
  birth(): void {
    const now = performance.now();
    if (now - this.lastBirthAt < 200) return;
    this.lastBirthAt = now;
    this.tone({ freq: 880, endFreq: 1175, dur: 0.07, type: "sine", vol: 0.16 });
    this.tone({ freq: 1175, endFreq: 1568, dur: 0.09, type: "sine", vol: 0.14, delay: 0.06 });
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

  /**
   * Sting kedatangan predator yang mencekam: drone sawtooth rendah detuned
   * (beat lambat yang tidak nyaman) + tritone dissonan + motif turun minor.
   */
  alarm(): void {
    this.tone({ freq: 55, dur: 1.1, type: "sawtooth", vol: 0.16 });
    this.tone({ freq: 58.3, dur: 1.1, type: "sawtooth", vol: 0.12 });
    this.tone({ freq: 466, dur: 0.5, type: "square", vol: 0.12, delay: 0.05 });
    this.tone({ freq: 392, dur: 0.18, type: "square", vol: 0.16 });
    this.tone({ freq: 392, dur: 0.18, type: "square", vol: 0.16, delay: 0.22 });
    this.tone({ freq: 311, dur: 0.45, type: "square", vol: 0.18, delay: 0.45 });
    this.noise(0.7, 0.06, 300);
  }

  /** Whoosh portal terbuka: sapuan nada naik + napas noise — dipanggil saat predator muncul. */
  portalSpawn(): void {
    this.tone({ freq: 180, endFreq: 900, dur: 0.5, type: "sine", vol: 0.15 });
    this.tone({ freq: 1100, endFreq: 2200, dur: 0.3, type: "sine", vol: 0.08, delay: 0.1 });
    this.noise(0.5, 0.14, 900);
  }

  /** Jeritan pendek saat ikan dimakan predator. */
  screech(): void {
    this.tone({ freq: 900, endFreq: 120, dur: 0.35, type: "sawtooth", vol: 0.2 });
    this.tone({ freq: 1244, endFreq: 300, dur: 0.3, type: "sine", vol: 0.1, delay: 0.03 });
  }

  /** Detak jantung rendah saat predator dekat; throttle internal 300ms. */
  heartbeat(intensity = 1): void {
    if (!this.ctx || !this.master || this.muted) return;
    const now = performance.now();
    if (now - this.lastHeartbeatAt < 300) return;
    this.lastHeartbeatAt = now;
    const n = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 1;
    this.tone({ freq: 58, endFreq: 40, dur: 0.12, type: "sine", vol: 0.3 * n });
    this.tone({ freq: 52, endFreq: 38, dur: 0.1, type: "sine", vol: 0.22 * n, delay: 0.16 });
  }

  gulp(): void {
    this.tone({ freq: 300, endFreq: 80, dur: 0.25, type: "sine", vol: 0.5 });
    this.tone({ freq: 500, endFreq: 120, dur: 0.2, type: "triangle", vol: 0.3, delay: 0.08 });
  }

  /**
   * Geraman predator saat dekat (intensity 0..1, makin dekat makin besar).
   * Sawtooth rendah 60-90Hz dengan wobble plus noise lemah, ~0,35 dtk.
   * Throttle internal 280ms agar panggilan per-frame dari pemanggil tidak
   * menumpuk suara; diabaikan bila muted / ctx belum dibuat (belum ada gesture).
   */
  growl(intensity = 1): void {
    if (!this.ctx || !this.master || this.muted) return;
    const now = performance.now();
    if (now - this.lastGrowlAt < 280) return;
    this.lastGrowlAt = now;
    const n = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 1;
    const t0 = this.ctx.currentTime;
    const dur = 0.35;
    const baseFreq = 60 + n * 30;
    const osc = this.ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(baseFreq * 1.08, t0);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.92, t0 + dur);
    // Wobble: LFO lewat GainNode ke parameter frekuensi, jadi nada bergetar organik.
    const wobble = this.ctx.createOscillator();
    wobble.type = "sine";
    wobble.frequency.value = 9;
    const wobbleGain = this.ctx.createGain();
    wobbleGain.gain.value = 5 + n * 4;
    wobble.connect(wobbleGain).connect(osc.frequency);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14 + n * 0.22, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
    wobble.start(t0);
    wobble.stop(t0 + dur + 0.02);
    this.noise(dur, 0.04 + n * 0.06, 380);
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
    // Sparkle penutup: dua nada sine tinggi berdenyut setelah arpeggio dasar,
    // tanpa mengubah timing nada-nada di atasnya.
    this.tone({ freq: 2093, dur: 0.28, type: "sine", vol: 0.12, delay: 0.42 });
    this.tone({ freq: 2637, dur: 0.34, type: "sine", vol: 0.1, delay: 0.5 });
  }

  /** Arpeggio naik ceria untuk bonus sekali-pungut; throttle 300ms agar bonus beruntun tidak menumpuk. */
  bonus(): void {
    const now = performance.now();
    if (now - this.lastBonusAt < 300) return;
    this.lastBonusAt = now;
    [587, 740, 880, 1175].forEach((f, i) =>
      this.tone({ freq: f, dur: i === 3 ? 0.22 : 0.13, type: "triangle", vol: 0.24, delay: i * 0.055 }),
    );
  }

  /** Rangkaian ping coin cepat naik untuk tangkapan emas; lebih rapat dari coin() supaya terasa seperti panen kilat. */
  goldenCatch(): void {
    const now = performance.now();
    if (now - this.lastGoldenCatchAt < 250) return;
    this.lastGoldenCatchAt = now;
    [988, 1175, 1319, 1760, 2093].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.12, type: "triangle", vol: 0.26, delay: i * 0.045 }),
    );
  }

  /** Ping tinggi jernih untuk coin berlian: sine decay panjang + harmonik lembut, bukan triangle coin biasa. */
  diamond(): void {
    const now = performance.now();
    if (now - this.lastDiamondAt < 150) return;
    this.lastDiamondAt = now;
    this.tone({ freq: 2637, endFreq: 2349, dur: 0.4, type: "sine", vol: 0.28 });
    this.tone({ freq: 3951, dur: 0.25, type: "sine", vol: 0.1, delay: 0.02 });
  }

  /** Dua nada hangat untuk pencapaian: nada kedua lebih panjang supaya terasa "terkunci", bukan sekadar bunyi naik biasa. */
  achievement(): void {
    const now = performance.now();
    if (now - this.lastAchievementAt < 600) return;
    this.lastAchievementAt = now;
    this.tone({ freq: 392, dur: 0.35, type: "triangle", vol: 0.24 });
    this.tone({ freq: 523, dur: 0.5, type: "triangle", vol: 0.24, delay: 0.16 });
  }

  /** Fanfare singkat empat nada untuk prestige: tiga nada pendek menanjak lalu nada terakhir ditahan panjang. */
  prestige(): void {
    const now = performance.now();
    if (now - this.lastPrestigeAt < 900) return;
    this.lastPrestigeAt = now;
    [440, 554, 659, 880].forEach((f, i) =>
      this.tone({ freq: f, dur: i === 3 ? 0.5 : 0.14, type: "triangle", vol: 0.3, delay: i * 0.09 }),
    );
  }

  /** Sapuan rendah mengancam saat kraken menyambar: dua sawtooth detuned menyapu turun seperti ditarik ke dalam. */
  krakenGrab(): void {
    const now = performance.now();
    if (now - this.lastKrakenGrabAt < 700) return;
    this.lastKrakenGrabAt = now;
    this.tone({ freq: 165, endFreq: 45, dur: 0.7, type: "sawtooth", vol: 0.32 });
    this.tone({ freq: 174, endFreq: 48, dur: 0.7, type: "sawtooth", vol: 0.2, delay: 0.03 });
    this.noise(0.7, 0.14, 300);
  }

  /** Sapuan naik lega saat lolos dari kraken: cerminan krakenGrab() tapi sine lembut naik oktaf. */
  krakenEscape(): void {
    const now = performance.now();
    if (now - this.lastKrakenEscapeAt < 700) return;
    this.lastKrakenEscapeAt = now;
    this.tone({ freq: 220, endFreq: 880, dur: 0.5, type: "sine", vol: 0.26 });
    this.tone({ freq: 330, endFreq: 1320, dur: 0.45, type: "triangle", vol: 0.12, delay: 0.05 });
    this.noise(0.4, 0.07, 1200);
  }

  /** Rumble gempa: noise lowpass sangat rendah + sine sub yang tenggelam; throttle panjang karena durasinya hampir 1 dtk. */
  quake(): void {
    const now = performance.now();
    if (now - this.lastQuakeAt < 800) return;
    this.lastQuakeAt = now;
    this.noise(0.9, 0.5, 110);
    this.tone({ freq: 55, endFreq: 28, dur: 0.9, type: "sine", vol: 0.5 });
  }

  /** Pad lembut dua nada untuk bloom: triangle panjang pelan supaya mekar terasa, bukan sting sesaat. */
  bloom(): void {
    const now = performance.now();
    if (now - this.lastBloomAt < 700) return;
    this.lastBloomAt = now;
    this.tone({ freq: 262, dur: 1.2, type: "triangle", vol: 0.13 });
    this.tone({ freq: 330, dur: 1.2, type: "triangle", vol: 0.11, delay: 0.08 });
  }

  /**
   * Sting pendek lebih gelap dari alarm(): cluster semitone 220/233Hz +
   * pulse sawtooth rendah, selesai ~0,4 dtk. Sengaja tidak meniru drone
   * 1,1 dtk + motif turun minor milik alarm() supaya keduanya bisa
   * dipakai berurutan tanpa terasa seperti panggilan yang sama.
   */
  redTide(): void {
    const now = performance.now();
    if (now - this.lastRedTideAt < 500) return;
    this.lastRedTideAt = now;
    this.tone({ freq: 220, dur: 0.32, type: "triangle", vol: 0.22 });
    this.tone({ freq: 233, dur: 0.32, type: "triangle", vol: 0.2 });
    this.tone({ freq: 65, endFreq: 41, dur: 0.4, type: "sawtooth", vol: 0.2 });
  }
}
