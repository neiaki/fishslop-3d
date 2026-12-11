import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { Effects } from "../src/game/Effects";

// Pool Effects bisa ditest headless (Scene polos tanpa DOM/WebGL).
// Test ini menutup cabang pool-penuh yang dulu gagal senyap:
// spawn ke-161 pellet / ke-241 coin harus mendaur ulang slot tertua,
// bukan hilang tanpa jejak.

describe("pool pellet & coin tidak gagal senyap", () => {
  test("pellet ke-161 mendaur ulang pellet tertua saat pool penuh", () => {
    const scene = new THREE.Scene();
    const fx = new Effects(scene);
    const pos = new THREE.Vector3(0, 5, 0);
    const vel = new THREE.Vector3(0, -1, 0);
    for (let i = 0; i < 160; i++) fx.spawnPellet(pos, vel, 1, 1);
    expect(fx.foodItems.filter((f) => f.active).length).toBe(160);

    const fresh = new THREE.Vector3(5, 6, 5);
    fx.spawnPellet(fresh, vel, 1, 1);
    expect(fx.foodItems.filter((f) => f.active).length).toBe(160);
    expect(fx.foodItems.some((f) => f.active && f.position.x === 5 && f.position.y === 6)).toBe(true);
  });

  test("coin ke-241 mendaur ulang coin tertua saat pool penuh", () => {
    const scene = new THREE.Scene();
    const fx = new Effects(scene);
    const pos = new THREE.Vector3(0, 5, 0);
    for (let i = 0; i < 240; i++) fx.spawnCoin(pos, 5);

    const fresh = new THREE.Vector3(6, 7, 6);
    fx.spawnCoin(fresh, 30);
    // Coin pool tidak diekspos lewat foodItems; verifikasi via update + collect.
    let collected = 0;
    const subPos = fresh.clone();
    for (let i = 0; i < 10; i++) {
      fx.update(0.05, i * 0.05, subPos, (value) => {
        if (value === 30) collected++;
      });
    }
    expect(collected).toBeGreaterThanOrEqual(1);
  });
});
