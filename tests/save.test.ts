import { describe, expect, test } from "bun:test";
import { parseSaveData, quotaForLevel } from "../src/game/types";

// Parser save adalah fungsi murni di types.ts — semua jalur korup/migrasi
// di sini teruji tanpa browser. Game.loadSave hanya men-spawn dari hasilnya.

const base = (over: Record<string, unknown> = {}) => JSON.stringify({ v: 1, coins: 100, level: 2, quotaCur: 10, ...over });

describe("parseSaveData", () => {
  test("korup total -> null (JSON rusak, versi salah, root bukan objek)", () => {
    expect(parseSaveData(null)).toBeNull();
    expect(parseSaveData("{rusak")).toBeNull();
    expect(parseSaveData(JSON.stringify({ v: 2, coins: 5 }))).toBeNull();
    expect(parseSaveData(JSON.stringify([1, 2, 3]))).toBeNull();
    expect(parseSaveData(JSON.stringify("teks"))).toBeNull();
  });

  test("field coins rusak tidak membuang field valid lain", () => {
    const p = parseSaveData(base({ coins: "banyak", level: 3, foodLevel: 2 }));
    expect(p).not.toBeNull();
    expect(p!.coins).toBe(45);
    expect(p!.level).toBe(3);
    expect(p!.foodLevel).toBe(2);
  });

  test("migrasi format lama fish string[] diterima dengan eaten 0", () => {
    const p = parseSaveData(base({ fish: ["guppy", "angel"] }));
    expect(p!.fishFieldValid).toBe(true);
    expect(p!.fish).toEqual([
      { kind: "guppy", eaten: 0, mutant: 0 },
      { kind: "angel", eaten: 0, mutant: 0 },
    ]);
  });

  test("array fish kosong sah dibedakan dari field hilang", () => {
    expect(parseSaveData(base({ fish: [] }))!.fishFieldValid).toBe(true);
    expect(parseSaveData(base({}))!.fishFieldValid).toBe(false);
  });

  test("entri ikan sampah dilewati, eaten negatif -> 0", () => {
    const p = parseSaveData(base({ fish: [null, 42, { kind: "hiu", eaten: 5 }, { kind: "tetra", eaten: -3 }] }));
    expect(p!.fish).toEqual([{ kind: "tetra", eaten: 0, mutant: 0 }]);
  });

  test("egg dipulihkan dari kuota penuh (migrasi) dan hanya bila benar-benar true", () => {
    const need = quotaForLevel(2);
    const migrated = parseSaveData(base({ quotaCur: need }));
    expect(migrated!.eggReady).toBe(true);
    const tampered = parseSaveData(base({ quotaCur: 0, eggReady: "false" }));
    expect(tampered!.eggReady).toBe(false);
    const stored = parseSaveData(base({ quotaCur: 0, eggReady: true }));
    expect(stored!.eggReady).toBe(true);
  });

  test("batas atas menjaga angka tetap finite", () => {
    const p = parseSaveData(base({ coins: 1e12, level: 1e12, quotaCur: 1e12 }));
    expect(p!.level).toBe(999);
    expect(p!.coins).toBeLessThanOrEqual(10_000_000);
    expect(Number.isFinite(quotaForLevel(p!.level))).toBe(true);
    expect(p!.quotaCur).toBeLessThanOrEqual(quotaForLevel(p!.level) + 1500);
  });

  test("overshoot kuota sah saat telur siap tidak terpotong", () => {
    const need = quotaForLevel(2);
    const p = parseSaveData(base({ quotaCur: need + 29, eggReady: true }));
    expect(p!.quotaCur).toBe(need + 29);
    expect(p!.eggReady).toBe(true);
  });

  test("wadsworth selalu dimiliki (bawaan permanen, migrasi save lama)", () => {
    expect(parseSaveData(base({ wadsworth: true }))!.wadsworth).toBe(true);
    expect(parseSaveData(base({ wadsworth: false }))!.wadsworth).toBe(true);
    expect(parseSaveData(base({ wadsworth: "true" }))!.wadsworth).toBe(true);
    expect(parseSaveData(base({}))!.wadsworth).toBe(true);
  });
});
