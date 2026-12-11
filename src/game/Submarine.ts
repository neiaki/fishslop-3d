import * as THREE from "three";
import type { Input } from "./Input";
import { TANK, haloSprite, subSpeed } from "./types";

const ZERO = new THREE.Vector3(0, 0, 0);

/**
 * Submarine prosedural (maju menghadap +Z) + controller.
 * Gerakan sepenuhnya relatif kamera: W selalu maju ke arah kamera melihat,
 * sehingga terasa seperti berenang di game 3D third-person.
 */
export class Submarine {
  readonly group = new THREE.Group();
  private model = new THREE.Group();
  private propeller = new THREE.Group();
  private wingL: THREE.Mesh;
  private wingR: THREE.Mesh;
  private beaconMat: THREE.MeshStandardMaterial;
  private chuteTip = new THREE.Object3D();
  private noseTip = new THREE.Object3D();

  readonly velocity = new THREE.Vector3();
  speedMag = 0;
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector3();
  /** Referensi "atas" persisten untuk orientasi — lihat update(). */
  private upRef = new THREE.Vector3(0, 1, 0);
  private tmpUp = new THREE.Vector3();

  constructor() {
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.45, roughness: 0.32 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0x0e7490, metalness: 0.4, roughness: 0.4 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.4 });
    const finMat = new THREE.MeshStandardMaterial({ color: 0xea580c, metalness: 0.3, roughness: 0.45 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x9be7ff,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      roughness: 0.05,
      metalness: 0,
      clearcoat: 1,
    });

    // Badan utama: kapsul diputar agar sejajar sumbu Z (depan-belakang).
    // Dipendekkan supaya ujung depannya berhenti di z≈1.1 — kokpit pilot
    // berada di depannya di dalam dome, bukan terkubur di dalam hull.
    const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.58, 1.05, 8, 20), hullMat);
    hull.rotation.x = Math.PI / 2;
    hull.scale.set(1, 1, 0.92);
    this.model.add(hull);

    // Cincin stripe di tengah badan.
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.585, 0.07, 10, 32), accentMat);
    stripe.position.z = -0.35;
    this.model.add(stripe);
    const stripe2 = new THREE.Mesh(new THREE.TorusGeometry(0.585, 0.05, 10, 32), accentMat);
    stripe2.position.z = 0.42;
    this.model.add(stripe2);

    // Dome kaca depan — pilot berada di dalamnya, di depan ujung hull.
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.52, 28, 20), glassMat);
    dome.position.set(0, 0.12, 1.28);
    dome.scale.set(1.05, 1, 0.88);
    this.model.add(dome);
    const domeRing = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.08, 10, 32), darkMat);
    domeRing.position.set(0, 0.12, 1.06);
    this.model.add(domeRing);
    // Bulkhead gelap di belakang pilot supaya siluetnya kontras di balik kaca.
    const bulkhead = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 18, 12),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 }),
    );
    bulkhead.scale.set(1, 0.95, 0.45);
    bulkhead.position.set(0, 0.1, 0.92);
    this.model.add(bulkhead);

    // Pilot kecil di dalam dome (terlihat dari depan — detail yang menghidupkan scene).
    const pilot = new THREE.Group();
    const pilotBody = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.7 }),
    );
    pilotBody.scale.set(1, 1.15, 0.9);
    pilotBody.position.y = -0.05;
    pilot.add(pilotBody);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.21, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0xf2c49b, roughness: 0.6 }),
    );
    head.position.set(0, 0.28, 0.05);
    pilot.add(head);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.23, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.45),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 }),
    );
    cap.position.set(0, 0.33, 0.05);
    pilot.add(cap);
    const goggles = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.045, 8, 20),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.35 }),
    );
    goggles.position.set(0, 0.3, 0.22);
    pilot.add(goggles);
    pilot.position.set(0, 0, 1.14);
    this.model.add(pilot);

    // Menara atas + periskop.
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 0.5, 16), hullMat);
    tower.position.set(0, 0.62, -0.2);
    this.model.add(tower);
    const towerTop = new THREE.Mesh(new THREE.SphereGeometry(0.31, 16, 10), hullMat);
    towerTop.scale.set(1, 0.5, 1);
    towerTop.position.set(0, 0.86, -0.2);
    this.model.add(towerTop);
    const periscope = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.38, 10), darkMat);
    periscope.position.set(0.22, 0.99, -0.05);
    this.model.add(periscope);
    const periHead = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.26, 10), darkMat);
    periHead.rotation.x = Math.PI / 2;
    periHead.position.set(0.22, 1.2, 0.1);
    this.model.add(periHead);

    // Lampu beacon berkedip di menara.
    this.beaconMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 0.4,
      roughness: 0.4,
    });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), this.beaconMat);
    beacon.position.set(0, 1.02, -0.35);
    this.model.add(beacon);

    // Antena.
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6), darkMat);
    antenna.position.set(-0.3, 1.05, -0.45);
    antenna.rotation.z = 0.25;
    this.model.add(antenna);

    // Sirip samping (banking saat belok).
    const wingGeo = new THREE.BoxGeometry(0.95, 0.07, 0.5);
    this.wingL = new THREE.Mesh(wingGeo, finMat);
    this.wingL.position.set(-0.85, -0.05, -0.55);
    this.wingL.rotation.z = 0.18;
    this.wingL.rotation.y = -0.45; // sweep ke belakang agar tepi sayap tidak seperti kumis dari depan
    this.model.add(this.wingL);
    this.wingR = new THREE.Mesh(wingGeo, finMat);
    this.wingR.position.set(0.85, -0.05, -0.55);
    this.wingR.rotation.z = -0.18;
    this.wingR.rotation.y = 0.45;
    this.model.add(this.wingR);

    // Sirip ekor vertikal + horizontal.
    const tailV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, 0.7), finMat);
    tailV.position.set(0, 0.35, -1.3);
    this.model.add(tailV);
    const tailH = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.08, 0.6), finMat);
    tailH.position.set(0, 0, -1.3);
    this.model.add(tailH);
    const keel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.45, 0.9), finMat);
    keel.position.set(0, -0.55, -0.55);
    this.model.add(keel);

    // Propeller di buritan.
    const propHub = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 12), darkMat);
    propHub.rotation.x = -Math.PI / 2;
    this.propeller.add(propHub);
    const bladeGeo = new THREE.BoxGeometry(0.1, 0.66, 0.04);
    bladeGeo.translate(0, 0.36, 0);
    for (let i = 0; i < 3; i++) {
      const bladePivot = new THREE.Group();
      const blade = new THREE.Mesh(bladeGeo, darkMat);
      blade.rotation.y = 0.5;
      bladePivot.add(blade);
      bladePivot.rotation.z = (i / 3) * Math.PI * 2;
      this.propeller.add(bladePivot);
    }
    this.propeller.position.set(0, 0, -1.55);
    this.model.add(this.propeller);

    // Saluran makanan di perut sub (pellet keluar dari sini).
    const chute = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.32, 12), darkMat);
    chute.position.set(0, -0.55, 0.25);
    this.model.add(chute);
    this.chuteTip.position.set(0, -0.78, 0.25);
    this.model.add(this.chuteTip);

    // Titik asal laser di haluan.
    this.noseTip.position.set(0, 0.05, 1.78);
    this.model.add(this.noseTip);

    // Lampu sorot haluan.
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff7cc,
      emissive: 0xffe9a8,
      emissiveIntensity: 1.2,
    });
    for (const sx of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), lampMat);
      lamp.position.set(sx * 0.44, -0.24, 1.08);
      this.model.add(lamp);
      const halo = haloSprite(0xffe9a8, 0.45, 0.45);
      halo.position.copy(lamp.position);
      this.model.add(halo);
    }
    const spot = new THREE.SpotLight(0xffe9b0, 60, 22, 0.55, 0.65, 1.2);
    spot.position.set(0, 0, 1.3);
    spot.target.position.set(0, -0.3, 9);
    // Lampu dipasang di group (bukan model) agar tetap menyala saat model
    // disembunyikan karena kamera terdesak dinding.
    this.group.add(spot);
    this.group.add(spot.target);

    // Shadow hanya untuk bagian besar: detail kecil (pilot, propeller, lampu)
    // tidak terlihat bayangannya di pasir, tapi mahal me-render ulang.
    const casters = new Set<THREE.Object3D>([
      hull, tower, towerTop, this.wingL, this.wingR, tailV, tailH, keel, stripe, stripe2,
    ]);
    this.model.traverse((obj) => {
      if (casters.has(obj)) obj.castShadow = true;
    });

    this.group.add(this.model);
    this.group.traverse((obj) => {
      obj.frustumCulled = true;
    });
  }

  get position(): THREE.Vector3 {
    return this.group.position;
  }

  /** Posisi dunia mulut saluran makanan (tempat pellet spawn). */
  getChuteWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.chuteTip.getWorldPosition(out);
  }

  /** Posisi dunia titik asal laser. */
  getNoseWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.noseTip.getWorldPosition(out);
  }

  /** Sembunyikan/tampilkan model saja (lampu di group tetap menyala). */
  setVisible(v: boolean): void {
    this.model.visible = v;
  }

  update(
    dt: number,
    time: number,
    input: Input,
    camForward: THREE.Vector3,
    camRight: THREE.Vector3,
    engineLevel: number,
    reducedMotion = false,
  ): void {
    const fwdIn =
      (input.isDown("KeyW") || input.isDown("ArrowUp") || input.touch.forward ? 1 : 0) -
      (input.isDown("KeyS") || input.isDown("ArrowDown") || input.touch.back ? 1 : 0);
    const strafeIn =
      (input.isDown("KeyD") || input.isDown("ArrowRight") || input.touch.right ? 1 : 0) -
      (input.isDown("KeyA") || input.isDown("ArrowLeft") || input.touch.left ? 1 : 0);
    const vertIn =
      (input.isDown("Space") || input.touch.up ? 1 : 0) -
      (input.isDown("KeyC") || input.touch.down ? 1 : 0);

    const desired = this.tmpV
      .set(0, 0, 0)
      .addScaledVector(camForward, fwdIn)
      .addScaledVector(camRight, strafeIn);
    desired.y += vertIn;
    if (desired.lengthSq() > 1) desired.normalize();

    const boost = input.boosting ? 1.65 : 1;
    const maxSpeed = subSpeed(engineLevel) * boost;
    this.tmpV2.copy(desired).multiplyScalar(maxSpeed);

    // Responsivitas naik dengan level engine; lerp eksponensial = gerak mulus frame-rate independent.
    const responsiveness = 2.6 + engineLevel * 0.8;
    const blend = 1 - Math.exp(-responsiveness * dt);
    this.velocity.lerp(this.tmpV2, blend);

    // Posisi + nolkan komponen kecepatan menabrak dinding agar sub tidak
    // "menekan kaca" dan tidak perlu menguras momentum saat berbalik.
    this.position.addScaledVector(this.velocity, dt);
    const p = this.position;
    const mx = TANK.halfX - 1.6;
    const mz = TANK.halfZ - 1.6;
    if (p.x < -mx) { p.x = -mx; if (this.velocity.x < 0) this.velocity.x = 0; }
    else if (p.x > mx) { p.x = mx; if (this.velocity.x > 0) this.velocity.x = 0; }
    if (p.z < -mz) { p.z = -mz; if (this.velocity.z < 0) this.velocity.z = 0; }
    else if (p.z > mz) { p.z = mz; if (this.velocity.z > 0) this.velocity.z = 0; }
    if (p.y < 1.3) { p.y = 1.3; if (this.velocity.y < 0) this.velocity.y = 0; }
    else if (p.y > TANK.height - 1.6) { p.y = TANK.height - 1.6; if (this.velocity.y > 0) this.velocity.y = 0; }
    this.speedMag = this.velocity.length();

    // Orientasi mengikuti arah kecepatan (haluan +Z diarahkan ke vel) dengan
    // referensi atas persisten yang di-ortogonalkan ulang terhadap dir tiap
    // frame. Ini kontinu saat dir mendekati vertikal — tanpa roll-flip 180°
    // yang terjadi bila up absolut diganti diskontinu di dekat kutub.
    if (this.speedMag > 0.4) {
      const dir = this.tmpV.copy(this.velocity).normalize();
      this.tmpUp.copy(this.upRef);
      if (Math.abs(this.tmpUp.dot(dir)) > 0.999) {
        this.tmpUp.set(0, 1, 0).applyQuaternion(this.group.quaternion);
        if (Math.abs(this.tmpUp.dot(dir)) > 0.999) this.tmpUp.set(1, 0, 0);
      }
      this.tmpUp.addScaledVector(dir, -this.tmpUp.dot(dir)).normalize();
      this.upRef.copy(this.tmpUp);
      this.tmpM.lookAt(dir, ZERO, this.upRef);
      this.tmpQ.setFromRotationMatrix(this.tmpM);
      this.group.quaternion.slerp(this.tmpQ, 1 - Math.exp(-5 * dt));
    }

    // Efek visual: bobbing saat diam (kontinu terhadap kecepatan), banking saat strafe.
    const idle = THREE.MathUtils.clamp(1 - this.speedMag / 2, 0.35, 1);
    this.model.position.y = Math.sin(time * 1.6) * 0.05 * idle * (reducedMotion ? 0 : 1);
    this.model.rotation.z += (-strafeIn * 0.38 - this.model.rotation.z) * Math.min(1, dt * 6);
    const pitchVis = THREE.MathUtils.clamp(
      -vertIn * 0.25 + Math.sin(time * 1.3) * 0.02 * (reducedMotion ? 0 : 1),
      -0.4,
      0.4,
    );
    this.model.rotation.x += (pitchVis - this.model.rotation.x) * Math.min(1, dt * 5);
    // Sayap dihaluskan menuju target (bukan lompat instan saat strafe berubah).
    const wingBlend = Math.min(1, dt * 10);
    this.wingL.rotation.z += (0.18 + strafeIn * 0.3 - this.wingL.rotation.z) * wingBlend;
    this.wingR.rotation.z += (-0.18 + strafeIn * 0.3 - this.wingR.rotation.z) * wingBlend;

    this.propeller.rotation.z -= (2 + this.speedMag * 2.4) * dt * (reducedMotion ? 0.3 : 1);
    this.beaconMat.emissiveIntensity = reducedMotion ? 1.1 : Math.sin(time * 4.5) > 0.2 ? 3.2 : 0.25;
  }
}
