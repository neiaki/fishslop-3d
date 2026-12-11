/**
 * Loader inti Rust/WASM (rust/fishslop-core): AI ikan dihitung batch di Rust.
 * Shell TypeScript mengisi buffer f32, memanggil compute_fish_desired sekali
 * per step, lalu membaca desired velocity hasilnya. Bila WASM gagal dimuat
 * (file hilang, browser tanpa WebAssembly), loader mengembalikan null dan
 * Game memakai jalur TypeScript murni — game tidak pernah mati karena Rust.
 */

import { MAX_FISH_COUNT, MAX_FOOD_COUNT } from "./types";

interface WasmExports {
  memory: WebAssembly.Memory;
  alloc_f32: (n: number) => number;
  compute_fish_desired: (
    fishPtr: number,
    foodPtr: number,
    outPtr: number,
    nFish: number,
    nFoods: number,
    predX: number,
    predY: number,
    predZ: number,
    predActive: number,
    tankHalfX: number,
    tankHalfZ: number,
    tankHeight: number,
  ) => void;
  fishslop_core_version: () => number;
}

/**
 * ABI buffer Rust↔TS (sumber tunggal sisi TS; cerminnya di lib.rs).
 * Mengubah layout stride/kapasitas WAJIB menaikkan CORE_VERSION di sini
 * BERSAMAAN dengan fishslop_core_version() di Rust — versi yang tidak cocok
 * membuat loader menolak artefak dan Game memakai jalur TS.
 */
export const CORE_VERSION = 1;
export const RUST_MAX_FISH = MAX_FISH_COUNT;
export const RUST_MAX_FOOD = MAX_FOOD_COUNT;
export const FISH_STRIDE = 11;
export const FOOD_STRIDE = 5;
export const OUT_STRIDE = 4;

export class RustCore {
  private fishPtr = 0;
  private foodPtr = 0;
  private outPtr = 0;

  private constructor(private ex: WasmExports) {}

  static async load(): Promise<RustCore | null> {
    try {
      const resp = await fetch(`${import.meta.env.BASE_URL}wasm/fishslop-core.wasm`);
      if (!resp.ok) return null;
      const bytes = await resp.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      return RustCore.fromInstance(instance);
    } catch {
      // WASM tidak tersedia/gagal instantiate: caller memakai jalur TS.
      return null;
    }
  }

  static fromInstance(instance: WebAssembly.Instance): RustCore | null {
    const ex = instance.exports as unknown as Partial<WasmExports>;
    if (
      !ex.memory ||
      typeof ex.alloc_f32 !== "function" ||
      typeof ex.compute_fish_desired !== "function" ||
      typeof ex.fishslop_core_version !== "function" ||
      ex.fishslop_core_version() !== CORE_VERSION
    ) {
      return null;
    }
    const core = new RustCore(ex as WasmExports);
    // Buffer dialokasikan sekali seumur hidup instance (tidak pernah di-free di Rust).
    core.fishPtr = ex.alloc_f32(RUST_MAX_FISH * FISH_STRIDE);
    core.foodPtr = ex.alloc_f32(RUST_MAX_FOOD * FOOD_STRIDE);
    core.outPtr = ex.alloc_f32(RUST_MAX_FISH * OUT_STRIDE);
    return core;
  }

  /** Isi buffer, hitung satu step, salin hasil ke `out` (reuse oleh pemanggil). */
  compute(
    fishIn: Float32Array,
    nFish: number,
    foodsIn: Float32Array,
    nFoods: number,
    pred: { x: number; y: number; z: number } | null,
    tankHalfX: number,
    tankHalfZ: number,
    tankHeight: number,
    out: Float32Array,
  ): boolean {
    // Validasi kontrak buffer sebelum menyentuh memori WASM: pelanggaran
    // berarti UB/trap panic-abort di Rust, bukan fallback yang aman.
    if (
      nFish < 0 ||
      nFish > RUST_MAX_FISH ||
      nFoods < 0 ||
      nFoods > RUST_MAX_FOOD ||
      fishIn.length < nFish * FISH_STRIDE ||
      foodsIn.length < nFoods * FOOD_STRIDE ||
      out.length < nFish * OUT_STRIDE
    ) {
      return false;
    }
    const buf = this.ex.memory.buffer;
    new Float32Array(buf, this.fishPtr, fishIn.length).set(fishIn);
    new Float32Array(buf, this.foodPtr, foodsIn.length).set(foodsIn);
    this.ex.compute_fish_desired(
      this.fishPtr,
      this.foodPtr,
      this.outPtr,
      nFish,
      nFoods,
      pred?.x ?? 0,
      pred?.y ?? 0,
      pred?.z ?? 0,
      pred ? 1 : 0,
      tankHalfX,
      tankHalfZ,
      tankHeight,
    );
    out.set(new Float32Array(this.ex.memory.buffer, this.outPtr, nFish * OUT_STRIDE));
    return true;
  }
}
