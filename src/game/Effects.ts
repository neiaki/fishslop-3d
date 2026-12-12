import * as THREE from "three";
import { MAX_FOOD_COUNT, clampToTank, coinTier, radialSpriteTexture, type CoinItem, type FoodItem } from "./types";

interface Pellet extends FoodItem {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rest: boolean;
  restT: number;
  seed: number;
  baseScale: number;
  age: number;
  // Ultrabait: field opsional yang sama dengan FoodItem dari types.ts.
  // Dideklarasikan di sini juga supaya file ini tetap kompilasi sebelum
  // types.ts menambahkannya — deklarasi identik tidak bentrok dengan induk.
  ultra?: boolean;
}

interface Coin extends CoinItem {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  vel: THREE.Vector3;
  rest: boolean;
  restT: number;
  seed: number;
  baseScale: number;
  age: number;
  spawnT: number;
}

interface Burst {
  points: THREE.Points;
  positions: Float32Array;
  velocities: Float32Array;
  life: number;
  maxLife: number;
  mat: THREE.PointsMaterial;
  active: boolean;
  count: number;
}

// Riak lantai saat pellet mendarat: ring datar yang mengembang & memudar.
interface FloorRipple {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  active: boolean;
  maxScale: number;
}

const BURST_PARTICLES = 48;
const BURST_SLOTS = 28;
const RIPPLE_SLOTS = 20;
const RIPPLE_LIFE = 0.55;

/**
 * Pool objek efek: pellet, coin, beam laser, burst partikel, dan riak lantai.
 * Semua dibuat sekali di awal lalu di-recycle — tidak ada alokasi per frame
 * di hot path, jadi game tetap stabil meski ikan beranak banyak.
 */
export class Effects {
  private pellets: Pellet[] = [];
  private coins: Coin[] = [];
  private bursts: Burst[] = [];
  private ripples: FloorRipple[] = [];
  private rippleCursor = 0;
  // Jeda antar-percik magnet coin supaya burst pool (28 slot) tidak dibanjiri.
  private magnetSparkleCooldown = 0;
  private beamCore: THREE.Mesh;
  private beamGlow: THREE.Mesh;
  private beamMatCore: THREE.MeshBasicMaterial;
  private beamMatGlow: THREE.MeshBasicMaterial;
  private beamLife = 0;
  // Umur penuh beam saat terakhir ditembak (laser 0,09 dtk, zap 0,18 dtk):
  // fade di update() membagi sisa umur dengan ini, bukan konstanta laser.
  private beamMaxLife = 0.09;
  // Material pellet disimpan sebagai field supaya spawn bisa menukar
  // material per-mesh (biasa vs ultrabait emas) tanpa alokasi material baru.
  private pelletMat: THREE.MeshStandardMaterial;
  private ultraPelletMat: THREE.MeshStandardMaterial;
  // Arus tangki horizontal (-1..1) dari setCurrent(); hanya pellet yang
  // belum rest yang terdorong — lihat cabang update pellet.
  private currentX = 0;
  private tmpDir = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private readonly beamUp = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    // --- Pool pellet makanan ---
    const pelletGeo = new THREE.SphereGeometry(0.17, 10, 8);
    this.pelletMat = new THREE.MeshStandardMaterial({ color: 0xd9b380, roughness: 0.85 });
    // Ultrabait: material emas menyala terpisah, ditukar per-mesh saat spawn
    // supaya pellet lain tetap matte seperti sebelumnya.
    this.ultraPelletMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      roughness: 0.35,
      metalness: 0.25,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.8,
    });
    for (let i = 0; i < MAX_FOOD_COUNT; i++) {
      const mesh = new THREE.Mesh(pelletGeo, this.pelletMat);
      mesh.visible = false;
      scene.add(mesh);
      this.pellets.push({
        mesh,
        position: mesh.position,
        vel: new THREE.Vector3(),
        active: false,
        bites: 1,
        rest: false,
        restT: 0,
        seed: Math.random() * Math.PI * 2,
        baseScale: 1,
        age: 0,
        ultra: false,
      });
    }

    // --- Pool coin (material masing-masing supaya warna tier bisa beda) ---
    const coinGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.1, 18);
    coinGeo.rotateX(Math.PI / 2); // wajah coin menghadap depan-belakang
    for (let i = 0; i < 240; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        // Metalness rendah + emissive per tier: tanpa env-map, wajah coin
        // metalik tinggi tampak hitam pekat dari banyak sudut (terbukti di screenshot).
        metalness: 0.1,
        roughness: 0.5,
        emissive: 0x92400e,
        emissiveIntensity: 0.55,
      });
      const mesh = new THREE.Mesh(coinGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.coins.push({
        mesh,
        mat,
        position: mesh.position,
        vel: new THREE.Vector3(),
        active: false,
        value: 0,
        rest: false,
        restT: 0,
        seed: Math.random() * Math.PI * 2,
        baseScale: 1,
        age: 0,
        spawnT: 1,
      });
    }

    // --- Beam laser: inti terang + glow (geometri memanjang dari origin) ---
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    beamGeo.translate(0, 0.5, 0);
    this.beamMatCore = new THREE.MeshBasicMaterial({
      color: 0xa5f3fc,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.beamMatGlow = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.beamCore = new THREE.Mesh(beamGeo, this.beamMatCore);
    this.beamGlow = new THREE.Mesh(beamGeo, this.beamMatGlow);
    this.beamCore.visible = false;
    this.beamGlow.visible = false;
    this.beamCore.renderOrder = 8;
    this.beamGlow.renderOrder = 8;
    scene.add(this.beamCore, this.beamGlow);

    // --- Pool riak lantai: ring datar horizontal, material sendiri per slot
    // supaya opacity tiap riak bisa memudar independen. Geometri dibagi.
    const rippleGeo = new THREE.RingGeometry(0.78, 1, 40);
    rippleGeo.rotateX(-Math.PI / 2); // rebah di lantai (normal menghadap atas)
    for (let i = 0; i < RIPPLE_SLOTS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf5e6b8,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(rippleGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 2;
      scene.add(mesh);
      this.ripples.push({ mesh, mat, life: 0, maxLife: RIPPLE_LIFE, active: false, maxScale: 1 });
    }

    // Pool burst partikel: buffer tetap per slot, dipakai ulang tanpa alokasi GPU.
    for (let s = 0; s < BURST_SLOTS; s++) {
      const positions = new Float32Array(BURST_PARTICLES * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        map: radialSpriteTexture(),
        color: 0xffffff,
        size: 0.16,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const points = new THREE.Points(geo, mat);
      points.visible = false;
      scene.add(points);
      this.bursts.push({
        points,
        positions,
        velocities: new Float32Array(BURST_PARTICLES * 3),
        life: 0,
        maxLife: 1,
        mat,
        active: false,
        count: 0,
      });
    }
  }

  get foodItems(): readonly FoodItem[] {
    return this.pellets;
  }

  /** Dipakai pet pengumpul (Stinky) untuk mencari & menonaktifkan coin. */
  get coinItems(): readonly CoinItem[] {
    return this.coins;
  }

  /**
   * Arus tangki horizontal (-1..1): nilai selain finite (NaN/inf dari
   * pemanggil) direset ke 0 supaya posisi pellet tidak ikut rusak.
   */
  setCurrent(x: number): void {
    this.currentX = Number.isFinite(x) ? Math.min(1, Math.max(-1, x)) : 0;
  }

  spawnPellet(pos: THREE.Vector3, vel: THREE.Vector3, bites: number, scale: number, ultra = false): void {
    let p: Pellet | undefined;
    for (const x of this.pellets) {
      if (!x.active) {
        p = x;
        break;
      }
    }
    if (!p) {
      // Pool penuh: daur ulang pellet tertua (termasuk yang masih tenggelam),
      // jangan gagal senyap — tangki tinggi membuat jendela tenggelam panjang.
      p = this.pellets[0];
      for (const x of this.pellets) if (x.age > p.age) p = x;
    }
    p.active = true;
    p.age = 0;
    p.rest = false;
    p.restT = 0;
    p.bites = bites;
    p.baseScale = scale;
    // Reset material & ultra di titik spawn tunggal ini: jalur slot bebas
    // maupun daur-ulang pellet tertua sama-sama melewatinya, jadi pellet
    // hasil daur ulang tidak pernah membawa material emas dari pemilik lama.
    p.ultra = ultra;
    p.mesh.material = ultra ? this.ultraPelletMat : this.pelletMat;
    p.mesh.scale.setScalar(scale);
    p.mesh.position.copy(pos);
    p.vel.copy(vel);
    p.mesh.visible = true;
  }

  spawnCoin(pos: THREE.Vector3, value: number): void {
    let c: Coin | undefined;
    for (const x of this.coins) {
      if (!x.active) {
        c = x;
        break;
      }
    }
    if (!c) {
      // Pool penuh: daur ulang coin tertua (termasuk yang masih tenggelam),
      // jangan hilang senyap.
      c = this.coins[0];
      for (const x of this.coins) if (x.age > c.age) c = x;
    }
    c.active = true;
    c.age = 0;
    c.spawnT = 0;
    c.rest = false;
    c.restT = 0;
    c.value = value;
    c.mesh.rotation.set(0, 0, 0);
    // Warna & intensitas emissive per tier nilai (coinTier sumber tunggal):
    // emissive cukup membuat wajah coin tetap terbaca sebagai emas/perak.
    // Tier di-clamp 0..3 dan cabang berlian (3) dicek PALING AWAL supaya
    // tidak tertelan cabang tier >= 2 di bawahnya.
    const tier = Math.min(3, Math.max(0, coinTier(value)));
    if (tier >= 3) {
      // Berlian (value >= 150): putih-biru menyala, sedikit lebih besar
      // dari permata supaya langsung terbaca sebagai tier tertinggi.
      c.mat.color.set(0xe0f2fe);
      c.mat.emissive.set(0x7dd3fc);
      c.mat.emissiveIntensity = 1.6;
      c.baseScale = 1.55;
    } else if (tier >= 2) {
      c.mat.color.set(0xc084fc);
      c.mat.emissive.set(0x7e22ce);
      c.mat.emissiveIntensity = 0.9;
      c.baseScale = 1.4;
    } else if (tier === 1) {
      c.mat.color.set(0xfbbf24);
      c.mat.emissive.set(0x92400e);
      c.mat.emissiveIntensity = 0.85;
      c.baseScale = 1.12;
    } else {
      c.mat.color.set(0xe7e5e4);
      c.mat.emissive.set(0x78716c);
      c.mat.emissiveIntensity = 0.6;
      c.baseScale = 0.9;
    }
    c.mesh.scale.setScalar(0.01);
    c.mesh.position.copy(pos);
    c.vel.set((Math.random() - 0.5) * 0.6, -0.2, (Math.random() - 0.5) * 0.6);
    c.mesh.visible = true;
  }

  /** Kosongkan semua pool sesaat (dipakai Prestige: run baru mulai bersih). */
  clearTransient(): void {
    for (const p of this.pellets) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const c of this.coins) {
      c.active = false;
      c.mesh.visible = false;
    }
    for (const b of this.bursts) {
      b.active = false;
      b.points.visible = false;
    }
    for (const r of this.ripples) {
      r.active = false;
      r.mesh.visible = false;
    }
    this.beamLife = 0;
    this.beamCore.visible = false;
    this.beamGlow.visible = false;
    this.currentX = 0;
  }

  showLaser(from: THREE.Vector3, to: THREE.Vector3, color = 0xa5f3fc): void {
    // Flicker energi: radius inti & glow berdenyut acak kecil tiap tembakan
    // (showLaser dipanggil tiap frame saat menembak) agar beam tidak datar.
    const coreFlicker = 0.82 + Math.random() * 0.36;
    const glowFlicker = 0.85 + Math.random() * 0.3;
    this.showBeam(from, to, color, 0.09, 0.045 * coreFlicker, 0.13 * glowFlicker);
  }

  /**
   * Garis petir sesaat untuk ikan psikis: memakai beam laser yang sama
   * (geometri, material, dan fade yang sama) dengan umur 0,18 dtk dan
   * radius lebih tipis. Karena beam-nya tunggal, zap menimpa laser bila
   * keduanya ditembak pada frame yang sama — laser dipanggil ulang tiap
   * frame saat menembak, jadi konfliknya hanya seframe.
   */
  zap(from: THREE.Vector3, to: THREE.Vector3, colorHex: number): void {
    this.showBeam(from, to, colorHex, 0.18, 0.022, 0.06);
  }

  // Inti bersama showLaser & zap: arahkan beam existing ke from->to.
  // Umur & radius diteruskan supaya laser tetap berkedip 0,09 dtk,
  // sedangkan zap tipis bertahan 0,18 dtk tanpa alokasi mesh/material.
  private showBeam(
    from: THREE.Vector3,
    to: THREE.Vector3,
    color: number,
    life: number,
    coreRadius: number,
    glowRadius: number,
  ): void {
    this.tmpDir.copy(to).sub(from);
    const len = Math.max(0.1, this.tmpDir.length());
    this.tmpDir.normalize();
    this.tmpQ.setFromUnitVectors(this.beamUp, this.tmpDir);
    this.applyBeam(this.beamCore, from, len, coreRadius);
    this.applyBeam(this.beamGlow, from, len, glowRadius);
    this.beamMatCore.color.set(color);
    this.beamMatGlow.color.set(color);
    this.beamMatCore.opacity = 0.95;
    this.beamMatGlow.opacity = 0.35;
    this.beamLife = life;
    this.beamMaxLife = life;
  }

  private applyBeam(mesh: THREE.Mesh, from: THREE.Vector3, len: number, radius: number): void {
    mesh.position.copy(from);
    mesh.quaternion.copy(this.tmpQ);
    mesh.scale.set(radius, len, radius);
    mesh.visible = true;
  }

  burst(pos: THREE.Vector3, color: number, count = 16, speed = 3, life = 0.55, size = 0.16): void {
    const n = Math.max(1, Math.min(BURST_PARTICLES, count));
    let slot: Burst | undefined;
    for (const b of this.bursts) {
      if (!b.active) {
        slot = b;
        break;
      }
    }
    if (!slot) {
      // Semua sibuk: timpa slot yang umur sisanya paling kecil.
      slot = this.bursts[0];
      for (const b of this.bursts) if (b.life / b.maxLife < slot.life / slot.maxLife) slot = b;
    }
    const arr = slot.positions;
    const vels = slot.velocities;
    for (let i = 0; i < n; i++) {
      arr[i * 3] = pos.x;
      arr[i * 3 + 1] = pos.y;
      arr[i * 3 + 2] = pos.z;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const sp = speed * (0.4 + Math.random() * 0.8);
      vels[i * 3] = Math.sin(phi) * Math.cos(theta) * sp;
      vels[i * 3 + 1] = Math.cos(phi) * sp;
      vels[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * sp;
    }
    slot.active = true;
    slot.count = n;
    slot.life = life;
    slot.maxLife = life;
    slot.points.visible = true;
    slot.points.geometry.setDrawRange(0, n);
    (slot.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    slot.points.geometry.computeBoundingSphere();
    // Partikel menyebar sejauh speed*life dari titik spawn — perlebar sphere
    // awal (titik) agar burst di tepi layar tidak pop-in.
    const bs = slot.points.geometry.boundingSphere;
    if (bs) bs.radius += speed * life * 1.2;
    slot.mat.color.set(color);
    slot.mat.size = size;
    slot.mat.opacity = 1;
  }

  // Riak lantai saat pellet pertama kali menjadi rest. Cursor round-robin
  // menimpa slot terlama secara bergiliran — tanpa scan dan tanpa alokasi.
  private spawnRipple(pos: THREE.Vector3, baseScale: number, reducedMotion: boolean): void {
    const slot = this.ripples[this.rippleCursor];
    if (!slot) return;
    this.rippleCursor = (this.rippleCursor + 1) % RIPPLE_SLOTS;
    slot.active = true;
    slot.maxLife = RIPPLE_LIFE * (reducedMotion ? 0.7 : 1);
    slot.life = slot.maxLife;
    // Radius akhir sebanding ukuran pellet; reducedMotion memperkecil riak.
    slot.maxScale = 0.95 * baseScale * (reducedMotion ? 0.65 : 1);
    // Sedikit di bawah titik rest pellet agar ring tampak di permukaan pasir,
    // bukan melayang tepat di tengah pellet.
    slot.mesh.position.set(pos.x, Math.max(0.14, pos.y - 0.12), pos.z);
    slot.mesh.scale.setScalar(slot.maxScale * 0.24);
    slot.mesh.visible = true;
    slot.mat.opacity = 0.7;
  }

  update(
    dt: number,
    t: number,
    subPos: THREE.Vector3,
    onCoin: (value: number, pos: THREE.Vector3) => void,
    reducedMotion = false,
  ): void {
    const spinScale = reducedMotion ? 0.3 : 1;
    // Pellet tenggelam pelan, bergoyang, lalu diam di dasar sebentar.
    for (const p of this.pellets) {
      if (!p.active) {
        // Pellet yang dimakan ikan harus hilang visualnya, bukan ghost.
        if (p.mesh.visible) p.mesh.visible = false;
        continue;
      }
      p.age += dt;
      if (p.rest) {
        p.restT -= dt;
        if (p.restT < 1) p.mesh.scale.setScalar(Math.max(0.01, p.baseScale * p.restT));
        if (p.restT <= 0) {
          p.active = false;
          p.mesh.visible = false;
        }
        continue;
      }
      p.vel.y += (-1.15 - p.vel.y) * Math.min(1, dt * 3);
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.position.x += Math.sin(t * 2.4 + p.seed) * dt * 0.3 * spinScale;
      p.mesh.position.z += Math.cos(t * 2.1 + p.seed) * dt * 0.25 * spinScale;
      // Arus tangki mendorong makanan yang masih melayang/tenggelam.
      // Pellet yang sudah rest SENGAJA tidak ikut: cabang rest di atas sudah
      // `continue`, karena makanan yang sudah di pasir harus diam (riak
      // pendaratannya tetap di tempat, ikan yang memungutnya tidak digeser)
      // — arus hanya membawa makanan yang jatuh, bukan menggeser yang mendarat.
      p.mesh.position.x += this.currentX * dt * 1.6;
      // Redam drift horizontal & tahan di dalam tangki — jangan tembus kaca.
      p.vel.x *= Math.exp(-1.5 * dt);
      p.vel.z *= Math.exp(-1.5 * dt);
      clampToTank(p.mesh.position, 0.35);
      p.mesh.rotation.y += dt * 1.5 * spinScale;
      if (p.mesh.position.y < 0.45) {
        p.mesh.position.y = 0.35 + (p.seed % 0.15);
        p.rest = true;
        p.restT = 5;
        // Transisi rest pertama (cabang ini hanya tercapai saat belum rest):
        // beri umpan balik "mendarat" lewat riak lantai.
        this.spawnRipple(p.mesh.position, p.baseScale, reducedMotion);
      }
    }

    // Coin tenggelam, berputar, tertarik magnet sub saat dekat, diam di dasar ~18 dtk.
    // Percik magnet hanya untuk coin terdekat yang tertarik (di luar radius
    // kumpul 1.1) — menahan laju burst tanpa perlu alokasi posisi baru.
    let nearestMagnetCoin: Coin | null = null;
    let nearestMagnetDistSq = Infinity;
    for (const c of this.coins) {
      if (!c.active) {
        // Coin yang dinonaktifkan pet pengumpul harus hilang visualnya, bukan ghost.
        if (c.mesh.visible) c.mesh.visible = false;
        continue;
      }
      c.age += dt;
      const pos = c.mesh.position;
      // Scale-in sesaat saat coin muncul (pop-in lembut, bukan langsung penuh).
      if (c.spawnT < 1) {
        c.spawnT = Math.min(1, c.spawnT + dt * 4);
        if (!c.rest) c.mesh.scale.setScalar(Math.max(0.01, c.baseScale * c.spawnT * (2 - c.spawnT)));
      }
      if (c.rest) {
        c.mesh.rotation.y += dt * 0.6 * spinScale;
        c.restT -= dt;
        if (c.restT < 2) c.mesh.scale.setScalar(Math.max(0.01, c.baseScale * (c.restT / 2)));
        if (c.restT <= 0) {
          c.active = false;
          c.mesh.visible = false;
          continue;
        }
      } else {
        c.vel.y += (-0.8 - c.vel.y) * Math.min(1, dt * 2.5);
        c.vel.x *= Math.exp(-1.2 * dt);
        c.vel.z *= Math.exp(-1.2 * dt);
        pos.addScaledVector(c.vel, dt);
        pos.x += Math.sin(t * 2 + c.seed) * dt * 0.35 * spinScale;
        if (pos.y < 0.38) {
          pos.y = 0.32;
          c.rest = true;
          c.restT = 18;
          c.mesh.rotation.x = 0.4;
        }
      }
      c.mesh.rotation.y += dt * 3 * spinScale;
      const distSq = pos.distanceToSquared(subPos);
      if (distSq < 2.6 * 2.6) {
        // Magnet: makin dekat sub, makin kuat tarikan.
        const pull = 6.5 * (1 - Math.sqrt(distSq) / 2.6) + 2;
        this.tmpDir.copy(subPos).sub(pos).normalize();
        pos.addScaledVector(this.tmpDir, pull * dt);
        if (distSq >= 1.1 * 1.1 && distSq < nearestMagnetDistSq) {
          nearestMagnetDistSq = distSq;
          nearestMagnetCoin = c;
        }
      }
      clampToTank(pos, 0.35);
      if (distSq < 1.1 * 1.1) {
        c.active = false;
        c.mesh.visible = false;
        c.mesh.rotation.x = 0;
        onCoin(c.value, pos);
      }
    }

    // Percik magnet coin: peluang dt*1.5 per frame untuk coin terdekat saja,
    // plus cooldown — panen terasa berenergi tanpa membanjiri burst pool.
    // Hanya pakai slot bebas; burst publik menimpa slot lama saat penuh dan
    // itu tidak boleh mencuri slot ledakan predator/telur yang penting.
    this.magnetSparkleCooldown -= dt;
    if (
      nearestMagnetCoin &&
      this.magnetSparkleCooldown <= 0 &&
      Math.random() < dt * 1.5 * (reducedMotion ? 0.3 : 1)
    ) {
      let hasFreeSlot = false;
      for (const b of this.bursts) {
        if (!b.active) {
          hasFreeSlot = true;
          break;
        }
      }
      if (hasFreeSlot) {
        // Sama seperti spawnCoin: clamp 0..3 dan cabang berlian paling awal
        // supaya percik magnet coin tier 3 berwarna biru-putih, bukan ungu.
        const tier = Math.min(3, Math.max(0, coinTier(nearestMagnetCoin.value)));
        const color = tier >= 3 ? 0xe0f2fe : tier >= 2 ? 0xc084fc : tier === 1 ? 0xfde68a : 0xf5f5f4;
        this.burst(nearestMagnetCoin.mesh.position, color, 5, 1.3, 0.35, 0.12);
        this.magnetSparkleCooldown = 0.12;
      }
    }

    // Beam laser memudar cepat (zap memakai umur penuhnya sendiri, 0,18 dtk).
    if (this.beamLife > 0) {
      this.beamLife -= dt;
      const f = this.beamMaxLife > 0 ? Math.max(0, this.beamLife / this.beamMaxLife) : 0;
      this.beamMatCore.opacity = 0.95 * f;
      this.beamMatGlow.opacity = 0.35 * f;
      if (this.beamLife <= 0) {
        this.beamCore.visible = false;
        this.beamGlow.visible = false;
      }
    }

    // Burst partikel melayang lalu nonaktif (slot dikembalikan ke pool).
    for (const b of this.bursts) {
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.active = false;
        b.points.visible = false;
        continue;
      }
      const attr = b.points.geometry.attributes.position as THREE.BufferAttribute;
      const arr = b.positions;
      const damp = Math.exp(-2.2 * dt);
      const limit = b.count * 3;
      let particleIndex = 0;
      for (let j = 0; j < limit; j += 3, particleIndex++) {
        b.velocities[j] *= damp;
        b.velocities[j + 1] = b.velocities[j + 1] * damp + dt * 0.7; // gelembung naik pelan
        b.velocities[j + 2] *= damp;
        arr[j] += b.velocities[j] * dt;
        arr[j + 1] += b.velocities[j + 1] * dt;
        arr[j + 2] += b.velocities[j + 2] * dt;
        // Drift samping sin halus berbasis index partikel: perpindahan tambahan
        // bolak-balik (integral sinusoida terbatas) agar lintasan tidak kaku
        // lurus, tanpa menyimpan velocity baru atau alokasi per frame.
        arr[j] += Math.sin(t * 5.1 + particleIndex * 1.93) * dt * 0.45 * spinScale;
        arr[j + 2] += Math.cos(t * 4.4 + particleIndex * 2.71) * dt * 0.35 * spinScale;
      }
      attr.needsUpdate = true;
      b.mat.opacity = Math.min(1, (b.life / b.maxLife) * 1.6);
    }

    // Riak lantai mengembang (ease-out) sambil memudar, lalu slot dikembalikan.
    for (const r of this.ripples) {
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const prog = 1 - r.life / r.maxLife;
      const ease = 1 - (1 - prog) * (1 - prog);
      r.mesh.scale.setScalar(r.maxScale * (0.24 + 0.76 * ease));
      r.mat.opacity = 0.7 * (1 - prog);
    }
  }
}
