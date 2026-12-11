import * as THREE from "three";
import { TANK, clampToTank, haloSprite, type CoinItem } from "./types";

/** Konteks per step untuk Pets.update (diekspor karena Game mengetik field petCtx dengannya). */
export interface PetContext {
  coins: readonly CoinItem[];
  subPos: THREE.Vector3;
  /** Posisi predator saat bisa disambar (hunt/enter), null bila tidak ada. */
  predatorPos: THREE.Vector3 | null;
  onCollectCoin: (value: number, pos: THREE.Vector3) => void;
  onZap: () => void;
}

/**
 * Dua pet ala Insaniquarium:
 * - Stinky (siput): merayap di lantai mengumpulkan coin terdekat untuk pemain.
 * - Wadsworth (kuda laut petir): mengikuti sub dan menyambar predator otomatis.
 * Logika ekonomi (wallet/kuota/kill) tetap milik Game lewat callback.
 */
export class Pets {
  readonly group = new THREE.Group();

  private snail = new THREE.Group();
  private snailAntennaL = new THREE.Group();
  private snailAntennaR = new THREE.Group();
  private snailYaw = 0.6;

  private wad = new THREE.Group();
  private wadFin!: THREE.Mesh;
  private wadOn = false;
  private zapCd = 0;
  private zapT = 0;
  private zapLine: THREE.Line;
  private zapPos: Float32Array;

  private tmpV = new THREE.Vector3();

  constructor() {
    this.buildSnail();
    this.buildWadsworth();
    const zapGeo = new THREE.BufferGeometry();
    this.zapPos = new Float32Array(7 * 3);
    zapGeo.setAttribute("position", new THREE.BufferAttribute(this.zapPos, 3));
    this.zapLine = new THREE.Line(
      zapGeo,
      new THREE.LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.zapLine.frustumCulled = false;
    this.zapLine.visible = false;
    this.group.add(this.zapLine);
  }

  setWadsworthVisible(v: boolean): void {
    this.wadOn = v;
    this.wad.visible = v;
    if (!v) this.zapLine.visible = false;
  }

  update(dt: number, time: number, ctx: PetContext): void {
    this.updateSnail(dt, time, ctx);
    if (this.wadOn) this.updateWadsworth(dt, time, ctx);
  }

  // ---------------------------------------------------------------- Stinky

  private buildSnail(): void {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x84cc16, roughness: 0.6 });
    const shellMat = new THREE.MeshStandardMaterial({ color: 0xfb923c, roughness: 0.5 });
    const spiralMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.55 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3 });

    const bodyGeo = new THREE.CapsuleGeometry(0.32, 0.7, 6, 14);
    bodyGeo.rotateX(Math.PI / 2); // sumbu panjang -> Z (hadapan +Z)
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.scale.set(0.85, 0.75, 1);
    body.position.y = 0.26;
    body.castShadow = false;
    this.snail.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), bodyMat);
    head.position.set(0, 0.42, 0.52);
    head.castShadow = false;
    this.snail.add(head);

    // Cangkang + spiral di kedua sisi.
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.52, 20, 14), shellMat);
    shell.scale.set(1, 1, 0.72);
    shell.position.set(0, 0.72, -0.18);
    shell.castShadow = false;
    this.snail.add(shell);
    for (const side of [-1, 1]) {
      const spiral = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.09, 8, 24), spiralMat);
      spiral.position.set(-0.08, 0.72, -0.18 + side * 0.34);
      this.snail.add(spiral);
      const hub = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), spiralMat);
      hub.position.set(-0.08, 0.72, -0.18 + side * 0.4);
      this.snail.add(hub);
    }

    // Antena mata di pivot (bergoyang saat merayap).
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.13, 0.62, 0.58);
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.42, 6), bodyMat);
      stalk.position.y = 0.21;
      pivot.add(stalk);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), darkMat);
      eye.position.y = 0.46;
      pivot.add(eye);
      pivot.rotation.z = -side * 0.3;
      this.snail.add(pivot);
      if (side < 0) this.snailAntennaL = pivot;
      else this.snailAntennaR = pivot;
    }

    this.snail.position.set(-8, 0.05, 4);
    this.group.add(this.snail);
  }

  private updateSnail(dt: number, time: number, ctx: PetContext): void {
    const pos = this.snail.position;
    // Target: coin resting terdekat, selain itu coin aktif terdekat.
    let best: CoinItem | null = null;
    let bestScore = Infinity;
    for (const coin of ctx.coins) {
      if (!coin.active) continue;
      const dSq = pos.distanceToSquared(coin.position);
      const resting = coin.position.y < 0.85;
      const score = resting ? dSq : dSq + 400; // resting selalu diprioritaskan
      if (score < bestScore) {
        bestScore = score;
        best = coin;
      }
    }

    let speed = 0.8;
    if (best) {
      const dx = best.position.x - pos.x;
      const dz = best.position.z - pos.z;
      const len = Math.hypot(dx, dz);
      if (len > 0.05) {
        const targetYaw = Math.atan2(dx, dz);
        let dy = targetYaw - this.snailYaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        this.snailYaw += dy * Math.min(1, dt * 4);
        speed = 2.3 * Math.max(0.3, 1 - Math.abs(dy) / 1.5);
        pos.x += Math.sin(this.snailYaw) * speed * dt;
        pos.z += Math.cos(this.snailYaw) * speed * dt;
      }
      const collectDx = best.position.x - pos.x;
      const collectDz = best.position.z - pos.z;
      if (best.position.y < 1.7 && collectDx * collectDx + collectDz * collectDz < 1.1 * 1.1) {
        best.active = false;
        ctx.onCollectCoin(best.value, best.position);
      }
    } else {
      // Berkeliaran lambat di lantai saat tak ada coin.
      this.snailYaw += Math.sin(time * 0.4) * dt * 0.5;
      pos.x += Math.sin(this.snailYaw) * speed * dt;
      pos.z += Math.cos(this.snailYaw) * speed * dt;
    }

    pos.x = THREE.MathUtils.clamp(pos.x, -(TANK.halfX - 1.5), TANK.halfX - 1.5);
    pos.z = THREE.MathUtils.clamp(pos.z, -(TANK.halfZ - 1.5), TANK.halfZ - 1.5);
    this.snail.rotation.y = this.snailYaw;
    const wiggle = Math.sin(time * 6) * 0.18 * (best ? 1 : 0.4);
    this.snailAntennaL.rotation.x = wiggle;
    this.snailAntennaR.rotation.x = -wiggle;
    clampToTank(pos, 0.5);
    pos.y = 0.05; // setelah clamp: clampToTank menaikkan y ke margin 0.5, siput harus menempel pasir
  }

  // ------------------------------------------------------------- Wadsworth

  private buildWadsworth(): void {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x0f766e,
      emissiveIntensity: 0.35,
      roughness: 0.45,
    });
    const bellyMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.55 });
    const finMat = new THREE.MeshStandardMaterial({
      color: 0x5eead4,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      side: THREE.DoubleSide,
      roughness: 0.5,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3 });

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.55, 6, 14), bodyMat);
    torso.scale.set(0.8, 1.15, 0.95);
    torso.castShadow = false;
    this.wad.add(torso);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), bellyMat);
    belly.scale.set(0.62, 1.05, 0.55);
    belly.position.set(0, -0.12, 0.18);
    this.wad.add(belly);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 12), bodyMat);
    head.position.set(0, 0.72, 0.16);
    head.castShadow = false;
    this.wad.add(head);

    const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.42, 10), bodyMat);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 0.66, 0.48);
    this.wad.add(snout);

    for (let i = -1; i <= 1; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 6), bellyMat);
      spike.position.set(i * 0.14, 1.0, 0.05);
      spike.rotation.z = -i * 0.35;
      this.wad.add(spike);
    }

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), darkMat);
      eye.position.set(side * 0.2, 0.78, 0.3);
      this.wad.add(eye);
    }

    this.wadFin = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.7, 4), finMat);
    this.wadFin.scale.set(0.25, 1, 1);
    this.wadFin.position.set(0, 0.15, -0.42);
    this.wadFin.rotation.x = 0.5;
    this.wad.add(this.wadFin);

    const tail = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.09, 8, 20, Math.PI * 1.4), bodyMat);
    tail.position.set(0, -0.62, 0.22);
    tail.rotation.set(0.4, 0, Math.PI * 0.85);
    this.wad.add(tail);

    const wadHalo = haloSprite(0x2dd4bf, 1.5, 0.35);
    this.wad.add(wadHalo);

    this.wad.position.set(0, 10, 0);
    this.wad.scale.setScalar(0.8);
    this.wad.visible = false;
    this.group.add(this.wad);
  }

  private updateWadsworth(dt: number, time: number, ctx: PetContext): void {
    const pos = this.wad.position;
    // Orbit lembut mengikuti sub (makhluk pendamping, bukan menempel permanen).
    const orbit = time * 0.55;
    this.tmpV.set(
      ctx.subPos.x + Math.cos(orbit) * 3.0,
      ctx.subPos.y + 1.1 + Math.sin(time * 0.9) * 0.35,
      ctx.subPos.z + Math.sin(orbit) * 3.0,
    );
    clampToTank(this.tmpV, 1.2);
    const prevX = pos.x;
    const prevY = pos.y;
    const prevZ = pos.z;
    pos.lerp(this.tmpV, 1 - Math.exp(-2.6 * dt));
    const dx = pos.x - prevX;
    const dy = pos.y - prevY;
    const dz = pos.z - prevZ;
    if (dx * dx + dy * dy + dz * dz > 1e-8) {
      // Arah hadap mengikuti vektor gerak sesaat (wad lookAt +Z ke target gerak).
      this.tmpV.set(prevX + dx * 10, prevY + dy * 10, prevZ + dz * 10);
      this.wad.lookAt(this.tmpV);
    }
    this.wadFin.rotation.y = Math.sin(time * 9) * 0.55;

    // Sambaran petir ke predator dalam jangkauan.
    this.zapCd -= dt;
    if (ctx.predatorPos && this.zapCd <= 0 && pos.distanceTo(ctx.predatorPos) < 20) {
      this.zapCd = 2.5;
      this.zapT = 0.18;
      ctx.onZap();
    }
    if (this.zapT > 0 && ctx.predatorPos) {
      this.zapT -= dt;
      this.zapLine.visible = true;
      const arr = this.zapPos;
      for (let i = 0; i < 7; i++) {
        const f = i / 6;
        const jitter = i === 0 || i === 6 ? 0 : (Math.random() - 0.5) * 1.1;
        arr[i * 3] = pos.x + (ctx.predatorPos.x - pos.x) * f + jitter * 0.4;
        arr[i * 3 + 1] = pos.y + (ctx.predatorPos.y - pos.y) * f + jitter;
        arr[i * 3 + 2] = pos.z + (ctx.predatorPos.z - pos.z) * f + jitter * 0.4;
      }
      (this.zapLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    } else {
      this.zapLine.visible = false;
    }
  }
}
