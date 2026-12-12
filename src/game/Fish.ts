import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { OUT_STRIDE } from "./RustCore";
import {
  FISH_KINDS,
  LEVEL_COIN_MULT,
  LEVEL_SCALE_MULT,
  STAGE_SCALE,
  TANK,
  canBreed,
  clampToTank,
  fishLevel,
  growthStage,
  nextBreedDelay,
  type FishKindDef,
  type FishKindId,
  type FoodItem,
} from "./types";

export interface FishContext {
  foods: readonly FoodItem[];
  predatorPos: THREE.Vector3 | null;
  /** Per pellet (sejajar foods): true bila pellet sedang didekati bayi. */
  foodBabyNear?: readonly boolean[];
  /** Preferensi gerak berkurang: wag dekoratif diredam (keputusan AI tetap). */
  reducedMotion?: boolean;
  /** Desired velocity hasil inti Rust per step (stride 4 per ikan); null bila WASM tak tersedia. */
  rustDesired?: Float32Array | null;
  onEat: (fish: Fish, ultra?: boolean) => void;
  /** Pengali gigitan semua pellet step ini (Plankton Bloom = 2). Default 1. */
  eatMult?: number;
  onGrow: (fish: Fish) => void;
  /** Dipanggil saat level ikan naik (1-5) karena gigitan menembus ambang berikutnya. */
  onLevelUp?: (fish: Fish) => void;
  onCoin: (pos: THREE.Vector3, value: number, fish?: Fish, ultra?: boolean) => void;
  /**
   * Dipanggil saat ikan dewasa siap melahirkan. Game mengantrekan kelahiran
   * dan men-spawn bayi SETELAH loop update ikan selesai (bukan di tengah
   * iterasi) — callback ini tidak boleh memodifikasi daftar ikan.
   */
  onBreed?: (mother: Fish) => void;
}

const X_AXIS = new THREE.Vector3(1, 0, 0);

// Geometri dipakai ulang antar ikan — jangan dibuat per instance.
const pecFinGeo = new THREE.ConeGeometry(0.2, 0.42, 4);
const mouthGeo = new THREE.SphereGeometry(0.5, 10, 8);
const stripeGeo = new THREE.SphereGeometry(0.5, 12, 10);
// Geometri bintik guppy dibagi semua instance (jangan dispose per ikan);
// bentuk pipihnya dibuat lewat scale mesh, bukan geometri baru per bintik.
const guppySpotGeo = new THREE.SphereGeometry(0.5, 10, 8);
const eyeGeo = new THREE.SphereGeometry(0.09, 10, 8);
const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.25 });
const highlightGeo = new THREE.SphereGeometry(0.032, 8, 6);
const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const mouthMat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.6 });

/**
 * Badan fusiform dari profil LatheGeometry: moncong di ujung profil atas,
 * menyempit ke peduncle ekor di bawah — siluet ikan sungguhan, bukan bola.
 * Profil adalah pasangan [radius, sepanjang sumbu] dengan sumbu diputar ke +X.
 */
function latheBodyGeo(profile: Array<[number, number]>): THREE.LatheGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateZ(-Math.PI / 2); // +Y profil (arah kepala) -> +X
  geo.computeVertexNormals();
  return geo;
}

const BODY_GEO: Record<FishKindId, { geo: THREE.LatheGeometry; maxDiam: number; span: number }> = {
  guppy: {
    geo: latheBodyGeo([
      [0.05, -0.6], [0.13, -0.48], [0.2, -0.3], [0.27, -0.08],
      [0.3, 0.14], [0.26, 0.34], [0.16, 0.5], [0.03, 0.6],
    ]),
    maxDiam: 0.6,
    span: 1.2,
  },
  tetra: {
    geo: latheBodyGeo([
      [0.04, -0.6], [0.1, -0.48], [0.16, -0.3], [0.22, -0.08],
      [0.24, 0.14], [0.2, 0.34], [0.12, 0.5], [0.02, 0.6],
    ]),
    maxDiam: 0.48,
    span: 1.2,
  },
  angel: {
    geo: latheBodyGeo([
      [0.05, -0.55], [0.12, -0.4], [0.24, -0.18], [0.34, 0.08],
      [0.36, 0.26], [0.28, 0.44], [0.14, 0.56], [0.02, 0.62],
    ]),
    maxDiam: 0.72,
    span: 1.17,
  },
};

/** Ekor per jenis: kipas membulat (guppy), garpu (tetra), panjang (angel). */
function tailShapeGeo(kind: FishKindId): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  if (kind === "guppy") {
    s.moveTo(0, 0);
    s.quadraticCurveTo(-0.5, 0.44, -0.64, 0.16);
    s.quadraticCurveTo(-0.52, 0, -0.64, -0.16);
    s.quadraticCurveTo(-0.5, -0.44, 0, 0);
  } else if (kind === "tetra") {
    s.moveTo(0, 0.07);
    s.lineTo(-0.58, 0.38);
    s.lineTo(-0.4, 0);
    s.lineTo(-0.58, -0.38);
    s.lineTo(0, -0.07);
    s.closePath();
  } else {
    s.moveTo(0, 0.1);
    s.lineTo(-0.52, 0.32);
    s.lineTo(-0.44, 0);
    s.lineTo(-0.52, -0.32);
    s.lineTo(0, -0.1);
    s.closePath();
  }
  return new THREE.ShapeGeometry(s);
}

const TAIL_GEO: Record<FishKindId, THREE.ShapeGeometry> = {
  guppy: tailShapeGeo("guppy"),
  tetra: tailShapeGeo("tetra"),
  angel: tailShapeGeo("angel"),
};

/** Sirip punggung segitiga mengikuti lengkung tulang punggung. */
const DORSAL_SHAPE_GEO: THREE.ShapeGeometry = (() => {
  const s = new THREE.Shape();
  s.moveTo(0.22, 0);
  s.quadraticCurveTo(0.02, 0.3, -0.12, 0.32);
  s.quadraticCurveTo(-0.3, 0.18, -0.34, 0.02);
  s.closePath();
  return new THREE.ShapeGeometry(s);
})();

interface KindVisual {
  body: [number, number, number]; // dimensi desain (panjang, tinggi, lebar) badan lathe
  tailScale: number;
  veil: boolean;
}

const VISUALS: Record<FishKindId, KindVisual> = {
  guppy: { body: [1.2, 0.62, 0.36], tailScale: 1.35, veil: false },
  tetra: { body: [0.98, 0.55, 0.3], tailScale: 0.95, veil: false },
  angel: { body: [0.95, 1.18, 0.3], tailScale: 1.0, veil: true },
};

/**
 * Ikan prosedural (menghadap +X) dengan AI sederhana tapi hidup:
 * cari pellet terdekat, makan & tumbuh, kabur dari predator, berkeliaran,
 * dan menjatuhkan coin saat dewasa. Pemisahan antar-ikan ditangani Game.
 */
export class Fish {
  readonly kindId: FishKindId;
  readonly def: FishKindDef;
  readonly group = new THREE.Group();
  private model = new THREE.Group();
  private tailPivot = new THREE.Group();
  private veilBottom: THREE.Mesh | null = null;
  private veilTop: THREE.Mesh | null = null;
  private pecL: THREE.Group | null = null;
  private pecR: THREE.Group | null = null;
  private dorsal: THREE.Mesh | null = null;
  private dorsalBaseX = 1;
  private dorsalBaseY = 1;
  private mouth: THREE.Mesh | null = null;
  private mouthPulse = 0;
  private turnBend = 0;
  private bodyMat: THREE.MeshStandardMaterial;
  private finMat: THREE.MeshStandardMaterial;
  /** Disimpan agar varian mutan mewarnai seluruh siluet, bukan hanya badan. */
  private bellyMat!: THREE.MeshStandardMaterial;
  private tailMat!: THREE.MeshStandardMaterial;
  /** Material aksen per jenis (stripe tetra / veil angel) untuk varian rainbow. */
  private accentMat: THREE.MeshStandardMaterial | null = null;
  private tailStripeMat: THREE.MeshStandardMaterial | null = null;
  /** Material bintik guppy disimpan agar ikut recolor mutan (emas/rainbow). */
  private spotMat: THREE.MeshStandardMaterial | null = null;
  /** Material/geometri per-instance lain (belly, tail, stripe, veil) untuk dispose. */
  private extraMats: THREE.Material[] = [];
  private extraGeos: THREE.BufferGeometry[] = [];

  readonly velocity = new THREE.Vector3();
  /** Indeks ikan pada buffer batch Rust step ini; diisi Game tiap step. */
  rustIndex = -1;
  private dirVec = new THREE.Vector3(1, 0, 0);
  eaten = 0;
  stage = 0;
  /** Varian langka: 0 normal, 1 emas (coin ×3), 2 rainbow (coin ×2, warna berputar). */
  mutant = 0;
  /** Level ikan 1-5 dari total gigitan (fishLevel di types.ts). */
  level = 1;
  private coinCd: number;
  /** Sisa detik sampai kelahiran berikutnya (hanya berjalan saat dewasa). */
  private breedCd: number;
  /** Stempel waktu game saat boost pasangan terakhir diterima (maks sekali per step). */
  pairBoostStamp = -1;
  private wanderTarget = new THREE.Vector3();
  private wanderT = 0;
  private phase = Math.random() * Math.PI * 2;
  private scalePulse = 0;
  private tmpQ = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector3();
  private tmpDesired = new THREE.Vector3();

  constructor(kindId: FishKindId, pos: THREE.Vector3, colorHex: number) {
    this.kindId = kindId;
    this.def = FISH_KINDS[kindId];
    const vis = VISUALS[kindId];
    const [len, hgt, wid] = vis.body;

    // Jitter hue/lightness kecil per individu supaya ikan sejenis tidak identik;
    // dipakai konsisten oleh semua material turunan warna dasar di bawah.
    const fishColor = new THREE.Color(colorHex)
      .offsetHSL(
        (Math.random() - 0.5) * 0.04,
        (Math.random() - 0.5) * 0.1,
        (Math.random() - 0.5) * 0.12,
      )
      .getHex();

    this.bodyMat = new THREE.MeshStandardMaterial({
      color: fishColor,
      roughness: 0.42,
      metalness: 0.12,
      emissive: fishColor,
      emissiveIntensity: 0.12,
    });
    this.finMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(fishColor).multiplyScalar(0.75),
      roughness: 0.55,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Badan fusiform lathe: panjang/tinggi/lebar menyamai dimensi desain.
    const bodyDef = BODY_GEO[kindId];
    const body = new THREE.Mesh(bodyDef.geo, this.bodyMat);
    body.scale.set((len * 1.05) / bodyDef.span, hgt / bodyDef.maxDiam, wid / bodyDef.maxDiam);
    body.castShadow = true;
    this.model.add(body);

    // Perut lebih terang di bagian bawah badan (dua-warna).
    this.bellyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(fishColor).lerp(new THREE.Color(0xffffff), 0.5),
      roughness: 0.55,
    });
    this.extraMats.push(this.bellyMat);
    const belly = new THREE.Mesh(bodyDef.geo, this.bellyMat);
    belly.scale.set(body.scale.x * 0.99, body.scale.y * 0.78, body.scale.z * 0.97);
    belly.position.y = -hgt * 0.14;
    this.model.add(belly);

    // Ekor berbentuk per jenis pada pivot supaya bisa bergoyang (wag).
    this.tailMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(fishColor).lerp(new THREE.Color(0xffffff), 0.2),
      emissive: fishColor,
      emissiveIntensity: 0.25,
      roughness: 0.5,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.extraMats.push(this.tailMat);
    const tail = new THREE.Mesh(TAIL_GEO[kindId], this.tailMat);
    tail.scale.setScalar(vis.tailScale);
    tail.position.x = -0.04;
    this.tailPivot.add(tail);
    this.tailPivot.position.set(-len * 0.48, 0, 0);
    this.model.add(this.tailPivot);

    // Sirip punggung segitiga mengikuti tulang punggung.
    const dorsal = new THREE.Mesh(DORSAL_SHAPE_GEO, this.finMat);
    dorsal.position.set(len * 0.16, hgt * 0.36, 0);
    this.dorsalBaseX = kindId === "angel" ? 1.6 : 1.15;
    this.dorsalBaseY = kindId === "angel" ? 1.35 : 1;
    dorsal.scale.set(this.dorsalBaseX, this.dorsalBaseY, 1);
    this.dorsal = dorsal;
    this.model.add(dorsal);

    // Sirip dada kecil di kedua sisi, pada pivot supaya bisa mengepak.
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(len * 0.12, -hgt * 0.12, side * (wid / 2));
      const fin = new THREE.Mesh(pecFinGeo, this.finMat);
      fin.position.set(0, 0, side * 0.14);
      fin.rotation.set(side * 1.9, 0, -0.7);
      fin.scale.set(0.8, 0.8, 0.15);
      pivot.add(fin);
      this.model.add(pivot);
      if (side < 0) this.pecL = pivot;
      else this.pecR = pivot;
    }

    // Mata & highlight digabung jadi 2 mesh total (bukan 4) untuk menekan draw call.
    const eyeParts = [-1, 1].map((side) =>
      eyeGeo.clone().translate(len * 0.3, hgt * 0.14, side * wid * 0.4),
    );
    const eyesMerged = mergeGeometries(eyeParts);
    eyeParts.forEach((g) => g.dispose());
    if (eyesMerged) {
      this.extraGeos.push(eyesMerged);
      this.model.add(new THREE.Mesh(eyesMerged, eyeMat));
    }
    const hlParts = [-1, 1].map((side) =>
      highlightGeo.clone().translate(len * 0.3 + 0.035, hgt * 0.14 + 0.035, side * (wid * 0.4 + 0.055)),
    );
    const hlMerged = mergeGeometries(hlParts);
    hlParts.forEach((g) => g.dispose());
    if (hlMerged) {
      this.extraGeos.push(hlMerged);
      this.model.add(new THREE.Mesh(hlMerged, highlightMat));
    }
    const mouth = new THREE.Mesh(mouthGeo, mouthMat);
    mouth.scale.set(0.1, 0.12, 0.16);
    mouth.position.set(len * 0.5, -hgt * 0.05, 0);
    this.mouth = mouth;
    this.model.add(mouth);

    // Bintik guppy: 3 bintik per sisi supaya pola flank terlihat dari kedua
    // arah kamera. Sphere pipih (scale z kecil) ditanam sedikit di permukaan
    // lathe — z makin sempit ke belakang mengikuti profil badan yang
    // menyempit ke peduncle, supaya bintik tidak melayang di luar siluet.
    // Khusus guppy: stripe tetra & veil angel tidak boleh tertimpa pola ini.
    if (kindId === "guppy") {
      this.spotMat = new THREE.MeshStandardMaterial({
        // Lebih gelap dari fishColor agar kontras di flank tanpa jadi hitam pekat.
        color: new THREE.Color(fishColor).multiplyScalar(0.55),
        roughness: 0.6,
      });
      this.extraMats.push(this.spotMat);
      const spotMat = this.spotMat;
      const spots: Array<[number, number, number]> = [
        [-0.24, 0.05, 0.33],
        [-0.02, -0.03, 0.44],
        [0.18, 0.02, 0.44],
      ];
      for (const side of [-1, 1]) {
        for (const [sx, sy, sz] of spots) {
          const spot = new THREE.Mesh(guppySpotGeo, spotMat);
          spot.scale.set(0.2, 0.15, 0.05);
          spot.position.set(len * sx, hgt * sy, side * wid * sz);
          spot.castShadow = false;
          this.model.add(spot);
        }
      }
    }

    // Garis neon khas Neon Tetra.
    if (kindId === "tetra") {
      this.accentMat = new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x22d3ee,
        emissiveIntensity: 1.1,
        roughness: 0.4,
      });
      this.extraMats.push(this.accentMat);
      const stripe = new THREE.Mesh(stripeGeo, this.accentMat);
      // Garis neon longitudinal kepala->ekor (bukan cincin melintang).
      stripe.scale.set(len * 0.82, hgt * 0.22, wid * 1.06);
      stripe.position.set(len * 0.02, hgt * 0.18, 0);
      this.model.add(stripe);
      this.tailStripeMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xef4444,
        emissiveIntensity: 0.9,
        roughness: 0.5,
      });
      this.extraMats.push(this.tailStripeMat);
      const tailStripe = new THREE.Mesh(stripeGeo, this.tailStripeMat);
      tailStripe.scale.set(len * 0.16, hgt * 0.2, wid * 1.06);
      tailStripe.position.set(-len * 0.36, -hgt * 0.04, 0);
      this.model.add(tailStripe);
    }

    // Tirai sirip panjang khas Angelfish: segitiga menjuntai ke belakang
    // dari punggung (atas) dan perut (bawah), bukan persegi translusen.
    if (vis.veil) {
      this.accentMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(fishColor).lerp(new THREE.Color(0xffffff), 0.45),
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        side: THREE.DoubleSide,
        roughness: 0.6,
      });
      this.extraMats.push(this.accentMat);
      const shape = new THREE.Shape();
      shape.moveTo(0.12, 0.3);
      shape.lineTo(-0.95, 0.08);
      shape.lineTo(-0.78, -0.24);
      shape.lineTo(0.05, -0.16);
      shape.closePath();
      const veilGeo = new THREE.ShapeGeometry(shape);
      this.extraGeos.push(veilGeo);
      const veilTop = new THREE.Mesh(veilGeo, this.accentMat);
      veilTop.position.set(-len * 0.05, hgt * 0.3, 0);
      this.model.add(veilTop);
      const veilBot = new THREE.Mesh(veilGeo, this.accentMat);
      veilBot.position.set(-len * 0.05, -hgt * 0.3, 0);
      veilBot.scale.y = -1;
      this.model.add(veilBot);
      this.veilBottom = veilBot;
      this.veilTop = veilTop;
    }

    this.group.add(this.model);
    this.group.position.copy(pos);
    this.group.scale.setScalar(this.def.size * STAGE_SCALE[0]);
    this.coinCd = 3 + Math.random() * 4;
    // Jeda kelahiran pertama penuh sejak lahir; hanya berjalan saat dewasa,
    // jadi bayi hasil breeding tidak bisa langsung beranak begitu tumbuh.
    this.breedCd = nextBreedDelay(kindId, Math.random());
    this.pickWanderTarget();
  }

  get position(): THREE.Vector3 {
    return this.group.position;
  }

  /** Posisi kepala (mulut) — dipakai untuk cek makan. */
  headPos(out: THREE.Vector3): THREE.Vector3 {
    const reach = 0.55 * this.group.scale.x;
    return out.copy(this.position).addScaledVector(this.dirVec, reach);
  }

  /** Target berkeliaran saat ini — diisi ke buffer batch Rust oleh Game. */
  wanderTargetPos(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.wanderTarget);
  }

  private pickWanderTarget(): void {
    this.wanderTarget.set(
      (Math.random() - 0.5) * (TANK.halfX * 2 - 6),
      2 + Math.random() * (TANK.height - 4),
      (Math.random() - 0.5) * (TANK.halfZ * 2 - 5),
    );
    this.wanderT = 3 + Math.random() * 3;
    if (this.wanderTarget.distanceToSquared(this.position) < 9) {
      this.wanderTarget.x *= -0.7;
      this.wanderTarget.z *= -0.7;
    }
  }

  update(dt: number, time: number, ctx: FishContext): void {
    const pos = this.position;
    const stageSpeed = 0.85 + this.stage * 0.18;
    const desired = this.tmpDesired.set(0, 0, 0);
    let responsiveness = 2.6;

    // Wander di-tick Game sebagai pre-pass sebelum buffer Rust disnapshot,
    // sehingga jalur Rust & TS membaca target yang sama pada step ini.
    const rustDesired = ctx.rustDesired;
    if (rustDesired && this.rustIndex >= 0) {
      // Jalur Rust: desired velocity + responsivitas dari inti WASM batch.
      const o = this.rustIndex * OUT_STRIDE;
      desired.set(rustDesired[o], rustDesired[o + 1], rustDesired[o + 2]);
      responsiveness = rustDesired[o + 3];
    } else {
      // Jalur TypeScript murni (fallback bila WASM tidak tersedia).
      const speed = this.def.speed * stageSpeed;
      const predDistSq = ctx.predatorPos ? pos.distanceToSquared(ctx.predatorPos) : Infinity;

      if (ctx.predatorPos && predDistSq < 8.5 * 8.5) {
        // Kabur menjauhi predator, sedikit ke atas untuk menghindari sudut mati.
        desired.copy(pos).sub(ctx.predatorPos);
        desired.y += 1.2;
        desired.normalize().multiplyScalar(this.def.speed * 1.6 * stageSpeed);
        responsiveness = 6;
      } else {
        // Cari pellet aktif terdekat dalam radius tangki yang diperluas.
        let bestFood: FoodItem | null = null;
        let bestDist = 16 * 16;
        const head = this.headPos(this.tmpV2);
        for (let fi = 0; fi < ctx.foods.length; fi++) {
          const food = ctx.foods[fi];
          if (!food.active) continue;
          // Ikan dewasa mengalah: jangan rebut pellet yang sedang didekati bayi
          // (flag foodBabyNear dihitung sekali per step oleh Game).
          if (this.stage >= 2 && ctx.foodBabyNear?.[fi]) continue;
          const d = head.distanceToSquared(food.position);
          if (d < bestDist) {
            bestDist = d;
            bestFood = food;
          }
        }
        if (bestFood) {
          desired.copy(bestFood.position).sub(pos);
          const dist = desired.length();
          const seekFactor = dist < 1.6 ? 0.55 : this.stage >= 2 ? 0.7 : 1;
          desired.normalize().multiplyScalar(speed * seekFactor);
        } else {
          desired.copy(this.wanderTarget).sub(pos);
          if (desired.lengthSq() > 0.001) desired.normalize().multiplyScalar(speed * 0.55);
          else desired.set(0, 0, 0);
        }
      }

      // Soft steering menjauhi dinding supaya ikan tidak mentok kaca.
      const m = 3;
      if (pos.x < -TANK.halfX + m) desired.x += (m - (pos.x + TANK.halfX)) * speed * 0.9;
      if (pos.x > TANK.halfX - m) desired.x -= (m - (TANK.halfX - pos.x)) * speed * 0.9;
      if (pos.z < -TANK.halfZ + m) desired.z += (m - (pos.z + TANK.halfZ)) * speed * 0.9;
      if (pos.z > TANK.halfZ - m) desired.z -= (m - (TANK.halfZ - pos.z)) * speed * 0.9;
      if (pos.y < 1.6) desired.y += (1.6 - pos.y) * speed;
      if (pos.y > TANK.height - 1.6) desired.y -= (pos.y - (TANK.height - 1.6)) * speed;
    }

    this.velocity.lerp(desired, 1 - Math.exp(-responsiveness * dt));
    pos.addScaledVector(this.velocity, dt);
    clampToTank(pos, 0.8);

    const spd = this.velocity.length();
    if (spd > 0.15) {
      this.tmpV.copy(this.velocity).multiplyScalar(1 / spd);
      this.dirVec.lerp(this.tmpV, 1 - Math.exp(-7 * dt)).normalize();
      this.tmpQ.setFromUnitVectors(X_AXIS, this.dirVec);
      this.group.quaternion.slerp(this.tmpQ, 1 - Math.exp(-10 * dt));
    }

    // Goyangan ekor & badan mengikuti kecepatan (direduksi saat reduced-motion).
    const wagScale = ctx.reducedMotion ? 0.3 : 1;
    const wagFreq = 5 + spd * 2.4;
    const wagAmp = (0.3 + Math.min(0.4, spd * 0.06)) * wagScale;
    this.tailPivot.rotation.y = Math.sin(time * wagFreq + this.phase) * wagAmp;
    // Lengkung badan ekstra saat membelok: dirVec tertinggal dari arah velocity
    // sesaat, komponen-Y cross product-nya menandai belokan (positif = ke -Z).
    const turnTarget =
      spd > 0.15
        ? THREE.MathUtils.clamp(
            this.dirVec.z * this.tmpV.x - this.dirVec.x * this.tmpV.z,
            -1,
            1,
          )
        : 0;
    this.turnBend += (turnTarget - this.turnBend) * Math.min(1, dt * 6);
    this.model.rotation.y =
      Math.sin(time * wagFreq + this.phase) * 0.09 * wagScale +
      this.turnBend * 0.28 * wagScale;
    // Body roll lembut: banking masuk belokan pada model child saja, supaya
    // quaternion heading group (dirVec) & posisi kepala untuk makan tetap akurat.
    // turnBend sudah di-lerp halus di atas, jadi tidak perlu lerp kedua.
    // Tandanya negatif: turnBend positif = belok ke -Z, punggung (+Y) harus
    // miring ke -Z, sedangkan rotasi-X positif memiringkan +Y ke +Z.
    this.model.rotation.x = -this.turnBend * 0.12 * wagScale;
    if (this.veilBottom && this.veilTop) {
      this.veilBottom.rotation.y = Math.sin(time * wagFreq + this.phase + 0.7) * 0.35 * wagScale;
      this.veilTop.rotation.y = -Math.sin(time * wagFreq + this.phase + 0.7) * 0.35 * wagScale;
    }
    // Sirip pektoral mengepak naik-turun sinkron wag ekor: pivot pecL/pecR
    // tanpa rotasi awal di konstruktor (fin di dalamnya yang miring keluar),
    // jadi rotasi-X pivot mengayun ujung fin pada bidang YZ. Kedua pivot
    // wajib tanda berlawanan (fin kiri di -Z, kanan di +Z) agar keduanya
    // bergerak vertikal bersamaan, bukan saling menegasikan. Amplitudo
    // 0,45 rad, frekuensi wagFreq mengikuti kecepatan, phase -0,9 membuat
    // kepakan sedikit tertinggal dari wag ekor, dan wagScale meredamnya
    // x0,3 saat reducedMotion.
    if (this.pecL && this.pecR) {
      const flapPec = Math.sin(time * wagFreq + this.phase - 0.9) * wagScale;
      this.pecL.rotation.x = -0.3 - flapPec * 0.45;
      this.pecR.rotation.x = 0.3 + flapPec * 0.45;
    }

    // Kilau emissive halus per frame: osilasi kecil di atas basis mutan/level
    // supaya ikan tidak terlihat menyala statis. Formula frame ini yang
    // menang atas penetapan diam di applyMutant/gainBites/restoreEaten
    // (penetapan awal tetap ada sebagai nilai sebelum frame pertama) —
    // terutama, mutan emas/rainbow tidak boleh turun ke basis level saat
    // naik level. Clamp 0,04 menjaga basis level terendah tetap terlihat.
    const emissiveBasis =
      this.mutant === 1 ? 0.45 : this.mutant === 2 ? 0.18 : this.levelEmissiveIntensity(this.level);
    this.bodyMat.emissiveIntensity = Math.max(
      0.04,
      emissiveBasis + Math.sin(time * 2.2 + this.phase) * 0.03,
    );

    // Makan: cek kepala menyentuh pellet.
    const head = this.headPos(this.tmpV2);
    const eatRadius = 0.5 + this.def.size * 0.45 * this.stageScale();
    for (let fi = 0; fi < ctx.foods.length; fi++) {
      const food = ctx.foods[fi];
      if (!food.active) continue;
      // Konsisten dengan pencarian: dewasa juga tidak merebut gigitan bayi.
      if (this.stage >= 2 && ctx.foodBabyNear?.[fi]) continue;
      if (head.distanceToSquared(food.position) < eatRadius * eatRadius) {
        food.active = false;
        // Ultrabait bernilai tetap 8 — tidak digandakan Bloom, supaya sekali klik tidak melompati dua tahap sekaligus.
        this.eaten += food.ultra === true ? food.bites : food.bites * (ctx.eatMult ?? 1);
        // Mulut membuka sesaat + lunge mikro ke arah pellet (hanya saat makan,
        // jadi jalur flee/coin tanpa pellet tidak terpengaruh).
        this.mouthPulse = 1;
        this.tmpV.copy(food.position).sub(pos);
        if (this.tmpV.lengthSq() > 1e-6) {
          this.velocity.addScaledVector(this.tmpV.normalize(), 0.5);
        }
        ctx.onEat(this, food.ultra === true);
        if (food.ultra === true) {
          // Ultrabait terbayar langsung: coin besar dijatuhkan di titik makan.
          const ultraPos = this.tmpV.copy(pos);
          ultraPos.y -= 0.5 * this.stageScale();
          ctx.onCoin(ultraPos, 60, this, true);
        }
        const ns = growthStage(this.eaten);
        if (ns > this.stage) {
          this.stage = ns;
          this.scalePulse = 1;
          ctx.onGrow(this);
        }
        const nl = fishLevel(this.eaten);
        if (nl > this.level) {
          this.level = nl;
          this.scalePulse = 1;
          this.bodyMat.emissiveIntensity = this.levelEmissiveIntensity(nl);
          ctx.onLevelUp?.(this);
        }
        break;
      }
    }

    // Ikan dewasa menjatuhkan coin secara berkala.
    if (this.stage >= 2) {
      this.coinCd -= dt;
      if (this.coinCd <= 0) {
        this.coinCd =
          this.def.coinInterval * (this.level >= 4 ? 0.75 : 1) * (0.7 + Math.random() * 0.7);
        const dropPos = this.tmpV.copy(pos);
        dropPos.y -= 0.5 * this.stageScale();
        const mutantMult = this.mutant === 1 ? 3 : this.mutant === 2 ? 2 : 1;
        ctx.onCoin(
          dropPos,
          Math.round(this.def.coinValue * LEVEL_COIN_MULT[this.level - 1] * mutantMult),
          this,
        );
      }
    }

    // Beranak (ala Insaniquarium): ikan dewasa melahirkan bayi sejenis secara
    // berkala. Cooldown di-reset walau Game menolak spawn (tangki penuh /
    // mode attract) supaya tidak menembak callback tiap frame.
    if (canBreed(this.stage) && ctx.onBreed) {
      this.breedCd -= dt;
      if (this.breedCd <= 0) {
        this.breedCd = nextBreedDelay(this.kindId, Math.random());
        this.scalePulse = 1; // "pop" kecil pada induk sebagai penanda visual
        ctx.onBreed(this);
      }
    }

    // Rainbow berputar pelan sepanjang hidupnya (tanpa alokasi: mutasi warna
    // pada material yang sudah ada, fase per individu dari phase bawaan).
    if (this.mutant === 2) {
      const hue = (time * 0.12 + this.phase) % 1;
      this.bodyMat.color.setHSL(hue, 0.7, 0.55);
      this.bellyMat.color.setHSL(hue, 0.55, 0.72);
      this.tailMat.color.setHSL(hue, 0.7, 0.5);
      this.finMat.color.setHSL(hue, 0.7, 0.45);
      this.accentMat?.color.setHSL(hue, 0.65, 0.6);
      this.accentMat?.emissive.setHSL(hue, 0.85, 0.35);
      this.tailStripeMat?.color.setHSL(hue, 0.7, 0.55);
      this.tailStripeMat?.emissive.setHSL(hue, 0.8, 0.4);
      this.spotMat?.color.setHSL(hue, 0.65, 0.32);
    }

    // Mulut meluruh kembali ke skala dasar setelah membuka saat makan.
    this.mouthPulse *= Math.exp(-6 * dt);
    if (this.mouth) {
      this.mouth.scale.set(
        0.1 * (1 + this.mouthPulse * 0.6),
        0.12 * (1 + this.mouthPulse * 0.9),
        0.16 * (1 + this.mouthPulse * 0.3),
      );
    }
    // Sirip dorsal tumbuh mengikuti tahap (di-lerp, bukan skala statis konstruktor).
    if (this.dorsal) {
      const dorsalTarget = STAGE_SCALE[this.stage] * (this.mutant === 2 ? 1.25 : 1);
      const dCurX = this.dorsal.scale.x;
      const dCurY = this.dorsal.scale.y;
      const dK = Math.min(1, dt * 5);
      this.dorsal.scale.set(
        dCurX + (this.dorsalBaseX * dorsalTarget - dCurX) * dK,
        dCurY + (this.dorsalBaseY * dorsalTarget - dCurY) * dK,
        1,
      );
    }

    // Skala tumbuh mulus + pulse sesaat saat naik tahap.
    this.scalePulse *= Math.exp(-5 * dt);
    // Rainbow sedikit lebih besar (“mini-raksasa” langka) selain warnanya.
    const mutantScale = this.mutant === 2 ? 1.25 : 1;
    const targetScale =
      this.def.size * STAGE_SCALE[this.stage] * LEVEL_SCALE_MULT[this.level - 1] * mutantScale * (1 + this.scalePulse * 0.3);
    const cur = this.group.scale.x;
    this.group.scale.setScalar(cur + (targetScale - cur) * Math.min(1, dt * 5));
  }

  stageScale(): number {
    return STAGE_SCALE[this.stage];
  }

  /** Tick berkeliaran per step — dipanggil Game sebagai pre-pass sebelum snapshot Rust. */
  tickWander(dt: number): void {
    this.wanderT -= dt;
    if (this.wanderT <= 0 || this.position.distanceToSquared(this.wanderTarget) < 1.2) {
      this.pickWanderTarget();
    }
  }

  /** Satu sumber intensitas emissive per level ikan (jalur makan, Beetoven, restore). */
  private levelEmissiveIntensity(level: number): number {
    return level >= 5 ? 0.35 : level >= 4 ? 0.22 : 0.12;
  }

  /**
   * Terapkan varian langka (1 emas, 2 rainbow; nilai lain = normal) ke
   * badan, perut, sirip utama, ekor, dan aksen jenis (stripe/veil) —
   * supaya identitasnya konsisten dari jauh. Rainbow berputar warnanya
   * di update().
   */
  applyMutant(m: number): void {
    this.mutant = m === 1 || m === 2 ? m : 0;
    if (this.mutant === 1) {
      this.bodyMat.color.setHex(0xffd700);
      this.bodyMat.emissive.setHex(0xca8a04);
      this.bodyMat.emissiveIntensity = 0.45;
      this.finMat.color.setHex(0xb45309);
      this.bellyMat.color.setHex(0xffe27a);
      this.tailMat.color.setHex(0xf59e0b);
      this.tailMat.emissive.setHex(0xca8a04);
      this.accentMat?.color.setHex(0xf59e0b);
      this.accentMat?.emissive.setHex(0xd97706);
      this.tailStripeMat?.color.setHex(0xf59e0b);
      this.tailStripeMat?.emissive.setHex(0xd97706);
      this.spotMat?.color.setHex(0xb45309);
    } else if (this.mutant === 2) {
      this.bodyMat.emissive.setHex(0xffffff);
      this.bodyMat.emissiveIntensity = 0.18;
    }
  }

  /**
   * Tambah gigitan dari luar jalur makan (pulsa Beetoven). Callback yang sama
   * dengan jalur makan dipanggil saat tahap/level naik, supaya pengumuman
   * dewasa & LEGENDARY tidak hilang hanya karena sumber gigitan berbeda.
   * Skala visual mengikuti di update() seperti biasa.
   */
  gainBites(
    n: number,
    callbacks?: { onGrow?: (fish: Fish) => void; onLevelUp?: (fish: Fish) => void },
  ): { grew: boolean; levelUp: boolean } {
    const add = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
    this.eaten = Math.min(9999, this.eaten + add);
    const ns = growthStage(this.eaten);
    const grew = ns > this.stage;
    this.stage = ns;
    if (grew) {
      this.scalePulse = 1;
      callbacks?.onGrow?.(this);
    }
    const nl = fishLevel(this.eaten);
    const levelUp = nl > this.level;
    if (levelUp) {
      this.level = nl;
      this.scalePulse = 1;
      this.bodyMat.emissiveIntensity = this.levelEmissiveIntensity(nl);
      callbacks?.onLevelUp?.(this);
    }
    return { grew, levelUp };
  }

  /** Percepat kelahiran berikutnya (pasangan dekat di Game) — tidak pernah di bawah 0. */
  reduceBreedCd(seconds: number): void {
    if (canBreed(this.stage) && Number.isFinite(seconds)) {
      this.breedCd = Math.max(0, this.breedCd - seconds);
    }
  }

  /** Pulihkan gigitan dari save agar ikan dewasa tetap dewasa setelah reload. */
  restoreEaten(bites: number): void {
    this.eaten = Math.min(9999, Math.max(0, Math.floor(bites)));
    this.stage = growthStage(this.eaten);
    this.level = fishLevel(this.eaten);
    this.bodyMat.emissiveIntensity = this.levelEmissiveIntensity(this.level);
    this.group.scale.setScalar(this.def.size * STAGE_SCALE[this.stage]);
    this.coinCd = 3 + Math.random() * 4;
    // Acak ulang jeda lahir agar ikan hasil save tidak beranak serentak
    // tepat setelah reload.
    this.breedCd = nextBreedDelay(this.kindId, Math.random());
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.group);
    this.bodyMat.dispose();
    this.finMat.dispose();
    for (const m of this.extraMats) m.dispose();
    for (const g of this.extraGeos) g.dispose();
  }
}
