import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { Effects } from "../src/game/Effects";
import type { Input } from "../src/game/Input";
import { Predator } from "../src/game/Predator";
import { Submarine } from "../src/game/Submarine";
import { TANK } from "../src/game/types";

// Cakupan headless untuk perilaku visual yang kini bisa dibangun tanpa DOM:
// Submarine/Predator/Effects tidak lagi butuh canvas (radialSpriteTexture
// punya guard document-undefined), jadi gerak & pool-nya dikunci di sini.
// Asersi sengaja longgar terhadap RNG (jarak relatif, jumlah anak relatif)
// supaya tidak rapuh terhadap perubahan angka acak di src.

// Input asli memasang listener DOM di konstruktor, jadi tidak bisa dibuat di
// bun. Test hanya butuh permukaan publik yang benar-benar dibaca
// Submarine.update() (isDown/touch/boosting) dalam keadaan "tidak ada tombol
// ditekan" — cast test-only ini dapat diterima karena permukaan tersebut
// tetap terdaftar eksplisit di sini dan akan ketahuan bila berubah.
function makeFakeInput(): Input {
  const fake = {
    enabled: true,
    boosting: false,
    dropping: false,
    lasering: false,
    touch: {
      forward: false,
      back: false,
      left: false,
      right: false,
      up: false,
      down: false,
      drop: false,
      laser: false,
    },
    isDown: () => false,
    consumeJustPressed: () => false,
    clearJustPressed: () => undefined,
    consumeLook: (out: { dx: number; dy: number }) => {
      out.dx = 0;
      out.dy = 0;
      return out;
    },
    consumeWheel: () => 0,
  };
  return fake as unknown as Input;
}

describe("Submarine headless", () => {
  test("konstruksi berhasil dan setVisible hanya menyembunyikan model", () => {
    const sub = new Submarine();
    expect(sub.group.children.length).toBeGreaterThan(0);

    // Model adalah satu-satunya child Group tak-kosong di group (lampu kamera
    // dipasang langsung di group agar tetap menyala — lihat Submarine.ts).
    // Dicari lewat API publik Three, bukan field private model.
    const model = sub.group.children.find(
      (c) => c instanceof THREE.Group && c.children.length > 0,
    );
    expect(model).toBeDefined();
    expect(model?.visible).toBe(true);

    sub.setVisible(false);
    expect(model?.visible).toBe(false);
    // Group induk tetap terlihat: yang disembunyikan hanya modelnya.
    expect(sub.group.visible).toBe(true);

    sub.setVisible(true);
    expect(model?.visible).toBe(true);
  });

  test("posisi ter-clamp di dinding kanan dan velocity ke dinding di-nolkan", () => {
    const sub = new Submarine();
    const input = makeFakeInput();
    const camForward = new THREE.Vector3(0, 0, -1);
    const camRight = new THREE.Vector3(1, 0, 0);
    const wallX = TANK.halfX - 1.6;

    // Tepat di batas dinding, bergerak ke kanan: langkah pertama harus
    // menabrak clamp, bukan menembus kaca.
    sub.position.set(wallX, 8, 0);
    sub.velocity.set(5, 0, 0);

    for (let i = 0; i < 30; i++) {
      sub.update((1 / 60), i * (1 / 60), input, camForward, camRight, 0);
      expect(sub.position.x).toBeLessThanOrEqual(wallX + 1e-9);
    }
    expect(sub.position.x).toBeCloseTo(wallX, 6);
    expect(sub.velocity.x).toBe(0);
  });
});

describe("Predator bergerak menuju target", () => {
  test("jarak ke target diam mengecil selama beberapa step", () => {
    const predator = new Predator();
    predator.spawn(1);
    expect(predator.active).toBe(true);

    // spawn() menempatkan predator di titik acak permukaan tangki, jadi
    // posisi/velocity dipin ke nilai deterministik: yang diuji adalah gerak
    // menuju targetPos, bukan keberuntungan RNG titik spawn.
    predator.position.set(-12, 9, -6);
    predator.velocity.set(0, 0, 0);
    const target = new THREE.Vector3(6, 9, 2);
    predator.targetPos = target.clone();

    const d0 = predator.position.distanceTo(target);
    for (let i = 0; i < 30; i++) predator.update(1 / 60, i * (1 / 60));
    const d30 = predator.position.distanceTo(target);
    for (let i = 30; i < 60; i++) predator.update(1 / 60, i * (1 / 60));
    const d60 = predator.position.distanceTo(target);

    expect(d30).toBeLessThan(d0);
    expect(d60).toBeLessThan(d30);
    expect(predator.position.x).toBeGreaterThan(-12);
    // Posisi pin berada di bawah ambang masuk, jadi ia sudah bertransisi
    // dari "enter" ke memburu target.
    expect(predator.state).toBe("hunt");
  });
});

describe("Effects burst pool", () => {
  test("60 burst + update sampai kedaluwarsa: tidak throw, anak Scene stabil", () => {
    const scene = new THREE.Scene();
    const fx = new Effects(scene);
    const childrenBefore = scene.children.length;
    const pos = new THREE.Vector3(0, 8, 0);

    // Jauh melebihi jumlah slot burst: burst tambahan harus menimpa slot
    // lama (reuse), bukan menambah anak baru ke Scene.
    for (let i = 0; i < 60; i++) fx.burst(pos, 0xffaa33);
    expect(scene.children.length).toBe(childrenBefore);

    // Life default 0.55 detik; 120 step pada 60 Hz = 2 detik, jauh melewati
    // kedaluwarsa semua slot.
    const subPos = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 120; i++) fx.update(1 / 60, i * (1 / 60), subPos, () => undefined);

    expect(scene.children.length).toBe(childrenBefore);
    // Semua Points burst sudah nonaktif setelah kedaluwarsa.
    const points = scene.children.filter((c) => c instanceof THREE.Points);
    expect(points.length).toBeGreaterThan(0);
    expect(points.every((p) => !p.visible)).toBe(true);
  });
});
