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
  // Material lure & mata disimpan sebagai field agar emissiveIntensity-nya
  // bisa dianimasikan tiap frame (denyut lure, mata menyala saat hunt),
  // bukan material lokal sekali pakai di konstruktor.
  private eyeMat: THREE.MeshStandardMaterial;
  private lureMat: THREE.MeshStandardMaterial;
  private lureHaloMat: THREE.SpriteMaterial;
  private lureHalo: THREE.Sprite;

  state: PredatorState = "idle";
  /** Mode bos King Gloop: HP +12, skala & portal lebih besar, makan sampai 3 ekor sebelum pergi. */
  isKing = false;
  private targetScale = 1.25;
  private eatenThisSpawn = 0;
  private crownGroup = new THREE.Group();
  private hp = 3;
  private maxHp = 3;
  private speedBase = 3.1;
  private hpPips: THREE.Mesh[] = [];
  /** Portal masuk/keluar predator (ditambahkan Game ke scene). */
  readonly portalGroup = new THREE.Group();
  private portalRing1!: THREE.Mesh;
  private portalRing2!: THREE.Mesh;
  private portalDiscMat!: THREE.MeshBasicMaterial;
  private portalPos = new THREE.Vector3();
  private portalMode: "enter" | "exit" | "" = "enter";
  private portalT = 0;
  private shrinkT = 0;
  /** Skala saat masuk leave — shrink portal keluar relatif dari nilai ini (tangkap-dini tak melompat). */
  private leaveStartScale = 1.25;

  readonly velocity = new THREE.Vector3();
  private dirVec = new THREE.Vector3(-1, 0, 0);
  /** Diisi Game tiap frame: posisi ikan buruan (atau null). */
  targetPos: THREE.Vector3 | null = null;
  private stateT = 0;
  private flashT = 0;
  private snapT = 0;
  // Fase animasi dekoratif diakumulasi dari delta waktu, bukan time*freq:
  // frekuensi berubah mengikuti kecepatan/jarak buruan, dan fase yang
  // diakumulasi tidak melompat saat time sesi sudah besar.
  private lurePhase = 0;
  private jawPhase = 0;
  private swimPhase = 0;
  private animTime = 0;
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
    this.eyeMat = new THREE.MeshStandardMaterial({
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
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), this.eyeMat);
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
    this.lureMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    });
    const lure = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), this.lureMat);
    lure.position.set(0.72, 0.78, 0);
    this.lurePivot.add(lure);
    this.lureHalo = haloSprite(0x22d3ee, 0.85, 0.65);
    this.lureHalo.position.copy(lure.position);
    // Halo ikut berdenyut bersama bola lure (opacity & skala sprite).
    this.lureHaloMat = this.lureHalo.material as THREE.SpriteMaterial;
    this.lurePivot.add(this.lureHalo);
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

    // Mahkota emas King Gloop: band silinder + lima ujung cone di atas
    // kepala depan. Hanya terlihat saat spawn mode king (diatur spawn/
    // deactivate) supaya bos langsung terbedakan dari Gloop biasa.
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xb45309,
      emissiveIntensity: 0.35,
      metalness: 0.85,
      roughness: 0.3,
    });
    const crownBand = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.16, 12), goldMat);
    crownBand.castShadow = true;
    this.crownGroup.add(crownBand);
    const crownSpikeGeo = new THREE.ConeGeometry(0.09, 0.3, 6);
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(crownSpikeGeo, goldMat);
      spike.position.set(Math.cos(ang) * 0.21, 0.19, Math.sin(ang) * 0.21);
      spike.castShadow = true;
      this.crownGroup.add(spike);
    }
    // Kecil di puncak kepala (x≈0): di antara barisan duri punggung dan
    // busur batang lure di depan, jadi tidak menusuk duri maupun tertembus.
    this.crownGroup.position.set(0.02, 0.8, 0);
    this.crownGroup.rotation.z = 0.1;
    this.crownGroup.visible = false;
    this.model.add(this.crownGroup);

    // Pip indikator HP melayang di atas kepala — pemain bisa membaca sisa HP.
    const pipMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.6,
      roughness: 0.4,
    });
    const pipGeo = new THREE.SphereGeometry(0.055, 10, 8);
    // Pelat gelap tipis di belakang barisan pip supaya pip terbaca sebagai
    // bar HP, bukan bola melayang. Anak model yang sama: ikut tak terlihat
    // saat group disembunyikan (predator idle/nonaktif).
    const hpPlate = new THREE.Mesh(
      new THREE.BoxGeometry(3.55, 0.34, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x141021, roughness: 0.9 }),
    );
    hpPlate.position.set(0, 1.22, -0.35);
    this.model.add(hpPlate);
    // 24 pip: HP king maksimum = cap normal 12 + 12, jadi semua HP bos
    // tetap terlihat. Pip diperkecil & jarak dirapatkan agar bar tidak
    // melebar jauh melampaui badan predator.
    for (let i = 0; i < 24; i++) {
      const pip = new THREE.Mesh(pipGeo, pipMat);
      pip.position.set((i - 11.5) * 0.14, 1.22, -0.32);
      this.model.add(pip);
      this.hpPips.push(pip);
    }

    // Portal: dua cincin tegak-lurus berputar berlawanan + cakram energi.
    // Bidang portal horizontal (grup diputar x=90°) agar predator menyelam
    // keluar/masuk melaluinya, bukan berenang menembus permukaan.
    this.portalRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(1.7, 0.16, 10, 40),
      new THREE.MeshStandardMaterial({ color: 0x2e1065, emissive: 0x7e22ce, emissiveIntensity: 1.6, roughness: 0.4 }),
    );
    this.portalRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(2.15, 0.07, 8, 44),
      new THREE.MeshStandardMaterial({ color: 0x164e63, emissive: 0x22d3ee, emissiveIntensity: 1.4, roughness: 0.4 }),
    );
    this.portalRing2.rotation.x = Math.PI / 2;
    this.portalDiscMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const portalDisc = new THREE.Mesh(new THREE.CircleGeometry(1.55, 36), this.portalDiscMat);
    this.portalGroup.add(this.portalRing1, this.portalRing2, portalDisc);
    this.portalGroup.rotation.x = Math.PI / 2;
    this.portalGroup.visible = false;

    this.group.add(this.model);
    this.group.visible = false;
    this.group.scale.setScalar(this.targetScale);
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

  spawn(level: number, king = false): void {
    this.isKing = king;
    this.eatenThisSpawn = 0;
    this.targetScale = king ? 1.9 : 1.25;
    this.crownGroup.visible = king;
    // Skala berlanjut bertahap hingga cap akhir jauh: HP +1 tiap 3 level (cap 12 di L28+),
    // speed cap 6.0 (L20+); interval predator juga terus turun (types.predatorInterval).
    // King Gloop menambah 12 HP di atas nilai normal level yang sama.
    this.maxHp = Math.min(12, 3 + Math.floor(Math.max(0, level - 1) / 3)) + (king ? 12 : 0);
    this.hp = this.maxHp;
    // King sedikit lebih lambat dari predator normal di level sama
    // supaya badannya yang besar tetap bisa dihindari pemain.
    this.speedBase = Math.min(6.0, 3.0 + level * 0.15) * (king ? 0.85 : 1);
    this.bodyMat.emissive.setHex(0x2e1065);
    this.bodyMat.emissiveIntensity = 0.5;
    this.updatePips();
    // Muncul lewat portal horizontal di dekat permukaan, bukan dari atas tangki.
    this.portalPos.set(
      (Math.random() - 0.5) * (TANK.halfX * 2 - 12),
      TANK.height - 2.4,
      (Math.random() - 0.5) * (TANK.halfZ * 2 - 8),
    );
    this.group.position.copy(this.portalPos);
    this.portalGroup.position.copy(this.portalPos);
    this.portalMode = "enter";
    this.portalT = 0;
    this.shrinkT = 0;
    this.portalGroup.visible = true;
    // Portal king 1,6× lebih besar agar kemunculan bos terbaca setara
    // dengan badannya yang jauh lebih besar dari Gloop biasa.
    this.portalGroup.scale.setScalar(0.05 * (king ? 1.6 : 1));
    this.group.scale.setScalar(0.06);
    this.velocity.set(0, -2.2, 0);
    this.dirVec.set(0, -1, 0);
    this.state = "enter";
    this.stateT = 0;
    this.snapT = 0;
    // Reset fase & glow animasi dekoratif ke baseline enter tiap spawn,
    // supaya sisa nyala hunt/denyut kehidupan sebelumnya tidak terbawa.
    this.lurePhase = 0;
    this.jawPhase = 0;
    this.swimPhase = 0;
    this.lureMat.emissiveIntensity = 1.8;
    this.lureHaloMat.opacity = 0.65;
    this.lureHalo.scale.setScalar(0.85);
    this.eyeMat.emissiveIntensity = 1.8;
    this.group.visible = true;
    this.group.quaternion.identity();
    this.model.rotation.set(0, 0, 0);
  }

  /** Game memanggil ini saat ikan tertangkap: Gloop kekenyangan lalu pergi lewat portal. */
  afterCatch(): void {
    if (this.state === "hunt" || this.state === "enter") {
      this.eatenThisSpawn++;
      // King Gloop belum kenyang di tangkapan pertama/kedua: ia kembali
      // berburu dan baru pergi setelah tangkapan ketiga di spawn ini.
      // snapT 0,4 menjaga animasi sambar tetap terlihat tanpa jeda leave.
      if (this.isKing && this.eatenThisSpawn < 3) {
        this.state = "hunt";
        this.stateT = 0;
        this.snapT = 0.4;
        this.portalGroup.visible = false;
        this.portalMode = "";
        return;
      }
      this.state = "leave";
      this.stateT = 0;
      this.snapT = 0.6;
      this.leaveStartScale = this.group.scale.x;
      // Portal keluar dibuka di dekat permukaan di atas posisi kini.
      this.portalPos.set(
        THREE.MathUtils.clamp(this.group.position.x, -(TANK.halfX - 4), TANK.halfX - 4),
        TANK.height - 2.4,
        THREE.MathUtils.clamp(this.group.position.z, -(TANK.halfZ - 4), TANK.halfZ - 4),
      );
      this.portalGroup.position.copy(this.portalPos);
      this.portalMode = "exit";
      this.portalT = 0;
      this.shrinkT = 0;
      this.portalGroup.visible = true;
      this.portalGroup.scale.setScalar(0.05 * (this.isKing ? 1.6 : 1));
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

  /** Paksa predator hilang sekarang (dipakai Prestige agar run baru bersih). */
  despawn(): void {
    this.deactivate();
  }

  private deactivate(): void {
    this.state = "idle";
    this.isKing = false;
    this.eatenThisSpawn = 0;
    this.crownGroup.visible = false;
    this.group.visible = false;
    this.portalGroup.visible = false;
    this.targetPos = null;
  }

  update(dt: number, time: number, reducedMotion = false): void {
    if (!this.active) return;
    this.stateT += dt;

    // Animasi portal: cincin berputar berlawanan, cakram berdenyut, skala mengikuti
    // envelope mode enter (tumbuh lalu menyusut pergi); mode exit tumbuh lalu diam.
    if (this.portalGroup.visible) {
      this.portalT += dt;
      const spin = reducedMotion ? 0.3 : 1;
      this.portalRing1.rotation.z += dt * 2.2 * spin;
      this.portalRing2.rotation.y += dt * 1.4 * spin;
      this.portalDiscMat.opacity = reducedMotion ? 0.26 : 0.22 + Math.sin(time * 6) * 0.08;
      let ps: number;
      if (this.portalMode === "enter") {
        const t = this.portalT;
        ps = t < 0.3 ? t / 0.3 : t > 1.2 ? Math.max(0, 1 - (t - 1.2) / 0.4) : 1;
        if (t > 1.6) {
          this.portalGroup.visible = false;
          ps = 0;
        }
      } else {
        ps = Math.min(1, this.portalT / 0.3);
      }
      this.portalGroup.scale.setScalar(Math.max(0.01, ps) * (this.isKing ? 1.6 : 1));
    }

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
        // Berenang masuk ke portal keluar, lalu menyusut masuk ke dalamnya.
        desired.copy(this.portalPos).sub(pos);
        const distToPortal = desired.length();
        if (distToPortal < 1.4) {
          this.shrinkT += dt;
          this.group.scale.setScalar(this.leaveStartScale * Math.max(0.02, 1 - this.shrinkT / 0.45));
          desired.set(0, 0, 0);
          if (this.shrinkT >= 0.45) {
            this.deactivate();
            return;
          }
        } else {
          desired.normalize().multiplyScalar(4.2);
        }
        break;
      }
      case "dead": {
        this.velocity.set(0, -1.1, 0);
        pos.addScaledVector(this.velocity, dt);
        this.model.rotation.x += dt * 2.2;
        this.model.rotation.z += dt * 1.1;
        // Mata meredup saat mati, kontras dengan nyala penuh saat hunt.
        this.eyeMat.emissiveIntensity *= Math.exp(-3 * dt);
        if (this.stateT > 1.6 || pos.y < 1) this.deactivate();
        return;
      }
    }

    // Scale-in dari portal selama fase awal kemunculan (enter & awal hunt).
    if (this.state === "enter" || this.state === "hunt") {
      const grow = Math.min(1, this.stateT / 0.9);
      this.group.scale.setScalar(this.targetScale * Math.max(0.05, grow * (2 - grow)));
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
    // Delta waktu animasi: utamakan selisih `time` (jam visual yang sama
    // dengan animasi lama), jatuh ke `dt` bila time tidak maju antar-call.
    const timeDelta = time - this.animTime;
    const animDt = timeDelta > 0 ? Math.min(timeDelta, 0.25) : Math.max(dt, 0);
    this.animTime = time;

    // Undulasi renang & kepakan sirip sayap: frekuensi dan amplitudo
    // mengikuti besar kecepatan sendiri (bukan sekadar state) — makin
    // cepat berenang, makin gesit wag badan/ekor dan flap siripnya.
    // Undulasi badan adalah animasi dekoratif baru: diredam (x0,25)
    // saat reduced-motion.
    const speedFactor = THREE.MathUtils.clamp(spd / 4, 0.5, 1.25);
    this.swimPhase += animDt * THREE.MathUtils.clamp(2.2 + spd * 1.1, 2.2, 9);
    const swimWave = Math.sin(this.swimPhase);
    this.model.rotation.y = swimWave * 0.12 * speedFactor * (reducedMotion ? 0.25 : 1);
    this.tailPivot.rotation.y = swimWave * 0.4 * speedFactor;
    const flapAmp = 0.45 * speedFactor;
    this.finL.rotation.x = swimWave * flapAmp;
    this.finR.rotation.x = -swimWave * flapAmp;

    // Lure: ayunan batang seperti semula, plus denyut bola & halo yang
    // berosilasi halus — lebih cepat dan lebih terang saat hunt dibanding
    // enter/leave. Amplitudo denyut diredam saat reduced-motion.
    const lureAmp = reducedMotion ? 0.2 : 1;
    this.lurePivot.rotation.z = Math.sin(time * 2.1) * 0.28 * lureAmp;
    this.lurePivot.rotation.x = Math.cos(time * 1.7) * 0.18 * lureAmp;
    const isHunt = this.state === "hunt";
    this.lurePhase += animDt * (isHunt ? 7 : 2.6);
    const lureWave = Math.sin(this.lurePhase);
    const lurePulse = 0.5 + 0.5 * lureWave;
    const lureGlow = reducedMotion ? 0.3 : 1;
    this.lureMat.emissiveIntensity =
      (isHunt ? 2.0 : 1.8) + lureWave * (isHunt ? 0.9 : 0.6) * lureGlow;
    this.lureHaloMat.opacity = 0.65 * (0.8 + 0.4 * lurePulse * lureGlow);
    this.lureHalo.scale.setScalar(0.85 * (0.92 + 0.16 * lurePulse * lureGlow));

    // Mata menyala lebih terang saat hunt dibanding enter/leave
    // (transisi halus supaya tidak melompat saat state berganti).
    const eyeTarget = isHunt ? 3.2 : this.state === "leave" ? 1.1 : 1.8;
    this.eyeMat.emissiveIntensity +=
      (eyeTarget - this.eyeMat.emissiveIntensity) * (1 - Math.exp(-10 * animDt));

    if (this.snapT > 0) {
      this.snapT -= dt;
      this.jawPivot.rotation.z = -0.55 * Math.sin(Math.min(1, this.snapT / 0.6) * Math.PI);
    } else if (this.state === "hunt") {
      // Rahang menyambar berbasis jarak buruan ke mulut: di dalam <4 unit,
      // rahang membuka lebih lebar dan membuka-tutup jauh lebih cepat
      // (bukan hanya timer osilasi). Osilasi tetap diredam saat
      // reduced-motion seperti semula; pelebaran dasarnya dipertahankan
      // sebagai sinyal visual kedekatan buruan.
      let proximity = 0;
      if (this.targetPos) {
        this.mouthPos(this.tmpV);
        const mouthDist = this.tmpV.distanceTo(this.targetPos);
        if (mouthDist < 4) proximity = 1 - mouthDist / 4;
      }
      this.jawPhase += animDt * (2.6 + proximity * 6);
      const open =
        0.18 +
        proximity * 0.35 +
        Math.sin(this.jawPhase) * 0.14 * (reducedMotion ? 0.3 : 1) * (1 + proximity * 0.8);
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
