import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { Fish, type FishContext } from "../src/game/Fish";
import type { FoodItem } from "../src/game/types";

// Test ini memastikan ikan benar-benar makan & tumbuh lewat update()
// aslinya, dan restoreEaten() memulihkan ikan dewasa dari save — akar bug
// save/load yang membuat ikan dewasa kembali bayi tiap reload.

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

describe("Fish makan & tumbuh", () => {
  test("8 gigitan menumbuhkan guppy dari bayi ke dewasa lewat update()", () => {
    const fish = new Fish("guppy", new THREE.Vector3(0, 8, 0), 0xff8c42);
    expect(fish.stage).toBe(0);
    const head = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      fish.headPos(head);
      const food = makeFood(head);
      fish.update(0.05, i * 0.05, ctx([food]));
      expect(food.active).toBe(false); // pellet benar-benar dimakan
    }
    expect(fish.eaten).toBe(8);
    expect(fish.stage).toBe(2);
  });

  test("restoreEaten memulihkan ikan dewasa dari save", () => {
    const fish = new Fish("tetra", new THREE.Vector3(0, 8, 0), 0x38bdf8);
    fish.restoreEaten(9);
    expect(fish.eaten).toBe(9);
    expect(fish.stage).toBe(2);
  });

  test("restoreEaten mengabaikan nilai negatif", () => {
    const fish = new Fish("angel", new THREE.Vector3(0, 8, 0), 0xfacc15);
    fish.restoreEaten(-5);
    expect(fish.eaten).toBe(0);
    expect(fish.stage).toBe(0);
  });

  test("ikan dewasa menjatuhkan coin selama simulasi update()", () => {
    const fish = new Fish("guppy", new THREE.Vector3(0, 8, 0), 0xff8c42);
    fish.restoreEaten(9); // dewasa; coinCd awal acak 3-7 detik
    let coins = 0;
    const cctx: FishContext = {
      ...ctx([]),
      onCoin: (_pos, value) => {
        coins++;
        expect(value).toBe(5);
      },
    };
    for (let i = 0; i < 200; i++) fish.update(0.05, i * 0.05, cctx); // 10 detik sim
    expect(coins).toBeGreaterThanOrEqual(1);
  });

  test("ikan kabur menjauhi predator yang dekat", () => {
    const fish = new Fish("guppy", new THREE.Vector3(0, 8, 0), 0xff8c42);
    const cctx: FishContext = {
      ...ctx([]),
      predatorPos: new THREE.Vector3(-3, 8, 0), // predator di kiri: ikan harus lari ke kanan
    };
    for (let i = 0; i < 20; i++) fish.update(0.05, i * 0.05, cctx);
    expect(fish.position.x).toBeGreaterThan(0.5);
  });
});
