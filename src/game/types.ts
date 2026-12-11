import * as THREE from "three";

/** Batas dalam akuarium (setengah ukuran). Lantai di y = 0. */
export const TANK = {
  halfX: 30,
  halfZ: 18,
  height: 22,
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

/** Tier nilai coin (0 perak, 1 emas, 2 permata) — sumber tunggal warna & nada. */
export function coinTier(value: number): number {
  return value >= 25 ? 2 : value >= 10 ? 1 : 0;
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
  fish: Array<{ kind: FishKindId; eaten: number }>;
  /** true bila field ada; false untuk save kosong yang sah (tanpa ikan). */
  fishFieldValid: boolean;
  eggReady: boolean;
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
      fish.push({ kind, eaten: Math.min(9999, Math.max(0, eatenRaw)) });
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
}

export interface CoinItem {
  position: THREE.Vector3;
  active: boolean;
  value: number;
}
