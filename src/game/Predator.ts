import * as THREE from "three";
import { TANK, haloSprite } from "./types";

type PredatorState = "idle" | "enter" | "hunt" | "leave" | "dead";

const X_AXIS = new THREE.Vector3(1, 0, 0);

/**
 * "Gloop" — predator angler prosedural (menghadap +X).
 * Muncul dari permukaan, memburu ikan terdekat, makan satu ekor lalu pergi.
 * Game yang memutuskan kapan spawn, kena laser, dan kapan ia menangkap ikan.
 */
export class Predator {
  readonly group = new THREE.Group();
  private model = new THREE.Group();
  private tailPivot = new THREE.Group();
  private jawPivot = new THREE.Group();
  private lurePivot = new THREE.Group();
  private finL = new THREE.Group();
  private finR = new THREE.Group();
  private bodyMat: THREE.MeshStandardMaterial;

  state: PredatorState = "idle";
  private hp = 3;
  private maxHp = 3;
  private speedBase = 3.1;
  private hpPips: THREE.Mesh[] = [];

  readonly velocity = new THREE.Vector3();
  private dirVec = new THREE.Vector3(-1, 0, 0);
  /** Diisi Game tiap frame: posisi ikan buruan (atau null). */
  targetPos: THREE.Vector3 | null = null;
  private stateT = 0;
  private flashT = 0;
  private snapT = 0;
  private tmpQ = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();
  private tmpDesired = new THREE.Vector3();

  constructor() {
    this.bodyMat = new THREE.MeshStandardMaterial({
      color: 0x4c1d95,
      roughness: 0.55,
      metalness: 0.15,
      emissive: 0x2e1065,
      emissiveIntensity: 0.5,
    });
    const bellyMat = new THREE.MeshStandardMaterial({ color: 0x7e5bb5, roughness: 0.7 });
    const finMat = new THREE.MeshStandardMaterial({
      color: 0x3b1178,
      roughness: 0.6,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const toothMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    });

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 18), this.bodyMat);
    body.scale.set(2.7, 1.55, 1.25);
    body.castShadow = true;
    this.model.add(body);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), bellyMat);
    belly.scale.set(2.2, 1.15, 1.0);
    belly.position.set(0.15, -0.28, 0);
    this.model.add(belly);

    // Rongga mulut: cakram gelap di moncong, dikelilingi gigi yang menunjuk
    // ke pusat mulut (bukan bola menonjol dengan gigi keluar).
    const mouth = new THREE.Mesh(
      new THREE.CircleGeometry(0.46, 24),
      new THREE.MeshStandardMaterial({ color: 0x170a2b, roughness: 0.95, side: THREE.DoubleSide }),
    );
    mouth.rotation.y = Math.PI / 2;
    mouth.scale.set(1.1, 0.82, 1);
    mouth.position.set(1.3, -0.08, 0);
    this.model.add(mouth);

    const toothGeo = new THREE.ConeGeometry(0.07, 0.34, 5);
    const mouthCenter = new THREE.Vector3(1.14, -0.08, 0);
    const coneUp = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2;
      const tooth = new THREE.Mesh(toothGeo, toothMat);
      tooth.position.set(1.34, -0.08 + Math.cos(ang) * 0.3, Math.sin(ang) * 0.42);
      const inward = mouthCenter.clone().sub(tooth.position).normalize();
      tooth.quaternion.setFromUnitVectors(coneUp, inward);
      this.model.add(tooth);
    }

    // Rahang bawah yang bisa membuka-menutup.
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 10), this.bodyMat);
    jaw.scale.set(1.5, 0.32, 0.95);
    jaw.position.set(0.55, -0.1, 0);
    jaw.castShadow = true;
    this.jawPivot.add(jaw);
    for (let i = 0; i < 5; i++) {
      const tooth = new THREE.Mesh(toothGeo, toothMat);
      tooth.position.set(1.05, 0.12, -0.3 + i * 0.15);
      tooth.scale.setScalar(0.8);
      this.jawPivot.add(tooth);
    }
    this.jawPivot.position.set(0.55, -0.42, 0);
    this.model.add(this.jawPivot);

    // Mata menyala + tanduk.
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), eyeMat);
      eye.position.set(0.98, 0.38, side * 0.44);
      this.model.add(eye);
      const eyeHalo = haloSprite(0xef4444, 0.5, 0.55);
      eyeHalo.position.copy(eye.position);
      this.model.add(eyeHalo);
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.55, 6), toothMat);
      horn.position.set(0.72, 0.72, side * 0.4);
      horn.rotation.z = 0.9;
      horn.rotation.x = -side * 0.35;
      this.model.add(horn);
    }

    // Lure bercahaya di batang melengkung (ciri khas anglerfish).
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1.15, 6), finMat);
    stem.position.set(0.42, 0.32, 0);
    stem.rotation.z = -0.5;
    this.lurePivot.add(stem);
    const lure = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 12, 10),
      new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x22d3ee,
        emissiveIntensity: 1.8,
        roughness: 0.3,
      }),
    );
    lure.position.set(0.72, 0.78, 0);
    this.lurePivot.add(lure);
    const lureHalo = haloSprite(0x22d3ee, 0.85, 0.65);
    lureHalo.position.copy(lure.position);
    this.lurePivot.add(lureHalo);
    this.lurePivot.position.set(0.55, 0.62, 0);
    this.model.add(this.lurePivot);

    // Duri sepanjang punggung (geometri cone dipakai bersama).
    const spineGeo = new THREE.ConeGeometry(0.09, 0.4, 5);
    for (let i = 0; i < 5; i++) {
      const spine = new THREE.Mesh(spineGeo, finMat);
      spine.position.set(0.6 - i * 0.42, 0.72 - Math.abs(i - 2) * 0.06, 0);
      spine.rotation.z = 0.35;
      this.model.add(spine);
    }

    // Sirip samping seperti sayap kelelawar.
    const wingGeo = new THREE.CylinderGeometry(0.04, 0.42, 1.25, 4);
    const wingLMesh = new THREE.Mesh(wingGeo, finMat);
    wingLMesh.rotation.x = Math.PI / 2;
    wingLMesh.position.z = 0.55;
    wingLMesh.scale.set(1, 1, 0.35);
    this.finL.add(wingLMesh);
    this.finL.position.set(0.15, 0.05, 0.5);
    this.model.add(this.finL);
    const wingRMesh = new THREE.Mesh(wingGeo, finMat);
    wingRMesh.rotation.x = -Math.PI / 2;
    wingRMesh.position.z = -0.55;
    wingRMesh.scale.set(1, 1, 0.35);
    this.finR.add(wingRMesh);
    this.finR.position.set(0.15, 0.05, -0.5);
    this.model.add(this.finR);

    // Ekor besar.
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 6), finMat);
    tail.rotation.z = Math.PI / 2;
    tail.scale.set(1.15, 1, 0.2);
    tail.position.x = -0.5;
    tail.castShadow = true;
    this.tailPivot.add(tail);
    this.tailPivot.position.set(-1.15, 0, 0);
    this.model.add(this.tailPivot);

    // Pip indikator HP melayang di atas kepala — pemain bisa membaca sisa HP.
    const pipMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.6,
      roughness: 0.4,
    });
    const pipGeo = new THREE.SphereGeometry(0.09, 10, 8);
    for (let i = 0; i < 8; i++) {
      const pip = new THREE.Mesh(pipGeo, pipMat);
      pip.position.set((i - 3.5) * 0.24, 0.98, 0);
      this.model.add(pip);
      this.hpPips.push(pip);
    }

    this.group.add(this.model);
    this.group.visible = false;
    this.group.scale.setScalar(1.25);
  }

  get active(): boolean {
    return this.state !== "idle";
  }

  get position(): THREE.Vector3 {
    return this.group.position;
  }

  /** Perkiraan posisi mulut untuk cek tangkapan & titik kena laser. */
  mouthPos(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.position).addScaledVector(this.dirVec, 1.55);
  }

  spawn(level: number): void {
    // Skala berlanjut bertahap hingga cap akhir jauh: HP +1 tiap 3 level (cap 12 di L28+),
    // speed cap 6.0 (L20+); interval predator juga terus turun (types.predatorInterval).
    this.maxHp = Math.min(12, 3 + Math.floor(Math.max(0, level - 1) / 3));
    this.hp = this.maxHp;
    this.speedBase = Math.min(6.0, 3.0 + level * 0.15);
    this.bodyMat.emissive.setHex(0x2e1065);
    this.bodyMat.emissiveIntensity = 0.5;
    this.updatePips();
    this.group.position.set(
      (Math.random() - 0.5) * (TANK.halfX * 2 - 12),
      TANK.height + 1.5,
      (Math.random() - 0.5) * (TANK.halfZ * 2 - 8),
    );
    this.velocity.set(0, -2.2, 0);
    this.dirVec.set(0, -1, 0);
    this.state = "enter";
    this.stateT = 0;
    this.snapT = 0;
    this.group.visible = true;
    this.group.quaternion.identity();
    this.model.rotation.set(0, 0, 0);
  }

  /** Game memanggil ini saat ikan tertangkap: Gloop kekenyangan lalu pergi. */
  afterCatch(): void {
    if (this.state === "hunt" || this.state === "enter") {
      this.state = "leave";
      this.stateT = 0;
      this.snapT = 0.6;
    }
  }

  private updatePips(): void {
    this.hpPips.forEach((pip, i) => {
      pip.visible = i < Math.max(0, this.hp);
    });
  }

  /** Mengembalikan true bila tembakan ini membunuhnya. */
  damage(amount: number): boolean {
    if (!this.active || this.state === "dead" || this.state === "leave") return false;
    this.hp -= amount;
    this.flashT = 0.3;
    this.bodyMat.emissive.setHex(0x991b1b);
    this.updatePips();
    if (this.hp <= 0) {
      // Flash pukulan pembunuh langsung terlihat (cabang dead return lebih awal).
      this.bodyMat.emissiveIntensity = 2.4;
      this.state = "dead";
      this.stateT = 0;
      return true;
    }
    return false;
  }

  private deactivate(): void {
    this.state = "idle";
    this.group.visible = false;
    this.targetPos = null;
  }

  update(dt: number, time: number, reducedMotion = false): void {
    if (!this.active) return;
    this.stateT += dt;
    const pos = this.position;
    const desired = this.tmpDesired;

    switch (this.state) {
      case "enter": {
        const ty = this.targetPos ? this.targetPos.y + 2 : 8;
        desired.set(pos.x * 0.4, ty, pos.z * 0.4).sub(pos).normalize().multiplyScalar(this.speedBase * 0.8);
        if (pos.y < TANK.height - 3 || this.stateT > 3.5) this.state = "hunt";
        break;
      }
      case "hunt": {
        if (this.targetPos) {
          desired.copy(this.targetPos).sub(pos);
          const d = desired.length();
          desired.normalize().multiplyScalar(d > 3 ? this.speedBase : this.speedBase * 0.75);
        } else {
          desired.set(Math.cos(time * 0.4) * 2, Math.sin(time * 0.7) * 0.8, Math.sin(time * 0.4) * 2);
        }
        break;
      }
      case "leave": {
        desired.set(pos.x * 0.3, TANK.height + 3, pos.z * 0.5).sub(pos).normalize().multiplyScalar(4.2);
        if (pos.y > TANK.height + 0.5) {
          this.deactivate();
          return;
        }
        break;
      }
      case "dead": {
        this.velocity.set(0, -1.1, 0);
        pos.addScaledVector(this.velocity, dt);
        this.model.rotation.x += dt * 2.2;
        this.model.rotation.z += dt * 1.1;
        if (this.stateT > 1.6 || pos.y < 1) this.deactivate();
        return;
      }
    }

    const responsiveness = this.state === "hunt" ? 2.2 : 3.2;
    this.velocity.lerp(desired, 1 - Math.exp(-responsiveness * dt));
    pos.addScaledVector(this.velocity, dt);

    const spd = this.velocity.length();
    if (spd > 0.2) {
      this.tmpV.copy(this.velocity).multiplyScalar(1 / spd);
      this.dirVec.lerp(this.tmpV, 1 - Math.exp(-6 * dt)).normalize();
      this.tmpQ.setFromUnitVectors(X_AXIS, this.dirVec);
      this.group.quaternion.slerp(this.tmpQ, 1 - Math.exp(-8 * dt));
    }

    // Animasi: ekor, sirip, lure, rahang.
    const flap = Math.sin(time * (this.state === "hunt" ? 7 : 4.5));
    this.tailPivot.rotation.y = Math.sin(time * 3.4) * 0.4;
    this.finL.rotation.x = flap * 0.45;
    this.finR.rotation.x = -flap * 0.45;
    const lureAmp = reducedMotion ? 0.2 : 1;
    this.lurePivot.rotation.z = Math.sin(time * 2.1) * 0.28 * lureAmp;
    this.lurePivot.rotation.x = Math.cos(time * 1.7) * 0.18 * lureAmp;

    if (this.snapT > 0) {
      this.snapT -= dt;
      this.jawPivot.rotation.z = -0.55 * Math.sin(Math.min(1, this.snapT / 0.6) * Math.PI);
    } else if (this.state === "hunt") {
      // Rahang membuka-tutup pelan saat memburu.
      const open = 0.18 + Math.sin(time * 2.6) * 0.14;
      this.jawPivot.rotation.z = -Math.max(0.04, open);
    } else {
      this.jawPivot.rotation.z *= Math.exp(-6 * dt);
    }

    if (this.flashT > 0) {
      this.flashT -= dt;
      this.bodyMat.emissive.setHex(0x991b1b);
      this.bodyMat.emissiveIntensity = 0.5 + this.flashT * 6;
      if (this.flashT <= 0) this.bodyMat.emissive.setHex(0x2e1065);
    } else {
      this.bodyMat.emissiveIntensity = 0.5;
    }
  }
}
