import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { Fish, type FishContext } from "../src/game/Fish";
import {
  achievementsToUnlock,
  BONUS_DEFS,
  coinTier,
  defaultStats,
  mulberry32,
  parseSaveData,
  pickBonuses,
  rollChest,
  tankEventForRand,
  TANK_THEME_NAMES,
  themeIndexForLevel,
  type FoodItem,
} from "../src/game/types";

// Test fitur IDEAS: fungsi murni types.ts (tema, event, bonus, prestasi,
// field save baru) dan tambahan state-only Fish (mutan, gainBites,
// reduceBreedCd, eatMult). Kontraknya datang dari pusat; test ini menjadi
// pengaman regresi supaya perilaku itu tidak berubah diam-diam.

function makeFood(pos: THREE.Vector3): FoodItem {
  return { position: pos.clone(), active: true, bites: 1 };
}

function ctx(foods: FoodItem[]): FishContext {
  return {
    foods,
    predatorPos: null,
    onEat: () => undefined,
    onGrow: () => undefined,
    onCoin: () => undefined,
  };
}

// CoinCd awal ikan dewasa acak 3-7 detik, jadi 10 detik sim cukup untuk
// dijamin menjatuhkan minimal satu coin (pola sama dengan tests/fish.test.ts).
function collectCoinValues(fish: Fish): number[] {
  const values: number[] = [];
  const cctx: FishContext = {
    ...ctx([]),
    onCoin: (_pos, value) => {
      values.push(value);
    },
  };
  for (let i = 0; i < 200; i++) fish.update(0.05, i * 0.05, cctx); // 10 detik sim
  return values;
}

describe("coinTier", () => {
  // Kenapa: tier menentukan warna/nada coin; batas 10/25/75 harus tepat
  // (75 dipilih supaya angelfish LEGENDARY polos 32×2,5=80 mencapai berlian).
  test("ambang tier: perak, emas, permata, berlian", () => {
    expect(coinTier(5)).toBe(0);
    expect(coinTier(10)).toBe(1);
    expect(coinTier(25)).toBe(2);
    expect(coinTier(74)).toBe(2);
    expect(coinTier(75)).toBe(3);
    expect(coinTier(80)).toBe(3); // angelfish L5 polos
    expect(coinTier(150)).toBe(3);
    expect(coinTier(1000)).toBe(3);
  });
});

describe("themeIndexForLevel", () => {
  // Kenapa: episode berganti tiap 10 level dan berputar; level liar tidak
  // boleh menghasilkan indeks di luar 4 tema.
  test("episode 10 level berputar 0-3 lalu kembali ke 0", () => {
    expect(TANK_THEME_NAMES).toHaveLength(4);
    expect(themeIndexForLevel(1)).toBe(0);
    expect(themeIndexForLevel(10)).toBe(0);
    expect(themeIndexForLevel(11)).toBe(1);
    expect(themeIndexForLevel(21)).toBe(2);
    expect(themeIndexForLevel(31)).toBe(3);
    expect(themeIndexForLevel(41)).toBe(0);
  });

  test("level 0 ter-clamp dan level sangat besar tetap aman di 0..3", () => {
    expect(themeIndexForLevel(0)).toBe(0);
    const idx = themeIndexForLevel(9999);
    expect(Number.isInteger(idx)).toBe(true);
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(idx).toBeLessThanOrEqual(3);
  });
});

describe("tankEventForRand", () => {
  // Kenapa: kuarter rentang 0..1 harus memetakan ke empat event berurutan.
  test("kuarter 0..1 memilih bloom/redtide/current/quake", () => {
    expect(tankEventForRand(0)).toBe("bloom");
    expect(tankEventForRand(0.25)).toBe("redtide");
    expect(tankEventForRand(0.5)).toBe("current");
    expect(tankEventForRand(0.99)).toBe("quake");
  });

  // Kenapa: rand dari luar rentang (mis. bug pemanggil) di-clamp, bukan throw.
  test("rand di luar rentang ter-clamp tanpa throw", () => {
    expect(() => tankEventForRand(5)).not.toThrow();
    expect(tankEventForRand(5)).toBe("quake");
  });
});

describe("pickBonuses", () => {
  // Kenapa: layar bonus harus selalu menawarkan 3 pilihan berbeda yang valid.
  test("selalu 3 bonus unik dan dikenal BONUS_DEFS untuk berbagai seed", () => {
    for (let seed = 1; seed <= 20; seed++) {
      for (const owned of [true, false]) {
        const picked = pickBonuses(owned, mulberry32(seed));
        expect(picked).toHaveLength(3);
        expect(new Set(picked).size).toBe(3);
        for (const id of picked) expect(BONUS_DEFS[id]).toBeDefined();
      }
    }
  });

  // Kenapa: rand terinjeksi membuat pilihan bisa direproduksi dalam test.
  test("deterministik: seed yang sama menghasilkan pilihan yang sama", () => {
    const a = pickBonuses(false, mulberry32(42));
    const b = pickBonuses(false, mulberry32(42));
    expect(a).toEqual(b);
  });

  // Kenapa: Beetoven adalah bonus kepemilikan; yang sudah punya tidak boleh
  // ditawari lagi (pool-nya tinggal 3 bonus lain).
  test("sudah memiliki beetoven -> beetoven tidak pernah muncul", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const picked = pickBonuses(true, mulberry32(seed));
      expect(picked).not.toContain("beetoven");
      expect([...picked].sort()).toEqual(["jackpot", "multishot", "ultrabait"]);
    }
  });

  // Kenapa: belum memiliki beetoven -> ia masuk pool 4 yang diacak lalu
  // di-slice 3, jadi ia muncul di sebagian (bukan semua) run.
  test("belum memiliki beetoven -> beetoven muncul di sebagian run", () => {
    let withBeetoven = 0;
    const total = 50;
    for (let seed = 1; seed <= total; seed++) {
      if (pickBonuses(false, mulberry32(seed)).includes("beetoven")) withBeetoven++;
    }
    expect(withBeetoven).toBeGreaterThan(0);
    expect(withBeetoven).toBeLessThan(total);
  });
});

describe("achievementsToUnlock", () => {
  // Kenapa: pemain baru tidak boleh langsung dibanjiri prestasi.
  test("stats default -> belum ada yang terbuka", () => {
    expect(achievementsToUnlock(defaultStats(), [])).toEqual([]);
  });

  // Kenapa: ambang pertama babiesBorn=1 harus membuka first-baby.
  test("babiesBorn pertama membuka first-baby", () => {
    const stats = { ...defaultStats(), babiesBorn: 1 };
    expect(achievementsToUnlock(stats, [])).toEqual(["first-baby"]);
  });

  // Kenapa: prestasi yang sudah dimiliki tidak dibuka/di-serve dua kali.
  test("ID yang sudah dimiliki tidak diulang", () => {
    const stats = { ...defaultStats(), babiesBorn: 1 };
    expect(achievementsToUnlock(stats, ["first-baby"])).toEqual([]);
  });
});

describe("parseSaveData field baru", () => {
  // Kenapa: satu save lengkap harus pulih utuh, dan achievements yang
  // palsu/duplikat dari save yang diubah pemain harus dibuang.
  test("semua field baru ter-parse dan ter-sanitasi", () => {
    const p = parseSaveData(
      JSON.stringify({
        v: 1,
        coins: 10,
        level: 2,
        quotaCur: 0,
        foodLevel: 1,
        engineLevel: 1,
        laserLevel: 0,
        fish: [],
        eggFragments: 2,
        beetoven: true,
        ultrabait: 5,
        multishotCharges: 3,
        stats: { babiesBorn: 7 },
        achievements: ["first-baby", "palsu", "first-baby"],
        prestigeCount: 2,
      }),
    );
    expect(p).not.toBeNull();
    expect(p!.coins).toBe(10);
    expect(p!.level).toBe(2);
    expect(p!.quotaCur).toBe(0);
    expect(p!.foodLevel).toBe(1);
    expect(p!.engineLevel).toBe(1);
    expect(p!.laserLevel).toBe(0);
    expect(p!.fish).toEqual([]);
    expect(p!.eggFragments).toBe(2);
    expect(p!.beetoven).toBe(true);
    expect(p!.ultrabait).toBe(5);
    expect(p!.multishotCharges).toBe(3);
    expect(p!.stats).toEqual({ ...defaultStats(), babiesBorn: 7 });
    expect(p!.achievements).toEqual(["first-baby"]);
    expect(p!.prestigeCount).toBe(2);
  });

  // Kenapa: save lama tanpa field baru harus dimigrasi ke default aman,
  // bukan dianggap korup atau menghasilkan undefined.
  test("save tanpa field baru -> default 0/false/[]/stats nol", () => {
    const p = parseSaveData(
      JSON.stringify({
        v: 1,
        coins: 10,
        level: 2,
        quotaCur: 0,
        foodLevel: 1,
        engineLevel: 1,
        laserLevel: 0,
        fish: [],
      }),
    );
    expect(p).not.toBeNull();
    expect(p!.eggFragments).toBe(0);
    expect(p!.beetoven).toBe(false);
    expect(p!.ultrabait).toBe(0);
    expect(p!.multishotCharges).toBe(0);
    expect(p!.stats).toEqual(defaultStats());
    expect(p!.achievements).toEqual([]);
    expect(p!.prestigeCount).toBe(0);
  });

  // Kenapa: nilai liar dari save rusak/utak-atik harus di-clamp ke rentang
  // sah (fragments maks 3, ultrabait & stats tidak boleh negatif).
  test("clamp field baru: eggFragments 99 -> 3, ultrabait & stats negatif -> 0", () => {
    const p = parseSaveData(
      JSON.stringify({
        v: 1,
        coins: 10,
        level: 2,
        quotaCur: 0,
        foodLevel: 1,
        engineLevel: 1,
        laserLevel: 0,
        fish: [],
        eggFragments: 99,
        ultrabait: -5,
        stats: { babiesBorn: -3 },
      }),
    );
    expect(p).not.toBeNull();
    expect(p!.eggFragments).toBe(3);
    expect(p!.ultrabait).toBe(0);
    expect(p!.stats.babiesBorn).toBe(0);
  });
});

describe("Fish mutan & gainBites", () => {
  // Kenapa: mutan emas adalah pengali nilai coin (5 x 3 = 15 untuk guppy
  // dewasa level 3), bukan sekadar perubahan warna.
  test("guppy dewasa mutan emas menjatuhkan coin senilai 15", () => {
    const fish = new Fish("guppy", new THREE.Vector3(0, 8, 0), 0xff8c42);
    fish.restoreEaten(9); // dewasa, coin dasar guppy 5
    fish.applyMutant(1);
    expect(fish.mutant).toBe(1);
    const values = collectCoinValues(fish);
    expect(values.length).toBeGreaterThanOrEqual(1);
    for (const value of values) expect(value).toBe(15);
  });

  // Kenapa: mutan rainbow juga pengali coin (5 x 2 = 10), seniornya emas.
  test("guppy dewasa mutan rainbow menjatuhkan coin senilai 10", () => {
    const fish = new Fish("guppy", new THREE.Vector3(0, 8, 0), 0xff8c42);
    fish.restoreEaten(9);
    fish.applyMutant(2);
    expect(fish.mutant).toBe(2);
    const values = collectCoinValues(fish);
    expect(values.length).toBeGreaterThanOrEqual(1);
    for (const value of values) expect(value).toBe(10);
  });

  // Kenapa: gainBites adalah jalur state-only (mis. pulsa Beetoven) —
  // bayi +8 gigitan harus langsung dewasa dengan eaten/stage/level berubah.
  test("gainBites bayi baru +8 -> grew, stage 2, level naik", () => {
    const fish = new Fish("guppy", new THREE.Vector3(0, 8, 0), 0xff8c42);
    expect(fish.stage).toBe(0);
    const result = fish.gainBites(8);
    expect(result.grew).toBe(true);
    expect(result.levelUp).toBe(true);
    expect(fish.eaten).toBe(8);
    expect(fish.stage).toBe(2);
    expect(fish.level).toBe(3);
  });

  // Kenapa: reduceBreedCd dipakai efek yang memajukan kelahiran; ikan
  // dewasa tidak boleh menunggu jeda lahir penuh belasan detik lagi.
  test("reduceBreedCd(999) pada ikan dewasa -> onBreed terpicu dalam beberapa step", () => {
    const fish = new Fish("guppy", new THREE.Vector3(0, 8, 0), 0xff8c42);
    fish.restoreEaten(9); // dewasa; jeda lahir pertama acak belasan detik
    fish.reduceBreedCd(999);
    let births = 0;
    const bctx: FishContext = {
      ...ctx([]),
      onBreed: (mother) => {
        births++;
        expect(mother).toBe(fish);
      },
    };
    for (let i = 0; i < 20; i++) fish.update(0.05, i * 0.05, bctx); // 1 detik sim
    expect(births).toBeGreaterThanOrEqual(1);
  });

  // Kenapa: eatMult adalah pengali gigitan per step (Plankton Bloom = 2);
  // 4 pellet 1 gigitan harus bernilai 8 gigitan, cukup untuk dewasa.
  test("eatMult 2: 4 pellet 1 gigitan -> eaten 8 dan stage 2", () => {
    const fish = new Fish("guppy", new THREE.Vector3(0, 8, 0), 0xff8c42);
    const head = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      fish.headPos(head);
      const food = makeFood(head);
      const ectx: FishContext = { ...ctx([food]), eatMult: 2 };
      fish.update(0.05, i * 0.05, ectx);
      expect(food.active).toBe(false); // pellet benar-benar dimakan
    }
    expect(fish.eaten).toBe(8);
    expect(fish.stage).toBe(2);
  });
});

// Peti gua: dua gerbang 50/50 dari pemilik — pertama terbuka atau tidak,
// kedua berisi atau kosong — lalu tabel hadiah. Urutan gerbang penting:
// peti yang tidak terbuka tidak boleh memberi apa pun walau rand lain kecil.
describe("Peti gua (rollChest dua tahap)", () => {
  test("tahap 1 gagal -> tidak terbuka, tidak berisi, tanpa hadiah", () => {
    expect(rollChest(0.9, 0, 0)).toEqual({ opened: false, filled: false, reward: null });
    expect(rollChest(0.5, 0, 0).opened).toBe(false); // batas 0,5 = gagal (≥)
  });

  test("tahap 1 lolos, tahap 2 gagal -> terbuka tapi kosong", () => {
    expect(rollChest(0, 0.9, 0)).toEqual({ opened: true, filled: false, reward: null });
  });

  test("kedua tahap lolos -> tabel hadiah mengikuti rand ketiga", () => {
    expect(rollChest(0, 0, 0).reward).toBe("gold");
    expect(rollChest(0, 0, 0.4).reward).toBe("pearl");
    expect(rollChest(0, 0, 0.55).reward).toBe("fragment");
    expect(rollChest(0, 0, 0.7).reward).toBe("fish");
    expect(rollChest(0, 0, 0.85).reward).toBe("ultrabait");
    expect(rollChest(0, 0, 0.99).reward).toBe("jackpot");
  });

  test("rand di luar rentang ter-clamp dan tidak throw", () => {
    expect(rollChest(5, -1, 0).opened).toBe(false);
    expect(rollChest(Number.NaN, Number.NaN, Number.NaN).opened).toBe(false); // NaN -> 0,5 -> gerbang gagal (≥ 0,5)
  });
});

// Field save pasca-panel: clamp yang melindungi ekonomi dari save suntingan
// dan dari nilai runtime lama (multishot/prestige dibatasi di parser).
describe("parseSaveData field baru (clamp)", () => {
  const base = (over: Record<string, unknown>) =>
    JSON.stringify({
      v: 1,
      coins: 10,
      level: 2,
      quotaCur: 0,
      foodLevel: 1,
      engineLevel: 1,
      laserLevel: 0,
      fish: [{ kind: "guppy", eaten: 9, mutant: 9 }],
      ...over,
    });

  test("mutant di-clamp 0..2, favoriteIndex & kingDefeatedLevel & cap stok", () => {
    const p = parseSaveData(
      base({
        favoriteIndex: 999,
        kingDefeatedLevel: 12,
        prestigeCount: 999,
        ultrabait: 99,
        multishotCharges: 99,
        bonusChoices: ["jackpot", "palsu", "jackpot", "ultrabait"],
      }),
    );
    expect(p!.fish[0].mutant).toBe(2);
    expect(p!.favoriteIndex).toBe(41);
    expect(p!.kingDefeatedLevel).toBe(12);
    expect(p!.prestigeCount).toBe(50);
    expect(p!.ultrabait).toBe(30);
    expect(p!.multishotCharges).toBe(30);
    expect(p!.bonusChoices).toEqual(["jackpot", "ultrabait"]); // valid + unik
  });

  test("save lama tanpa kingDefeatedLevel di level kelipatan 10 dianggap sudah dikalahkan", () => {
    const p = parseSaveData(base({ level: 20 }));
    expect(p!.kingDefeatedLevel).toBe(20);
  });
});
