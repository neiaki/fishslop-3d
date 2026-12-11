import * as THREE from "three";
import { GameAudio } from "./Audio";
import { Effects } from "./Effects";
import { Fish, type FishContext } from "./Fish";
import { Hud, type HudState } from "./Hud";
import { Input } from "./Input";
import { Predator } from "./Predator";
import { Pets, type PetContext } from "./Pets";
import {
  FISH_STRIDE,
  FOOD_STRIDE,
  OUT_STRIDE,
  RUST_MAX_FISH,
  RUST_MAX_FOOD,
  RustCore,
} from "./RustCore";
import { Submarine } from "./Submarine";
import {
  FISH_KINDS,
  MAX_FISH_COUNT,
  SHOP_DIGIT_KEYS,
  SHOP_NUMPAD_KEYS,
  SHOP_ORDER,
  STARTER_COINS,
  TANK,
  UPGRADES,
  coinTier,
  dropCooldown,
  fishCost,
  levelBonus,
  parseSaveData,
  pelletBites,
  pelletsPerDrop,
  predatorInterval,
  prefersReducedMotion,
  quotaAfterCollect,
  quotaForLevel,
  subSpeed,
  upgradeCost,
  type FishKindId,
  type UpgradeDef,
} from "./types";
import { World } from "./World";

const SAVE_KEY = "fishslop-save-v1";
const STEP = 1 / 60;
const MAX_FISH = MAX_FISH_COUNT;
const WADSWORTH_COST = 400;

interface SaveData {
  v: 1;
  coins: number;
  level: number;
  quotaCur: number;
  foodLevel: number;
  engineLevel: number;
  laserLevel: number;
  /** Format baru {kind, eaten}; format lama string[] tetap bisa di-load. */
  fish: Array<FishKindId | { kind: FishKindId; eaten: number }>;
  eggReady?: boolean;
  wadsworth?: boolean;
}

/**
 * Orkestrator game. Core loop-nya fixed timestep 60 Hz dengan akumulator —
 * simulasi selalu melangkah dengan dt tetap, render bebas mengikuti refresh
 * layar. Ini yang membuat gerakan stabil di semua monitor.
 */
export class Game {
  started = false;
  /** Pause manual khusus layar sentuh (tidak ada pointer lock). */
  touchPaused = false;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private world: World;
  private sub = new Submarine();
  private predator = new Predator();
  private effects: Effects;
  private input: Input;
  private audio = new GameAudio();
  private hud: Hud;
  private fish: Fish[] = [];
  private pets = new Pets();
  private wadsworthOwned = false;
  /** Konteks pet dipakai ulang tiap step (diisi ulang predatorPos saja). */
  private petCtx!: PetContext;

  // State progres
  private coins = STARTER_COINS;
  private level = 1;
  private quotaCur = 0;
  private foodLevel = 1;
  private engineLevel = 1;
  private laserLevel = 0;

  // Egg level
  private eggReady = false;
  private eggSpawnT = 1;
  private eggGroup = new THREE.Group();
  private eggPos = new THREE.Vector3(0, TANK.height - 3.5, 0);

  // Kamera third-person
  private camYaw = Math.PI;
  private camPitch = 0.16;
  private camDist = 8.5;
  private camDistTarget = 8.5;
  private camPosSmooth = new THREE.Vector3();
  private camLookSmooth = new THREE.Vector3(0, 7, 0);
  private camInitialized = false;

  // Timer & misc
  private time = 0;
  private dropCd = 0;
  private laserCd = 0;
  /** Predator pertama datang dalam jendela interval L1 (33,5–47,5 dtk). */
  private predatorTimer = 40;
  private bubbleTrailT = 0;
  /** Feeding Frenzy: heat 0..1 dari gigitan ikan; frenzyT sisa detik aktif (coin dewasa x2). */
  private frenzyHeat = 0;
  private frenzyT = 0;
  private frenzyFxT = 0;
  private lastEatSound = 0;
  private hudT = 0;
  private dirtySave = false;
  /** Ditekan sebelum reload yang disengaja (reset/storage) agar flush pagehide tidak menimpa. */
  private suppressSaveFlush = false;
  private lastSaveAt = -10;
  private reducedMotion = prefersReducedMotion();
  private subShown = true;
  private shake = 0;
  private tutCoinShown = false;
  private tutShopShown = false;
  private adultGrowCount = 0;
  private lastAdultBannerAt = -10;
  /** Antrean kelahiran step ini; diproses setelah loop update ikan (lihat FishContext.onBreed). */
  private pendingBirths: Fish[] = [];
  private birthCount = 0;
  private lastBirthBannerAt = -10;
  private hudCounts: Record<FishKindId, number> = { guppy: 0, tetra: 0, angel: 0 };
  private hudState: HudState = {
    coins: 0, level: 1, quotaCur: 0, quotaNeed: quotaForLevel(1), fishCount: 0,
    counts: this.hudCounts, foodFrac: 1, foodLevel: 1, engineLevel: 1,
    laserLevel: 0, eggReady: false, muted: false, eggDirDeg: null,
    wadsworthOwned: false, wadsworthCost: WADSWORTH_COST,
  };
  private hasLockedOnce = false;
  /** Percobaan lock pertama yang gagal pun harus pause (overlay retry terlihat). */
  private lockAttempted = false;
  private lockFailCount = 0;
  /** Fallback tanpa pointer lock setelah 2x gagal (mis. webview editor): main tetap jalan via drag mouse. */
  private lockFallback = false;
  private coarse = window.matchMedia("(pointer: coarse)").matches;

  private lastNow = performance.now();
  private accumulator = 0;

  // Temp vectors (hindari alokasi di hot loop)
  private tmpF = new THREE.Vector3();
  private tmpR = new THREE.Vector3();
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector3();
  private tmpV3 = new THREE.Vector3();
  /** Konteks AI ikan dipakai ulang tiap step (predatorPos/foodBabyNear/rustDesired diisi ulang). */
  private fishCtx!: FishContext;
  private laserHitPos = new THREE.Vector3();
  private lookTmp = { dx: 0, dy: 0 };
  private babyPositionsArr: THREE.Vector3[] = [];
  private foodBabyNearArr: boolean[] = [];
  private onCoinCollected = (value: number, pos: THREE.Vector3): void => this.collectCoin(value, pos);
  /** Inti Rust/WASM (null sampai termuat / bila gagal — Fish memakai jalur TS). */
  private rustCore: RustCore | null = null;
  private rustFishIn = new Float32Array(RUST_MAX_FISH * FISH_STRIDE);
  private rustFoodsIn = new Float32Array(RUST_MAX_FOOD * FOOD_STRIDE);
  private rustDesired = new Float32Array(RUST_MAX_FISH * OUT_STRIDE);
  private tmpHead = new THREE.Vector3();
  private tmpWander = new THREE.Vector3();

  onLockChange: ((locked: boolean) => void) | null = null;
  /** Dipanggil saat browser menolak pointer lock — main menampilkan overlay retry. */
  onLockFailed: (() => void) | null = null;
  onHelpRequest: (() => void) | null = null;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      200,
    );

    this.world = new World(this.scene);

    this.sub.position.set(0, 7.5, 5);
    this.scene.add(this.sub.group);
    this.scene.add(this.predator.group);
    this.scene.add(this.predator.portalGroup);
    this.scene.add(this.pets.group);
    this.effects = new Effects(this.scene);

    this.fishCtx = {
      foods: this.effects.foodItems,
      predatorPos: null,
      foodBabyNear: [],
      reducedMotion: false,
      rustDesired: null,
      onEat: (f) => {
        // Frenzy hanya naik dari gigitan saat permainan berjalan (bukan attract).
        if (this.started && this.frenzyT <= 0) this.frenzyHeat = Math.min(1, this.frenzyHeat + 0.09);
        this.markSave(); // gigitan terakhir tidak hilang bila tab ditutup
        this.effects.burst(f.position, 0xd9b380, 4, 1.2, 0.3, 0.1);
        if (this.time - this.lastEatSound > 0.12) {
          this.lastEatSound = this.time;
          this.audio.eat(f.stage);
        }
      },
      onGrow: (f) => {
        this.markSave();
        if (f.stage >= 2) {
          this.audio.grow();
          this.effects.burst(f.position, 0xfde68a, 10, 1.6, 0.5, 0.13);
          // Banner dewasa digabung & dibatasi frekuensi agar tidak spam menimpa banner penting.
          this.adultGrowCount++;
          if (this.time - this.lastAdultBannerAt > 5) {
            this.lastAdultBannerAt = this.time;
            const label =
              this.adultGrowCount > 1
                ? `${this.adultGrowCount} ikan dewasa!`
                : `${FISH_KINDS[f.kindId].name} dewasa!`;
            this.hud.showBanner(
              label,
              this.adultGrowCount > 1 ? "Sekarang mereka menjatuhkan coin" : "Sekarang ia menjatuhkan coin",
              false,
              2200,
              1,
            );
            this.adultGrowCount = 0;
          }
        } else {
          this.audio.growJuvenile();
          this.effects.burst(f.position, 0xfde68a, 5, 1.2, 0.35, 0.11);
        }
      },
      onLevelUp: (f) => {
        // L2/L3 terjadi pada gigitan yang sama dengan transisi tahap di onGrow
        // (sudah diumumkan di sana) — jangan tabrakan dua banner satu momen.
        if (f.level < 4) return;
        this.audio.grow();
        this.effects.burst(f.position, 0xfbbf24, 16, 2.4, 0.6, 0.15);
        if (f.level >= 5) this.audio.levelUp();
        this.hud.showBanner(
          f.level >= 5 ? `${FISH_KINDS[f.kindId].name} LEGENDARY!` : `${FISH_KINDS[f.kindId].name} naik ke level ${f.level}!`,
          f.level >= 4 ? "Coinnya kini lebih besar!" : "",
          false,
          2400,
          f.level >= 5 ? 2 : 1,
        );
      },
      onCoin: (pos, value) => this.effects.spawnCoin(pos, this.frenzyT > 0 ? value * 2 : value),
      onBreed: (mother) => {
        // Hanya saat bermain sungguhan; di attract (menu) ikan tidak beranak
        // supaya latar menu tidak mengubah populasi save diam-diam.
        if (this.started) this.pendingBirths.push(mother);
      },
    };

    this.petCtx = {
      coins: this.effects.coinItems,
      subPos: this.sub.position,
      predatorPos: null,
      onCollectCoin: (value, pos) => this.collectCoin(value, pos),
      onZap: () => {
        this.audio.hit();
        this.effects.burst(this.predator.position, 0x67e8f9, 8, 2.4, 0.35, 0.14);
        if (this.predator.damage(1)) this.killPredator();
      },
    };

    this.buildEgg();

    this.input = new Input(this.renderer.domElement);
    this.hud = new Hud(document.getElementById("hud") as HTMLElement, {
      onBuyFish: (kind) => this.buyFish(kind),
      onBuyUpgrade: (id) => this.buyUpgrade(id),
      onBuyWadsworth: () => this.buyWadsworth(),
      onEgg: () => this.collectEgg(),
      onMuteToggle: () => this.toggleMute(),
      onHelp: () => this.requestHelp(),
      onTouch: (key, down) => this.setTouch(key, down),
    });

    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === this.renderer.domElement;
      if (locked) this.hasLockedOnce = true;
      else this.flushSaveIfDirty(); // flush saat pause (momen pemain menutup tab)
      this.onLockChange?.(locked);
    });
    // Flush save saat halaman ditutup/disembunyikan — tanpa jendela rollback throttle.
    window.addEventListener("pagehide", () => this.flushSaveIfDirty());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.flushSaveIfDirty();
        this.audio.setEngine(0);
        this.audio.setAmbience(0);
      } else {
        this.audio.setAmbience(this.paused ? 0 : 1);
      }
    });
    // Dua tab: tab lain menulis/reset save — muat ulang ke snapshot terbaru
    // (termasuk newValue null = reset); flush sendiri ditekan agar tak menimpa balik.
    window.addEventListener("storage", (e) => {
      if (e.key === SAVE_KEY && !this.suppressSaveFlush) {
        this.suppressSaveFlush = true;
        this.dirtySave = false;
        window.location.reload();
      }
    });
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.reducedMotion = motionQuery.matches;
    motionQuery.addEventListener?.("change", (e) => {
      this.reducedMotion = e.matches;
    });
    document.addEventListener("pointerlockerror", () => {
      this.handleLockFailure();
    });

    window.addEventListener("resize", () => {
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });

    if (!this.loadSave()) {
      this.coins = STARTER_COINS;
      this.spawnStarterPack();
      this.wadsworthOwned = true;
      this.pets.setWadsworthVisible(true);
    }

    // Muat inti Rust/WASM di latar; sampai termuat (atau bila gagal) Fish
    // memakai jalur TypeScript murni.
    void RustCore.load().then((c) => {
      this.rustCore = c;
    });

    this.lastNow = performance.now();
    requestAnimationFrame(this.loop);
  }

  get isCoarsePointer(): boolean {
    return this.coarse;
  }

  get lockFallbackActive(): boolean {
    return this.lockFallback;
  }

  get lockSupported(): boolean {
    return typeof this.renderer.domElement.requestPointerLock === "function";
  }

  get locked(): boolean {
    return document.pointerLockElement === this.renderer.domElement;
  }

  /** Pause efektif: pernah terkunci lalu lepas (Esc), atau pause sentuh. */
  get paused(): boolean {
    if (!this.started) return false;
    if (this.touchPaused) return true;
    return (this.hasLockedOnce || (this.lockAttempted && !this.lockFallback)) && !this.locked && !this.coarse;
  }

  start(): void {
    const wasStarted = this.started;
    this.started = true;
    this.touchPaused = false;
    this.audio.ensure();
    if (!this.coarse && this.lockSupported) {
      this.lockAttempted = true;
      try {
        const req = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
        req?.catch?.(() => this.handleLockFailure());
      } catch {
        this.handleLockFailure();
      }
    }
    if (!wasStarted) {
      window.setTimeout(() => {
        this.hud.showBanner(
          "Selamat datang di fishslop!",
          "Klik kiri untuk drop makanan — ikan dewasa menjatuhkan coin",
          false,
          4000,
        );
      }, 350);
    }
  }

  requestHelp(): void {
    if (this.onHelpRequest) {
      this.onHelpRequest();
      return;
    }
    if (this.locked) document.exitPointerLock();
  }

  /** Dipanggil main.ts untuk pause di perangkat sentuh. */
  pauseTouch(): void {
    this.touchPaused = true;
  }

  resetSave(): void {
    // Tekan flush pagehide agar save yang baru dihapus tidak ditulis ulang saat unload.
    this.suppressSaveFlush = true;
    this.dirtySave = false;
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      // abaikan bila storage tidak tersedia
    }
    window.location.reload();
  }

  // ------------------------------------------------------------------ setup

  private buildEgg(): void {
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      metalness: 0.85,
      roughness: 0.22,
      emissive: 0x92400e,
      emissiveIntensity: 0.5,
    });
    const egg = new THREE.Mesh(new THREE.SphereGeometry(0.85, 24, 18), goldMat);
    egg.scale.set(1, 1.3, 1);
    egg.castShadow = true;
    this.eggGroup.add(egg);
    for (let i = 0; i < 3; i++) {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(0.86 - Math.abs(i - 1) * 0.18, 0.06, 8, 28),
        new THREE.MeshStandardMaterial({ color: 0x67e8f9, metalness: 0.7, roughness: 0.3, emissive: 0x155e75 }),
      );
      band.rotation.x = Math.PI / 2;
      band.position.y = (i - 1) * 0.45;
      this.eggGroup.add(band);
    }
    const light = new THREE.PointLight(0xfbbf24, 18, 12, 1.8);
    this.eggGroup.add(light);
    this.eggGroup.position.copy(this.eggPos);
    this.eggGroup.visible = false;
    this.scene.add(this.eggGroup);
  }

  private setTouch(key: string, down: boolean): void {
    const t = this.input.touch;
    switch (key) {
      case "forward": t.forward = down; break;
      case "back": t.back = down; break;
      case "left": t.left = down; break;
      case "right": t.right = down; break;
      case "up": t.up = down; break;
      case "down": t.down = down; break;
      case "drop": t.drop = down; break;
      case "laser": t.laser = down; break;
    }
  }

  /** Kegagalan lock: pertama tampilkan overlay retry; kedua kalinya beralih ke mode drag-mouse. */
  private handleLockFailure(): void {
    this.lockFailCount++;
    if (this.lockFailCount >= 2) this.lockFallback = true;
    this.onLockFailed?.();
  }

  /** Shortcut shop 1–7 diproses di luar gerbang pause agar tetap berfungsi walau lock belum aktif. */
  private handleShopShortcuts(): void {
    for (let i = 0; i < SHOP_DIGIT_KEYS.length; i++) {
      const d = this.input.consumeJustPressed(SHOP_DIGIT_KEYS[i]);
      const n = this.input.consumeJustPressed(SHOP_NUMPAD_KEYS[i]);
      if (!d && !n) continue;
      const action = SHOP_ORDER[i];
      if (action === "guppy" || action === "tetra" || action === "angel") this.buyFish(action);
      else this.buyUpgrade(action);
    }
    const d7 = this.input.consumeJustPressed("Digit7");
    const n7 = this.input.consumeJustPressed("Numpad7");
    if (d7 || n7) this.buyWadsworth();
  }

  private toggleMute(): void {
    this.audio.setMuted(!this.audio.muted);
    this.refreshHud();
  }

  // ------------------------------------------------------------------ loop

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    const rawDt = Math.min(0.1, (now - this.lastNow) / 1000);
    this.lastNow = now;

    if (this.started) this.handleShopShortcuts();

    if (!this.paused) {
      this.accumulator += rawDt;
      let steps = 0;
      while (this.accumulator >= STEP && steps < 5) {
        this.update(STEP);
        this.accumulator -= STEP;
        steps++;
      }
      if (steps === 5) this.accumulator = 0; // buang backlog: hindari spiral kematian
    } else {
      this.accumulator = 0;
      this.audio.setEngine(0);
      this.audio.setAmbience(0);
      // Buang input yang tertekan selama pause agar tidak termakan saat resume.
      this.input.clearJustPressed();
      this.input.consumeLook(this.lookTmp);
      this.input.consumeWheel();
    }

    this.shake *= Math.exp(-6 * rawDt);
    if (this.shake < 0.003) this.shake = 0;
    this.updateCamera(this.paused ? 0 : rawDt);
    this.renderer.render(this.scene, this.camera);
  };

  private computeCamForward(out: THREE.Vector3): THREE.Vector3 {
    const cosP = Math.cos(this.camPitch);
    return out.set(Math.sin(this.camYaw) * cosP, Math.sin(this.camPitch), Math.cos(this.camYaw) * cosP);
  }

  private update(step: number): void {
    this.time += step;
    const attract = !this.started;
    this.input.enabled = !attract;
    if (attract) this.input.clearJustPressed();

    // --- Kamera dari mouse ---
    if (!attract) {
      const look = this.input.consumeLook(this.lookTmp);
      this.camYaw -= look.dx * 0.0026;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch - look.dy * 0.0026, -1.05, 1.25);
      const wheel = this.input.consumeWheel();
      if (wheel !== 0) this.camDistTarget = THREE.MathUtils.clamp(this.camDistTarget + wheel * 1.1, 4.5, 13);

      if (this.input.consumeJustPressed("KeyM")) this.toggleMute();
      // Enter pada tombol yang terfokus sudah men-trigger klik tombolnya —
      // jangan juga memicu ambil egg dari handler global ini.
      const enterPressed = this.input.consumeJustPressed("Enter");
      if (enterPressed && this.eggReady && !(document.activeElement instanceof HTMLButtonElement)) {
        this.collectEgg();
      }
      // Shortcut shop 1–7 ditangani handleShopShortcuts() di loop() (di luar gerbang pause).
    } else {
      this.input.consumeLook(this.lookTmp);
      this.input.consumeWheel();
      if (!this.reducedMotion) this.camYaw += step * 0.07;
      this.camDistTarget += (11 - this.camDistTarget) * step * 0.5;
    }
    this.camDist += (this.camDistTarget - this.camDist) * Math.min(1, step * 8);

    const camForward = this.computeCamForward(this.tmpF);
    const camRight = this.tmpR.crossVectors(camForward, THREE.Object3D.DEFAULT_UP).normalize();

    // --- Submarine ---
    this.sub.update(
      step,
      this.time,
      this.input,
      camForward,
      camRight,
      this.engineLevel,
      this.world.decorColliders,
      this.reducedMotion,
    );
    this.audio.setEngine(attract ? 0 : this.sub.speedMag / subSpeed(this.engineLevel));
    this.audio.setAmbience(attract ? 0.4 : 1);

    // Jejak gelembung propeller: laju mengikuti kecepatan, bukan ambang diskrit.
    this.bubbleTrailT -= step * (this.sub.speedMag / 6);
    if (this.sub.speedMag > 3 && this.bubbleTrailT <= 0 && !attract && this.subShown) {
      this.bubbleTrailT = 0.4;
      this.tmpV.copy(this.sub.velocity).normalize().multiplyScalar(-1.7);
      this.tmpV2.copy(this.sub.position).add(this.tmpV);
      this.effects.burst(this.tmpV2, 0xa5f3fc, 5, 0.7, 0.9, 0.13);
    }

    // --- Drop makanan ---
    this.dropCd -= step;
    if (!attract && this.input.dropping && this.dropCd <= 0) {
      this.dropCd = dropCooldown(this.foodLevel);
      const n = pelletsPerDrop(this.foodLevel);
      const chute = this.sub.getChuteWorld(this.tmpV);
      for (let i = 0; i < n; i++) {
        this.tmpV2.set(
          chute.x + (Math.random() - 0.5) * 0.5,
          chute.y,
          chute.z + (Math.random() - 0.5) * 0.5,
        );
        this.tmpV3.copy(this.sub.velocity).multiplyScalar(0.22);
        this.tmpV3.y = -1.2;
        this.tmpV3.x += (Math.random() - 0.5) * 0.5;
        this.tmpV3.z += (Math.random() - 0.5) * 0.5;
        this.effects.spawnPellet(this.tmpV2, this.tmpV3, pelletBites(this.foodLevel), this.foodLevel >= 3 ? 1.45 : 1);
      }
      this.audio.dropPellet();
    }

    // --- Laser ---
    this.laserCd -= step;
    if (!attract && this.laserLevel > 0 && this.input.lasering && this.laserCd <= 0) {
      this.fireLaser(camForward);
    }

    // --- Feeding Frenzy ---
    // Cek aktivasi sebelum peluruhan: heat 1.0 hasil gigitan step sebelumnya
    // tidak boleh tergerus di bawah ambang sebelum sempat menyala.
    if (this.frenzyT > 0) {
      this.frenzyT = Math.max(0, this.frenzyT - step);
      if (this.frenzyT <= 0) {
        // Banner berakhir hanya bila memang tidak langsung berantai menyala lagi.
        if (this.frenzyHeat < 1) {
          this.audio.growJuvenile();
          this.effects.burst(this.sub.position, 0xa5f3fc, 8, 1.6, 0.4, 0.12);
          this.hud.showBanner("Frenzy berakhir", "", false, 1800, 1);
        }
      } else {
        this.frenzyFxT -= step;
        if (this.frenzyFxT <= 0) {
          this.frenzyFxT = 0.4;
          this.effects.burst(this.sub.position, 0xfde68a, 6, 1.4, 0.4, 0.12);
        }
      }
    } else if (this.frenzyHeat >= 1) {
      this.frenzyT = 8;
      this.frenzyHeat = 0.35;
      this.frenzyFxT = 0.4;
      this.audio.grow();
      this.effects.burst(this.sub.position, 0xfbbf24, 32, 4.5, 0.8, 0.18);
      this.hud.showBanner("FEEDING FRENZY!", "Coin ikan dewasa x2 selama 8 detik", false, 3400, 2);
      // Setelah showBanner: item "berakhir" yang tadi tampil kini sudah terantrekan ulang — buang sekarang.
      this.hud.removeQueuedBanner("Frenzy berakhir");
    } else {
      this.frenzyHeat = Math.max(0, this.frenzyHeat - step * 0.05);
    }

    // --- Ikan ---
    this.fishCtx.predatorPos =
      this.predator.active && this.predator.state !== "dead" ? this.predator.position : null;
    this.fishCtx.reducedMotion = this.reducedMotion;
    // Flag "didekati bayi" per pellet dihitung sekali per step di sini
    // (bukan per ikan dewasa di Fish), memakai array reuse tanpa alokasi.
    this.babyPositionsArr.length = 0;
    for (const f of this.fish) if (f.stage < 2) this.babyPositionsArr.push(f.position);
    this.foodBabyNearArr.length = this.fishCtx.foods.length;
    this.foodBabyNearArr.fill(false);
    if (this.babyPositionsArr.length > 0) {
      const foods = this.fishCtx.foods;
      for (let i = 0; i < foods.length; i++) {
        if (!foods[i].active) continue;
        for (const bp of this.babyPositionsArr) {
          if (bp.distanceToSquared(foods[i].position) < 12.25) {
            this.foodBabyNearArr[i] = true;
            break;
          }
        }
      }
    }
    this.fishCtx.foodBabyNear = this.foodBabyNearArr;
    // Pre-pass wander sebelum snapshot Rust: kedua jalur membaca target identik.
    for (const f of this.fish) f.tickWander(step);
    this.prepareRustStep();
    for (const f of this.fish) f.update(step, this.time, this.fishCtx);
    this.separateFish();
    this.collideFishWithDecor();
    this.processBirths();

    // --- Predator ---
    this.updatePredator(step, attract);

    // --- Efek (pellet, coin, laser, partikel) ---
    this.petCtx.predatorPos =
      this.predator.active && (this.predator.state === "hunt" || this.predator.state === "enter")
        ? this.predator.position
        : null;
    this.pets.update(step, this.time, this.petCtx);
    this.effects.update(step, this.time, this.sub.position, this.onCoinCollected, this.reducedMotion);

    // --- Egg ---
    if (this.eggReady) {
      if (this.reducedMotion) {
        this.eggGroup.position.copy(this.eggPos);
      } else {
        this.eggSpawnT = Math.min(1, this.eggSpawnT + step * 2);
        this.eggGroup.rotation.y += step * 1.4;
        this.eggGroup.position.set(
          this.eggPos.x,
          this.eggPos.y + Math.sin(this.time * 1.8) * 0.35,
          this.eggPos.z,
        );
      }
      const eggScale = this.reducedMotion ? 1 : Math.max(0.01, this.eggSpawnT * (2 - this.eggSpawnT));
      this.eggGroup.scale.setScalar(eggScale);
      if (!attract && this.sub.position.distanceTo(this.eggGroup.position) < 2.6) this.collectEgg();
    }

    // --- Rescue: jangan sampai pemain soft-lock kehilangan semua ikan ---
    if (!attract && this.fish.length === 0 && this.coins < FISH_KINDS.guppy.baseCost) {
      const rescue = this.spawnFish("guppy", new THREE.Vector3(0, 8, 0));
      if (rescue) {
        this.audio.grow();
        this.effects.burst(rescue.position, 0xa5f3fc, 12, 2, 0.5, 0.14);
      }
      this.hud.showBanner("Seekor Guppy penyelamat datang!", "Jangan biarkan ia dimakan predator", false, 3500, 2);
      this.markSave();
    }

    // --- Dunia & HUD & save ---
    this.world.update(step, this.time, this.reducedMotion);

    this.hudT -= step;
    if (this.hudT <= 0) {
      this.hudT = 0.06;
      this.refreshHud();
    }
    if (this.dirtySave && this.time - this.lastSaveAt > 2) this.save();
  }

  /** Isi buffer batch & jalankan inti Rust satu step (bila WASM termuat). */
  private prepareRustStep(): void {
    if (!this.rustCore) {
      this.fishCtx.rustDesired = null;
      return;
    }
    const fishIn = this.rustFishIn;
    for (let i = 0; i < this.fish.length; i++) {
      const f = this.fish[i];
      f.rustIndex = i;
      const head = f.headPos(this.tmpHead);
      const wander = f.wanderTargetPos(this.tmpWander);
      const o = i * FISH_STRIDE;
      fishIn[o] = f.position.x;
      fishIn[o + 1] = f.position.y;
      fishIn[o + 2] = f.position.z;
      fishIn[o + 3] = head.x;
      fishIn[o + 4] = head.y;
      fishIn[o + 5] = head.z;
      fishIn[o + 6] = wander.x;
      fishIn[o + 7] = wander.y;
      fishIn[o + 8] = wander.z;
      fishIn[o + 9] = f.stage;
      fishIn[o + 10] = f.def.speed;
    }
    const foods = this.effects.foodItems;
    for (let j = 0; j < foods.length; j++) {
      const fd = foods[j];
      const o = j * FOOD_STRIDE;
      this.rustFoodsIn[o] = fd.position.x;
      this.rustFoodsIn[o + 1] = fd.position.y;
      this.rustFoodsIn[o + 2] = fd.position.z;
      this.rustFoodsIn[o + 3] = fd.active ? 1 : 0;
      this.rustFoodsIn[o + 4] = this.foodBabyNearArr[j] ? 1 : 0;
    }
    const ok = this.rustCore.compute(
      this.rustFishIn,
      this.fish.length,
      this.rustFoodsIn,
      foods.length,
      this.fishCtx.predatorPos,
      TANK.halfX,
      TANK.halfZ,
      TANK.height,
      this.rustDesired,
    );
    this.fishCtx.rustDesired = ok ? this.rustDesired : null;
  }

  /** Dorong ikan keluar dari bola tabrakan dekorasi (batu/karang/arch/peti). */
  private collideFishWithDecor(): void {
    for (const f of this.fish) {
      for (const col of this.world.decorColliders) {
        const minD = col.radius + f.def.size * 0.35;
        const dSq = f.position.distanceToSquared(col.center);
        if (dSq < minD * minD && dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          f.position.sub(col.center).multiplyScalar(minD / d).add(col.center);
        }
      }
    }
  }

  /**
   * Lahirkan bayi dari antrean onBreed (dipanggil sesudah loop ikan selesai
   * agar spawn tidak memutasi array yang sedang diiterasi). Bayi sejenis
   * induknya, muncul tepat di badannya dengan dorongan keluar supaya tidak
   * menumpuk pada induk; ia jadi ikan biasa (tersimpan, bisa dimakan
   * predator, harus makan untuk tumbuh).
   */
  private processBirths(): void {
    if (this.pendingBirths.length === 0) return;
    for (const mother of this.pendingBirths) {
      if (this.fish.length >= MAX_FISH) break; // tangki penuh: kelahiran ditolak diam-diam
      if (!this.fish.includes(mother)) continue;
      const pos = mother.position.clone();
      pos.y -= 0.4;
      pos.x = THREE.MathUtils.clamp(pos.x, -(TANK.halfX - 1), TANK.halfX - 1);
      pos.y = THREE.MathUtils.clamp(pos.y, 1, TANK.height - 1);
      pos.z = THREE.MathUtils.clamp(pos.z, -(TANK.halfZ - 1), TANK.halfZ - 1);
      const baby = this.spawnFish(mother.kindId, pos);
      if (!baby) continue;
      baby.velocity.set(
        (Math.random() - 0.5) * 2.4,
        0.5 + Math.random() * 0.8,
        (Math.random() - 0.5) * 2.4,
      );
      this.effects.burst(pos, 0xff9ecb, 10, 1.8, 0.5, 0.13);
      this.audio.birth();
      this.birthCount++;
      if (this.time - this.lastBirthBannerAt > 6) {
        this.lastBirthBannerAt = this.time;
        const label =
          this.birthCount > 1
            ? `${this.birthCount} bayi lahir!`
            : `Bayi ${FISH_KINDS[mother.kindId].name} lahir!`;
        this.hud.showBanner(label, "Mereka akan tumbuh bila diberi makan", false, 2200, 1);
        this.birthCount = 0;
      }
      this.markSave(); // bayi langsung bagian populasi tersimpan
    }
    this.pendingBirths.length = 0;
  }

  private separateFish(): void {
    // Dorong ikan yang terlalu dekat supaya tidak saling menumpuk (O(n²), n<=MAX_FISH_COUNT aman).
    for (let i = 0; i < this.fish.length; i++) {
      for (let j = i + 1; j < this.fish.length; j++) {
        const a = this.fish[i];
        const b = this.fish[j];
        const minDist = (a.def.size + b.def.size) * 0.62;
        const dSq = a.position.distanceToSquared(b.position);
        if (dSq < minDist * minDist && dSq > 0.0001) {
          const d = Math.sqrt(dSq);
          const push = (minDist - d) / 2;
          this.tmpV.copy(b.position).sub(a.position).multiplyScalar(1 / d);
          a.position.addScaledVector(this.tmpV, -push);
          b.position.addScaledVector(this.tmpV, push);
        }
      }
    }
  }

  private updatePredator(step: number, attract: boolean): void {
    if (this.predator.active) {
      // Buruan: ikan terdekat dari predator.
      let nearest: Fish | null = null;
      let bestSq = Infinity;
      for (const f of this.fish) {
        const d = f.position.distanceToSquared(this.predator.position);
        if (d < bestSq) {
          bestSq = d;
          nearest = f;
        }
      }
      this.predator.targetPos = nearest ? nearest.position : null;

      // Growl predator makin keras/tinggi makin dekat ke buruannya (throttle di Audio);
      // hanya saat memburu — mayat tumbang dan predator yang pergi tidak menggeram.
      if (nearest && (this.predator.state === "hunt" || this.predator.state === "enter")) {
        const intensity = Math.min(1, Math.max(0, 1 - Math.sqrt(bestSq) / 14));
        if (intensity > 0.25) this.audio.growl(intensity);
      }
      const distToSub = this.predator.position.distanceTo(this.sub.position);
      if (
        distToSub < 13 &&
        (this.predator.state === "hunt" || this.predator.state === "enter")
      ) {
        this.audio.heartbeat(1 - distToSub / 13);
      }

      // Cek tangkapan: mulut predator menyentuh ikan.
      if (nearest && (this.predator.state === "hunt" || this.predator.state === "enter")) {
        const mouth = this.predator.mouthPos(this.tmpV);
        const catchR = 1.5 + nearest.def.size * 0.4;
        if (mouth.distanceToSquared(nearest.position) < catchR * catchR) {
          this.eatFish(nearest);
        }
      }
    } else if (!attract && this.fish.length > 0) {
      this.predatorTimer -= step;
      if (this.predatorTimer <= 0) {
        this.predatorTimer = predatorInterval(this.level, Math.random());
        this.predator.spawn(this.level);
        this.audio.alarm();
        this.audio.portalSpawn();
        this.hud.showBanner(
          "Predator datang!",
          this.laserLevel > 0 ? "Tembak dengan klik kanan / G" : "Jauhkan ikanmu — laser bisa dibeli di shop (6)",
          true,
          3600,
        );
      }
    }
    this.predator.update(step, this.time, this.reducedMotion);
  }

  private eatFish(fish: Fish): void {
    const idx = this.fish.indexOf(fish);
    if (idx >= 0) this.fish.splice(idx, 1);
    this.effects.burst(fish.position, 0xc084fc, 22, 3.4, 0.7, 0.18);
    fish.dispose(this.scene);
    this.predator.afterCatch();
    this.shake = Math.max(this.shake, 0.18);
    this.audio.screech();
    this.audio.gulp();
    this.hud.showBanner(`${FISH_KINDS[fish.kindId].name} dimakan predator!`, "", true, 2800);
    this.markSave();
    this.refreshHud();
  }

  /** Predator mati (laser pemain atau sambaran Wadsworth): bounty + ledakan + petir bergabung. */
  private killPredator(): void {
    const bounty = 40 + this.level * 15;
    const perCoin = Math.floor(bounty / 3);
    const amounts = [bounty - 2 * perCoin, perCoin, perCoin]; // sisa pembulatan ke coin pertama
    for (const amount of amounts) {
      this.tmpV2.copy(this.predator.position);
      this.tmpV2.x += (Math.random() - 0.5) * 2;
      this.tmpV2.y += (Math.random() - 0.5) * 1.4;
      this.effects.spawnCoin(this.tmpV2, amount);
    }
    this.effects.burst(this.predator.position, 0xc084fc, 40, 5, 0.9, 0.2);
    this.effects.burst(this.predator.position, 0x67e8f9, 24, 4, 0.7, 0.16);
    this.audio.explosion();
    this.shake = Math.max(this.shake, 0.3);
    const firstKill = !this.wadsworthOwned;
    this.hud.showBanner(
      "Predator musnah!",
      firstKill ? `Coin bounty ${bounty} • Wadsworth bergabung!` : `Coin bounty ${bounty} berhamburan`,
      false,
      3000,
      2,
    );
    if (firstKill) {
      this.wadsworthOwned = true;
      this.pets.setWadsworthVisible(true);
      this.markSave();
      this.refreshHud();
    }
  }

  private fireLaser(camForward: THREE.Vector3): void {
    const nose = this.sub.getNoseWorld(this.tmpV);
    this.laserCd = this.laserLevel >= 2 ? 0.17 : 0.26;

    let hitPos: THREE.Vector3 | null = null;
    if (this.predator.active && this.predator.state !== "dead" && this.predator.state !== "leave") {
      const toPred = this.tmpV2.copy(this.predator.position).sub(nose);
      const dist = toPred.length();
      const dot = dist > 0.01 ? toPred.normalize().dot(camForward) : 1;
      if (dist < 30 && (dot > 0.2 || dist < 10)) {
        hitPos = this.predator.mouthPos(this.laserHitPos);
      }
    }

    if (hitPos) {
      this.effects.showLaser(nose, hitPos, 0xfca5a5);
      this.audio.hit();
      this.effects.burst(hitPos, 0xfca5a5, 9, 2.6, 0.35, 0.14);
      if (this.predator.damage(1)) this.killPredator();
    } else {
      // Tembak ke arah kamera melihat (tidak mengenai apa pun).
      this.tmpV2.copy(nose).addScaledVector(camForward, 16);
      this.effects.showLaser(nose, this.tmpV2, 0xa5f3fc);
      this.audio.laser();
    }
  }

  private collectCoin(value: number, pos: THREE.Vector3): void {
    // Simulasi attract (menu) read-only terhadap ekonomi & save agar tab menu
    // tidak menulis progres dan tidak memicu siklus reload antar-tab.
    if (!this.started) return;
    this.coins += value;
    // Saat egg siap, coin masuk wallet saja — kuota tidak dibank melewati level.
    this.quotaCur = quotaAfterCollect(this.quotaCur, this.eggReady, value);
    this.audio.coin(coinTier(value));
    this.hud.pulseCoins();
    this.effects.burst(pos, 0xfde68a, 5, 1.4, 0.35, 0.11);
    this.markSave();

    // Tutorial kontekstual sekali per sesi: momen coin pertama & shop pertama terjangkau.
    if (!this.tutCoinShown) {
      this.tutCoinShown = true;
      this.hud.showBanner("Coin!", "Kumpulkan dengan menyentuh coin memakai sub", false, 2600, 1);
    } else if (
      !this.tutShopShown &&
      this.coins >= fishCost("guppy", this.fish.filter((f) => f.kindId === "guppy").length)
    ) {
      this.tutShopShown = true;
      this.hud.showBanner("Coin cukup untuk Guppy!", "Beli di Shop (tombol 1 atau klik panel shop)", false, 3000, 1);
    }

    const need = quotaForLevel(this.level);
    if (!this.eggReady && this.quotaCur >= need) {
      this.eggReady = true;
      this.eggSpawnT = 0;
      this.eggGroup.visible = true;
      this.effects.burst(this.eggPos, 0xfbbf24, 18, 2.6, 0.7, 0.16);
      this.audio.eggReady();
      this.hud.showBanner("Kuota level penuh!", "Sentuh golden egg-nya (atau tekan Enter)", false, 4200, 2);
    }
    this.refreshHud();
  }

  private collectEgg(): void {
    if (!this.eggReady) return;
    this.eggReady = false;
    this.eggGroup.visible = false;
    const need = quotaForLevel(this.level);
    const bonus = levelBonus(this.level); // bonus level yang baru diselesaikan
    this.quotaCur = Math.max(0, this.quotaCur - need); // kelebihan coin terbawa
    this.level += 1;
    this.coins += bonus;
    this.hud.pulseCoins();
    this.eggGroup.scale.setScalar(1);
    this.audio.levelUp();
    this.effects.burst(this.eggGroup.position, 0xfbbf24, 46, 5.5, 1.1, 0.2);
    const gifted = this.spawnFish("guppy", this.tmpV.set(0, 9, 0));
    if (gifted) this.effects.burst(gifted.position, 0xa5f3fc, 12, 2, 0.5, 0.14);
    this.hud.showBanner(
      `Level ${this.level}!`,
      gifted ? `Bonus ${bonus} coin + 1 Guppy gratis` : `Bonus ${bonus} coin (tangki penuh: tanpa Guppy gratis)`,
      false,
      4200,
      2,
    );
    this.markSave();
    this.refreshHud();
  }

  // ------------------------------------------------------------------ shop

  // counts() dihitung langsung ke record reuse hudCounts di refreshHud().

  /** Paket awal new game: 5 guppy + 1 tetra tersebar mengisi tangki lebar. */
  private spawnStarterPack(): void {
    const spots: Array<[FishKindId, number, number, number]> = [
      ["guppy", -18, 8, -2],
      ["guppy", -9, 11, 3],
      ["guppy", 0, 7, -4],
      ["guppy", 9, 12, 2],
      ["guppy", 18, 9, -3],
      ["tetra", 4, 10, 5],
    ];
    for (const [kind, x, y, z] of spots) this.spawnFish(kind, new THREE.Vector3(x, y, z));
  }

  private spawnFish(kind: FishKindId, pos: THREE.Vector3): Fish | null {
    if (this.fish.length >= MAX_FISH) return null;
    const def = FISH_KINDS[kind];
    const color = def.palettes[Math.floor(Math.random() * def.palettes.length)];
    const fish = new Fish(kind, pos, color);
    this.scene.add(fish.group);
    this.fish.push(fish);
    return fish;
  }

  private buyFish(kind: FishKindId): void {
    if (!this.started) return;
    if (this.fish.length >= MAX_FISH) {
      this.hud.showBanner("Tangki penuh!", `Maksimal ${MAX_FISH} ikan`, false, 2200);
      this.audio.denied();
      return;
    }
    const owned = this.fish.filter((f) => f.kindId === kind).length;
    const cost = fishCost(kind, owned);
    if (this.coins < cost) {
      this.audio.denied();
      this.hud.showBanner("Coin tidak cukup", `${FISH_KINDS[kind].name} berharga ${cost} coin`, false, 2000);
      return;
    }
    this.coins -= cost;
    const pos = new THREE.Vector3(
      (Math.random() - 0.5) * 8,
      4 + Math.random() * 5,
      (Math.random() - 0.5) * 6,
    );
    if (this.spawnFish(kind, pos)) {
      this.audio.buy();
      this.effects.burst(pos, 0xa5f3fc, 14, 2.2, 0.5, 0.14);
    }
    this.markSave();
    this.refreshHud();
  }

  /** Beli pet Wadsworth (kuda laut penyambar) — alternatif gratis: kalahkan predator pertamamu. */
  private buyWadsworth(): void {
    if (!this.started) return;
    if (this.wadsworthOwned) {
      this.audio.denied();
      this.hud.showBanner("Wadsworth sudah bersamamu", "Ia menyambar predator otomatis", false, 2000);
      return;
    }
    if (this.coins < WADSWORTH_COST) {
      this.audio.denied();
      this.hud.showBanner("Coin tidak cukup", `Wadsworth berharga ${WADSWORTH_COST} coin`, false, 2000);
      return;
    }
    this.coins -= WADSWORTH_COST;
    this.wadsworthOwned = true;
    this.pets.setWadsworthVisible(true);
    this.audio.buy();
    this.effects.burst(this.sub.position, 0x67e8f9, 18, 2.6, 0.6, 0.15);
    this.hud.showBanner("Wadsworth bergabung!", "Kuda laut petir ini menyambar predator otomatis", false, 3000, 2);
    this.markSave();
    this.refreshHud();
  }

  private buyUpgrade(id: UpgradeDef["id"]): void {
    if (!this.started) return;
    const def = UPGRADES.find((u) => u.id === id);
    if (!def) return;
    const level = id === "food" ? this.foodLevel : id === "engine" ? this.engineLevel : this.laserLevel;
    const cost = upgradeCost(id, level);
    if (cost === null) {
      this.audio.denied();
      this.hud.showBanner(`${def.name} sudah MAX`, "Tidak bisa diupgrade lagi", false, 1800);
      return;
    }
    if (this.coins < cost) {
      this.audio.denied();
      this.hud.showBanner("Coin tidak cukup", `${def.name} berharga ${cost} coin`, false, 2000);
      return;
    }
    this.coins -= cost;
    if (id === "food") this.foodLevel++;
    else if (id === "engine") this.engineLevel++;
    else this.laserLevel++;
    this.audio.buy();
    this.effects.burst(this.sub.position, 0xfde68a, 18, 2.6, 0.6, 0.15);
    this.hud.showBanner(`${def.name} naik ke Lv${level + 1}!`, def.describe(level + 1), false, 2600, 2);
    this.markSave();
    this.refreshHud();
  }

  // ------------------------------------------------------------------ HUD

  private refreshHud(): void {
    this.hudCounts.guppy = 0;
    this.hudCounts.tetra = 0;
    this.hudCounts.angel = 0;
    for (const f of this.fish) this.hudCounts[f.kindId]++;
    const s = this.hudState;
    s.coins = this.coins;
    s.level = this.level;
    s.quotaCur = this.quotaCur;
    s.quotaNeed = quotaForLevel(this.level);
    s.fishCount = this.fish.length;
    s.counts = this.hudCounts;
    s.foodFrac = Math.max(0, Math.min(1, 1 - this.dropCd / dropCooldown(this.foodLevel)));
    s.foodLevel = this.foodLevel;
    s.engineLevel = this.engineLevel;
    s.laserLevel = this.laserLevel;
    s.eggReady = this.eggReady;
    s.muted = this.audio.muted;
    s.wadsworthOwned = this.wadsworthOwned;
    s.wadsworthCost = WADSWORTH_COST;
    s.eggDirDeg = this.computeEggDirDeg();
    this.hud.update(s);
  }

  /** Sudut relatif egg terhadap arah kamera (derajat); null bila egg terlihat di tengah layar. */
  private computeEggDirDeg(): number | null {
    if (!this.eggReady) return null;
    const toEgg = this.tmpV3.copy(this.eggGroup.position).sub(this.camera.position);
    const dist = toEgg.length();
    if (dist < 0.01) return null;
    toEgg.multiplyScalar(1 / dist);
    const fwd = this.camera.getWorldDirection(this.tmpV);
    const dotF = toEgg.dot(fwd);
    const right = this.tmpV2.crossVectors(fwd, THREE.Object3D.DEFAULT_UP);
    if (right.lengthSq() < 1e-6) return null;
    right.normalize();
    const relYaw = Math.atan2(toEgg.dot(right), dotF);
    if (Math.abs(relYaw) < 0.35 && dotF > 0.85) return null;
    return THREE.MathUtils.radToDeg(relYaw);
  }

  // ------------------------------------------------------------------ save

  private markSave(): void {
    this.dirtySave = true;
  }

  /** Flush save sekarang bila kotor dan tidak sedang ditekan (reload disengaja). */
  private flushSaveIfDirty(): void {
    if (this.dirtySave && !this.suppressSaveFlush) this.save();
  }

  private save(): void {
    // Guard konstruksi: suppress berarti tidak ada jalur tulis apa pun
    // (termasuk throttle loop) — lihat flushSaveIfDirty.
    if (this.suppressSaveFlush) return;
    // dirtySave hanya dibersihkan setelah setItem berhasil; lastSaveAt adalah
    // waktu percobaan terakhir untuk throttle retry.
    this.lastSaveAt = this.time;
    const data: SaveData = {
      v: 1,
      coins: this.coins,
      level: this.level,
      quotaCur: this.quotaCur,
      foodLevel: this.foodLevel,
      engineLevel: this.engineLevel,
      laserLevel: this.laserLevel,
      fish: this.fish.map((f) => ({ kind: f.kindId, eaten: f.eaten })),
      eggReady: this.eggReady,
      wadsworth: this.wadsworthOwned,
    };
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      this.dirtySave = false;
    } catch {
      // Storage penuh / tidak tersedia: dirty tetap true, dicoba lagi pada
      // jendela throttle berikutnya; game tetap jalan tanpa save.
    }
  }

  private loadSave(): boolean {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(SAVE_KEY);
    } catch {
      // Storage tidak tersedia: mulai dari save baru bawaan konstruktor.
      return false;
    }
    if (!raw) return false;
    // Parsing + sanitasi terpusat di parseSaveData (types.ts, teruji tanpa
    // browser): state tidak termutasi sebagian bila save korup di tengah.
    const p = parseSaveData(raw);
    if (!p) return false;
    this.coins = p.coins;
    this.level = p.level;
    this.quotaCur = p.quotaCur;
    this.foodLevel = p.foodLevel;
    this.engineLevel = p.engineLevel;
    this.laserLevel = p.laserLevel;
    let spawned = 0;
    for (const entry of p.fish) {
      const pos = new THREE.Vector3(
        (Math.random() - 0.5) * 20,
        3 + Math.random() * 9,
        (Math.random() - 0.5) * 12,
      );
      const fish = this.spawnFish(entry.kind, pos);
      if (fish) {
        spawned++;
        if (entry.eaten > 0) fish.restoreEaten(entry.eaten);
      }
    }
    // Starter hanya bila field fish tidak ada/rusak — array kosong yang sah
    // tidak diberi ikan gratis (aturan rescue runtime yang mengatur).
    if (spawned === 0 && !p.fishFieldValid) {
      this.spawnFish("guppy", new THREE.Vector3(-3, 8, 0));
      this.spawnFish("guppy", new THREE.Vector3(3, 6, -2));
    }
    if (p.eggReady) {
      this.eggReady = true;
      this.eggSpawnT = 1;
      this.eggGroup.visible = true;
    }
    this.wadsworthOwned = p.wadsworth;
    this.pets.setWadsworthVisible(p.wadsworth);
    return true;
  }

  // ------------------------------------------------------------------ kamera

  private updateCamera(rdt: number): void {
    const fwd = this.computeCamForward(this.tmpF);
    const desired = this.tmpV.copy(this.sub.position).addScaledVector(fwd, -this.camDist);
    desired.x = THREE.MathUtils.clamp(desired.x, -(TANK.halfX - 0.3), TANK.halfX - 0.3);
    desired.y = THREE.MathUtils.clamp(desired.y, 0.5, TANK.height - 0.3);
    desired.z = THREE.MathUtils.clamp(desired.z, -(TANK.halfZ - 0.3), TANK.halfZ - 0.3);

    // Pull-in analitik iteratif: dorong kamera keluar dari bola tabrakan dekorasi.
    // Pita nyaris-pusat (d < 0.3r) memakai arah sisi kamera halus kini agar sisi
    // dorongan kontinu; re-clamp per pass dengan prioritas akhir: di dalam tangki.
    for (let pass = 0; pass < 3; pass++) {
      for (const col of this.world.decorColliders) {
        const dSq = desired.distanceToSquared(col.center);
        const r = col.radius;
        if (dSq >= r * r) continue;
        const d = Math.sqrt(dSq);
        if (d < 0.3 * r) {
          const away = this.tmpV2.copy(this.camPosSmooth).sub(col.center);
          if (away.lengthSq() < 1e-6) away.copy(desired).sub(this.sub.position);
          if (away.lengthSq() < 1e-6) away.set(0, 1, 0);
          away.normalize();
          desired.copy(col.center).addScaledVector(away, r + 0.05);
        } else {
          desired.sub(col.center).multiplyScalar((r + 0.05) / d).add(col.center);
        }
      }
      desired.x = THREE.MathUtils.clamp(desired.x, -(TANK.halfX - 0.3), TANK.halfX - 0.3);
      desired.y = THREE.MathUtils.clamp(desired.y, 0.5, TANK.height - 0.3);
      desired.z = THREE.MathUtils.clamp(desired.z, -(TANK.halfZ - 0.3), TANK.halfZ - 0.3);
    }

    if (!this.camInitialized) {
      this.camPosSmooth.copy(desired);
      this.camLookSmooth.copy(this.sub.position);
      this.camInitialized = true;
    }
    const blend = rdt > 0 ? 1 - Math.exp(-9 * rdt) : 0;
    this.camPosSmooth.lerp(desired, blend);
    this.tmpV2.copy(this.sub.position).addScaledVector(fwd, 2.5);
    this.camLookSmooth.lerp(this.tmpV2, blend);
    this.camera.position.copy(this.camPosSmooth);
    if (this.shake > 0 && !this.reducedMotion) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.camera.position.z += (Math.random() - 0.5) * this.shake;
    }
    // Hysteresis visibilitas sub: sembunyikan di bawah 2.0, tampilkan lagi di
    // atas 2.8 — menghindari pop-in/out biner saat kamera menyusuri dinding.
    const camToSub = this.camPosSmooth.distanceTo(this.sub.position);
    if (this.subShown && camToSub < 2.0) {
      this.subShown = false;
      this.sub.setVisible(false);
    } else if (!this.subShown && camToSub > 2.8) {
      this.subShown = true;
      this.sub.setVisible(true);
    }
    this.camera.lookAt(this.camLookSmooth);
    // FOV kick lembut saat boost ngebut.
    if (rdt > 0) {
      const targetFov = !this.reducedMotion && this.input.boosting && this.sub.speedMag > 6 ? 66 : 62;
      if (Math.abs(this.camera.fov - targetFov) > 0.01) {
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, rdt * 6);
        this.camera.updateProjectionMatrix();
      }
    }
  }
}
