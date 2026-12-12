import * as THREE from "three";

/** Batas dalam akuarium (setengah ukuran). Lantai di y = 0. */
export const TANK = {
  // Diperbesar dari 30/18/22 agar ada ruang untuk gua peti di dinding kanan
  // dan tangki terasa seperti habitat, bukan akuarium meja.
  halfX: 38,
  halfZ: 23,
  height: 26,
} as const;

/** Bola tabrakan dekorasi (dipakai kamera pull-in, sub, dan ikan). */
export interface SphereCollider {
  center: THREE.Vector3;
  radius: number;
}

/** Kapasitas entitas bersama parser, pool, Game, dan buffer Rust (sumber tunggal). */
export const MAX_FISH_COUNT = 42;
export const MAX_FOOD_COUNT = 160;

/** Klamp posisi sebuah vektor di dalam tangki dengan margin dari dinding. */
export function clampToTank(pos: THREE.Vector3, margin: number): THREE.Vector3 {
  pos.x = THREE.MathUtils.clamp(pos.x, -TANK.halfX + margin, TANK.halfX - margin);
  pos.y = THREE.MathUtils.clamp(pos.y, margin, TANK.height - margin * 0.6);
  pos.z = THREE.MathUtils.clamp(pos.z, -TANK.halfZ + margin, TANK.halfZ - margin);
  return pos;
}

let radialTexCache: THREE.CanvasTexture | null = null;

/** Sprite radial lembut (plankton, halo lampu) — digambar prosedural sekali. */
export function radialSpriteTexture(): THREE.CanvasTexture {
  if (radialTexCache) return radialTexCache;
  if (typeof document === "undefined") {
    // Lingkungan test headless (bun): tekstur dummy cukup, tidak pernah di-upload.
    radialTexCache = new THREE.CanvasTexture(undefined as unknown as HTMLCanvasElement);
    return radialTexCache;
  }
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d");
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.4, "rgba(255,255,255,0.5)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  radialTexCache = new THREE.CanvasTexture(c);
  return radialTexCache;
}

/** Sprite halo aditif lembut (lampu, mata predator, lure) — satu pola di semua model. */
export function haloSprite(color: number, scale: number, opacity: number): THREE.Sprite {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: radialSpriteTexture(),
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  s.scale.setScalar(scale);
  return s;
}

/** RNG deterministik supaya dekorasi tangki selalu sama antar sesi. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Ekonomi & progresi — fungsi murni, bisa ditest tanpa browser (tests/).
// ---------------------------------------------------------------------------

export type FishKindId = "guppy" | "tetra" | "angel";

export interface FishKindDef {
  id: FishKindId;
  name: string;
  baseCost: number;
  coinValue: number;
  speed: number;
  size: number;
  /** Interval rata-rata antar coin yang dijatuhkan ikan dewasa (detik). */
  coinInterval: number;
  /**
   * Interval rata-rata antar kelahiran bayi (detik) untuk ikan dewasa —
   * guppy cepat seperti aslinya, angel lambat supaya bayi gratisnya tidak
   * merusak harga beli 600 coin. Bayi tetap harus makan untuk tumbuh.
   */
  breedInterval: number;
  palettes: number[];
  blurb: string;
}

export const FISH_KINDS: Record<FishKindId, FishKindDef> = {
  guppy: {
    id: "guppy",
    name: "Guppy",
    baseCost: 80,
    coinValue: 5,
    speed: 2.1,
    size: 0.8,
    coinInterval: 6,
    breedInterval: 15,
    palettes: [0xff8c42, 0xff5d8f, 0x4cc9f0, 0xf72585],
    blurb: "Kecil, murah, rajin menjatuhkan coin.",
  },
  tetra: {
    id: "tetra",
    name: "Neon Tetra",
    baseCost: 250,
    coinValue: 13,
    speed: 2.7,
    size: 0.8,
    coinInterval: 4.5,
    breedInterval: 35,
    palettes: [0x38bdf8, 0x818cf8, 0x22d3ee],
    blurb: "Gesit, neon menyala, coin lebih besar.",
  },
  angel: {
    id: "angel",
    name: "Angelfish",
    baseCost: 600,
    coinValue: 32,
    speed: 1.8,
    size: 1.35,
    coinInterval: 7,
    breedInterval: 70,
    palettes: [0xfacc15, 0xc084fc, 0xfb923c],
    blurb: "Anggun dan besar, coin paling bernilai.",
  },
};

/** Harga ikan naik sesuai jumlah ikan sejenis yang sudah dimiliki. */
export function fishCost(kind: FishKindId, ownedOfKind: number): number {
  return Math.round(FISH_KINDS[kind].baseCost * (1 + ownedOfKind * 0.3));
}

/**
 * Progres kuota setelah mengumpulkan coin. Saat egg sudah siap, coin tetap
 * masuk wallet tetapi TIDAK menumpuk kuota — mencegah pemain membank kuota
 * melewati beberapa level hanya dengan menahan egg.
 */
export function quotaAfterCollect(current: number, eggReady: boolean, value: number): number {
  return eggReady ? current : current + value;
}

/** Coin yang harus dikumpulkan dalam satu level (kurva Insaniquarium-ish). */
export function quotaForLevel(level: number): number {
  // Level di-clamp agar save tamper tidak menghasilkan kuota Infinity.
  const lv = Math.min(999, Math.max(1, Math.floor(level) || 1));
  return Math.round(75 * Math.pow(lv, 1.35));
}

/** Bonus coin saat naik level. */
export function levelBonus(level: number): number {
  return 40 * level;
}

/** Predator datang makin sering seiring naik level; lantai interval turun bertahap di level tinggi. */
export function predatorInterval(level: number, rand: number): number {
  const base =
    level <= 12 ? Math.max(14, 36 - level * 2.5) : Math.max(8, 14 - (level - 12) * 0.25);
  return base + rand * 14;
}

/** Coin awal untuk save baru/rusak — satu sumber untuk Game & parser. */
export const STARTER_COINS = 45;

/**
 * Tahap tumbuh ikan dari total "gigitan" makanan:
 * 0 = kecil, 1 = remaja, 2 = dewasa (mulai menjatuhkan coin).
 */
export function growthStage(bites: number): number {
  if (bites >= 8) return 2;
  if (bites >= 3) return 1;
  return 0;
}

export const STAGE_SCALE = [0.85, 1.0, 1.25] as const;

/**
 * Level ikan 1–5 dari total gigitan (ala upgrade Insaniquarium):
 * L1 bayi, L2 remaja, L3 dewasa, L4 tua (coin x1.5), L5 legendary (coin x2.5).
 */
export function fishLevel(bites: number): number {
  return bites >= 40 ? 5 : bites >= 20 ? 4 : bites >= 8 ? 3 : bites >= 3 ? 2 : 1;
}

export const LEVEL_SCALE_MULT = [1, 1, 1, 1.15, 1.3] as const;
export const LEVEL_COIN_MULT = [1, 1, 1, 1.5, 2.5] as const;

/**
 * Hanya ikan dewasa yang beranak (seperti Insaniquarium: bayi tidak
 * melahirkan). Jeda acak per kelahiran diambil dari breedInterval jenisnya
 * agar populasi tidak meledak serentak & tangki penuh tetap terasa langka.
 */
export function canBreed(stage: number): boolean {
  return stage >= 2;
}

/** Jeda sampai kelahiran berikutnya: breedInterval × (0,7–1,3). `rand` di-clamp 0–1. */
export function nextBreedDelay(kind: FishKindId, rand: number): number {
  const r = Number.isFinite(rand) ? Math.min(1, Math.max(0, rand)) : 0.5;
  return FISH_KINDS[kind].breedInterval * (0.7 + r * 0.6);
}

// ---------------------------------------------------------------------------
// Upgrade
// ---------------------------------------------------------------------------

export interface UpgradeDef {
  id: "food" | "engine" | "laser";
  name: string;
  /** Biaya menuju level berikutnya. Indeks = level saat ini. */
  costs: number[];
  describe: (level: number) => string;
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: "food",
    name: "Food Dropper",
    costs: [150, 400],
    describe: (l) => (l >= 2 ? "3 pellet sekali drop, pellet besar" : "2 pellet sekali drop"),
  },
  {
    id: "engine",
    name: "Engine Sub",
    costs: [200, 450],
    // Persentase mengikuti subSpeed: 7 -> 10 (+43%) -> 12 (+71%).
    describe: (l) => (l >= 2 ? "Mesin turbo: kecepatan maks +71%" : "Mesin upgrade: kecepatan maks +43%"),
  },
  {
    id: "laser",
    name: "Laser Zapper",
    costs: [500, 900],
    describe: (l) => (l >= 1 ? "Laser lebih cepat (cooldown -35%)" : "Tembak predator dengan klik kanan / G"),
  },
];

/** Pellet yang keluar per sekali drop, per level Food Dropper (1..3). */
export function pelletsPerDrop(foodLevel: number): number {
  return Math.min(3, Math.max(1, foodLevel));
}

/** Nilai gigitan tiap pellet — pellet lebih besar membuat ikan cepat tumbuh. */
export function pelletBites(foodLevel: number): number {
  return foodLevel >= 3 ? 2 : 1;
}

/** Kecepatan maks submarine per level engine. */
export function subSpeed(engineLevel: number): number {
  return engineLevel >= 3 ? 12 : engineLevel === 2 ? 10 : 7;
}

/** Cooldown antar-drop makanan per level Food Dropper (sumber tunggal). */
export function dropCooldown(foodLevel: number): number {
  return foodLevel >= 3 ? 0.24 : foodLevel === 2 ? 0.28 : 0.42;
}

/** Tier nilai coin (0 perak, 1 emas, 2 permata, 3 berlian) — sumber tunggal warna & nada. */
export function coinTier(value: number): number {
  // Am bang berlian 75: angelfish LEGENDARY polos (32×2,5=80) mencapai berlian.
  return value >= 75 ? 3 : value >= 25 ? 2 : value >= 10 ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Episode tangki, peristiwa tangki, bonus egg, dan prestasi (ide IDEAS.md)
// ---------------------------------------------------------------------------

/** Nama tema tangki per episode (10 level); urutan ini sama dengan World.setTheme. */
export const TANK_THEME_NAMES = ["Hutan Kelp", "Karang Senja", "Gua Biolume", "Istana Dalam"] as const;

/** Indeks tema untuk level tertentu: episode baru tiap 10 level, berputar 4 tema. */
export function themeIndexForLevel(level: number): number {
  const lv = Math.min(999, Math.max(1, Math.floor(level) || 1));
  return Math.floor((lv - 1) / 10) % TANK_THEME_NAMES.length;
}

export type TankEventId = "bloom" | "redtide" | "current" | "quake";

/** Pilih peristiwa tangki dari nilai acak 0..1 (murni, bisa ditest terpisah). */
export function tankEventForRand(rand: number): TankEventId {
  const r = Number.isFinite(rand) ? Math.min(0.999, Math.max(0, rand)) : 0;
  const ids: TankEventId[] = ["bloom", "redtide", "current", "quake"];
  return ids[Math.floor(r * ids.length)];
}

/** Bonus yang bisa dipilih dari layar bonus egg (pecahan egg ×3). */
export type BonusId = "ultrabait" | "beetoven" | "multishot" | "jackpot";

export const BONUS_DEFS: Record<BonusId, { name: string; desc: string }> = {
  ultrabait: { name: "Ultrabait ×3", desc: "Pellet emas (Q): ikan yang memakannya langsung naik tahap + coin besar" },
  beetoven: { name: "Beetoven", desc: "Kuda laut musik: pulsanya membuat ikan di sekitarnya tumbuh" },
  multishot: { name: "Multishot ×10", desc: "10 tembakan laser berikutnya memberi damage 2×" },
  jackpot: { name: "Jackpot 750", desc: "Langsung dapat 750 coin" },
};

/** Acak 3 bonus berbeda; Beetoven dikeluarkan dari pool bila sudah dimiliki. */
export function pickBonuses(ownBeetoven: boolean, rand: () => number): BonusId[] {
  const pool: BonusId[] = ["ultrabait", "multishot", "jackpot"];
  if (!ownBeetoven) pool.push("beetoven");
  // Fisher-Yates parsial dengan rand terinjeksi (deterministik saat ditest).
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rand() * (i + 1)));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, 3);
}

/** Isi peti gua bila tahap kedua beruntung. */
export type ChestRewardId = "gold" | "pearl" | "fragment" | "fish" | "ultrabait" | "jackpot";

interface ChestRoll {
  opened: boolean;
  filled: boolean;
  reward: ChestRewardId | null;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5;
}

/**
 * Dua tahap peluang peti gua (permintaan pemilik): tahap 1 — peti terbuka
 * atau hanya berguncang (50/50). Tahap 2 — bila terbuka, berisi atau kosong
 * (50/50). Isi ditentukan tahap ketiga (tabel hadiah di bawah).
 */
export function rollChest(openRand: number, fillRand: number, rewardRand: number): ChestRoll {
  if (clamp01(openRand) >= 0.5) return { opened: false, filled: false, reward: null };
  if (clamp01(fillRand) >= 0.5) return { opened: true, filled: false, reward: null };
  const r = clamp01(rewardRand);
  const reward: ChestRewardId =
    r < 0.3 ? "gold" : r < 0.5 ? "pearl" : r < 0.65 ? "fragment" : r < 0.8 ? "fish" : r < 0.9 ? "ultrabait" : "jackpot";
  return { opened: true, filled: true, reward };
}

/** Statistik seumur hidup untuk prestasi (persist di save). */
export interface LifetimeStats {
  babiesBorn: number;
  predatorsKilled: number;
  kingsKilled: number;
  goldenCaught: number;
  diamonds: number;
  eggs: number;
  ultrabaitEaten: number;
  krakenEscapes: number;
  prestiges: number;
  chestsOpened: number;
  chestsLooted: number;
}

export function defaultStats(): LifetimeStats {
  return {
    babiesBorn: 0,
    predatorsKilled: 0,
    kingsKilled: 0,
    goldenCaught: 0,
    diamonds: 0,
    eggs: 0,
    ultrabaitEaten: 0,
    krakenEscapes: 0,
    prestiges: 0,
    chestsOpened: 0,
    chestsLooted: 0,
  };
}

interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  stat: keyof LifetimeStats;
  threshold: number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "first-baby", name: "Kelahiran Pertama", desc: "Ikanmu melahirkan bayi pertamanya", stat: "babiesBorn", threshold: 1 },
  { id: "baby-25", name: "Keluarga Besar", desc: "25 bayi ikan lahir", stat: "babiesBorn", threshold: 25 },
  { id: "baby-100", name: "Tangki Bersalin", desc: "100 bayi ikan lahir", stat: "babiesBorn", threshold: 100 },
  { id: "first-kill", name: "Pemburu Predator", desc: "Kalahkan predator pertamamu", stat: "predatorsKilled", threshold: 1 },
  { id: "kills-10", name: "Predator Scourge", desc: "10 predator dikalahkan", stat: "predatorsKilled", threshold: 10 },
  { id: "king-slayer", name: "Penumbang Raja", desc: "Kalahkan King Gloop", stat: "kingsKilled", threshold: 1 },
  { id: "golden-1", name: "Sentuhan Emas", desc: "Tangap Guppy Emas pertamamu", stat: "goldenCaught", threshold: 1 },
  { id: "diamond-1", name: "Berlian Pertama", desc: "Kumpulkan coin berlian", stat: "diamonds", threshold: 1 },
  { id: "diamond-10", name: "Kolektor Berlian", desc: "10 coin berlian terkumpul", stat: "diamonds", threshold: 10 },
  { id: "eggs-5", name: "Pemecah Egg", desc: "Naik 5 level", stat: "eggs", threshold: 5 },
  { id: "eggs-25", name: "Veteran Tangki", desc: "Naik 25 level", stat: "eggs", threshold: 25 },
  { id: "ultra-1", name: "Cicipan Legendaris", desc: "Ikan memakan Ultrabait", stat: "ultrabaitEaten", threshold: 1 },
  { id: "kraken-1", name: "Lolos dari Kraken", desc: "Lolos dari cengkeraman kraken", stat: "krakenEscapes", threshold: 1 },
  { id: "prestige-1", name: "Kelahiran Kembali", desc: "Lakukan Prestige pertamamu", stat: "prestiges", threshold: 1 },
  { id: "chest-1", name: "Pembuka Peti", desc: "Peti gua terbuka untuk pertama kalinya", stat: "chestsOpened", threshold: 1 },
  { id: "chest-loot-5", name: "Pemburu Karun", desc: "5 kali peti gua terisi hadiah", stat: "chestsLooted", threshold: 5 },
];

/** ID prestasi yang baru terbuka dari statistik & daftar yang sudah dimiliki (murni). */
export function achievementsToUnlock(stats: LifetimeStats, unlocked: readonly string[]): string[] {
  const owned = new Set(unlocked);
  const out: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (!owned.has(a.id) && stats[a.stat] >= a.threshold) out.push(a.id);
  }
  return out;
}

/** Level maksimum tiap upgrade (dipakai internal oleh upgradeCost). */
function maxUpgradeLevel(id: UpgradeDef["id"]): number {
  return id === "laser" ? 2 : 3;
}

/** Biaya naik ke level berikutnya, null bila sudah MAX (sumber tunggal). */
export function upgradeCost(id: UpgradeDef["id"], level: number): number | null {
  if (level >= maxUpgradeLevel(id)) return null;
  const def = UPGRADES.find((u) => u.id === id);
  if (!def) return null;
  return def.costs[id === "laser" ? level : level - 1] ?? null;
}

/**
 * Urutan aksi shop 1–6 (sumber tunggal urutan): tiga ikan lalu tiga upgrade.
 * Handler Game, badge Hud (indexOf), dan teks bantuan mengikuti urutan ini;
 * menambah item di tengah daftar otomatis menggeser semua penomoran.
 */
export const SHOP_ORDER = ["guppy", "tetra", "angel", "food", "engine", "laser"] as const;

/** Urutan shortcut shop 1–6: tiga ikan lalu tiga upgrade (sumber tunggal). */
export const SHOP_DIGIT_KEYS = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"] as const;
export const SHOP_NUMPAD_KEYS = ["Numpad1", "Numpad2", "Numpad3", "Numpad4", "Numpad5", "Numpad6"] as const;

/** Preferensi gerak berkurang dari sistem operasi (untuk gate animasi WebGL). */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

// ---------------------------------------------------------------------------
// Parsing save — fungsi murni supaya bisa ditest tanpa browser.
// Semua field disanitasi di sini; Game hanya men-spawn dari hasil bersih.
// ---------------------------------------------------------------------------

interface ParsedSave {
  wadsworth: boolean;
  coins: number;
  level: number;
  quotaCur: number;
  foodLevel: number;
  engineLevel: number;
  laserLevel: number;
  fish: Array<{ kind: FishKindId; eaten: number; mutant: number }>;
  /** true bila field ada; false untuk save kosong yang sah (tanpa ikan). */
  fishFieldValid: boolean;
  eggReady: boolean;
  /** Pecahan egg menuju bonus (0–2; nilai 3 berarti bonus siap dibuka Game). */
  eggFragments: number;
  beetoven: boolean;
  ultrabait: number;
  multishotCharges: number;
  stats: LifetimeStats;
  achievements: string[];
  prestigeCount: number;
  /** Level King Gloop terakhir yang dikalahkan (anti-farm reload). */
  kingDefeatedLevel: number;
  /** Indeks ikan favorit pada array fish tersimpan, -1 = tidak ada. */
  favoriteIndex: number;
  /** Pilihan bonus yang belum dipilih (persist anti-reroll), null bila tidak ada. */
  bonusChoices: BonusId[] | null;
}

function sanitizeStats(v: unknown): LifetimeStats {
  const s = defaultStats();
  if (typeof v !== "object" || v === null || Array.isArray(v)) return s;
  const r = v as Record<string, unknown>;
  (Object.keys(s) as Array<keyof LifetimeStats>).forEach((k) => {
    s[k] = Math.min(1_000_000_000, Math.max(0, finiteInt(r[k], 0)));
  });
  return s;
}

function finiteInt(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : fallback;
}

/**
 * Parse + sanitasi string save. Mengembalikan null hanya bila JSON rusak
 * total, root bukan objek, atau versi tidak dikenal — field per-field yang
 * rusak diselamatkan dengan fallback/clamp, bukan membuang seluruh save.
 */
export function parseSaveData(raw: string | null): ParsedSave | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    // JSON rusak total: tidak ada yang bisa diselamatkan.
    return null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  if (d.v !== 1) return null;

  const level = Math.min(999, Math.max(1, finiteInt(d.level, 1)));
  const quotaNeed = quotaForLevel(level);
  // Margin overshoot: save sah saat telur siap dapat melebihi kuota sebesar
  // coin pemicu terakhir; kelebihan itu terbawa ke level berikut (collectEgg).
  const quotaCur = Math.min(quotaNeed + 1500, Math.max(0, finiteInt(d.quotaCur, 0)));

  const fishFieldValid = Array.isArray(d.fish);
  const fish: ParsedSave["fish"] = [];
  if (fishFieldValid) {
    for (const entry of d.fish as unknown[]) {
      const kind =
        typeof entry === "string"
          ? entry
          : entry && typeof entry === "object"
            ? (entry as { kind?: unknown }).kind
            : undefined;
      if (kind !== "guppy" && kind !== "tetra" && kind !== "angel") continue;
      const eatenRaw =
        entry && typeof entry === "object" ? finiteInt((entry as { eaten?: unknown }).eaten, 0) : 0;
      const mutantRaw =
        entry && typeof entry === "object" ? finiteInt((entry as { mutant?: unknown }).mutant, 0) : 0;
      fish.push({
        kind,
        eaten: Math.min(9999, Math.max(0, eatenRaw)),
        mutant: Math.min(2, Math.max(0, mutantRaw)),
      });
      if (fish.length >= MAX_FISH_COUNT) break;
    }
  }

  return {
    coins: Math.min(10_000_000, Math.max(0, finiteInt(d.coins, STARTER_COINS))),
    level,
    quotaCur,
    foodLevel: Math.min(3, Math.max(1, finiteInt(d.foodLevel, 1))),
    engineLevel: Math.min(3, Math.max(1, finiteInt(d.engineLevel, 1))),
    laserLevel: Math.min(2, Math.max(0, finiteInt(d.laserLevel, 0))),
    fish,
    fishFieldValid,
    // Egg dipulihkan bila tersimpan true (ketat) ATAU kuota sudah penuh
    // (migrasi save lama tanpa field eggReady).
    eggReady: d.eggReady === true || quotaCur >= quotaNeed,
    // Fitur pasca-panel: semua disanitasi per-field, default aman untuk save lama.
    eggFragments: Math.min(3, Math.max(0, finiteInt(d.eggFragments, 0))),
    beetoven: d.beetoven === true,
    ultrabait: Math.min(30, Math.max(0, finiteInt(d.ultrabait, 0))),
    multishotCharges: Math.min(30, Math.max(0, finiteInt(d.multishotCharges, 0))),
    stats: sanitizeStats(d.stats),
    achievements: Array.isArray(d.achievements)
      ? [...new Set((d.achievements as unknown[]).filter(
          (a): a is string => typeof a === "string" && ACHIEVEMENTS.some((def) => def.id === a),
        ))]
      : [],
    prestigeCount: Math.min(50, Math.max(0, finiteInt(d.prestigeCount, 0))),
    // Save lama tanpa field anti-farm: anggap King level ini sudah pernah
    // dikalahkan bila tepat berada di kelipatan 10 (tidak memberi King gratis kedua).
    kingDefeatedLevel: Math.min(
      999,
      Math.max(0, finiteInt(d.kingDefeatedLevel, level % 10 === 0 ? level : 0)),
    ),
    bonusChoices: (() => {
      if (!Array.isArray(d.bonusChoices)) return null;
      const valid: BonusId[] = [];
      for (const c of d.bonusChoices as unknown[]) {
        if (
          (c === "ultrabait" || c === "beetoven" || c === "multishot" || c === "jackpot") &&
          !valid.includes(c)
        ) {
          valid.push(c);
        }
        if (valid.length >= 3) break;
      }
      return valid.length > 0 ? valid : null;
    })(),
    favoriteIndex: Math.min(MAX_FISH_COUNT - 1, Math.max(-1, finiteInt(d.favoriteIndex, -1))),
    // Wadsworth kini bawaan permanen (tidak pernah dicabut), jadi nilai tersimpan
    // lama apa pun dimigrasi menjadi dimiliki — field tetap ditulis save() untuk
    // kompatibilitas pembaca lama dan kemungkinan fitur masa depan.
    wadsworth: true,
  };
}

// ---------------------------------------------------------------------------
// Kontrak antar-modul (dipakai Fish & Effects agar tidak saling import)
// ---------------------------------------------------------------------------

export interface FoodItem {
  position: THREE.Vector3;
  active: boolean;
  /** Gigitan yang diberikan ke ikan yang memakannya. */
  bites: number;
  /** True untuk Ultrabait: satu gigitan besar (bites 8) + coin bonus dari Fish. */
  ultra?: boolean;
}

export interface CoinItem {
  position: THREE.Vector3;
  active: boolean;
  value: number;
}
