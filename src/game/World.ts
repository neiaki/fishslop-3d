import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TANK, mulberry32, radialSpriteTexture } from "./types";

interface GrassClump {
  group: THREE.Group;
  phase: number;
}

interface Bubble {
  x: number;
  y: number;
  z: number;
  speed: number;
  phase: number;
  scale: number;
  /** Gelembung aliran peti: lahir & reset lagi dari celah peti, bukan acak di tangki. */
  fromChest: boolean;
}

/** Satu patch caustics di pasir: material sendiri agar opacity bisa berdenyut per patch. */
interface CausticPatch {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  baseX: number;
  baseZ: number;
  baseOpacity: number;
  phase: number;
  tempo: number;
  /** Amplitudo geser x dalam unit tangki (≤1,2); geser z memakai 0,6×-nya. */
  amplitude: number;
}

interface TankTheme {
  background: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fillColor: number;
  fillIntensity: number;
  /** Tint material pasir: mengalikan vertex colors lantai (bukan mengubahnya). */
  sandTint: number;
  /** Tint material karang: dikalikan ke warna dasar diffuse tiap karang. */
  coralTint: number;
  /** Skala intensitas lampu gua khusus tema ini (Gua Biolume = 0,35). */
  caveLightScale: number;
}

/**
 * Empat tema per episode: Hutan Kelp, Karang Senja, Gua Biolume, Istana Dalam.
 * Warna/intensitas lampu berubah, begitu juga tint material pasir & karang
 * lewat material.color (vertex colors pasir tidak disentuh) — geometri &
 * dekorasi tangki tetap, jadi pergantian tema murah (tanpa rebuild scene).
 * Gua Biolume (index 2) sengaja menaikkan fill (55) karena sun/hemi-nya
 * redup: tanpa itu ikan nyaris tak terbaca di kegelapan gua; sebagai ganti
 * lampu gua diturunkan (caveLightScale 0,35) supaya interiornya tetap gelap.
 */
const TANK_THEMES: readonly TankTheme[] = [
  { background: 0x06506e, sunColor: 0xfff1c9, sunIntensity: 1.7, hemiSky: 0xbfefff, hemiGround: 0x24443a, hemiIntensity: 1.0, fillColor: 0x67e8f9, fillIntensity: 30, sandTint: 0xffffff, coralTint: 0xffffff, caveLightScale: 1 },
  { background: 0x4a2b63, sunColor: 0xffb36b, sunIntensity: 1.35, hemiSky: 0xffd9b0, hemiGround: 0x3a2b4f, hemiIntensity: 0.85, fillColor: 0xfb923c, fillIntensity: 30, sandTint: 0xffc98f, coralTint: 0xffbe82, caveLightScale: 1 },
  { background: 0x02141f, sunColor: 0x7dd3fc, sunIntensity: 0.55, hemiSky: 0x67e8f9, hemiGround: 0x0b1e2d, hemiIntensity: 0.55, fillColor: 0xe879f9, fillIntensity: 55, sandTint: 0x3d8b84, coralTint: 0x63b3aa, caveLightScale: 0.35 },
  { background: 0x0b1f4d, sunColor: 0xa5f3fc, sunIntensity: 1.1, hemiSky: 0xbfdbfe, hemiGround: 0x1e2a4a, hemiIntensity: 0.8, fillColor: 0xfbbf24, fillIntensity: 30, sandTint: 0x8fb4ff, coralTint: 0xa8c6ff, caveLightScale: 1 },
];

/** Sudut tutup peti gua: terbuka penuh vs hampir rapat (0,05 = nyaris tertutup). */
const CHEST_OPEN_ANGLE = -1.85;
const CHEST_CLOSED_ANGLE = 0.05;
/** Durasi & amplitudo goyangan tutup peti saat gagal dibuka (rattleChest). */
const CHEST_RATTLE_DURATION = 0.6;
const CHEST_RATTLE_AMPLITUDE = 0.12;
/** Intensitas dasar lampu gua; tema Gua Biolume menurunkannya di setTheme(). */
const CAVE_LIGHT_BASE_INTENSITY = 14;

/** Membangun tangki akuarium: lantai pasir, kaca, dekorasi, dan ambience. */
export class World {
  /** Bola tabrakan dekorasi besar untuk pull-in kamera (Game.updateCamera). */
  readonly decorColliders: Array<{ center: THREE.Vector3; radius: number }> = [];
  private grass: GrassClump[] = [];
  private bubbles: Bubble[] = [];
  private bubbleMesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  /** Asal aliran gelembung peti (disalin dari posisi peti saat dibangun). */
  private chestOrigin = new THREE.Vector3();
  /** Salinan posisi peti di dalam gua; Game membaca ini untuk burst/reward. */
  readonly caveChestPos: THREE.Vector3;
  /** Pivot tutup peti: dianimasi setChestOpen()/rattleChest() di update(). */
  private lidPivot: THREE.Group;
  /** Sudut tutup target peti (terbuka/tertutup) yang dikejar animasi di update(). */
  private chestTargetAngle = CHEST_CLOSED_ANGLE;
  /** Sisa waktu goyangan tutup peti (0 = tidak sedang rattle). */
  private chestRattleRemaining = 0;
  /** God-ray per-ray: material clone tersendiri supaya fase denyutnya beda-beda. */
  private rayMats: Array<{ mat: THREE.MeshBasicMaterial; phase: number }> = [];
  private surface: THREE.Mesh;
  private surfaceMat: THREE.MeshBasicMaterial;
  private surfaceGeo: THREE.PlaneGeometry;
  private surfaceBase: Float32Array;
  private plankton: THREE.Points;
  /** Scene pemilik tangki: disimpan agar setTheme() bisa memutasi background/fog. */
  private scene: THREE.Scene;
  /** Lampu tema tangki: disimpan sebagai field agar setTheme() tidak perlu rebuild. */
  private sun: THREE.DirectionalLight;
  private hemisphere: THREE.HemisphereLight;
  private fill: THREE.PointLight;
  /** Material pasir: disimpan agar setTheme() bisa men-tint lewat color. */
  private sandMat: THREE.MeshStandardMaterial;
  /** Material karang + warna dasarnya: tint tema dikalikan dari warna dasar ini. */
  private coralMats: Array<{ mat: THREE.MeshStandardMaterial; base: THREE.Color }> = [];
  /** Lampu gua: disimpan agar setTheme() bisa menurunkannya khusus tema gelap. */
  private caveLight: THREE.PointLight;
  /**
   * Intensitas dasar (belum di-dim) tema terakhir yang diterapkan lewat
   * setTheme()/setThemeBlend(). applyDepthDim() selalu menghitung dari sini —
   * bukan dari intensitas terkini — supaya pemanggilan bergantian antara
   * applyTheme() dan applyDepthDim() tidak pernah menumpuk secara kumulatif.
   * Nilai awal = tema 0 (sama seperti lampu konstruktor); setTheme(0) di akhir
   * konstruktor menimpanya dengan nilai yang sama.
   */
  private baseSunIntensity = TANK_THEMES[0].sunIntensity;
  private baseHemiIntensity = TANK_THEMES[0].hemiIntensity;
  private baseFillIntensity = TANK_THEMES[0].fillIntensity;
  /**
   * Color temp untuk lerp tema: dipakai ulang tiap applyTheme() agar jalur
   * blend (dipanggil berkala dari refreshHud Game) tidak mengalokasi per
   * panggilan — Color.lerpColors() menulis langsung ke target yang sudah ada.
   */
  private themeColorA = new THREE.Color();
  private themeColorB = new THREE.Color();
  /** Hasil tint karang yang di-lerp sekali per applyTheme(), lalu dikalikan ke tiap material karang. */
  private coralTintColor = new THREE.Color();
  /** Patch caustics lantai: dianimasikan di update() (geser pelan + denyut opacity). */
  private caustics: CausticPatch[] = [];
  /** Marine snow: posisi/kecepatan/fase partikel (objek Points-nya lokal;
   *  animasi hanya butuh array posisinya lewat snowPositionAttr). */
  private snowPositions: Float32Array;
  private snowVelocities: Float32Array;
  private snowPhases: Float32Array;
  private snowPositionAttr: THREE.BufferAttribute;

  constructor(scene: THREE.Scene) {
    const rand = mulberry32(20260904);
    this.scene = scene;
    // Pusat gua di dinding kanan (mulut menghadap -X ke tengah tangki):
    // semua posisi gua & peti diturunkan dari sini + TANK supaya ikut
    // membesar bersama tangki, bukan angka absolut ukuran tangki lama.
    const caveCenterX = TANK.halfX - 7;
    const caveCenterZ = 2;
    // Zona terlarang dekorasi sebar: mulut/isi gua (x > caveCenterX-9, |z-2| < 6,5)
    // dan jalur tengah-depan spawn sub di sekitar (0,7,5) ±6 pada bidang lantai.
    // Dekorasi yang jatuh di zona ini digeser keluar, bukan dibuang, supaya
    // jumlah dekorasi tetap penuh tanpa menutup jalur sub.
    const inCaveZone = (x: number, z: number) => x > caveCenterX - 9 && Math.abs(z - caveCenterZ) < 6.5;
    const inSpawnZone = (x: number, z: number) => Math.abs(x) <= 6 && Math.abs(z - 5) <= 6;
    const avoidDecorZones = (x: number, z: number): [number, number] => {
      let nz = z;
      if (inCaveZone(x, nz)) nz = caveCenterZ - 7.5 - rand() * 2;
      if (inSpawnZone(x, nz)) nz = 11.5 + rand() * 3;
      return [x, nz];
    };
    scene.background = new THREE.Color(0x06506e);
    // Density 0,013 -> 0,011: dengan tangki selebar halfX 38, kabut lama
    // membuat dinding jauh nyaris hilang; 0,011 menjaga tepi jauh terbaca.
    scene.fog = new THREE.FogExp2(0x06506e, 0.011);

    // --- Pencahayaan ------------------------------------------------------
    this.hemisphere = new THREE.HemisphereLight(0xbfefff, 0x24443a, 1.0);
    scene.add(this.hemisphere);
    const sun = new THREE.DirectionalLight(0xfff1c9, 1.7);
    this.sun = sun;
    // Posisi matahari diturunkan dari TANK (bukan koordinat absolut lama):
    // dipundurkan sepanjang sumbu cahaya jauh dari target supaya sudut
    // tangki terdekat ber-kedalaman positif (tidak ter-clip near-plane).
    sun.position.set(TANK.halfX * 0.65, TANK.height + TANK.halfX * 0.45, TANK.halfZ * 0.75);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    // Frustum orto simetris ±43 × ±43: menutupi proyeksi penuh tangki ini
    // (±40,6 × ±40,5) dengan margin kecil, tanpa kliping pojok lantai seperti
    // frustum asimetris lama (±50 × 46/-34) yang juga boros texel shadow.
    // far 100 menutupi jarak matahari ke sudut tangki terjauh dari target.
    sun.shadow.camera.left = -43;
    sun.shadow.camera.right = 43;
    sun.shadow.camera.top = 43;
    sun.shadow.camera.bottom = -43;
    sun.shadow.camera.far = 100;
    sun.shadow.camera.near = 0.1;
    sun.shadow.bias = -0.0006;
    scene.add(sun);
    // Target di pusat tangki: frustum menutupi proyeksi penuh tangki
    // (halfX & height baru), tanpa kliping sudut.
    sun.target.position.set(0, TANK.height / 2, 0);
    scene.add(sun.target);
    const fill = new THREE.PointLight(0x67e8f9, 30, 60, 1.6);
    this.fill = fill;
    fill.position.set(-TANK.halfX * 0.4, TANK.height * 0.4, -TANK.halfZ * 0.3);
    scene.add(fill);

    // --- Lantai pasir bergelombang dengan variasi warna per-vertex -------
    const floorGeo = new THREE.PlaneGeometry(TANK.halfX * 2, TANK.halfZ * 2, 104, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const posAttr = floorGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const cSand = new THREE.Color(0xc9a86a);
    const cDark = new THREE.Color(0x8f7440);
    const cLight = new THREE.Color(0xe6cf9a);
    const tmpColor = new THREE.Color();
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const h =
        Math.sin(x * 0.7) * Math.cos(z * 0.9) * 0.22 +
        Math.sin(x * 0.23 + z * 0.31) * 0.3 +
        rand() * 0.06;
      posAttr.setY(i, h);
      tmpColor.copy(cSand).lerp(h > 0.15 ? cLight : cDark, Math.min(1, Math.abs(h) * 2.4));
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    floorGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    floorGeo.computeVertexNormals();
    // Disimpan sebagai field: tint tema di setTheme() hanya mengubah color
    // material ini (yang mengalikan vertex colors), bukan geometri lantai.
    this.sandMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    const floor = new THREE.Mesh(floorGeo, this.sandMat);
    floor.receiveShadow = true;
    scene.add(floor);

    // --- Kaca tangki + rangka ---------------------------------------------
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(TANK.halfX * 2 + 0.4, TANK.height + 0.4, TANK.halfZ * 2 + 0.4),
      // Basic (tanpa lighting): kaca layar-penuh cukup panel transparan murah.
      new THREE.MeshBasicMaterial({
        color: 0x9fd8e8,
        transparent: true,
        opacity: 0.07,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    glass.position.y = TANK.height / 2;
    glass.renderOrder = 10;
    scene.add(glass);

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x134e5e, metalness: 0.6, roughness: 0.45 });
    const hx = TANK.halfX + 0.2;
    const hz = TANK.halfZ + 0.2;
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const addBar = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
      const bar = new THREE.Mesh(unitBoxGeo, frameMat);
      bar.scale.set(sx, sy, sz);
      bar.position.set(x, y, z);
      scene.add(bar);
    };
    // Tiang sudut vertikal + rangka atas/bawah.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBar(sx * hx, TANK.height / 2, sz * hz, 0.45, TANK.height + 0.4, 0.45);
      }
    }
    for (const y of [0, TANK.height]) {
      addBar(0, y, -hz, hx * 2 + 0.4, 0.45, 0.45);
      addBar(0, y, hz, hx * 2 + 0.4, 0.45, 0.45);
      addBar(-hx, y, 0, 0.45, 0.45, hz * 2 + 0.4);
      addBar(hx, y, 0, 0.45, 0.45, hz * 2 + 0.4);
    }

    // Permukaan air di atas tangki (vertex digelombang di update()).
    const surfaceGeo = new THREE.PlaneGeometry(TANK.halfX * 2, TANK.halfZ * 2, 34, 20);
    this.surfaceGeo = surfaceGeo;
    this.surfaceBase = (surfaceGeo.attributes.position.array as Float32Array).slice();
    this.surfaceMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.surface = new THREE.Mesh(surfaceGeo, this.surfaceMat);
    this.surface.rotation.x = Math.PI / 2;
    this.surface.position.y = TANK.height - 0.05;
    scene.add(this.surface);

    // --- Batu ---------------------------------------------------------------
    const rockMats = [0x6b7280, 0x78716c, 0x57534e].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, flatShading: true }),
    );
    // 14 -> 38 batu sebar (~2,7×): sebagian tetap di tepi, sisanya menyebar
    // ke zona tengah tangki supaya lantainya yang 5,3× lebih luas tidak kosong.
    // Geometri batu dikumpulkan per material lalu digabung seperti batu gua
    // (3 mesh, bukan 38): transform tiap batu diterapkan ke geometri sebelum
    // merge, sedangkan collider tetap dibuat per batu dari data yang sama.
    const scatterRockGeosByMat: THREE.BufferGeometry[][] = rockMats.map(() => []);
    for (let i = 0; i < 38; i++) {
      const r = 0.7 + rand() * 1.5;
      const geo = new THREE.IcosahedronGeometry(r, 1);
      const p = geo.attributes.position as THREE.BufferAttribute;
      // Jitter per posisi unik: vertex duplikat pada muka yang sama mendapat
      // displacement sama sehingga batu tidak retak seperti serpihan.
      const disp = new Map<string, number>();
      for (let v = 0; v < p.count; v++) {
        const key = `${p.getX(v).toFixed(3)},${p.getY(v).toFixed(3)},${p.getZ(v).toFixed(3)}`;
        let jitter = disp.get(key);
        if (jitter === undefined) {
          jitter = 0.85 + rand() * 0.3;
          disp.set(key, jitter);
        }
        p.setXYZ(v, p.getX(v) * jitter, p.getY(v) * jitter * 0.75, p.getZ(v) * jitter);
      }
      geo.computeVertexNormals();
      const scatter = rand();
      let x: number;
      let z: number;
      if (scatter < 0.45) {
        // Tepi kiri/kanan seperti semula.
        x = scatter < 0.225 ? -TANK.halfX + 1 + rand() * 3 : TANK.halfX - 1 - rand() * 3;
        z = (rand() - 0.5) * (TANK.halfZ * 2 - 2);
      } else {
        // Sebaran tengah tangki: x/z bebas di seluruh lantai.
        x = (rand() - 0.5) * (TANK.halfX * 2 - 4);
        z = (rand() - 0.5) * (TANK.halfZ * 2 - 4);
      }
      // Mulut/isi gua & jalur spawn sub dihindari (batu tidak boleh menutupnya).
      [x, z] = avoidDecorZones(x, z);
      const rockPos = new THREE.Vector3(x, r * 0.35, z);
      // Transform mesh lama (posisi/rotasi-Y) diterapkan ke geometri sebelum
      // merge: matrix compose = T · R · S, sama seperti batu gua di bawah.
      // Urutan konsumsi rand() sama seperti semula (rotasi sesudah posisi).
      geo.applyMatrix4(
        new THREE.Matrix4().compose(
          rockPos,
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand() * Math.PI * 2, 0)),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      scatterRockGeosByMat[i % rockMats.length].push(geo);
      // Satu collider per batu sebar: pusat & radius TIDAK berubah dari
      // versi mesh individual (pusat dari posisi batu yang sama).
      this.decorColliders.push({
        center: rockPos.clone().setY(rockPos.y + 0.3),
        radius: r * 1.15,
      });
    }
    // Gabung per material: 38 batu sebar kini 3 mesh (satu per rockMats).
    // castShadow/receiveShadow sama seperti semula.
    scatterRockGeosByMat.forEach((geos, mi) => {
      const merged = mergeGeometries(geos);
      geos.forEach((g) => g.dispose());
      if (merged) {
        const scatterRocks = new THREE.Mesh(merged, rockMats[mi]);
        scatterRocks.castShadow = true;
        scatterRocks.receiveShadow = true;
        scene.add(scatterRocks);
      }
    });

    // --- Karang bercabang ---------------------------------------------------
    const coralColors = [0xff6b9d, 0xffa94d, 0xb197fc, 0xffd43b, 0x63e6be];
    // 16 -> 48 kluster (3×): termasuk penyebaran baru di zona tengah tangki,
    // bukan hanya menempel dinding kiri/kanan seperti semula.
    for (let i = 0; i < 48; i++) {
      const color = coralColors[i % coralColors.length];
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.18,
        roughness: 0.6,
      });
      // Warna dasar disimpan supaya tint tema selalu dihitung dari warna asal,
      // bukan menumpuk hasil tint sebelumnya saat tema diganti berkali-kali.
      this.coralMats.push({ mat, base: new THREE.Color(color) });
      const cluster = new THREE.Group();
      const branches = 3 + Math.floor(rand() * 3);
      // Semua cabang digabung jadi SATU mesh per kluster (bukan 4 mesh/cabang).
      const coralGeos: THREE.BufferGeometry[] = [];
      for (let b = 0; b < branches; b++) {
        const h = 0.8 + rand() * 1.1;
        const euler = new THREE.Euler((rand() - 0.5) * 0.6, 0, (rand() - 0.5) * 0.6);
        const bPos = new THREE.Vector3((rand() - 0.5) * 0.7, h / 2, (rand() - 0.5) * 0.7);
        const branchGeo = new THREE.CylinderGeometry(0.05, 0.14, h, 6);
        branchGeo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(euler));
        branchGeo.translate(bPos.x, bPos.y, bPos.z);
        coralGeos.push(branchGeo);
        // Ujung mengikuti rotasi miring cabangnya, tidak melayang terpisah.
        const tipPos = bPos.clone().add(new THREE.Vector3(0, h / 2 + 0.05, 0).applyEuler(euler));
        const tipGeo = new THREE.SphereGeometry(0.11, 8, 8);
        tipGeo.translate(tipPos.x, tipPos.y, tipPos.z);
        coralGeos.push(tipGeo);
        // Cabang anak dari tengah cabang utama — karang jadi benar-benar bercabang.
        const childH = h * 0.55;
        const childEuler = new THREE.Euler(
          euler.x + (rand() - 0.5) * 1.2,
          0,
          euler.z + (rand() - 0.5) * 1.2,
        );
        const childBase = bPos.clone().add(new THREE.Vector3(0, h * 0.3, 0).applyEuler(euler));
        const childGeo = new THREE.CylinderGeometry(0.03, 0.08, childH, 6);
        childGeo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(childEuler));
        const childCenter = childBase.clone().add(new THREE.Vector3(0, childH / 2, 0).applyEuler(childEuler));
        childGeo.translate(childCenter.x, childCenter.y, childCenter.z);
        coralGeos.push(childGeo);
        const childTipGeo = new THREE.SphereGeometry(0.08, 8, 8);
        const childTipPos = childBase.clone().add(new THREE.Vector3(0, childH + 0.04, 0).applyEuler(childEuler));
        childTipGeo.translate(childTipPos.x, childTipPos.y, childTipPos.z);
        coralGeos.push(childTipGeo);
      }
      const coralMerged = mergeGeometries(coralGeos);
      coralGeos.forEach((g) => g.dispose());
      if (coralMerged) cluster.add(new THREE.Mesh(coralMerged, mat));
      let coralX: number;
      let coralZ: number;
      if (rand() < 0.45) {
        // Zona tengah: menyebar di bagian dalam tangki, bukan di dinding.
        coralX = (rand() - 0.5) * (TANK.halfX * 1.1);
        coralZ = (rand() - 0.5) * (TANK.halfZ * 2 - 5);
      } else {
        const side = rand() < 0.5 ? -1 : 1;
        coralX = side * (TANK.halfX - 1.5 - rand() * 3);
        coralZ = (rand() - 0.5) * (TANK.halfZ * 2 - 3);
      }
      // Sama seperti batu acak: karang tidak boleh tumbuh di mulut/isi gua
      // maupun di jalur spawn sub tengah-depan.
      [coralX, coralZ] = avoidDecorZones(coralX, coralZ);
      cluster.position.set(coralX, 0.15, coralZ);
      scene.add(cluster);
      this.decorColliders.push({
        center: cluster.position.clone().setY(cluster.position.y + 0.9),
        radius: 1.2,
      });
    }

    // --- Rumput laut (bergoyang) -------------------------------------------
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x2b7a4b, roughness: 0.8, flatShading: true });
    const grassMat2 = new THREE.MeshStandardMaterial({ color: 0x35965a, roughness: 0.8, flatShading: true });
    // 49 -> 137 rumpun (~2,8×): rumput sudah menyebar penuh, kini dengan
    // kepadatan mendekati tangki lama dan tetap menghindari gua & jalur spawn.
    for (let i = 0; i < 137; i++) {
      const clump = new THREE.Group();
      const blades = 3 + Math.floor(rand() * 3);
      // Bilah digabung per material dalam satu mesh per rumpun (tetap bergoyang utuh).
      const byMat: THREE.BufferGeometry[][] = [[], []];
      for (let b = 0; b < blades; b++) {
        const h = 1.4 + rand() * 1.8;
        const geo = new THREE.ConeGeometry(0.09, h, 5);
        geo.translate(0, h / 2, 0);
        // Lengkungkan bilah: vertex atas bergeser makin jauh (curve statis).
        const bp = geo.attributes.position as THREE.BufferAttribute;
        const bend = 0.25 + rand() * 0.3;
        for (let vi = 0; vi < bp.count; vi++) {
          const yv = bp.getY(vi);
          const f = (yv / h) * (yv / h);
          bp.setX(vi, bp.getX(vi) + f * bend);
        }
        geo.computeVertexNormals();
        geo.rotateZ((rand() - 0.5) * 0.35);
        geo.translate((rand() - 0.5) * 0.5, 0, (rand() - 0.5) * 0.5);
        byMat[b % 2].push(geo);
      }
      byMat.forEach((geos, mi) => {
        const merged = mergeGeometries(geos);
        geos.forEach((g) => g.dispose());
        if (merged) clump.add(new THREE.Mesh(merged, mi === 0 ? grassMat2 : grassMat));
      });
      let gx = (rand() - 0.5) * (TANK.halfX * 2 - 3);
      let gz = (rand() - 0.5) * (TANK.halfZ * 2 - 3);
      [gx, gz] = avoidDecorZones(gx, gz);
      clump.position.set(gx, 0.1, gz);
      scene.add(clump);
      this.grass.push({ group: clump, phase: rand() * Math.PI * 2 });
    }

    // --- Kelp tinggi di dinding belakang -------------------------------------
    // 5 bilah tegak (h 5-7) di z=-halfZ+2 sebagai siluet vertikal dinding
    // belakang, dimasukkan ke this.grass agar sway + gate reducedMotion
    // bekerja sama seperti rumput laut biasa. Bilah dipipihkan (pita kelp).
    for (let i = 0; i < 7; i++) {
      const kelp = new THREE.Group();
      const h = 5 + rand() * 2;
      const geo = new THREE.ConeGeometry(0.16, h, 6);
      geo.translate(0, h / 2, 0);
      geo.scale(1.8, 1, 0.5);
      const kp = geo.attributes.position as THREE.BufferAttribute;
      const bend = 0.9 + rand() * 0.6;
      for (let vi = 0; vi < kp.count; vi++) {
        const yv = kp.getY(vi);
        const f = (yv / h) * (yv / h);
        kp.setX(vi, kp.getX(vi) + f * bend);
      }
      geo.computeVertexNormals();
      geo.rotateZ((rand() - 0.5) * 0.2);
      const blade = new THREE.Mesh(geo, grassMat2);
      blade.castShadow = true;
      kelp.add(blade);
      kelp.position.set(-(TANK.halfX - 6) + i * ((TANK.halfX - 6) / 3) + (rand() - 0.5) * 3, 0.1, -TANK.halfZ + 2);
      scene.add(kelp);
      this.grass.push({ group: kelp, phase: rand() * Math.PI * 2 });
    }

    // --- Gua kecil di dinding kanan (rumah peti harta karun) ----------------
    // Mulut gua menghadap -X ke tengah tangki, selebar ±5 unit di antara
    // batu mulut bawah (pusat z ±4,0, radius collider ±1,6): sub bisa masuk
    // dengan nyaman sampai ke peti di ujung belakang gua. Batu cincin hanya
    // di belakang/atas/samping mulut — sengaja TIDAK ada batu maupun
    // collider di celah mulut dan di rongga tengah, supaya jalur sub bebas.
    const caveRockSpecs = [
      // dx, y, dz, r, skala pipih (sx, sy, sz): cincin melengkung di atas
      // dan samping mulut, melanjut ke belakang sampai penutup timur gua.
      { dx: -2.2, y: 4.6, dz: 0, r: 1.9, sx: 1.0, sy: 0.8, sz: 1.3 }, // atas mulut
      { dx: -2.2, y: 3.7, dz: -2.9, r: 1.7, sx: 0.95, sy: 0.9, sz: 1.05 }, // sudut atas mulut (z-)
      { dx: -2.2, y: 3.7, dz: 2.9, r: 1.7, sx: 0.95, sy: 0.9, sz: 1.05 }, // sudut atas mulut (z+)
      { dx: -2.4, y: 1.5, dz: -4.0, r: 1.8, sx: 1.0, sy: 0.95, sz: 0.95 }, // sisi mulut (z-)
      { dx: -2.4, y: 1.5, dz: 4.0, r: 1.8, sx: 1.0, sy: 0.95, sz: 0.95 }, // sisi mulut (z+)
      { dx: 0.8, y: 4.8, dz: 0, r: 2.0, sx: 1.35, sy: 0.75, sz: 1.35 }, // langit-langit tengah
      { dx: 3.2, y: 4.4, dz: 0, r: 1.9, sx: 1.1, sy: 0.8, sz: 1.3 }, // langit-langit belakang
      { dx: 2.6, y: 1.6, dz: -3.9, r: 1.8, sx: 1.0, sy: 0.95, sz: 0.95 }, // sisi belakang (z-)
      { dx: 2.6, y: 1.6, dz: 3.9, r: 1.8, sx: 1.0, sy: 0.95, sz: 0.95 }, // sisi belakang (z+)
      { dx: 4.9, y: 2.5, dz: 0, r: 1.9, sx: 0.8, sy: 1.05, sz: 1.3 }, // penutup belakang (timur, di belakang ayunan tutup peti terbuka)
    ];
    // Geometri batu cincin (+ stalaktit di bawah) dikumpulkan per material
    // lalu digabung jadi ≤3 mesh: transform tiap batu diterapkan ke geometri
    // sebelum merge, sedangkan collider per batu tetap dibuat terpisah.
    const caveGeosByMat: THREE.BufferGeometry[][] = [[], [], []];
    for (let i = 0; i < caveRockSpecs.length; i++) {
      const spec = caveRockSpecs[i];
      const geo = new THREE.IcosahedronGeometry(spec.r, 1);
      const p = geo.attributes.position as THREE.BufferAttribute;
      // Jitter per posisi unik seperti batu acak di atas: muka tidak retak.
      const disp = new Map<string, number>();
      for (let v = 0; v < p.count; v++) {
        const key = `${p.getX(v).toFixed(3)},${p.getY(v).toFixed(3)},${p.getZ(v).toFixed(3)}`;
        let jitter = disp.get(key);
        if (jitter === undefined) {
          jitter = 0.85 + rand() * 0.3;
          disp.set(key, jitter);
        }
        p.setXYZ(v, p.getX(v) * jitter, p.getY(v) * jitter * 0.75, p.getZ(v) * jitter);
      }
      geo.computeVertexNormals();
      // Transform mesh lama (posisi/rotasi-Y/skala) diterapkan ke geometri:
      // matrix compose = T · R · S, sama dengan urutan transform Three.js.
      const rockPos = new THREE.Vector3(caveCenterX + spec.dx, spec.y, caveCenterZ + spec.dz);
      const rockMatrix = new THREE.Matrix4().compose(
        rockPos,
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand() * Math.PI * 2, 0)),
        new THREE.Vector3(spec.sx, spec.sy, spec.sz),
      );
      geo.applyMatrix4(rockMatrix);
      caveGeosByMat[i % caveGeosByMat.length].push(geo);
      // Satu collider per batu cincin (radius ±0,9 ukuran batu); celah
      // mulut & rongga tengah sengaja kosong agar sub bisa masuk ke peti.
      // Posisi & radius collider TIDAK berubah dari versi mesh individual.
      this.decorColliders.push({ center: rockPos.clone(), radius: spec.r * 0.9 });
    }

    // Interior gelap BackSide: dari luar hanya dinding jauhnya yang terlihat
    // lewat mulut (dinding dekat ter-culled), dari dalam terasa seperti
    // rongga sungguhan. castShadow sengaja mati: bola ini tidak boleh
    // menaungi guanya sendiri. Bola parsial beririsan-baji: arah -X pada
    // SphereGeometry Three.js berada di phi ≈ 0 (x = -r·cos(phi)·sin(theta)),
    // jadi phiStart 0,55 dengan phiLength 2π-1,1 membuang baji selebar
    // ~1,1 rad yang menghadap mulut gua (-X) — dari dalam kini ada bukaan
    // nyata ke arah pintu keluar, bukan dinding gelap penuh.
    const caveInterior = new THREE.Mesh(
      new THREE.SphereGeometry(1, 28, 20, 0.55, Math.PI * 2 - 1.1),
      new THREE.MeshStandardMaterial({ color: 0x1c242e, roughness: 1, metalness: 0, side: THREE.BackSide }),
    );
    caveInterior.scale.set(3.6, 2.8, 3.0);
    // Pusat dinaikkan 1,6 -> 2,0: dasar bola (pusat - skalaY 2,8 = -0,8)
    // tetap terkubur di pasir tapi tidak jauh di bawahnya.
    caveInterior.position.set(caveCenterX + 1.2, 2.0, caveCenterZ);
    scene.add(caveInterior);

    // Cahaya hangat di dalam gua (pantulan emas peti): warnanya tetap di
    // semua tema, tetapi intensitasnya disimpan sebagai field dan khusus
    // tema Gua Biolume diturunkan di setTheme() (×0,35) supaya interior
    // tema gelap itu tidak diterangi lampu gua yang terlalu terang.
    const caveLight = new THREE.PointLight(0xffc98a, CAVE_LIGHT_BASE_INTENSITY, 13, 1.7);
    this.caveLight = caveLight;
    caveLight.position.set(caveCenterX + 1.0, 3.0, caveCenterZ);
    scene.add(caveLight);

    // Stalaktit dari langit-langit gua (visual saja, tanpa collider):
    // posisinya di atas jalur sub, jadi tidak perlu menghalangi gerakan.
    for (const [sx, sz, len] of [
      [-0.6, -1.1, 1.5],
      [2.2, 1.3, 1.25],
    ] as const) {
      const coneGeo = new THREE.ConeGeometry(0.34, len, 7);
      // Cone berindeks sedangkan icosahedron tidak: samakan dulu dengan
      // toNonIndexed() supaya mergeGeometries menerima gabungannya.
      const stalactiteGeo = coneGeo.toNonIndexed();
      coneGeo.dispose();
      // Rotasi-Z π (ujung cone mengarah ke bawah) + posisi diterapkan ke geometri.
      stalactiteGeo.applyMatrix4(
        new THREE.Matrix4().compose(
          new THREE.Vector3(caveCenterX + sx, 4.35 - len / 2, caveCenterZ + sz),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI)),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      caveGeosByMat[1].push(stalactiteGeo);
    }
    // Gabung per material: 10 batu cincin + 2 stalaktit kini ≤3 mesh batu,
    // bukan 12 mesh individual. castShadow/receiveShadow sama seperti semula.
    caveGeosByMat.forEach((geos, mi) => {
      const merged = mergeGeometries(geos);
      geos.forEach((g) => g.dispose());
      if (merged) {
        const caveRocks = new THREE.Mesh(merged, rockMats[mi]);
        caveRocks.castShadow = true;
        caveRocks.receiveShadow = true;
        scene.add(caveRocks);
      }
    });

    // Jamur bercahaya kecil di dekat mulut sebagai aksen bioluminesen.
    const mushroomMats = [0x22d3ee, 0xc084fc].map(
      (c) =>
        new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.4, roughness: 0.5 }),
    );
    const mushroomSpecs = [
      [-3.3, -2.1, 0.3],
      [-2.7, 2.3, 0.24],
      [-1.5, -2.5, 0.34],
      [-1.1, 1.9, 0.26],
      [0.6, -2.4, 0.22],
    ] as const;
    // Batang pucat kecil di bawah tiap kubah: tanpa batang, jamur terbaca
    // sebagai bola menyala saja, bukan jamur.
    const mushroomStemMat = new THREE.MeshStandardMaterial({ color: 0xe8dcc8, roughness: 0.9 });
    // Geometri jamur dikumpulkan per material lalu digabung seperti batu gua:
    // batang krem jadi 1 mesh dan tiap warna kubah jadi 1 mesh (total 3 mesh,
    // bukan 10). Transform posisi/skala tiap jamur diterapkan ke geometri
    // sebelum merge, jadi posisi akhir tiap jamur tidak berubah.
    const mushroomStemGeos: THREE.BufferGeometry[] = [];
    const mushroomCapGeosByMat: THREE.BufferGeometry[][] = mushroomMats.map(() => []);
    mushroomSpecs.forEach(([mdx, mdz, mr], i) => {
      const stemH = mr * 1.1;
      const stemGeo = new THREE.CylinderGeometry(mr * 0.32, mr * 0.45, stemH, 8);
      // Kaki batang sedikit terkubur di pasir: y grup lama (0,05) + y lokal batang.
      stemGeo.applyMatrix4(
        new THREE.Matrix4().compose(
          new THREE.Vector3(caveCenterX + mdx, 0.05 + stemH / 2 - mr * 0.1, caveCenterZ + mdz),
          new THREE.Quaternion(),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      mushroomStemGeos.push(stemGeo);
      const capGeo = new THREE.SphereGeometry(mr, 10, 8);
      // Kubah bertumpu di batang (bukan bola di pasir) dan dipipihkan (skala y 0,75).
      capGeo.applyMatrix4(
        new THREE.Matrix4().compose(
          new THREE.Vector3(caveCenterX + mdx, 0.05 + stemH * 0.8 + mr * 0.75, caveCenterZ + mdz),
          new THREE.Quaternion(),
          new THREE.Vector3(1, 0.75, 1),
        ),
      );
      mushroomCapGeosByMat[i % mushroomMats.length].push(capGeo);
    });
    const mushroomMergedStems = mergeGeometries(mushroomStemGeos);
    mushroomStemGeos.forEach((g) => g.dispose());
    if (mushroomMergedStems) scene.add(new THREE.Mesh(mushroomMergedStems, mushroomStemMat));
    mushroomCapGeosByMat.forEach((geos, mi) => {
      const merged = mergeGeometries(geos);
      geos.forEach((g) => g.dispose());
      if (merged) scene.add(new THREE.Mesh(merged, mushroomMats[mi]));
    });

    // --- Peti harta karun (dekorasi klasik akuarium) ------------------------
    const chest = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c4a21, roughness: 0.85 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.85, roughness: 0.3 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.95, 1.2), woodMat);
    base.position.y = 0.48;
    base.castShadow = true;
    chest.add(base);
    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.95, -0.6);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.22, 1.2), woodMat);
    lid.position.set(0, 0.11, 0.6);
    lidPivot.add(lid);
    // Awalnya tertutup rapat; Game membukanya lewat setChestOpen().
    lidPivot.rotation.x = CHEST_CLOSED_ANGLE;
    chest.add(lidPivot);
    this.lidPivot = lidPivot;
    for (const bx of [-0.6, 0, 0.6]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.0, 1.26), goldMat);
      band.position.set(bx, 0.48, 0);
      chest.add(band);
    }
    const spillGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.08, 14);
    for (let i = 0; i < 7; i++) {
      const coin = new THREE.Mesh(spillGeo, goldMat);
      // y lokal 0,02-0,14 (sebelumnya 0,08-0,58 melayang): peti di y 0,15 dan
      // pasir sekitarnya ±0,32 dunia, jadi koin kini menumpuk di pasir.
      coin.position.set((rand() - 0.5) * 1.6, 0.02 + rand() * 0.12, 0.7 + rand() * 0.7);
      coin.rotation.set(rand() * 0.6, rand() * Math.PI, rand() * 0.6);
      chest.add(coin);
    }
    // Peti pindah ke belakang dalam gua, menghadap mulut gua (-X):
    // depan lokal peti adalah +Z, jadi rotasi -PI/2 memetakkannya ke -X.
    chest.position.set(caveCenterX + 2.5, 0.15, caveCenterZ);
    chest.rotation.y = -Math.PI / 2;
    // Asal aliran gelembung peti disalin dari sini (sumber posisi tunggal).
    this.chestOrigin.copy(chest.position);
    // Posisi final peti untuk Game (burst/reward) dibuat di konstruktor ini.
    this.caveChestPos = chest.position.clone();
    scene.add(chest);
    // Sengaja tanpa collider: sub harus bisa mendekati peti untuk membuka;
    // yang menghalangi hanya batu cincin gua di sekelilingnya.

    // Sulur menggantung dari permukaan di sudut-sudut — mengisi ruang atas tangki besar.
    const vinePositions: Array<[number, number]> = [
      [-TANK.halfX + 2, -TANK.halfZ + 2],
      [TANK.halfX - 2, -TANK.halfZ + 2],
      [-TANK.halfX + 2, TANK.halfZ - 2],
      [TANK.halfX - 2, TANK.halfZ - 2],
      [0, -TANK.halfZ + 1.5],
    ];
    for (const [vx, vz] of vinePositions) {
      const vine = new THREE.Group();
      vine.position.set(vx, TANK.height - 0.1, vz);
      // Bilah sulur digabung per material seperti rumput (bukan mesh individual).
      const vineBlades = 3 + Math.floor(rand() * 3);
      const vineByMat: THREE.BufferGeometry[][] = [[], []];
      for (let b = 0; b < vineBlades; b++) {
        const h = 2.6 + rand() * 1.8;
        const geo = new THREE.ConeGeometry(0.1, h, 5);
        // ROTATE dulu (ujung cone mengarah ke bawah), BARU translate ke bawah:
        // urutan terbalik membuat bilah naik ke atas tangki, bukan menggantung.
        geo.rotateZ(Math.PI + (rand() - 0.5) * 0.3);
        geo.translate(0, -h / 2, 0);
        geo.translate((rand() - 0.5) * 0.6, 0, (rand() - 0.5) * 0.6);
        vineByMat[b % 2].push(geo);
      }
      vineByMat.forEach((geos, mi) => {
        const merged = mergeGeometries(geos);
        geos.forEach((g) => g.dispose());
        if (merged) vine.add(new THREE.Mesh(merged, mi === 0 ? grassMat2 : grassMat));
      });
      scene.add(vine);
      this.grass.push({ group: vine, phase: rand() * Math.PI * 2 });
    }

    // Batu tinggi di sudut belakang untuk siluet kedalaman (margin dari
    // dinding diturunkan dari TANK, bukan koordinat absolut tangki lama).
    for (const [rx, rz, rs] of [
      [-(TANK.halfX - 9), -(TANK.halfZ - 5.5), 2.2],
      [TANK.halfX - 10, -(TANK.halfZ - 5), 2.6],
      [TANK.halfX - 7.5, -(TANK.halfZ - 6), 1.8],
    ] as const) {
      const tall = new THREE.Mesh(new THREE.IcosahedronGeometry(rs, 1), rockMats[0]);
      tall.scale.set(1, 1.7, 1);
      tall.position.set(rx, rs * 0.8, rz);
      tall.rotation.y = rx;
      tall.castShadow = true;
      tall.receiveShadow = true;
      scene.add(tall);
      this.decorColliders.push({ center: tall.position.clone(), radius: rs * 1.4 });
    }

    // Bintang laut
    const starMat = new THREE.MeshStandardMaterial({ color: 0xff922b, roughness: 0.7, flatShading: true });
    const starArmGeo = new THREE.ConeGeometry(0.16, 0.72, 5);
    for (let i = 0; i < 6; i++) {
      const star = new THREE.Group();
      for (let a = 0; a < 5; a++) {
        const ang = (a / 5) * Math.PI * 2;
        const wrap = new THREE.Group();
        wrap.rotation.y = -ang;
        const arm = new THREE.Mesh(starArmGeo, starMat);
        arm.rotation.z = -Math.PI / 2; // ujung cone (+Y lokal) mengarah keluar +X
        arm.position.set(0.34, 0.08, 0);
        wrap.add(arm);
        wrap.scale.y = 0.45; // pipihkan vertikal: bintang laut rebah di pasir
        star.add(wrap);
      }
      let starX = (rand() - 0.5) * (TANK.halfX * 2 - 6);
      let starZ = (rand() - 0.5) * (TANK.halfZ * 2 - 6);
      // Sama seperti batu/karang/rumput: bintang laut tidak boleh mendarat
      // di mulut/isi gua (termasuk peti) atau di jalur spawn sub.
      [starX, starZ] = avoidDecorZones(starX, starZ);
      star.position.set(starX, 0.22, starZ);
      scene.add(star);
    }

    // --- Kerang: setengah bola gepeng tersebar di pasir ----------------------
    // Cangkang digabung per warna jadi 2 mesh (bukan puluhan draw call);
    // jumlah 27 -> 76 (~2,8×) mengikuti pembesaran lantai tangki.
    const shellMats = [
      new THREE.MeshStandardMaterial({ color: 0xf2c4a7, roughness: 0.55 }),
      new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.6 }),
    ];
    const shellByMat: THREE.BufferGeometry[][] = [[], []];
    for (let i = 0; i < 76; i++) {
      const s = 0.7 + rand() * 0.9;
      const shellGeo = new THREE.SphereGeometry(0.32, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      shellGeo.scale(s, s * 0.38, s * 0.85); // gepeng: kubah rendah rebah di pasir
      shellGeo.rotateX((rand() - 0.5) * 0.3);
      shellGeo.rotateY(rand() * Math.PI * 2);
      let shellX = (rand() - 0.5) * (TANK.halfX * 2 - 6);
      let shellZ = (rand() - 0.5) * (TANK.halfZ * 2 - 6);
      // Sama seperti batu/karang/rumput: kerang tidak boleh menimpa
      // peti/jamur di gua atau jatuh di jalur spawn sub.
      [shellX, shellZ] = avoidDecorZones(shellX, shellZ);
      shellGeo.translate(shellX, 0.18, shellZ);
      shellByMat[i % 2].push(shellGeo);
    }
    shellByMat.forEach((geos, mi) => {
      const merged = mergeGeometries(geos);
      geos.forEach((g) => g.dispose());
      if (merged) {
        const shells = new THREE.Mesh(merged, shellMats[mi]);
        shells.receiveShadow = true;
        scene.add(shells);
      }
    });

    // --- Gugus kerikil kecil -------------------------------------------------
    // Gugus x 5-7 icosahedron kecil digabung jadi SATU mesh di pasir
    // (14 -> 40 gugus, ~2,9×, mengikuti pembesaran lantai tangki).
    const pebbleMat = new THREE.MeshStandardMaterial({
      color: 0x8a7f72,
      roughness: 1,
      flatShading: true,
    });
    const pebbleGeos: THREE.BufferGeometry[] = [];
    for (let c = 0; c < 40; c++) {
      let cx = (rand() - 0.5) * (TANK.halfX * 2 - 6);
      let cz = (rand() - 0.5) * (TANK.halfZ * 2 - 6);
      // Pusat gugus ikut dihindari dari gua/peti/jamur & jalur spawn sub,
      // sama seperti dekorasi lantai lain yang memakai helper ini.
      [cx, cz] = avoidDecorZones(cx, cz);
      const count = 5 + Math.floor(rand() * 3);
      for (let p = 0; p < count; p++) {
        const r = 0.1 + rand() * 0.18;
        const pebbleGeo = new THREE.IcosahedronGeometry(r, 0);
        pebbleGeo.scale(1, 0.6, 1);
        pebbleGeo.rotateY(rand() * Math.PI * 2);
        pebbleGeo.translate(cx + (rand() - 0.5) * 1.1, 0.12 + r * 0.35, cz + (rand() - 0.5) * 1.1);
        pebbleGeos.push(pebbleGeo);
      }
    }
    const pebblesMerged = mergeGeometries(pebbleGeos);
    pebbleGeos.forEach((g) => g.dispose());
    if (pebblesMerged) {
      const pebbles = new THREE.Mesh(pebblesMerged, pebbleMat);
      pebbles.receiveShadow = true;
      scene.add(pebbles);
    }

    // --- Lengkung batu latar (rock arch) -------------------------------------
    // Dua pilar + balok atas digabung jadi 1 mesh siluet di belakang-tengah.
    // Hanya pilar yang dapat collider supaya celah tengah tetap bisa dilalui.
    const archZ = -TANK.halfZ + 4;
    const archGeos: THREE.BufferGeometry[] = [];
    for (const px of [-3.4, 3.4]) {
      const pillarGeo = new THREE.IcosahedronGeometry(1.15, 1);
      pillarGeo.scale(1, 2.5, 1); // ~5,8 tinggi, kaki terkubur sedikit di pasir
      pillarGeo.rotateY(px);
      pillarGeo.translate(px, 2.6, archZ);
      archGeos.push(pillarGeo);
    }
    const beamGeo = new THREE.IcosahedronGeometry(1.15, 1);
    beamGeo.scale(3.6, 0.95, 1.05); // membentang menutupi kedua pilar
    beamGeo.rotateY(0.15);
    beamGeo.translate(0, 5.6, archZ);
    archGeos.push(beamGeo);
    const archMerged = mergeGeometries(archGeos);
    archGeos.forEach((g) => g.dispose());
    if (archMerged) {
      const arch = new THREE.Mesh(archMerged, rockMats[2]);
      arch.castShadow = true;
      arch.receiveShadow = true;
      scene.add(arch);
    }
    for (const px of [-3.4, 3.4]) {
      this.decorColliders.push({ center: new THREE.Vector3(px, 2.6, archZ), radius: 1.5 });
    }

    // --- Sinar cahaya dari permukaan: bidang bertekstur gradien prosedural,
    // alpha memudar di kedua tepi dan ke bawah (bukan wedges kerucut keras).
    const rayCanvas = document.createElement("canvas");
    rayCanvas.width = 64;
    rayCanvas.height = 256;
    const rg = rayCanvas.getContext("2d");
    if (rg) {
      const hg = rg.createLinearGradient(0, 0, 64, 0);
      hg.addColorStop(0, "rgba(190,240,255,0)");
      hg.addColorStop(0.5, "rgba(190,240,255,0.85)");
      hg.addColorStop(1, "rgba(190,240,255,0)");
      rg.fillStyle = hg;
      rg.fillRect(0, 0, 64, 256);
      const vg = rg.createLinearGradient(0, 0, 0, 256);
      vg.addColorStop(0, "rgba(255,255,255,1)");
      vg.addColorStop(1, "rgba(255,255,255,0)");
      rg.globalCompositeOperation = "destination-in";
      rg.fillStyle = vg;
      rg.fillRect(0, 0, 64, 256);
    }
    const rayTex = new THREE.CanvasTexture(rayCanvas);
    const rayBaseMat = new THREE.MeshBasicMaterial({
      map: rayTex,
      color: 0xbfefff,
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const rayGeo = new THREE.PlaneGeometry(3.4, TANK.height);
    for (let i = 0; i < 5; i++) {
      // Clone per ray: opacity adalah properti material, jadi satu material
      // bersama tidak bisa berdenyut dengan fase berbeda-beda per sinar.
      const mat = rayBaseMat.clone();
      this.rayMats.push({ mat, phase: (i / 5) * Math.PI * 2 });
      const ray = new THREE.Mesh(rayGeo, mat);
      ray.position.set(-(TANK.halfX - 8) + i * ((TANK.halfX - 8) / 2) + rand() * 3, TANK.height / 2, (rand() - 0.5) * (TANK.halfZ * 0.8));
      ray.rotation.z = 0.3;
      ray.rotation.y = 0.35; // semua bidang paralel: tidak ada perpotongan antar-bidang (artefak lensa)
      ray.renderOrder = 3;
      scene.add(ray);
    }

    // --- Plankton melayang ---------------------------------------------------
    const planktonCount = 620;
    const pGeo = new THREE.BufferGeometry();
    const pArr = new Float32Array(planktonCount * 3);
    for (let i = 0; i < planktonCount; i++) {
      pArr[i * 3] = (rand() - 0.5) * TANK.halfX * 2;
      pArr[i * 3 + 1] = rand() * TANK.height;
      pArr[i * 3 + 2] = (rand() - 0.5) * TANK.halfZ * 2;
    }
    pGeo.setAttribute("position", new THREE.BufferAttribute(pArr, 3));
    const plankton = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({
        map: radialSpriteTexture(),
        color: 0xa5f3fc,
        size: 0.09,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    );
    this.plankton = plankton;
    scene.add(plankton);

    // --- Gelembung (instanced, satu draw call) -------------------------------
    const bubbleCount = 160;
    this.bubbleMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.09, 8, 6),
      new THREE.MeshStandardMaterial({
        color: 0xcffafe,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        roughness: 0.1,
      }),
      bubbleCount,
    );
    this.bubbleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Gelembung tersebar di seluruh tangki; bounding sphere dari instance awal
    // (identity) bisa terkunci di origin — jangan frustum-cull sama sekali.
    this.bubbleMesh.frustumCulled = false;
    for (let i = 0; i < bubbleCount; i++) {
      // 18 gelembung pertama = aliran dari celah peti: x/z di sekitar peti,
      // y disebar sepanjang kolom tangki agar alirannya terlihat sejak awal.
      const fromChest = i < 18;
      this.bubbles.push({
        x: fromChest ? this.chestOrigin.x + (rand() - 0.5) * 1.4 : (rand() - 0.5) * TANK.halfX * 2,
        y: fromChest ? 1 + rand() * (TANK.height - 2) : rand() * TANK.height,
        z: fromChest ? this.chestOrigin.z + (rand() - 0.5) * 1.2 : (rand() - 0.5) * TANK.halfZ * 2,
        speed: 0.7 + rand() * 1.3,
        phase: rand() * Math.PI * 2,
        scale: 0.5 + rand() * 1.1,
        fromChest,
      });
    }
    scene.add(this.bubbleMesh);

    // --- Siluet dinding belakang -------------------------------------------
    // 8 slab batu pipih besar menempel di dinding belakang sebagai latar
    // kedalaman yang diselimuti fog: TANPA collider (ikan/sub tetap bebas
    // berenang di depannya) dan tanpa castShadow (tidak menaungi dekorasi),
    // hanya receiveShadow — digabung jadi 1 mesh. Tabel posisi tetap dan
    // tidak memakai rand() utama: urutan konsumsi rand() untuk dekorasi,
    // plankton, dan gelembung di atas tidak boleh bergeser.
    const silhouetteSpecs = [
      // x, y, skala x/y/z, rotasi-Z (rad): pipih ke dinding (skala z kecil,
      // rotasi hanya di bidang dinding) supaya slab tidak menembus kaca
      // belakang. Pusat y dirancang agar bagian bawah slab terkubur pasir
      // dan puncaknya membentuk garis punggung yang tidak rata.
      [-28.5, 5.0, 8.0, 5.8, 0.65, 0.1],
      [-20.5, 6.6, 9.5, 7.0, 0.7, -0.12],
      [-12.0, 4.4, 8.2, 5.2, 0.6, 0.06],
      [-3.5, 7.2, 10.0, 7.6, 0.7, -0.15],
      [5.0, 5.2, 8.5, 6.0, 0.65, 0.12],
      [13.5, 6.4, 9.5, 6.8, 0.7, -0.08],
      [22.0, 4.6, 8.2, 5.4, 0.6, 0.14],
      [29.0, 6.0, 8.0, 6.4, 0.65, -0.1],
    ] as const;
    const silhouetteGeos: THREE.BufferGeometry[] = [];
    for (const [posX, posY, scaleX, scaleY, scaleZ, rotZ] of silhouetteSpecs) {
      const geo = new THREE.IcosahedronGeometry(1, 1);
      geo.applyMatrix4(
        new THREE.Matrix4().compose(
          new THREE.Vector3(posX, posY, -TANK.halfZ + 0.6),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rotZ)),
          new THREE.Vector3(scaleX, scaleY, scaleZ),
        ),
      );
      silhouetteGeos.push(geo);
    }
    const silhouetteMerged = mergeGeometries(silhouetteGeos);
    silhouetteGeos.forEach((g) => g.dispose());
    if (silhouetteMerged) {
      const silhouette = new THREE.Mesh(
        silhouetteMerged,
        new THREE.MeshStandardMaterial({
          color: 0x0b3548,
          roughness: 1,
          metalness: 0,
          flatShading: true,
        }),
      );
      silhouette.castShadow = false;
      silhouette.receiveShadow = true;
      scene.add(silhouette);
    }

    // --- Caustics di pasir ---------------------------------------------------
    // Patch lingkaran aditif hangat di atas pasir bergelombang (±0,58
    // maksimum): y 0,7 plus depthWrite false + renderOrder 1 menghindari
    // z-fighting dengan lantai. Zona gua (x > caveCenterX-9, |z-2| < 6,5)
    // dihindari termasuk gesernya — patch terdekat di x 20 ber-z -11.
    const causticSpecs = [
      // x, z, radius, opacity dasar, fase, tempo, amplitudo geser (unit)
      [-26, -9, 3.4, 0.07, 0, 0.22, 1.1],
      [-14, 7, 2.3, 0.085, 1.7, 0.31, 0.8],
      [-3, -13, 3.5, 0.06, 3.4, 0.18, 1.2],
      [9, 9, 2.6, 0.08, 5.0, 0.27, 0.9],
      [20, -11, 3.0, 0.065, 2.6, 0.24, 1.0],
    ] as const;
    // Tekstur gradien radial dipakai bersama: tepi patch memudar lembut
    // (bukan cakram bertepi keras) — sama seperti halo sprite lain di file ini.
    const causticTex = radialSpriteTexture();
    for (const [baseX, baseZ, radius, baseOpacity, phase, tempo, amplitude] of causticSpecs) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe9b3,
        map: causticTex,
        transparent: true,
        opacity: baseOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 24), mat);
      mesh.position.set(baseX, 0.7, baseZ);
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 1;
      scene.add(mesh);
      this.caustics.push({ mesh, mat, baseX, baseZ, baseOpacity, phase, tempo, amplitude });
    }

    // --- Marine snow & kilau permukaan dari bawah --------------------------
    // DITAMBAHKAN PALING AKHIR konstruktor: semua rand() di atas (dekorasi,
    // plankton, gelembung) sudah terpakai, jadi urutan acak lama tidak
    // bergeser. Satu tekstur radial dipakai bersama kedua efek ini.
    const glowTex = radialSpriteTexture();

    // Permukaan air dilihat dari bawah: bidang penuh tangki tepat di bawah
    // permukaan bergelombang lama, gradien radialnya memudar ke tepi.
    // Tanpa collider/shadow — murni kilau aditif.
    const surfaceGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(TANK.halfX * 2, TANK.halfZ * 2),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        color: 0x9fd8ef,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    surfaceGlow.rotation.x = Math.PI / 2;
    surfaceGlow.position.y = TANK.height - 0.25;
    surfaceGlow.renderOrder = 1;
    scene.add(surfaceGlow);

    // Marine snow: partikel melayang yang tenggelam pelan; kedalaman terasa
    // dari geraknya terhadap kamera, bukan dari ukurannya.
    const snowCount = 420;
    this.snowPositions = new Float32Array(snowCount * 3);
    this.snowVelocities = new Float32Array(snowCount);
    this.snowPhases = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i++) {
      this.snowPositions[i * 3] = (rand() - 0.5) * TANK.halfX * 2;
      this.snowPositions[i * 3 + 1] = rand() * TANK.height;
      this.snowPositions[i * 3 + 2] = (rand() - 0.5) * TANK.halfZ * 2;
      this.snowVelocities[i] = 0.18 + rand() * 0.3;
      this.snowPhases[i] = rand() * Math.PI * 2;
    }
    const snowGeo = new THREE.BufferGeometry();
    this.snowPositionAttr = new THREE.BufferAttribute(this.snowPositions, 3);
    snowGeo.setAttribute("position", this.snowPositionAttr);
    const snow = new THREE.Points(
      snowGeo,
      new THREE.PointsMaterial({
        size: 0.14,
        map: glowTex,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        color: 0xd6f3ff,
        sizeAttenuation: true,
      }),
    );
    // Posisi berubah tiap frame; bounding sphere statis akan salah cull.
    snow.frustumCulled = false;
    scene.add(snow);

    // Tema default episode pertama — nilai awal lampu di atas sama dengan
    // TANK_THEMES[0]; panggilan ini memastikan keduanya tidak pernah meleset.
    this.setTheme(0);
  }

  /**
   * Ganti tema tangki per episode (index di-wrap modulo 4;
   * nilai non-finite jatuh ke tema 0). Background/fog, warna+intensitas
   * lampu, tint material pasir & karang (via material.color yang mengalikan
   * vertex colors/diffuse — vertex colors tidak diubah), dan intensitas
   * lampu gua yang berubah — geometri dan collider tidak disentuh agar
   * pergantian tema tetap murah. Perilaku akhirnya sama persis seperti
   * sebelumnya: setTheme(i) adalah applyTheme(tema i, tema i, 0).
   */
  setTheme(index: number): void {
    const theme = this.themeAt(index);
    this.applyTheme(theme, theme, 0);
  }

  /**
   * Terapkan tema `index` yang berbaur (lerp) menuju tema berikutnya
   * (index+1 modulo jumlah tema) sebesar `fracToNext` — dipakai transisi
   * halus mengikuti progres kuota episode. `fracToNext` di-clamp 0..1 dan
   * nilai non-finite jatuh ke 0 (tema `index` murni). Semua parameter tema
   * ikut di-lerp lewat jalur yang sama dengan setTheme() (applyTheme),
   * tanpa alokasi per panggilan: warna memakai Color temp pre-allocated.
   */
  setThemeBlend(index: number, fracToNext: number): void {
    const themeCount = TANK_THEMES.length;
    const fromIndex = this.themeIndex(index);
    const frac = Number.isFinite(fracToNext) ? Math.min(1, Math.max(0, fracToNext)) : 0;
    this.applyTheme(TANK_THEMES[fromIndex], TANK_THEMES[(fromIndex + 1) % themeCount], frac);
  }

  /**
   * Redupkan pencahayaan mengikuti kedalaman sub (depth01 0..1 permukaan →
   * dasar tangki; non-finite jatuh ke 0): sun ×(1−0,28·f), hemi ×(1−0,18·f),
   * fill ×(1−0,10·f). Dihitung SELALU dari base intensity tema terakhir yang
   * disimpan applyTheme() — bukan dari intensitas terkini — jadi panggilan
   * berulang atau berselang-seling dengan setThemeBlend() tidak kumulatif.
   * Warna, fog/background, dan lampu gua (cahaya lokal) tidak disentuh.
   */
  applyDepthDim(depth01: number): void {
    const f = Number.isFinite(depth01) ? Math.min(1, Math.max(0, depth01)) : 0;
    this.sun.intensity = this.baseSunIntensity * (1 - 0.28 * f);
    this.hemisphere.intensity = this.baseHemiIntensity * (1 - 0.18 * f);
    this.fill.intensity = this.baseFillIntensity * (1 - 0.1 * f);
  }

  /** Index tema yang dinormalisasi: dibulatkan ke bawah, di-wrap modulo jumlah tema; non-finite → 0. */
  private themeIndex(index: number): number {
    const safeIndex = Number.isFinite(index) ? Math.floor(index) : 0;
    const themeCount = TANK_THEMES.length;
    return ((safeIndex % themeCount) + themeCount) % themeCount;
  }

  /** Tema pada index yang dinormalisasi (lihat themeIndex). */
  private themeAt(index: number): TankTheme {
    return TANK_THEMES[this.themeIndex(index)];
  }

  /**
   * Inti penerapan tema: lerp semua parameter dari `from` ke `to` sebesar
   * `frac` (0..1, sudah di-clamp pemanggil) — satu-satunya jalur untuk
   * setTheme() maupun setThemeBlend() agar tabel/logika tidak terduplikasi.
   * Intensitas hasil lerp disimpan sebagai base SEBELUM depth dim dan
   * langsung ditulis ke lampu; applyDepthDim() kemudian mengalikannya dari
   * base ini. Warna memakai temp pre-allocated (themeColorA/B/coralTintColor)
   * dan Color.lerpColors() yang tidak mengalokasi bila target sudah ada.
   */
  private applyTheme(from: TankTheme, to: TankTheme, frac: number): void {
    const colorA = this.themeColorA;
    const colorB = this.themeColorB;
    const background = this.scene.background;
    if (background instanceof THREE.Color) {
      background.lerpColors(colorA.setHex(from.background), colorB.setHex(to.background), frac);
    }
    const fog = this.scene.fog;
    if (fog) {
      fog.color.lerpColors(colorA.setHex(from.background), colorB.setHex(to.background), frac);
    }
    this.sun.color.lerpColors(colorA.setHex(from.sunColor), colorB.setHex(to.sunColor), frac);
    this.baseSunIntensity = from.sunIntensity + (to.sunIntensity - from.sunIntensity) * frac;
    this.sun.intensity = this.baseSunIntensity;
    this.hemisphere.color.lerpColors(colorA.setHex(from.hemiSky), colorB.setHex(to.hemiSky), frac);
    this.hemisphere.groundColor.lerpColors(colorA.setHex(from.hemiGround), colorB.setHex(to.hemiGround), frac);
    this.baseHemiIntensity = from.hemiIntensity + (to.hemiIntensity - from.hemiIntensity) * frac;
    this.hemisphere.intensity = this.baseHemiIntensity;
    this.fill.color.lerpColors(colorA.setHex(from.fillColor), colorB.setHex(to.fillColor), frac);
    this.baseFillIntensity = from.fillIntensity + (to.fillIntensity - from.fillIntensity) * frac;
    this.fill.intensity = this.baseFillIntensity;
    // Tint material: color mengalikan vertex colors pasir / warna dasar
    // karang, jadi cukup lerp/copy dari warna dasar (idempoten antar tema).
    this.sandMat.color.lerpColors(colorA.setHex(from.sandTint), colorB.setHex(to.sandTint), frac);
    const coralTint = this.coralTintColor;
    coralTint.lerpColors(colorA.setHex(from.coralTint), colorB.setHex(to.coralTint), frac);
    for (const entry of this.coralMats) {
      entry.mat.color.copy(entry.base).multiply(coralTint);
      // Emissive asli karang = warna dasarnya, jadi ikut ditint dari salinan
      // warna dasar (bukan ditumpuk) supaya pijar tidak tetap oranye asal.
      entry.mat.emissive.copy(entry.base).multiply(coralTint);
    }
    // Tema Gua Biolume (skala 0,35) sengaja meredupkan lampu gua; ikut di-lerp.
    const caveLightScale = from.caveLightScale + (to.caveLightScale - from.caveLightScale) * frac;
    this.caveLight.intensity = CAVE_LIGHT_BASE_INTENSITY * caveLightScale;
  }

  /**
   * Buka/tutup peti gua: hanya mengganti sudut target tutupnya.
   * Gerakan fisiknya (lerp di update) tidak tahu apa-apa soal reward —
   * Game yang memutuskan kapan peti boleh terbuka.
   */
  setChestOpen(open: boolean): void {
    this.chestTargetAngle = open ? CHEST_OPEN_ANGLE : CHEST_CLOSED_ANGLE;
  }

  /**
   * Goyang tutup peti ±0,12 rad selama 0,6 dtk (tangki gagal membuka).
   * Murni visual: tidak mengubah sudut target, hanya offset sesaat di update().
   */
  rattleChest(): void {
    this.chestRattleRemaining = CHEST_RATTLE_DURATION;
  }

  update(dt: number, t: number, reducedMotion = false): void {
    const sway = reducedMotion ? 0 : 1;
    for (const clump of this.grass) {
      clump.group.rotation.z = Math.sin(t * 0.9 + clump.phase) * 0.09 * sway;
      clump.group.rotation.x = Math.cos(t * 0.7 + clump.phase) * 0.06 * sway;
    }

    // Tutup peti: di-damp menuju sudut target (~3/dtk). reducedMotion =
    // langsung ke target & tanpa rattle (mengikuti pola file ini: gerak
    // berulang dimatikan, bukan diperlambat). Offset rattle ditambahkan
    // sesaat di atas sudut dasar lalu meluruh ke 0 di akhir 0,6 dtk.
    if (reducedMotion) {
      this.lidPivot.rotation.x = this.chestTargetAngle;
    } else {
      this.lidPivot.rotation.x = THREE.MathUtils.damp(
        this.lidPivot.rotation.x,
        this.chestTargetAngle,
        3,
        dt,
      );
    }
    if (this.chestRattleRemaining > 0) {
      this.chestRattleRemaining = Math.max(0, this.chestRattleRemaining - dt);
      if (!reducedMotion) {
        const progress = 1 - this.chestRattleRemaining / CHEST_RATTLE_DURATION;
        this.lidPivot.rotation.x +=
          Math.sin(progress * Math.PI * 6) * CHEST_RATTLE_AMPLITUDE * (1 - progress);
      }
    }

    for (let i = 0; i < this.bubbles.length; i++) {
      const b = this.bubbles[i];
      b.y += b.speed * dt * (reducedMotion ? 0.25 : 1);
      b.x += Math.sin(t * 2 + b.phase) * dt * 0.35 * (reducedMotion ? 0 : 1);
      if (b.y > TANK.height - 0.4) {
        if (b.fromChest) {
          // Gelembung peti lahir lagi dari celah tutup peti, bukan acak di tangki.
          // Gate reducedMotion ikut dari gerak dasar di atas (naik 0,25x, tanpa goyang-x).
          b.y = this.chestOrigin.y + 1.0;
          b.x = this.chestOrigin.x + (Math.random() - 0.5) * 1.4;
          b.z = this.chestOrigin.z + (Math.random() - 0.5) * 1.2;
        } else {
          b.y = 0.4;
          b.x = (Math.random() - 0.5) * TANK.halfX * 2;
          b.z = (Math.random() - 0.5) * TANK.halfZ * 2;
        }
      }
      const s = b.scale * (0.7 + (b.y / TANK.height) * 0.7);
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.scale.setScalar(s);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.bubbleMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.bubbleMesh.instanceMatrix.needsUpdate = true;

    for (const ray of this.rayMats) {
      // Fase sendiri per ray; reducedMotion = konstan (tanpa denyut sama sekali).
      ray.mat.opacity = reducedMotion ? 0.09 : 0.085 + Math.sin(t * 0.5 + ray.phase) * 0.025;
    }
    // Caustics: geser pelan mengikuti sin(t·tempo+phase) + denyut opacity
    // ±30% dari basisnya; reducedMotion = diam di posisi & opacity dasar
    // (patch tetap terlihat, hanya tanpa gerak/denyut sama sekali).
    for (const patch of this.caustics) {
      if (reducedMotion) {
        patch.mesh.position.x = patch.baseX;
        patch.mesh.position.z = patch.baseZ;
        patch.mat.opacity = patch.baseOpacity;
      } else {
        patch.mesh.position.x =
          patch.baseX + Math.sin(t * patch.tempo + patch.phase) * patch.amplitude;
        patch.mesh.position.z =
          patch.baseZ +
          Math.cos(t * patch.tempo * 0.83 + patch.phase * 1.7) * patch.amplitude * 0.6;
        patch.mat.opacity =
          patch.baseOpacity * (1 + Math.sin(t * patch.tempo * 1.4 + patch.phase) * 0.3);
      }
    }
    this.surfaceMat.opacity = reducedMotion ? 0.2 : 0.19 + Math.sin(t * 0.8) * 0.04;
    if (!reducedMotion) {
      // Gelombang permukaan air.
      const sp = this.surfaceGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < sp.count; i++) {
        const bx = this.surfaceBase[i * 3];
        const by = this.surfaceBase[i * 3 + 1];
        sp.setZ(i, Math.sin(bx * 1.2 + t * 1.6) * 0.07 + Math.cos(by * 1.5 + t * 1.2) * 0.07);
      }
      sp.needsUpdate = true;
      // Marine snow: turun pelan + drift-x sin; reset ke atas memakai hash
      // pecahan dari fase tersimpan (digeser sudut-emas tiap reset) supaya
      // deterministik tanpa Math.random per frame. Blok ini di dalam gate
      // !reducedMotion, jadi reducedMotion = partikel diam total.
      const snowPos = this.snowPositions;
      for (let i = 0; i < this.snowPhases.length; i++) {
        const idx = i * 3;
        snowPos[idx + 1] -= this.snowVelocities[i] * dt;
        snowPos[idx] += Math.sin(t * 0.45 + this.snowPhases[i]) * dt * 0.12;
        if (snowPos[idx + 1] < 0.3) {
          snowPos[idx + 1] = TANK.height - 0.5;
          this.snowPhases[i] += 2.39996322972865332;
          const hashX = Math.sin(this.snowPhases[i] * 12.9898) * 43758.5453;
          const hashZ = Math.sin(this.snowPhases[i] * 78.233) * 12543.6108;
          snowPos[idx] = (hashX - Math.floor(hashX) - 0.5) * TANK.halfX * 2;
          snowPos[idx + 2] = (hashZ - Math.floor(hashZ) - 0.5) * TANK.halfZ * 2;
        }
        // Drift sin tidak boleh mendorong partikel menembus kaca tangki.
        snowPos[idx] = THREE.MathUtils.clamp(snowPos[idx], -TANK.halfX + 0.3, TANK.halfX - 0.3);
      }
      this.snowPositionAttr.needsUpdate = true;
      this.plankton.rotation.y = t * 0.006;
    }
  }
}
