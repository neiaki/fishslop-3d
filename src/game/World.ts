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
}

/** Membangun tangki akuarium: lantai pasir, kaca, dekorasi, dan ambience. */
export class World {
  /** Bola tabrakan dekorasi besar untuk pull-in kamera (Game.updateCamera). */
  readonly decorColliders: Array<{ center: THREE.Vector3; radius: number }> = [];
  private grass: GrassClump[] = [];
  private bubbles: Bubble[] = [];
  private bubbleMesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private rayMat: THREE.MeshBasicMaterial;
  private surface: THREE.Mesh;
  private surfaceMat: THREE.MeshBasicMaterial;
  private surfaceGeo: THREE.PlaneGeometry;
  private surfaceBase: Float32Array;
  private plankton: THREE.Points;

  constructor(scene: THREE.Scene) {
    const rand = mulberry32(20260904);
    scene.background = new THREE.Color(0x06506e);
    scene.fog = new THREE.FogExp2(0x06506e, 0.016);

    // --- Pencahayaan ------------------------------------------------------
    scene.add(new THREE.HemisphereLight(0xbfefff, 0x24443a, 1.0));
    const sun = new THREE.DirectionalLight(0xfff1c9, 1.7);
    sun.position.set(11, 27, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -30;
    sun.shadow.camera.right = 30;
    sun.shadow.camera.top = 34;
    sun.shadow.camera.bottom = -30;
    sun.shadow.camera.far = 70;
    sun.shadow.camera.near = 0.1;
    sun.shadow.bias = -0.0006;
    scene.add(sun);
    // Target di pusat tangki: frustum menutupi proyeksi penuh tangki 48x30x19
    // (vertikal asimetris -30..+34 dari pusat cahaya, tanpa kliping sudut).
    sun.target.position.set(0, TANK.height / 2, 0);
    scene.add(sun.target);
    const fill = new THREE.PointLight(0x67e8f9, 30, 60, 1.6);
    fill.position.set(-12, 9, -7);
    scene.add(fill);

    // --- Lantai pasir bergelombang dengan variasi warna per-vertex -------
    const floorGeo = new THREE.PlaneGeometry(TANK.halfX * 2, TANK.halfZ * 2, 88, 54);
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
    const floor = new THREE.Mesh(
      floorGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }),
    );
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
    const surfaceGeo = new THREE.PlaneGeometry(TANK.halfX * 2, TANK.halfZ * 2, 28, 16);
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
    for (let i = 0; i < 10; i++) {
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
      const rock = new THREE.Mesh(geo, rockMats[i % rockMats.length]);
      const edge = rand();
      const x = edge < 0.5 ? -TANK.halfX + 1 + rand() * 3 : TANK.halfX - 1 - rand() * 3;
      const z = (rand() - 0.5) * (TANK.halfZ * 2 - 2);
      rock.position.set(x, r * 0.35, i > 6 ? (rand() - 0.5) * 4 : z);
      rock.rotation.y = rand() * Math.PI * 2;
      rock.castShadow = true;
      rock.receiveShadow = true;
      scene.add(rock);
      this.decorColliders.push({
        center: rock.position.clone().setY(rock.position.y + 0.3),
        radius: r * 1.15,
      });
    }

    // --- Karang bercabang ---------------------------------------------------
    const coralColors = [0xff6b9d, 0xffa94d, 0xb197fc, 0xffd43b, 0x63e6be];
    for (let i = 0; i < 8; i++) {
      const color = coralColors[i % coralColors.length];
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.18,
        roughness: 0.6,
      });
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
      const side = rand() < 0.5 ? -1 : 1;
      cluster.position.set(
        side * (TANK.halfX - 1.5 - rand() * 3),
        0.15,
        (rand() - 0.5) * (TANK.halfZ * 2 - 3),
      );
      scene.add(cluster);
      this.decorColliders.push({
        center: cluster.position.clone().setY(cluster.position.y + 0.9),
        radius: 1.2,
      });
    }

    // --- Rumput laut (bergoyang) -------------------------------------------
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x2b7a4b, roughness: 0.8, flatShading: true });
    const grassMat2 = new THREE.MeshStandardMaterial({ color: 0x35965a, roughness: 0.8, flatShading: true });
    for (let i = 0; i < 26; i++) {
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
      const x = (rand() - 0.5) * (TANK.halfX * 2 - 3);
      const z = (rand() - 0.5) * (TANK.halfZ * 2 - 3);
      clump.position.set(x, 0.1, z);
      scene.add(clump);
      this.grass.push({ group: clump, phase: rand() * Math.PI * 2 });
    }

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
    lidPivot.rotation.x = -0.55;
    chest.add(lidPivot);
    for (const bx of [-0.6, 0, 0.6]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.0, 1.26), goldMat);
      band.position.set(bx, 0.48, 0);
      chest.add(band);
    }
    const spillGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.08, 14);
    for (let i = 0; i < 7; i++) {
      const coin = new THREE.Mesh(spillGeo, goldMat);
      coin.position.set((rand() - 0.5) * 1.6, 0.08 + rand() * 0.5, 0.7 + rand() * 0.7);
      coin.rotation.set(rand() * 0.6, rand() * Math.PI, rand() * 0.6);
      chest.add(coin);
    }
    chest.position.set(-TANK.halfX + 3.2, 0.15, -TANK.halfZ + 3);
    chest.rotation.y = 0.6;
    scene.add(chest);
    this.decorColliders.push({
      center: chest.position.clone().setY(chest.position.y + 0.7),
      radius: 1.7,
    });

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
        geo.translate(0, -h / 2, 0);
        geo.rotateZ(Math.PI + (rand() - 0.5) * 0.3);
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

    // Batu tinggi di sudut belakang untuk siluet kedalaman.
    for (const [rx, rz, rs] of [
      [-21, -12.5, 2.2],
      [20, -13, 2.6],
      [22.5, -12, 1.8],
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
    for (let i = 0; i < 4; i++) {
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
      star.position.set((rand() - 0.5) * (TANK.halfX * 2 - 6), 0.22, (rand() - 0.5) * (TANK.halfZ * 2 - 6));
      scene.add(star);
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
    this.rayMat = new THREE.MeshBasicMaterial({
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
      const ray = new THREE.Mesh(rayGeo, this.rayMat);
      ray.position.set(-(TANK.halfX - 8) + i * ((TANK.halfX - 8) / 2) + rand() * 3, TANK.height / 2, (rand() - 0.5) * 12);
      ray.rotation.z = 0.3;
      ray.rotation.y = (i / 5) * Math.PI + rand() * 0.6;
      ray.renderOrder = 3;
      scene.add(ray);
    }

    // --- Plankton melayang ---------------------------------------------------
    const planktonCount = 450;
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
    const bubbleCount = 130;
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
      this.bubbles.push({
        x: (rand() - 0.5) * TANK.halfX * 2,
        y: rand() * TANK.height,
        z: (rand() - 0.5) * TANK.halfZ * 2,
        speed: 0.7 + rand() * 1.3,
        phase: rand() * Math.PI * 2,
        scale: 0.5 + rand() * 1.1,
      });
    }
    scene.add(this.bubbleMesh);
  }

  update(dt: number, t: number, reducedMotion = false): void {
    const sway = reducedMotion ? 0 : 1;
    for (const clump of this.grass) {
      clump.group.rotation.z = Math.sin(t * 0.9 + clump.phase) * 0.09 * sway;
      clump.group.rotation.x = Math.cos(t * 0.7 + clump.phase) * 0.06 * sway;
    }

    for (let i = 0; i < this.bubbles.length; i++) {
      const b = this.bubbles[i];
      b.y += b.speed * dt * (reducedMotion ? 0.25 : 1);
      b.x += Math.sin(t * 2 + b.phase) * dt * 0.35 * (reducedMotion ? 0 : 1);
      if (b.y > TANK.height - 0.4) {
        b.y = 0.4;
        b.x = (Math.random() - 0.5) * TANK.halfX * 2;
        b.z = (Math.random() - 0.5) * TANK.halfZ * 2;
      }
      const s = b.scale * (0.7 + (b.y / TANK.height) * 0.7);
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.scale.setScalar(s);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.bubbleMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.bubbleMesh.instanceMatrix.needsUpdate = true;

    this.rayMat.opacity = reducedMotion ? 0.09 : 0.085 + Math.sin(t * 0.5) * 0.025;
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
      this.plankton.rotation.y = t * 0.006;
    }
  }
}
