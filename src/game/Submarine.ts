import * as THREE from "three";
import type { Input } from "./Input";
import { TANK, haloSprite, subSpeed, type SphereCollider } from "./types";

const ZERO = new THREE.Vector3(0, 0, 0);

// Skala visual per level upgrade (index = level-1), dipakai setUpgradeVisuals().
/** Tangki pellet makin besar mengikuti level Food Dropper (1..3). */
const FOOD_TANK_SCALES: readonly number[] = [0.7, 1.05, 1.35];
/** Hub buritan menyala makin terang mengikuti level Engine (1..3). */
const ENGINE_GLOW_INTENSITIES: readonly number[] = [0.4, 0.9, 1.5];
/** Halo buritan makin pekat mengikuti level Engine (1..3). */
const ENGINE_HALO_OPACITIES: readonly number[] = [0.22, 0.42, 0.62];
/** Halo buritan makin besar mengikuti level Engine (1..3). */
const ENGINE_HALO_SCALES: readonly number[] = [0.85, 1.05, 1.25];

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
  private antenna: THREE.Mesh;
  private propBlurMat: THREE.MeshBasicMaterial;
  /** Tangki pellet di punggung badan; diskalakan setUpgradeVisuals() per level food. */
  private foodTank: THREE.Mesh;
  /** Material hub propeller khusus: emissive-nya dinaikkan per level engine. */
  private engineGlowMat: THREE.MeshStandardMaterial;
  /** Halo sprite di buritan; opacity/scale-nya mengikuti level engine. */
  private engineHalo: THREE.Sprite;
  /** Laras laser kiri (utama, tampil sejak laser level 1). */
  private laserBarrelL: THREE.Group;
  /** Laras laser kanan (kedua, baru muncul di laser level 2). */
  private laserBarrelR: THREE.Group;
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

    // Jendela samping menyala hangat (3 porthole per sisi) — gaya Nautilus.
    // Posisi dihitung dari permukaan kapsul (radius 0,58; sumbu vertikal
    // menyusut 0,92 oleh scale hull): |x| permukaan pada y=0,16 adalah
    // ≈0,553 di bagian silinder tengah, sedikit lebih kecil di lengkung
    // depan/belakang. Normal miring mengikuti gradien elipsoid di titik itu
    // supaya cakram datar menempel tanpa tepi tertanam / melayang.
    // Z dipilih di celah antar-stripe (stripe di z=-0,35 & 0,42) agar
    // lingkaran tidak tertutup torus stripe.
    const portholeMat = new THREE.MeshStandardMaterial({
      color: 0xffd9a0,
      emissive: 0xffa64d,
      emissiveIntensity: 1.8,
      roughness: 0.4,
    });
    const portholeGeo = new THREE.CircleGeometry(0.105, 20);
    const portholeRows = [
      { z: -0.66, x: 0.537, nz: -0.23 },
      { z: 0.02, x: 0.553, nz: 0 },
      { z: 0.68, x: 0.531, nz: 0.27 },
    ];
    for (const sx of [-1, 1]) {
      for (const row of portholeRows) {
        const normal = new THREE.Vector3(sx * 0.92, 0.32, row.nz).normalize();
        const porthole = new THREE.Mesh(portholeGeo, portholeMat);
        porthole.position.set(sx * row.x, 0.16, row.z).addScaledVector(normal, 0.015);
        porthole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
        this.model.add(porthole);
      }
    }

    // Dua garis panel tipis memanjang di sisi hull (satu per sisi).
    // Box tipis x=±0,56 (tebal 0,03) pada y=-0,14: permukaan hull di titik
    // itu x≈0,56, jadi box separuh tertanam separuh menonjol sebagai garis
    // timbul yang rapi. Panjang 1,0 tetap di dalam bagian silinder kapsul
    // (|z|<=0,525) — permukaan tidak melengkung menjauh di rentang ini.
    // Normal panel miring mengikuti permukaan agar tidak menembus miring.
    const panelGeo = new THREE.BoxGeometry(0.03, 0.055, 1.0);
    for (const sx of [-1, 1]) {
      const normal = new THREE.Vector3(sx * 0.965, -0.26, 0).normalize();
      const panel = new THREE.Mesh(panelGeo, darkMat);
      panel.position.set(sx * 0.56, -0.14, 0).addScaledVector(normal, 0.006);
      panel.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), normal);
      this.model.add(panel);
    }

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

    // Antena: geometri digeser agar origin di pangkalnya, sehingga goyangan
    // rotasi-z di update() berputar alami dari pangkal (bukan dari tengah).
    // Pangkal dihitung dari posisi lama: tengah (-0,3, 1,05, -0,45) dikurangi
    // setengah panjang sepanjang arah miring rotasi-z 0,25 — jadi batang dan
    // ujungnya menempati tempat yang persis sama seperti sebelumnya.
    const antennaGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6);
    antennaGeo.translate(0, 0.35, 0);
    this.antenna = new THREE.Mesh(antennaGeo, darkMat);
    this.antenna.position.set(-0.214, 0.711, -0.45);
    this.antenna.rotation.z = 0.25;
    this.model.add(this.antenna);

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
    tailV.position.set(0, 0.22, -1.3);
    this.model.add(tailV);
    const tailH = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.08, 0.6), finMat);
    tailH.position.set(0, 0, -1.3);
    this.model.add(tailH);
    const keel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.45, 0.9), finMat);
    keel.position.set(0, -0.55, -0.55);
    this.model.add(keel);

    // Propeller di buritan.
    // Material hub khusus (bukan darkMat bersama): emissiveIntensity-nya
    // dinaikkan setUpgradeVisuals() mengikuti level engine tanpa
    // ikut menyalakan bagian gelap lain yang memakai darkMat.
    this.engineGlowMat = new THREE.MeshStandardMaterial({
      color: 0x164e63,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.4,
      metalness: 0.6,
      roughness: 0.35,
    });
    const propHub = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 12), this.engineGlowMat);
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
    // Cakram blur propeller: lingkaran di bidang putar (XY, radius = ujung
    // bilah ±0,69) sedikit di belakang bilah. Opacity diatur di update()
    // mengikuti kecepatan — nyaris tak terlihat saat diam, samar saat kencang
    // sehingga bilah yang berputar cepat terbaca sebagai blur. DoubleSide
    // karena kamera third-person melihat propeller dari belakang (-Z).
    this.propBlurMat = new THREE.MeshBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.03,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const propBlur = new THREE.Mesh(new THREE.CircleGeometry(0.69, 32), this.propBlurMat);
    propBlur.position.set(0, 0, -0.04);
    propBlur.renderOrder = 5;
    this.propeller.add(propBlur);
    this.propeller.position.set(0, 0, -1.55);
    this.model.add(this.propeller);

    // Halo buritan: sprite aditif tepat di belakang propeller supaya upgrade
    // engine terbaca dari kamera third-person (yang selalu melihat buritan).
    this.engineHalo = haloSprite(0x22d3ee, 0.85, 0.22);
    this.engineHalo.position.set(0, 0, -1.72);
    this.engineHalo.renderOrder = 6;
    this.model.add(this.engineHalo);

    // Tangki pellet di punggung badan, khusus indikator visual Food Dropper:
    // silinder metalik sejajar sumbu badan (belakang menara). Dasar tangki
    // sengaja separuh tertanam di hull — diskalakan setUpgradeVisuals()
    // (0,7/1,05/1,35): dasarnya tetap menyentuh hull di semua level.
    this.foodTank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.66, 18),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.3 }),
    );
    this.foodTank.rotation.x = Math.PI / 2;
    this.foodTank.position.set(0, 0.55, -0.95);
    this.model.add(this.foodTank);
    // Dudukan tangki: menjembatani dasar tangki ke hull di semua level
    // (dasar lvl1 bersebelahan 0,033 di atas permukaan hull di pusatnya —
    // bracket ini yang terlihat menopangnya, bukan celah udara).
    const tankMount = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.3, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.45 }),
    );
    tankMount.position.set(0, 0.38, -0.95);
    tankMount.castShadow = true;
    this.model.add(tankMount);

    // Saluran makanan di perut sub (pellet keluar dari sini).
    const chute = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.32, 12), darkMat);
    chute.position.set(0, -0.55, 0.25);
    this.model.add(chute);
    this.chuteTip.position.set(0, -0.78, 0.25);
    this.model.add(this.chuteTip);

    // Titik asal laser di haluan.
    this.noseTip.position.set(0, 0.05, 1.78);
    this.model.add(this.noseTip);

    // Laras laser di haluan (visual saja — asal tembakan tetap noseTip di
    // tengah; penyebaran tembakan level 2 urusan Game). Laras digabung
    // per Group berisi tabung + ujung menyala supaya mudah ditoggle
    // visibilitasnya: kiri tampil sejak level 1, kanan menyusul di level 2,
    // sehingga sepasang laras simetris melengkapi upgrade maksimal.
    // Pangkalnya tertanam di permukaan dome depan (±0,28) dan ujungnya
    // menonjol ke depan sejauh ~0,5: terbaca jelas dari belakang-depan sub.
    const laserTipMat = new THREE.MeshStandardMaterial({
      color: 0xa5f3fc,
      emissive: 0x67e8f9,
      emissiveIntensity: 1.6,
      roughness: 0.4,
    });
    const makeLaserBarrel = (x: number): THREE.Group => {
      const barrel = new THREE.Group();
      barrel.position.set(x, -0.12, 1.45);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.5, 12), darkMat);
      tube.rotation.x = Math.PI / 2;
      tube.position.z = 0.25;
      barrel.add(tube);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), laserTipMat);
      tip.position.z = 0.52;
      barrel.add(tip);
      return barrel;
    };
    this.laserBarrelL = makeLaserBarrel(-0.28);
    this.laserBarrelR = makeLaserBarrel(0.28);
    this.model.add(this.laserBarrelL);
    this.model.add(this.laserBarrelR);

    // Lampu sorot haluan.
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff7cc,
      emissive: 0xffe9a8,
      emissiveIntensity: 1.2,
    });
    // Kerucut cahaya dari tiap lampu: ConeGeometry terbuka (apex di lampu,
    // melebar ke depan +Z sejauh 6 unit). Rotasi-x -90° memetakan apex lokal
    // (+Y) ke -Z dan alasnya ke +Z, jadi apex tepat di posisi lampu dan
    // kerucut terbuka ke depan. Aditif + opacity 0,05 + depthWrite false
    // supaya hanya menambah cahaya lembut tanpa menutupi objek di belakangnya.
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xffe9a8,
      transparent: true,
      opacity: 0.05,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const coneGeo = new THREE.ConeGeometry(1.25, 6, 24, 1, true);
    for (const sx of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), lampMat);
      lamp.position.set(sx * 0.44, -0.24, 1.08);
      this.model.add(lamp);
      const halo = haloSprite(0xffe9a8, 0.45, 0.45);
      halo.position.copy(lamp.position);
      this.model.add(halo);
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(sx * 0.44, -0.24, 1.08 + 3);
      cone.renderOrder = 10;
      this.model.add(cone);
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

    // Visual upgrade default (food 1 / engine 1 / tanpa laser) supaya model
    // segar dari konstruktor sudah dalam keadaan konsisten level awal.
    this.setUpgradeVisuals(1, 1, 0);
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

  /**
   * Terapkan visual level upgrade pada model (dimanggil Game saat beli
   * upgrade / load save; tidak mengubah gerak maupun asal tembakan):
   * - foodLevel 1..3: tangki pellet di punggung membesar (0,7/1,05/1,35).
   * - engineLevel 1..3: hub propeller makin menyala (emissiveIntensity
   *   0,4/0,9/1,5) dan halo buritan makin pekat & besar.
   * - laserLevel 0..2: laras kiri tampil sejak level 1; laras kanan
   *   (kedua) menyusul di level 2.
   * Nilai di luar rentang di-clamp (non-finite -> level awal), mengikuti
   * clamp yang sama dengan parser save di types.ts.
   */
  setUpgradeVisuals(foodLevel: number, engineLevel: number, laserLevel: number): void {
    const food = Number.isFinite(foodLevel) ? Math.min(3, Math.max(1, Math.floor(foodLevel))) : 1;
    const engine = Number.isFinite(engineLevel) ? Math.min(3, Math.max(1, Math.floor(engineLevel))) : 1;
    const laser = Number.isFinite(laserLevel) ? Math.min(2, Math.max(0, Math.floor(laserLevel))) : 0;

    this.foodTank.scale.setScalar(FOOD_TANK_SCALES[food - 1]);

    this.engineGlowMat.emissiveIntensity = ENGINE_GLOW_INTENSITIES[engine - 1];
    this.engineHalo.material.opacity = ENGINE_HALO_OPACITIES[engine - 1];
    this.engineHalo.scale.setScalar(ENGINE_HALO_SCALES[engine - 1]);

    this.laserBarrelL.visible = laser >= 1;
    this.laserBarrelR.visible = laser >= 2;
  }

  update(
    dt: number,
    time: number,
    input: Input,
    camForward: THREE.Vector3,
    camRight: THREE.Vector3,
    engineLevel: number,
    colliders: readonly SphereCollider[] = [],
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

    // Tabrakan dekorasi: dorong sub keluar bola collider & nolkan kecepatan ke dalamnya.
    for (const col of colliders) {
      const minD = col.radius + 0.9;
      const dSq = p.distanceToSquared(col.center);
      if (dSq < minD * minD && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        this.tmpV.copy(p).sub(col.center).multiplyScalar(1 / d);
        p.copy(col.center).addScaledVector(this.tmpV, minD);
        const vn = this.velocity.dot(this.tmpV);
        if (vn < 0) this.velocity.addScaledVector(this.tmpV, -vn);
      }
    }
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
    // Cakram blur makin tampak saat sub bergerak cepat; saat diam hanya 0,03.
    this.propBlurMat.opacity = THREE.MathUtils.clamp(this.speedMag * 0.055, 0.03, 0.36);
    // Antena meliuk halus di sumbu-z — amplitudo membesar mengikuti kecepatan
    // dan berhenti total (kembali ke kemiringan dasar 0,25) saat reducedMotion.
    const swayAmp = reducedMotion
      ? 0
      : THREE.MathUtils.clamp(this.speedMag * 0.028, 0, 0.14);
    this.antenna.rotation.z = 0.25 + Math.sin(time * 2.8) * swayAmp;
    this.beaconMat.emissiveIntensity = reducedMotion ? 1.1 : Math.sin(time * 4.5) > 0.2 ? 3.2 : 0.25;
  }
}
