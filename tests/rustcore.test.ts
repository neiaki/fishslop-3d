import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { FISH_STRIDE, FOOD_STRIDE, OUT_STRIDE, RUST_MAX_FISH, RUST_MAX_FOOD, RustCore } from "../src/game/RustCore";

// Artefak WASM hasil `bun run build:wasm` diuji langsung dari bun:
// instantiate tanpa impor, alokasi buffer oleh RustCore, compute satu step.
// Logika internalnya juga dicakup cargo test di rust/fishslop-core.

async function makeCore(): Promise<RustCore> {
  const bytes = readFileSync(new URL("../public/wasm/fishslop-core.wasm", import.meta.url));
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const core = RustCore.fromInstance(instance);
  expect(core).not.toBeNull();
  return core as RustCore;
}

describe("RustCore WASM artifact", () => {
  test("kabur dari predator menghasilkan desired ke kanan + responsivitas 6", async () => {
    const core = await makeCore();
    const fishIn = new Float32Array([0, 8, 0, 0.4, 8, 0, 10, 8, 0, 0, 2.1]);
    const foodsIn = new Float32Array(RUST_MAX_FOOD * FOOD_STRIDE);
    const out = new Float32Array(RUST_MAX_FISH * OUT_STRIDE);
    core.compute(fishIn, 1, foodsIn, 0, { x: -3, y: 8, z: 0 }, 24, 15, 19, out);
    expect(out[0]).toBeGreaterThan(1);
    expect(out[3]).toBe(6);
  });

  test("mengejar pellet aktif tanpa predator", async () => {
    const core = await makeCore();
    const fishIn = new Float32Array([0, 8, 0, 0.4, 8, 0, -10, 8, 0, 0, 2.1]);
    const foodsIn = new Float32Array(RUST_MAX_FOOD * FOOD_STRIDE);
    foodsIn[0] = 2;
    foodsIn[1] = 8;
    foodsIn[2] = 0;
    foodsIn[3] = 1;
    foodsIn[4] = 0;
    const out = new Float32Array(RUST_MAX_FISH * OUT_STRIDE);
    core.compute(fishIn, 1, foodsIn, RUST_MAX_FOOD, null, 24, 15, 19, out);
    expect(out[0]).toBeGreaterThan(0.5);
    expect(out[3]).toBeCloseTo(2.6, 5);
  });

  test("compute menolak jumlah di luar kapasitas alokasi (pengaman ABI)", async () => {
    const core = await makeCore();
    const fishIn = new Float32Array(RUST_MAX_FISH * FISH_STRIDE);
    const foodsIn = new Float32Array(RUST_MAX_FOOD * FOOD_STRIDE);
    const out = new Float32Array(RUST_MAX_FISH * OUT_STRIDE);
    expect(core.compute(fishIn, RUST_MAX_FISH + 1, foodsIn, 0, null, 24, 15, 19, out)).toBe(false);
    expect(core.compute(fishIn, 1, foodsIn, RUST_MAX_FOOD + 1, null, 24, 15, 19, out)).toBe(false);
    expect(core.compute(fishIn, 1, foodsIn, 0, null, 24, 15, 19, out)).toBe(true);
  });
});
