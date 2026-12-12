import * as THREE from "three";
import { TANK } from "./types";

/** Keempat fase hidup satu lengan kraken; Game hanya membaca `state`. */
type KrakenState = "idle" | "reach" | "grab" | "retreat";

// Durasi & radius adalah kontrak dengan Game: reach memberi pemain waktu
// bereaksi (~1,4 dtk), retreat cukup cepat supaya lengan tidak menggantung
// lama setelah gagal/lepas.
const SEGMENT_COUNT = 6;
const REACH_DURATION_SECONDS = 1.4;
const RETREAT_DURATION_SECONDS = 1.0;
/** Bagian awal retreat dipakai menarik ujung pulang; sisanya untuk tenggelam. */
const RETURN_FRACTION = 0.7;
const GRAB_RADIUS = 2.2;
const ESCAPE_RADIUS = 4;
const BASE_DISTANCE_MIN = 6;
const BASE_DISTANCE_MAX = 9;
const BASE_Y = 0.5;
const BASE_MARGIN = 2;
const SINK_DEPTH = 1.8;
const LIFT_FACTOR = 0.38;
const LIFT_FACTOR_REDUCED_MOTION = 0.12;
const MIN_SEGMENT_LENGTH = 0.0001;

function smoothstep(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Lengan kraken prosedural yang menyerang submarine.
 *
 * Game yang memutuskan kapan lengan muncul (`startGrab`), kapan pemain
 * berhasil lepas (`release`), dan efek kamera saat `state === "grab"`;
 * kelas ini hanya mengurus gerak ujung, kurva lengan, dan modelnya.
 * `group` diasumsikan dipasang di scene tanpa transform (di origin),
 * karena semua anak diposisikan langsung dalam koordinat tangki.
 */
export class Kraken {
  readonly group = new THREE.Group();
  /** Posisi ujung lengan saat ini; di-update setiap `update()`. */
  readonly tipPos = new THREE.Vector3();
  state: KrakenState = "idle";

  private segments: THREE.Mesh[] = [];
  private tipGroup = new THREE.Group();
  private baseMesh: THREE.Mesh;
  /** Titik pangkal lengan di lantai tangki (tempat gundukan batu). */
  private basePos = new THREE.Vector3();
  /** Pangkal efektif setelah offset tenggelam saat retreat (reuse). */
  private baseCur = new THREE.Vector3();
  /** Snapshot posisi sub saat serangan dimulai — titik sambar reach. */
  private reachTarget = new THREE.Vector3();
  /** Posisi ujung saat retreat dimulai, supaya jalan pulang mulus. */
  private retreatStart = new THREE.Vector3();
  /** Titik kontrol bezier: selalu titik tengah pangkal-ujung + angkatan. */
  private controlPoint = new THREE.Vector3();
  /** Sampel kurva sepanjang lengan (SEGMENT_COUNT + 1 titik), reuse. */
  private curvePoints: THREE.Vector3[] = [];
  private tmpTarget = new THREE.Vector3();
  private tmpTangent = new THREE.Vector3();
  private stateT = 0;
  /** 0..1 selama fase tenggelam di akhir retreat. */
  private sink = 0;

  get active(): boolean {
    return this.state !== "idle";
  }

  constructor() {
    this.group.visible = false;

    const startColor = new THREE.Color(0x7e22ce);
    const endColor = new THREE.Color(0x581c87);
    const segmentColor = new THREE.Color();
    const radiusAt = (t: number): number => THREE.MathUtils.lerp(0.42, 0.16, t);

    // Rantai segmen silinder meruncing ke ujung. Geometri diputar sekali di
    // sini supaya sumbu silinder sejajar +Z; dengan begitu segment.lookAt(
    // titik berikutnya) langsung mengarahkannya sepanjang kurva.
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const t0 = i / SEGMENT_COUNT;
      const t1 = (i + 1) / SEGMENT_COUNT;
      segmentColor.lerpColors(startColor, endColor, t0);
      const geo = new THREE.CylinderGeometry(radiusAt(t1), radiusAt(t0), 1, 12);
      geo.rotateX(Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({
        color: segmentColor.getHex(),
        roughness: 0.9,
        metalness: 0,
      });
      const segment = new THREE.Mesh(geo, mat);
      segment.castShadow = true;
      this.segments.push(segment);
      this.group.add(segment);
    }

    // Ujung lengan: bola + pengisap di sisi yang menghadap arah gerak.
    // Kedalaman pengisap dihitung dari permukaan bola supaya terlihat
    // menonjol, bukan tertanam di dalam bola ujung.
    const tipBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 18, 14),
      new THREE.MeshStandardMaterial({ color: 0x581c87, roughness: 0.9, metalness: 0 }),
    );
    tipBall.castShadow = true;
    this.tipGroup.add(tipBall);

    const suckerMat = new THREE.MeshStandardMaterial({
      color: 0xfbcfe8,
      roughness: 0.55,
      metalness: 0,
    });
    const suckerGeo = new THREE.SphereGeometry(0.075, 10, 8);
    const centerSucker = new THREE.Mesh(suckerGeo, suckerMat);
    centerSucker.position.set(0, 0, 0.29);
    centerSucker.scale.set(1, 1, 0.45);
    this.tipGroup.add(centerSucker);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const sucker = new THREE.Mesh(suckerGeo, suckerMat);
      sucker.position.set(Math.cos(ang) * 0.16, Math.sin(ang) * 0.16, 0.25);
      sucker.scale.set(1, 1, 0.45);
      this.tipGroup.add(sucker);
    }
    this.group.add(this.tipGroup);

    // Pangkal: gundukan batu pipih tempat lengan "tumbuh" dari celah lantai.
    this.baseMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.95, flatShading: true }),
    );
    this.baseMesh.scale.set(1.35, 0.55, 1.35);
    this.baseMesh.castShadow = true;
    this.baseMesh.receiveShadow = true;
    this.baseMesh.position.y = BASE_Y;
    this.group.add(this.baseMesh);

    for (let i = 0; i <= SEGMENT_COUNT; i++) {
      this.curvePoints.push(new THREE.Vector3());
    }
  }

  /**
   * Mulai reach: pangkal dipilih di lantai tangki pada jarak horizontal
   * 6–9 unit dari sub (arah acak, di-clamp ke dalam tangki), ujung mulai
   * dari pangkal. Boleh dipanggil kapan saja; serangan yang sedang jalan
   * dibatalkan dan diganti yang baru.
   */
  startGrab(subPos: THREE.Vector3): void {
    const ang = Math.random() * Math.PI * 2;
    const dist =
      BASE_DISTANCE_MIN + Math.random() * (BASE_DISTANCE_MAX - BASE_DISTANCE_MIN);
    this.basePos.set(
      THREE.MathUtils.clamp(
        subPos.x + Math.cos(ang) * dist,
        -TANK.halfX + BASE_MARGIN,
        TANK.halfX - BASE_MARGIN,
      ),
      BASE_Y,
      THREE.MathUtils.clamp(
        subPos.z + Math.sin(ang) * dist,
        -TANK.halfZ + BASE_MARGIN,
        TANK.halfZ - BASE_MARGIN,
      ),
    );
    // Snapshot titik sambar: reach tidak mengejar sub yang bergerak, jadi
    // pemain bisa menghindar dengan berenang menjauh dari titik ini.
    this.reachTarget.copy(subPos);
    this.tipPos.copy(this.basePos);
    this.baseMesh.rotation.y = Math.random() * Math.PI * 2;
    this.stateT = 0;
    this.sink = 0;
    this.state = "reach";
    this.group.visible = true;
    this.layoutArm(0, false);
  }

  /**
   * Lepaskan sub: dari reach/grab beralih ke retreat (ujung ditarik pulang
   * ke pangkal sambil tenggelam). No-op bila sudah idle/retreat.
   */
  release(): void {
    if (this.state === "idle" || this.state === "retreat") return;
    this.beginRetreat();
  }

  update(
    dt: number,
    time: number,
    subPos: THREE.Vector3,
    reducedMotion = false,
  ): void {
    if (this.state === "idle") {
      this.group.visible = false;
      return;
    }

    this.stateT += Math.max(0, dt);

    switch (this.state) {
      case "reach": {
        const progress = THREE.MathUtils.clamp(
          this.stateT / REACH_DURATION_SECONDS,
          0,
          1,
        );
        this.tipPos.lerpVectors(this.basePos, this.reachTarget, smoothstep(progress));
        // Kabur diukur dari titik sambar awal, bukan dari ujung: ujung
        // memang mulai 6–9 unit jauhnya, jadi jarak ke ujung akan selalu
        // > 4 di awal reach dan tidak bisa dipakai sebagai syarat gagal.
        if (subPos.distanceTo(this.reachTarget) > ESCAPE_RADIUS) {
          this.beginRetreat();
        } else if (progress >= 1) {
          if (this.tipPos.distanceTo(subPos) <= GRAB_RADIUS) {
            this.state = "grab";
            this.tipPos.copy(subPos);
          } else {
            this.beginRetreat();
          }
        }
        break;
      }
      case "grab": {
        // Ujung menempel pada sub; denyut lengan diatur di layoutArm.
        this.tipPos.copy(subPos);
        break;
      }
      case "retreat": {
        const progress = THREE.MathUtils.clamp(
          this.stateT / RETREAT_DURATION_SECONDS,
          0,
          1,
        );
        const returnT = smoothstep(progress / RETURN_FRACTION);
        this.sink = smoothstep((progress - RETURN_FRACTION) / (1 - RETURN_FRACTION));
        this.syncBaseCur();
        this.tipPos.lerpVectors(this.retreatStart, this.baseCur, returnT);
        if (progress >= 1) {
          this.state = "idle";
          this.group.visible = false;
          return;
        }
        break;
      }
    }

    this.layoutArm(time, reducedMotion);
  }

  private beginRetreat(): void {
    this.retreatStart.copy(this.tipPos);
    this.state = "retreat";
    this.stateT = 0;
    this.sink = 0;
  }

  /** Pangkal efektif (ikut turun saat tenggelam) + posisi gundukan batu. */
  private syncBaseCur(): void {
    this.baseCur.copy(this.basePos);
    this.baseCur.y -= this.sink * SINK_DEPTH;
    this.baseMesh.position.copy(this.baseCur);
  }

  /**
   * Susun ulang rantai segmen + ujung sepanjang kurva bezier pangkal →
   * titik kontrol (ditinggikan) → ujung. Semua vektor reuse, tanpa
   * alokasi per frame.
   */
  private layoutArm(time: number, reducedMotion: boolean): void {
    this.syncBaseCur();

    const liftFactor = reducedMotion ? LIFT_FACTOR_REDUCED_MOTION : LIFT_FACTOR;
    const distance = this.baseCur.distanceTo(this.tipPos);
    // Denyut pelan hanya saat grab: lengan terasa "memeras" sub, bukan
    // sekadar tali mati. reducedMotion hanya melandaikan kurva.
    const pulse = this.state === "grab" && !reducedMotion ? Math.sin(time * 3.2) * 0.18 : 0;
    this.controlPoint.addVectors(this.baseCur, this.tipPos).multiplyScalar(0.5);
    this.controlPoint.y += distance * liftFactor + pulse;

    for (let i = 0; i <= SEGMENT_COUNT; i++) {
      const t = i / SEGMENT_COUNT;
      const u = 1 - t;
      const w0 = u * u;
      const w1 = 2 * u * t;
      const w2 = t * t;
      this.curvePoints[i].set(
        w0 * this.baseCur.x + w1 * this.controlPoint.x + w2 * this.tipPos.x,
        w0 * this.baseCur.y + w1 * this.controlPoint.y + w2 * this.tipPos.y,
        w0 * this.baseCur.z + w1 * this.controlPoint.z + w2 * this.tipPos.z,
      );
    }

    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const a = this.curvePoints[i];
      const b = this.curvePoints[i + 1];
      const segment = this.segments[i];
      segment.position.addVectors(a, b).multiplyScalar(0.5);
      const length = a.distanceTo(b);
      if (length > MIN_SEGMENT_LENGTH) {
        segment.lookAt(b);
        segment.scale.set(1, 1, length);
      } else {
        segment.scale.set(1, 1, MIN_SEGMENT_LENGTH);
      }
    }

    this.tipGroup.position.copy(this.tipPos);
    const tipScale = this.state === "grab" && !reducedMotion ? 1 + Math.sin(time * 3.2) * 0.08 : 1;
    this.tipGroup.scale.setScalar(tipScale);
    // Pengisap di sisi +Z ujung; arahkan sisi itu sepanjang tangen terakhir
    // kurva supaya ujung "menghadap" arah sambaran sub.
    this.tmpTangent.subVectors(
      this.curvePoints[SEGMENT_COUNT],
      this.curvePoints[SEGMENT_COUNT - 1],
    );
    if (this.tmpTangent.lengthSq() > MIN_SEGMENT_LENGTH * MIN_SEGMENT_LENGTH) {
      this.tmpTangent.normalize();
      this.tmpTarget.copy(this.tipPos).add(this.tmpTangent);
      this.tipGroup.lookAt(this.tmpTarget);
    }
  }
}
