import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import {
  clampToTank,
  coinTier,
  dropCooldown,
  FISH_KINDS,
  fishCost,
  growthStage,
  levelBonus,
  mulberry32,
  pelletBites,
  pelletsPerDrop,
  predatorInterval,
  quotaAfterCollect,
  quotaForLevel,
  subSpeed,
  TANK,
  UPGRADES,
  upgradeCost,
} from "../src/game/types";

// Test ini memastikan kurva ekonomi Insaniquarium-nya masuk akal:
// harga & kuota selalu naik, ikan tumbuh dalam 3 tahap, predator tidak
// datang terlalu sering di level awal. Dijalankan dengan `bun test`.

describe("fishCost", () => {
  test("ikan pertama seharga baseCost", () => {
    expect(fishCost("guppy", 0)).toBe(80);
    expect(fishCost("angel", 0)).toBe(600);
  });

  test("harga naik seiring jumlah ikan sejenis", () => {
    expect(fishCost("guppy", 1)).toBeGreaterThan(fishCost("guppy", 0));
    expect(fishCost("guppy", 5)).toBeGreaterThan(fishCost("guppy", 2));
  });
});

describe("quotaForLevel", () => {
  test("level 1 = 75 coin, lalu naik monoton", () => {
    expect(quotaForLevel(1)).toBe(75);
    let prev = 0;
    for (let lv = 1; lv <= 10; lv++) {
      const q = quotaForLevel(lv);
      expect(q).toBeGreaterThan(prev);
      prev = q;
    }
  });
});

describe("quotaAfterCollect", () => {
  test("kuota naik normal saat egg belum siap", () => {
    expect(quotaAfterCollect(10, false, 5)).toBe(15);
  });

  test("kuota tidak dibank melewati level saat egg sudah siap", () => {
    expect(quotaAfterCollect(75, true, 30)).toBe(75);
    expect(quotaAfterCollect(200, true, 12)).toBe(200);
  });
});

describe("growthStage", () => {
  test("3 tahap: kecil -> remaja -> dewasa", () => {
    expect(growthStage(0)).toBe(0);
    expect(growthStage(2)).toBe(0);
    expect(growthStage(3)).toBe(1);
    expect(growthStage(7)).toBe(1);
    expect(growthStage(8)).toBe(2);
    expect(growthStage(99)).toBe(2);
  });
});

describe("progresi upgrade", () => {
  test("pellet per drop naik 1 -> 3 dan mentok di 3", () => {
    expect(pelletsPerDrop(1)).toBe(1);
    expect(pelletsPerDrop(2)).toBe(2);
    expect(pelletsPerDrop(3)).toBe(3);
    expect(pelletsPerDrop(99)).toBe(3);
  });

  test("kecepatan sub naik per level engine", () => {
    expect(subSpeed(2)).toBeGreaterThan(subSpeed(1));
    expect(subSpeed(3)).toBeGreaterThan(subSpeed(2));
  });

  test("bonus level dan interval predator masuk akal", () => {
    expect(levelBonus(3)).toBe(120);
    const early = predatorInterval(1, 0);
    const late = predatorInterval(9, 0);
    expect(early).toBeGreaterThanOrEqual(18);
    expect(late).toBeGreaterThanOrEqual(14);
    expect(late).toBeLessThan(early);
  });
});

describe("tuning keseimbangan", () => {
  test("nilai coin, kecepatan, dan interval coin per spesies", () => {
    expect(FISH_KINDS.guppy.coinValue).toBe(5);
    expect(FISH_KINDS.guppy.speed).toBe(2.1);
    expect(FISH_KINDS.guppy.coinInterval).toBe(6);
    expect(FISH_KINDS.tetra.coinValue).toBe(13);
    expect(FISH_KINDS.tetra.speed).toBe(2.7);
    expect(FISH_KINDS.tetra.coinInterval).toBe(4.5);
    expect(FISH_KINDS.angel.coinValue).toBe(32);
    expect(FISH_KINDS.angel.speed).toBe(1.8);
    expect(FISH_KINDS.angel.coinInterval).toBe(7);
  });

  test("subSpeed eksak 7/10/12 dan teks upgrade engine selaras", () => {
    expect(subSpeed(1)).toBe(7);
    expect(subSpeed(2)).toBe(10);
    expect(subSpeed(3)).toBe(12);
    expect(subSpeed(99)).toBe(12);
    const engine = UPGRADES.find((u) => u.id === "engine");
    expect(engine?.describe(1)).toContain("+43%");
    expect(engine?.describe(2)).toContain("+71%");
  });

  test("dropCooldown eksak per level Food Dropper", () => {
    expect(dropCooldown(1)).toBe(0.42);
    expect(dropCooldown(2)).toBe(0.28);
    expect(dropCooldown(3)).toBe(0.24);
  });

  test("predator level awal lebih awal, lantai & eskalasi akhir tetap", () => {
    expect(predatorInterval(1, 0)).toBe(33.5);
    expect(predatorInterval(2, 0)).toBe(31);
    expect(predatorInterval(12, 0)).toBe(14);
    expect(predatorInterval(13, 0)).toBe(13.75);
    expect(predatorInterval(36, 0)).toBe(8);
    expect(predatorInterval(99, 0)).toBe(8);
  });
});

describe("helper murni tambahan", () => {
  test("pelletBites naik di Food Lv3", () => {
    expect(pelletBites(1)).toBe(1);
    expect(pelletBites(2)).toBe(1);
    expect(pelletBites(3)).toBe(2);
  });

  test("dropCooldown dan coinTier konsisten dengan Game/Effects", () => {
    expect(dropCooldown(1)).toBeGreaterThan(dropCooldown(2));
    expect(dropCooldown(2)).toBeGreaterThan(dropCooldown(3));
    expect(coinTier(5)).toBe(0);
    expect(coinTier(13)).toBe(1);
    expect(coinTier(32)).toBe(2);
  });

  test("upgradeCost null saat MAX dan benar per level", () => {
    expect(upgradeCost("food", 1)).toBe(150);
    expect(upgradeCost("food", 3)).toBeNull();
    expect(upgradeCost("laser", 0)).toBe(500);
    expect(upgradeCost("laser", 2)).toBeNull();
  });

  test("clampToTank menahan posisi di dalam tangki", () => {
    const p = new THREE.Vector3(999, -5, 999);
    clampToTank(p, 0.35);
    expect(p.x).toBeLessThan(TANK.halfX);
    expect(p.y).toBeGreaterThanOrEqual(0.35);
    expect(p.z).toBeLessThan(TANK.halfZ);
  });

  test("mulberry32 deterministik untuk seed yang sama", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = [a(), a(), a()];
    const seqB = [b(), b(), b()];
    expect(seqA).toEqual(seqB);
    for (const v of seqA) expect(v).toBeGreaterThanOrEqual(0);
  });
});
