import * as THREE from "three";
import { GameAudio } from "./Audio";
import { Effects } from "./Effects";
import { Fish, type FishContext } from "./Fish";
import { Hud, type HudState } from "./Hud";
import { Input } from "./Input";
import { Predator } from "./Predator";
import { Kraken } from "./Kraken";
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
  ACHIEVEMENTS,
  FISH_KINDS,
  MAX_FISH_COUNT,
  SHOP_DIGIT_KEYS,
  SHOP_NUMPAD_KEYS,
  SHOP_ORDER,
  STARTER_COINS,
  TANK,
  UPGRADES,
  achievementsToUnlock,
  coinTier,
  defaultStats,
  dropCooldown,
  fishCost,
  levelBonus,
  parseSaveData,
  pelletBites,
  pelletsPerDrop,
  pickBonuses,
  predatorInterval,
  rollChest,
  prefersReducedMotion,
  quotaAfterCollect,
  quotaForLevel,
  subSpeed,
  tankEventForRand,
  TANK_THEME_NAMES,
  themeIndexForLevel,
  upgradeCost,
  type BonusId,
  type ChestRewardId,
  type FishKindId,
  type LifetimeStats,
  type TankEventId,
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
  fish: Array<FishKindId | { kind: FishKindId; eaten: number; mutant?: number }>;
  eggReady?: boolean;
  wadsworth?: boolean;
  eggFragments?: number;
  beetoven?: boolean;
  ultrabait?: number;
  multishotCharges?: number;
  stats?: LifetimeStats;
  achievements?: string[];
  prestigeCount?: number;
  kingDefeatedLevel?: number;
  favoriteIndex?: number;
  bonusChoices?: BonusId[];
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
  /** Overlay Bantuan sedang terbuka di mode tanpa lock (fallback/unsupported):
   *  paused getter menghormatinya agar game berhenti di balik panel bantuan. */
  private helpOpen = false;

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
  private kraken = new Kraken();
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
  // --- Sistem pasca-panel (IDEAS.md): bonus egg, event, kraken, prestige ---
  private eggFragments = 0;
  private beetovenOwned = false;
  private ultrabaitCount = 0;
  private multishotCharges = 0;
  private stats: LifetimeStats = defaultStats();
  private unlockedAchievements = new Set<string>();
  private prestigeCount = 0;
  private prestigeArmedAt = -10;
  /** Publik: main.ts memeriksanya agar overlay resume tidak menimpa modal bonus. */
  bonusOpen = false;
  /** Pilihan bonus yang sedang ditawarkan — dipersist agar reload tidak me-reroll. */
  private bonusChoices: BonusId[] | null = null;
  private bonusPending = false;
  private kingPending = false;
  private lastLookAt = -10;
  private lastThemeBlend = -1;
  private lastThemeBlendIdx = -1;
  /** Level tertinggi King yang sudah dikalahkan run ini (anti-farm reload). */
  private kingDefeatedLevel = 0;
  /** Anchor posisi sub saat kraken mulai grab; sub ditahan di dekatnya. */
  private krakenAnchor = new THREE.Vector3();
  private krakenGrabHeld = false;
  private goldenWarned = false;
  private themeIdx = 0;
  private eventTimer = 40;
  private bloomT = 0;
  private currentT = 0;
  private currentDir = 0;
  /** Peti gua: percobaan terbuka tiap 60–90 dtk; tutup kembali setelah terbuka beberapa detik. */
  private chestTimer = 50;
  private chestCloseT = 0;
  private goldenFish: Fish | null = null;
  private goldenT = 0;
  private goldenTimer = 55;
  private favoriteFish: Fish | null = null;
  private favoriteHeartT = 0;
  private krakenTimer = 75;
  private krakenStruggle = 0;
  private krakenShots = 0;
  private psychicCd = 8;
  private pairHeartAt = -10;
  private photoMode = false;
  /** Batu runtuh sementara dari peristiwa Quake (mesh + collider hidup). */
  private rockMesh!: THREE.Mesh;
  private rockState: "idle" | "falling" | "rest" = "idle";
  private rockRestT = 0;
  private rockCollider = { center: new THREE.Vector3(), radius: 1.3 };
  private rockColliderAdded = false;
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
    fragments: 0, ultrabait: 0, prestigeReady: false, prestigeArmed: false, favoriteOn: false, depthM: 0,
  };
  private hasLockedOnce = false;
  /** Percobaan lock pertama yang gagal pun harus pause (overlay retry terlihat). */
  private lockAttempted = false;
  private lockFailCount = 0;
  /** Token percobaan lock terkini: promise catch + event pointerlockerror
   *  untuk percobaan yang sama hanya dihitung SEKALI. */
  private lockAttemptSeq = 0;
  private lockCountedAttempt = 0;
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
    this.scene.add(this.kraken.group);
    // Batu quake: disembunyikan sampai peristiwa Quake menjatuhkannya.
    this.rockMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.25, 0),
      new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.95, flatShading: true }),
    );
    this.rockMesh.visible = false;
    this.rockMesh.castShadow = true;
    this.scene.add(this.rockMesh);
    this.effects = new Effects(this.scene);

    this.fishCtx = {
      foods: this.effects.foodItems,
      predatorPos: null,
      foodBabyNear: [],
      reducedMotion: false,
      rustDesired: null,
      eatMult: 1,
      onEat: (f, ultra) => {
        // Frenzy hanya naik dari gigitan saat permainan berjalan (bukan attract).
        if (this.started && this.frenzyT <= 0) this.frenzyHeat = Math.min(1, this.frenzyHeat + 0.09);
        this.markSave(); // gigitan terakhir tidak hilang bila tab ditutup
        this.effects.burst(f.position, ultra ? 0xfbbf24 : 0xd9b380, ultra ? 12 : 4, ultra ? 2 : 1.2, 0.3, 0.1);
        if (ultra) {
          this.stats.ultrabaitEaten++;
          this.audio.bonus();
          this.checkAchievements();
        }
        if (this.time - this.lastEatSound > 0.12) {
          this.lastEatSound = this.time;
          this.audio.eat(f.stage);
        }
      },
      onGrow: (f) => this.handleGrow(f),
      onLevelUp: (f) => this.handleLevelUp(f),
      onCoin: (pos, value, fish, ultra) => {
        // Coin Ultrabait bernilai tetap: tidak ikut Frenzy/favorit/prestige,
        // supaya satu pellet tidak meledak menjadi >150 coin bertumpuk.
        if (ultra) {
          this.effects.spawnCoin(pos, value);
          return;
        }
        let v = value;
        if (this.frenzyT > 0) v *= 2;
        if (fish && fish === this.favoriteFish) v = Math.round(v * 1.5); // favorit lebih dermawan
        v = Math.round(v * (1 + this.prestigeCount * 0.1)); // bonus permanen Prestige
        this.effects.spawnCoin(pos, Math.max(1, v));
      },
      onBreed: (mother) => {
        // Hanya saat bermain sungguhan; di attract (menu) ikan tidak beranak
        // supaya latar menu tidak mengubah populasi save diam-diam.
        if (this.started) this.pendingBirths.push(mother);
      },
    };

    this.petCtx = {
      reducedMotion: false,
      coins: this.effects.coinItems,
      subPos: this.sub.position,
      predatorPos: null,
      onCollectCoin: (value, pos) => this.collectCoin(value, pos),
      onZap: () => {
        this.audio.hit();
        this.effects.burst(this.predator.position, 0x67e8f9, 8, 2.4, 0.35, 0.14);
        if (this.predator.damage(1)) this.killPredator();
      },
      onBeetovenPulse: (pos) => {
        // Pulsa musik: semua ikan dalam radius 10 tumbuh +1 gigitan, dengan
        // pengumuman yang sama persis seperti makan biasa (handleGrow/LevelUp).
        this.effects.burst(pos, 0xa78bfa, 14, 3.2, 0.6, 0.13);
        this.audio.growJuvenile();
        let grewAny = false;
        for (const f of this.fish) {
          if (f.position.distanceToSquared(pos) <= 100) {
            const r = f.gainBites(this.bloomT > 0 ? 2 : 1, {
              onGrow: (g) => this.handleGrow(g),
              onLevelUp: (g) => this.handleLevelUp(g),
            });
            if (r.grew || r.levelUp) {
              grewAny = true;
              this.effects.burst(f.position, 0xfbcfe8, 6, 1.6, 0.45, 0.12);
            }
          }
        }
        if (grewAny) this.markSave();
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
      onBonusChoice: (id) => this.applyBonus(id),
      onFavorite: () => this.setFavoriteNearest(),
      onPhoto: () => this.togglePhoto(),
      onPrestige: () => this.tryPrestige(),
      onUltrabait: () => this.dropUltrabait(),
    });

    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === this.renderer.domElement;
      if (locked) {
        this.hasLockedOnce = true;
        this.lockFailCount = 0; // sukses menghapus riwayat gagal (tidak lagi menumpuk antar sesi lock)
        // Lock yang kemudian berhasil mencabut mode fallback: pause Esc harus
        // berfungsi normal lagi, bukan terus jalan di belakang overlay.
        this.lockFallback = false;
        this.input.mouseFallback = false;
      }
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
    if (this.touchPaused || this.helpOpen) return true;
    // lockFallback TIDAK PERNAH pause: overlay disembunyikan main.ts dalam mode
    // ini, jadi pause di sini akan membekukan game tanpa jalan keluar terlihat.
    if (this.lockFallback) return false;
    return (this.hasLockedOnce || this.lockAttempted) && !this.locked && !this.coarse;
  }

  start(): void {
    const wasStarted = this.started;
    this.started = true;
    this.touchPaused = false;
    this.helpOpen = false;
    this.audio.ensure();
    if (!this.coarse && !this.lockSupported) {
      // Browser/webview tanpa pointer lock sama sekali: langsung fallback mouse.
      this.input.mouseFallback = true;
    }
    if (!this.coarse && this.lockSupported) {
      this.lockAttempted = true;
      this.lockAttemptSeq++;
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
      this.helpOpen = true; // dihormati paused getter di semua jalur mode tanpa lock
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
      case "boost": t.boost = down; break;
    }
  }

  /** Kegagalan lock: pertama tampilkan overlay retry; kedua kalinya beralih ke mode drag-mouse. */
  private handleLockFailure(): void {
    // Promise catch dan event pointerlockerror bisa sama-sama melaporkan
    // percobaan yang sama — dedup berdasarkan token percobaan terkini.
    if (this.lockCountedAttempt === this.lockAttemptSeq && this.lockAttemptSeq > 0) return;
    this.lockCountedAttempt = this.lockAttemptSeq;
    this.lockFailCount++;
    if (this.lockFailCount >= 2) {
      this.lockFallback = true;
      this.input.mouseFallback = true; // klik-drop/laser & wheel zoom hidup lagi di mode ini
    }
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

  /** Key utilitas Q (Ultrabait), V (favorit), H (mode foto) — di loop(),
   *  di luar gerbang pause seperti shortcut shop (tetapi tetap dihentikan
   *  saat modal bonus terbuka, sama seperti shortcut shop). */
  private handleUtilityKeys(): void {
    if (this.input.consumeJustPressed("KeyQ")) this.dropUltrabait();
    if (this.input.consumeJustPressed("KeyV")) this.setFavoriteNearest();
    if (this.input.consumeJustPressed("KeyH")) this.togglePhoto();
  }

  /** Pengumuman naik tahap — dipakai jalur makan DAN pulsa Beetoven (satu perilaku). */
  private handleGrow(f: Fish): void {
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
  }

  private handleLevelUp(f: Fish): void {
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
  }

  private toggleMute(): void {
    this.audio.setMuted(!this.audio.muted);
    this.refreshHud();
  }

  // ------------------------------------------------------------------ loop

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    const rawDt = Math.max(0, Math.min(0.1, (now - this.lastNow) / 1000));
    this.lastNow = now;

    if (this.started && !this.bonusOpen) this.handleShopShortcuts();
    if (this.started && !this.bonusOpen) this.handleUtilityKeys();
    // Modal bonus hanya setelah pemain benar-benar masuk — sebelum Play ia
    // akan terkunci di balik overlay awal dan tak bisa diklik.
    if (this.started && this.bonusPending && !this.bonusOpen) this.openBonus();

    if (!this.paused && !this.bonusOpen) {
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
      if (look.dx !== 0 || look.dy !== 0) this.lastLookAt = this.time;
      // Drift idle sangat pelan setelah 4 detik tanpa gerak lihat (dimatikan
      // saat reduced-motion): kamera terasa "bernafas", bukan beku.
      if (!this.reducedMotion && this.time - this.lastLookAt > 4) {
        this.camYaw += Math.sin(this.time * 0.35) * step * 0.012;
      }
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
    // Kedalaman sub (0 permukaan .. 1 dasar) — satu besaran untuk dim cahaya
    // dan ambience audio di bawahnya.
    const depth01 = THREE.MathUtils.clamp((TANK.height - this.sub.position.y) / TANK.height, 0, 1);
    // Cahaya matahari menipis mengikuti kedalaman sub (dari riset Subnautica).
    this.world.applyDepthDim(depth01);
    this.audio.setEngine(attract ? 0 : this.sub.speedMag / subSpeed(this.engineLevel));
    // Ambience sedikit lebih pekat makin dalam (kedalaman dari permukaan).
    this.audio.setAmbience(attract ? 0.4 : 0.8 + depth01 * 0.2);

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
    this.fishCtx.eatMult = this.bloomT > 0 ? 2 : 1;
    // Pasangan dewasa yang berdekatan berdenyut hati & beranak lebih cepat.
    // Percepatannya MAKS 2× per ikan (sekali per step bila punya tetangga
    // dewasa mana pun) — bukan per jumlah tetangga, supaya kawanan padat
    // tidak runtuh cooldown-nya menjadi nol seperti bug audit sebelumnya.
    if (!attract) {
      // Segitiga (j>i): ≤861 distanceToSquared/step. Stempel per ikan membuat
      // boost pasangan hanya sekali per step meski banyak tetangga (maks 2×).
      for (let i = 0; i < this.fish.length; i++) {
        const a = this.fish[i];
        if (a.stage < 2) continue;
        for (let j = i + 1; j < this.fish.length; j++) {
          const b = this.fish[j];
          if (b.stage < 2) continue;
          if (a.position.distanceToSquared(b.position) < 12.25) {
            if (a.pairBoostStamp !== this.time) {
              a.pairBoostStamp = this.time;
              a.reduceBreedCd(step);
            }
            if (b.pairBoostStamp !== this.time) {
              b.pairBoostStamp = this.time;
              b.reduceBreedCd(step);
            }
            if (this.time - this.pairHeartAt > 1.5) {
              this.pairHeartAt = this.time;
              this.tmpV3.copy(a.position).lerp(b.position, 0.5);
              this.effects.burst(this.tmpV3, 0xff9ecb, 3, 0.8, 0.5, 0.11);
            }
          }
        }
      }
    }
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
    this.updateExtras(step, attract);

    // --- Predator ---
    this.updatePredator(step, attract);

    // --- Efek (pellet, coin, laser, partikel) ---
    this.petCtx.reducedMotion = this.reducedMotion;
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
      // Kembar 10% (tangki penuh menghentikan bayi kedua diam-diam) dan
      // mutan langka: 2% emas, 2% rainbow — penanda visualnya di Fish.
      const babyCount = Math.random() < 0.1 ? 2 : 1;
      let bornAny = false;
      for (let b = 0; b < babyCount && this.fish.length < MAX_FISH; b++) {
        const babyPos = pos.clone();
        if (b === 1) babyPos.x += 0.8;
        const baby = this.spawnFish(mother.kindId, babyPos);
        if (!baby) continue;
        bornAny = true;
        const roll = Math.random();
        if (roll < 0.02) baby.applyMutant(1);
        else if (roll < 0.04) baby.applyMutant(2);
        baby.velocity.set(
          (Math.random() - 0.5) * 2.4,
          0.5 + Math.random() * 0.8,
          (Math.random() - 0.5) * 2.4,
        );
        this.stats.babiesBorn++;
      }
      if (!bornAny) continue;
      this.effects.burst(pos, 0xff9ecb, 10, 1.8, 0.5, 0.13);
      this.audio.birth();
      this.checkAchievements();
      this.birthCount += babyCount;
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

  /** Daftar prestasi terbuka untuk overlay awal (dibaca main.ts). */
  getUnlockedAchievements(): string[] {
    return [...this.unlockedAchievements];
  }

  private checkAchievements(): void {
    const fresh = achievementsToUnlock(this.stats, [...this.unlockedAchievements]);
    if (fresh.length === 0) return;
    for (const id of fresh) {
      this.unlockedAchievements.add(id);
      const def = ACHIEVEMENTS.find((a) => a.id === id);
      if (def) {
        this.hud.showBanner(`Prestasi: ${def.name}`, def.desc, false, 3000, 2);
      }
    }
    this.audio.achievement();
    this.markSave();
  }

  /** Tambah pecahan egg; genap 3 -> bonus dibuka di awal frame berikutnya. */
  private addFragment(): void {
    this.eggFragments++;
    if (this.eggFragments >= 3) {
      this.eggFragments = 0;
      this.bonusPending = true;
    }
    this.markSave();
    this.refreshHud();
  }

  private openBonus(): void {
    this.bonusPending = false;
    this.bonusOpen = true; // sebelum exitPointerLock agar main.ts tidak menimpa overlay
    this.hud.pauseBanner();
    // Pilihan yang sama bertahan dari reload (disimpan di save) — tidak ada reroll.
    if (!this.bonusChoices || this.bonusChoices.length === 0) {
      this.bonusChoices = pickBonuses(this.beetovenOwned, Math.random);
    }
    this.markSave(); // pilihan intervensi flush berikutnya — reload tidak me-roll ulang
    this.hud.showBonus(this.bonusChoices);
    this.audio.bonus();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private applyBonus(id: BonusId): void {
    if (!this.bonusOpen) return; // idempotensi: klik ganda tidak menggandakan hadiah
    this.bonusOpen = false;
    this.bonusChoices = null;
    switch (id) {
      case "ultrabait":
        this.ultrabaitCount = Math.min(30, this.ultrabaitCount + 3);
        this.hud.showBanner("Ultrabait ×3!", "Tekan Q untuk menjatuhkannya", false, 2800, 2);
        break;
      case "beetoven":
        this.beetovenOwned = true;
        this.pets.setBeetovenVisible(true);
        this.hud.showBanner("Beetoven bergabung!", "Pulsa musiknya menumbuhkan ikan di sekitar sub", false, 3200, 2);
        break;
      case "multishot":
        this.multishotCharges = Math.min(30, this.multishotCharges + 10);
        this.hud.showBanner("Multishot ×10!", "Laser berikutnya memberi damage 2×", false, 2800, 2);
        break;
      case "jackpot":
        this.coins += 750;
        this.hud.pulseCoins();
        this.hud.showBanner("Jackpot 750 coin!", "", false, 2800, 2);
        break;
    }
    this.hud.resumeBanner();
    this.effects.burst(this.sub.position, 0xfbbf24, 24, 3.4, 0.7, 0.16);
    this.audio.bonus();
    this.markSave();
    this.refreshHud();
    // Kembali bermain: kunci mouse lagi bila jalur lock memang dipakai.
    if (this.lockSupported && !this.coarse && !this.lockFallback && !document.pointerLockElement) {
      this.lockAttemptSeq++;
      try {
        const req = this.renderer.domElement.requestPointerLock() as unknown as
          | Promise<void>
          | undefined;
        req?.catch?.(() => this.handleLockFailure());
      } catch {
        this.handleLockFailure();
      }
    }
  }

  /** Jatuhkan satu Ultrabait dari stok (Q / tombol HUD): pellet emas 8 gigitan. */
  private dropUltrabait(): void {
    if (!this.started || this.bonusOpen) return;
    if (this.ultrabaitCount <= 0) {
      this.audio.denied();
      this.hud.showBanner("Ultrabait habis", "Dapatkan dari bonus pecahan egg", false, 2000);
      return;
    }
    this.ultrabaitCount--;
    const chute = this.sub.getChuteWorld(this.tmpV);
    this.tmpV2.copy(chute);
    this.tmpV3.copy(this.sub.velocity).multiplyScalar(0.22);
    this.tmpV3.y = -1.2;
    this.effects.spawnPellet(this.tmpV2, this.tmpV3, 8, 1.8, true);
    this.effects.burst(chute, 0xfbbf24, 10, 1.8, 0.4, 0.13);
    this.audio.dropPellet();
    this.markSave();
    this.refreshHud();
  }

  /** Ikan terdekat dari sub menjadi favorit: coin ×1,5 dan tak bisa dimakan. */
  private setFavoriteNearest(): void {
    if (!this.started) return;
    let best: Fish | null = null;
    let bestSq = Infinity;
    for (const f of this.fish) {
      const d = f.position.distanceToSquared(this.sub.position);
      if (d < bestSq) {
        bestSq = d;
        best = f;
      }
    }
    if (!best) {
      this.hud.showBanner("Tidak ada ikan", "Favorit butuh ikan di tangki", false, 2000);
      return;
    }
    this.favoriteFish = best;
    this.effects.burst(best.position, 0xfbbf24, 12, 2, 0.5, 0.13);
    this.audio.growJuvenile();
    this.hud.showBanner(
      `${FISH_KINDS[best.kindId].name} jadi favorit!`,
      "Coin ×1,5 dan predator tidak bisa memakannya",
      false,
      2600,
      1,
    );
    this.markSave(); // favoriteIndex tersimpan walau tab ditutup segera setelah V
  }

  private togglePhoto(): void {
    if (!this.started || this.bonusOpen) return;
    this.photoMode = !this.photoMode;
    this.hud.setPhotoMode(this.photoMode);
  }

  /**
   * Prestige di level 50: reset level/coin/ikan/upgrade, koleksi (Beetoven,
   * prestasi, statistik) tetap. Klik pertama hanya mempersenjatai —
   * klik kedua dalam 5 detik mengeksekusi, agar tidak ter-reset tak sengaja.
   */
  private tryPrestige(): void {
    if (!this.started || this.bonusOpen) return;
    if (this.level < 50) {
      this.audio.denied();
      this.hud.showBanner("Prestige terkunci", "Capai level 50 dulu", false, 2000);
      return;
    }
    if (this.time - this.prestigeArmedAt > 5) {
      this.prestigeArmedAt = this.time;
      this.audio.denied();
      this.hud.showBanner(
        "PRESTIGE?",
        "Klik PRESTIGE lagi dalam 5 dtk: level, coin, ikan & upgrade reset. Koleksi & prestasi tetap, coin permanen +10%",
        true,
        4000,
        2,
      );
      return;
    }
    this.prestigeCount = Math.min(50, this.prestigeCount + 1);
    this.stats.prestiges++;
    for (const f of this.fish) f.dispose(this.scene);
    this.fish.length = 0;
    this.favoriteFish = null;
    this.goldenFish = null;
    this.coins = STARTER_COINS;
    this.level = 1;
    this.quotaCur = 0;
    this.foodLevel = 1;
    this.engineLevel = 1;
    this.laserLevel = 0;
    this.eggReady = false;
    this.eggGroup.visible = false;
    this.eggFragments = 0;
    this.bonusPending = false;
    this.bonusChoices = null;
    this.goldenWarned = false;
    this.bloomT = 0;
    this.currentT = 0;
    this.effects.clearTransient();
    this.ultrabaitCount = 0;
    this.multishotCharges = 0;
    this.predatorTimer = 40;
    this.kingPending = false;
    this.kingDefeatedLevel = 0;
    this.predator.despawn();
    this.kraken.release();
    this.krakenGrabHeld = false;
    this.krakenStruggle = 0;
    this.krakenShots = 0;
    this.themeIdx = 0;
    this.world.setTheme(0);
    this.sub.setUpgradeVisuals(1, 1, 0);
    this.spawnStarterPack();
    this.audio.prestige();
    this.effects.burst(this.sub.position, 0xfbbf24, 40, 5, 1, 0.18);
    this.hud.showBanner("PRESTIGE!", `Kelahiran baru #${this.prestigeCount} — coin permanen +${this.prestigeCount * 10}%`, false, 4000, 2);
    this.checkAchievements();
    this.markSave();
    this.refreshHud();
  }

  private escapeKraken(): void {
    if (this.kraken.state !== "grab") return;
    this.kraken.release();
    this.krakenGrabHeld = false;
    this.krakenStruggle = 0;
    this.krakenShots = 0;
    this.stats.krakenEscapes++;
    this.checkAchievements();
    this.audio.krakenEscape();
    this.effects.burst(this.kraken.tipPos, 0x67e8f9, 18, 2.6, 0.6, 0.14);
    this.hud.showBanner("Lolos dari Kraken!", "", false, 2600, 3);
    this.hud.removeQueuedBanner("DICENGKERAM!");
    this.hud.removeQueuedBanner("KRAKEN mendekat!");
    this.markSave();
  }

  private spawnGoldenGuppy(): void {
    if (this.goldenFish || this.fish.length >= MAX_FISH) return;
    const side = Math.random() < 0.5 ? -1 : 1;
    const pos = new THREE.Vector3(
      side * (TANK.halfX - 4),
      6 + Math.random() * 8,
      (Math.random() - 0.5) * 10,
    );
    const fish = this.spawnFish("guppy", pos);
    if (!fish) return;
    fish.restoreEaten(9);
    fish.applyMutant(1);
    this.goldenFish = fish;
    this.goldenWarned = false;
    this.goldenT = 22;
    this.effects.burst(pos, 0xfbbf24, 18, 2.6, 0.6, 0.15);
    this.audio.bonus();
    this.hud.showBanner("Guppy EMAS muncul!", "Sentuh dengan sub sebelum ia kabur!", false, 3400, 2);
  }

  private removeGoldenFish(): void {
    const fish = this.goldenFish;
    this.goldenFish = null;
    if (!fish) return;
    const idx = this.fish.indexOf(fish);
    if (idx >= 0) this.fish.splice(idx, 1);
    fish.dispose(this.scene);
  }

  private catchGoldenGuppy(): void {
    if (!this.goldenFish) return;
    this.removeGoldenFish();
    this.stats.goldenCaught++;
    this.checkAchievements();
    this.addFragment();
    this.goldenWarned = false;
    // Hadiah diskalakan level: kejutan besar di awal tak lagi melompati kuota L1 berlipat.
    const mainCoin = 60 + this.level * 6;
    const smallCoin = 15 + this.level;
    for (let i = 0; i < 10; i++) {
      this.tmpV2.copy(this.sub.position);
      this.tmpV2.x += (Math.random() - 0.5) * 4;
      this.tmpV2.y += (Math.random() - 0.5) * 2.4;
      this.tmpV2.z += (Math.random() - 0.5) * 4;
      this.effects.spawnCoin(this.tmpV2, i === 0 ? mainCoin : smallCoin);
    }
    this.audio.goldenCatch();
    this.effects.burst(this.sub.position, 0xfbbf24, 36, 4.5, 0.8, 0.17);
    this.hud.showBanner("Guppy Emas tertangkap!", "Hujan coin + pecahan egg!", false, 3200, 2);
    // Sesudah banner tangkapan: banner spawn/warn yang terantrekan ulang ikut dibuang.
    this.hud.removeQueuedBanner("Guppy EMAS muncul!");
    this.hud.removeQueuedBanner("Guppy Emas hampir kabur!");
    this.markSave();
    this.refreshHud();
  }

  /**
   * Percobaan peti gua (tiap 60–90 dtk): tahap 1 terbuka/berguncang 50/50,
   * tahap 2 berisi/kosong 50/50 — persis dua gerbang peluang dari pemilik.
   * Hadiah muncul di mulut peti untuk dipungut sub.
   */
  private attemptChestOpen(): void {
    const roll = rollChest(Math.random(), Math.random(), Math.random());
    const chestPos = this.world.caveChestPos;
    if (!roll.opened) {
      this.world.rattleChest();
      this.audio.growl(0.25);
      this.effects.burst(chestPos, 0xa5f3fc, 6, 1.2, 0.5, 0.12);
      this.hud.showBanner("Peti gua berguncang...", "Belum terbuka — ia mencoba sendiri tiap menit", false, 2200, 1);
      return;
    }
    this.world.setChestOpen(true);
    this.chestCloseT = 4;
    this.stats.chestsOpened++;
    this.checkAchievements();
    if (!roll.filled || !roll.reward) {
      this.audio.gulp();
      this.effects.burst(chestPos, 0x9ca3af, 10, 1.6, 0.6, 0.13);
      this.hud.showBanner("Peti terbuka... kosong!", "Hanya angin gua. Sabar, isi berikutnya menanti.", false, 2600, 1);
      this.markSave();
      return;
    }
    this.stats.chestsLooted++;
    this.giveChestReward(roll.reward);
    this.audio.bonus();
    this.checkAchievements();
    this.markSave();
  }

  private giveChestReward(reward: ChestRewardId): void {
    const chestPos = this.world.caveChestPos;
    const scatterCoin = (value: number, count: number): void => {
      for (let i = 0; i < count; i++) {
        this.tmpV2.set(
          chestPos.x + (Math.random() - 0.5) * 3,
          chestPos.y + 1 + Math.random(),
          chestPos.z + (Math.random() - 0.5) * 3,
        );
        this.effects.spawnCoin(this.tmpV2, value);
      }
    };
    switch (reward) {
      case "gold":
        scatterCoin(25, 6);
        this.effects.burst(chestPos, 0xfbbf24, 18, 2.6, 0.6, 0.15);
        this.hud.showBanner("Peti: Emas!", "6 coin emas berhamburan dari peti", false, 2800, 1);
        break;
      case "pearl":
        this.tmpV2.copy(chestPos).y += 1.2;
        this.effects.spawnCoin(this.tmpV2, 120);
        this.effects.burst(chestPos, 0xe0f2fe, 16, 2.2, 0.6, 0.14);
        this.hud.showBanner("Peti: Mutiara besar!", "Nilainya 120 coin", false, 3000, 1);
        break;
      case "fragment":
        this.addFragment();
        this.effects.burst(chestPos, 0xfbbf24, 18, 2.6, 0.6, 0.15);
        this.hud.showBanner("Peti: Pecahan egg!", "+1 pecahan menuju bonus", false, 2800, 1);
        break;
      case "fish": {
        const kinds: FishKindId[] = ["guppy", "tetra", "angel"];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        const baby = this.spawnFish(kind, this.tmpV2.set(chestPos.x - 1.5, chestPos.y + 1, chestPos.z));
        if (baby) {
          baby.velocity.set(-2, 1, 0);
          this.hud.showBanner(`Peti: Ikan ${FISH_KINDS[kind].name} keluar!`, "Rezeki dari dasar gua", false, 3000, 1);
        } else {
          scatterCoin(30, 4);
          this.hud.showBanner("Peti: Ikan!", "Tangki penuh — diganti coin", false, 2800, 1);
        }
        this.effects.burst(chestPos, 0xa5f3fc, 16, 2.4, 0.6, 0.14);
        break;
      }
      case "ultrabait":
        this.ultrabaitCount = Math.min(30, this.ultrabaitCount + 1);
        this.effects.burst(chestPos, 0xfbbf24, 14, 2.2, 0.5, 0.13);
        this.refreshHud();
        this.hud.showBanner("Peti: Ultrabait!", "Tekan Q untuk menjatuhkannya", false, 2800, 1);
        break;
      case "jackpot":
        this.tmpV2.copy(chestPos).y += 1.2;
        this.effects.spawnCoin(this.tmpV2, 200);
        this.effects.burst(chestPos, 0xe0f2fe, 28, 3.4, 0.8, 0.17);
        this.hud.showBanner("Peti: JACKPOT Berlian!", "Coin berlian 200!", false, 3400, 2);
        break;
    }
  }

  private triggerTankEvent(id: TankEventId): void {
    switch (id) {
      case "bloom":
        this.bloomT = 30;
        this.audio.bloom();
        this.hud.showBanner("Plankton Bloom!", "Ikan tumbuh 2× lebih cepat selama 30 detik", false, 3200, 1);
        break;
      case "redtide":
        this.predatorTimer = Math.min(this.predatorTimer, 1.5);
        this.audio.redTide();
        this.hud.showBanner("Red Tide!", "Predator datang segera — waspada!", true, 3200, 2);
        break;
      case "current":
        this.currentT = 25;
        this.currentDir = Math.random() < 0.5 ? -0.8 : 0.8;
        this.audio.growJuvenile();
        this.hud.showBanner(
          "Arus kuat!",
          `Selama 25 detik makanan & sub hanyut ke ${this.currentDir > 0 ? "kanan" : "kiri"}`,
          false,
          3400,
          1,
        );
        break;
      case "quake":
        this.shake = Math.max(this.shake, 0.7);
        this.audio.quake();
        this.hud.showBanner("Gempa kecil!", "Batu runtuh ke dasar tangki!", true, 3000, 2);
        this.spawnFallingRock();
        break;
    }
  }

  private spawnFallingRock(): void {
    if (this.rockState !== "idle") return;
    this.rockMesh.position.set(
      (Math.random() - 0.5) * (TANK.halfX * 2 - 10),
      TANK.height - 2,
      (Math.random() - 0.5) * (TANK.halfZ * 2 - 8),
    );
    this.rockMesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    this.rockMesh.visible = true;
    this.rockState = "falling";
    if (!this.rockColliderAdded) {
      this.rockCollider.center.copy(this.rockMesh.position);
      this.world.decorColliders.push(this.rockCollider);
      this.rockColliderAdded = true;
    }
  }

  private updateRock(step: number): void {
    if (this.rockState === "falling") {
      this.rockMesh.position.y -= step * 7;
      this.rockCollider.center.copy(this.rockMesh.position);
      if (this.rockMesh.position.y <= 1.3) {
        this.rockMesh.position.y = 1.3;
        this.rockCollider.center.copy(this.rockMesh.position);
        this.rockState = "rest";
        this.rockRestT = 18;
        this.effects.burst(this.rockMesh.position, 0x9ca3af, 16, 2.4, 0.6, 0.14);
        this.shake = Math.max(this.shake, 0.3);
      }
    } else if (this.rockState === "rest") {
      this.rockRestT -= step;
      if (this.rockRestT <= 0) {
        this.rockState = "idle";
        this.rockMesh.visible = false;
        if (this.rockColliderAdded) {
          const idx = this.world.decorColliders.indexOf(this.rockCollider);
          if (idx >= 0) this.world.decorColliders.splice(idx, 1);
          this.rockColliderAdded = false;
        }
      }
    }
  }

  /** Sistem tambahan per step (hanya saat bermain): event, golden guppy, kraken, psikis. */
  private updateExtras(step: number, attract: boolean): void {
    if (attract) return;
    if (this.favoriteFish && !this.fish.includes(this.favoriteFish)) this.favoriteFish = null;
    if (this.favoriteFish) {
      this.favoriteHeartT -= step;
      if (this.favoriteHeartT <= 0) {
        this.favoriteHeartT = 2;
        this.effects.burst(this.favoriteFish.position, 0xfbbf24, 4, 0.7, 0.5, 0.11);
      }
    }

    this.bloomT = Math.max(0, this.bloomT - step);
    this.currentT = Math.max(0, this.currentT - step);
    this.effects.setCurrent(this.currentT > 0 ? this.currentDir : 0);
    if (this.currentT > 0) this.sub.velocity.x += this.currentDir * step * 1.4; // sub ikut terbawa
    this.eventTimer -= step;
    if (this.eventTimer <= 0 && this.fish.length > 0) {
      this.eventTimer = 45 + Math.random() * 35;
      this.triggerTankEvent(tankEventForRand(Math.random()));
    }
    this.updateRock(step);

    // Peti gua: percobaan tiap 60–90 dtk; tutup kembali beberapa detik setelah terbuka.
    if (this.chestCloseT > 0) {
      this.chestCloseT -= step;
      if (this.chestCloseT <= 0) this.world.setChestOpen(false);
    } else {
      this.chestTimer -= step;
      if (this.chestTimer <= 0) {
        this.chestTimer = 60 + Math.random() * 30;
        this.attemptChestOpen();
      }
    }

    // Ikan psikis: angelfish LEGENDARY menyambar predator dari jauh.
    this.psychicCd -= step;
    if (this.psychicCd <= 0) {
      this.psychicCd = 2;
      if (this.predator.active && (this.predator.state === "hunt" || this.predator.state === "enter")) {
        let shooter: Fish | null = null;
        let bestSq = Infinity;
        for (const f of this.fish) {
          if (f.kindId === "angel" && f.level >= 5) {
            const d = f.position.distanceToSquared(this.predator.position);
            if (d < bestSq) {
              bestSq = d;
              shooter = f;
            }
          }
        }
        if (shooter) {
          this.psychicCd = 12;
          this.effects.zap(shooter.position, this.predator.position, 0xc084fc);
          this.audio.hit();
          this.effects.burst(this.predator.position, 0xc084fc, 8, 2.2, 0.35, 0.13);
          if (this.predator.damage(1)) this.killPredator();
        }
      }
    }

    // Golden Guppy: lari dari sub, tertangkap bila tersentuh, kabur bila waktu habis.
    if (!this.goldenFish) {
      this.goldenTimer -= step;
      if (this.goldenTimer <= 0) {
        this.goldenTimer = 70 + Math.random() * 40;
        this.spawnGoldenGuppy();
      }
    } else {
      this.goldenT -= step;
      if (this.goldenT <= 5 && !this.goldenWarned) {
        this.goldenWarned = true;
        this.hud.showBanner("Guppy Emas hampir kabur!", "5 detik lagi!", false, 1800, 1);
      }
      const gp = this.goldenFish.position;
      this.tmpV3.copy(gp).sub(this.sub.position);
      this.tmpV3.y *= 0.3;
      if (this.tmpV3.lengthSq() > 1e-6) {
        this.tmpV3.normalize().multiplyScalar(step * 3.4);
        gp.add(this.tmpV3);
      }
      gp.x = THREE.MathUtils.clamp(gp.x, -(TANK.halfX - 1.2), TANK.halfX - 1.2);
      gp.y = THREE.MathUtils.clamp(gp.y, 1.2, TANK.height - 1.2);
      gp.z = THREE.MathUtils.clamp(gp.z, -(TANK.halfZ - 1.2), TANK.halfZ - 1.2);
      if (gp.distanceToSquared(this.sub.position) < 5.29) {
        this.catchGoldenGuppy();
      } else if (this.goldenT <= 0) {
        this.removeGoldenFish();
        this.goldenWarned = false;
        this.hud.showBanner("Guppy Emas kabur...", "", false, 2000, 1);
      }
    }

    // Kraken dua fase: reach (menjauh!) lalu grab (ditahan sampai lolos).
    if (!this.kraken.active) {
      this.krakenTimer -= step;
      if (this.krakenTimer <= 0 && this.fish.length > 0) {
        this.krakenTimer = 80 + Math.random() * 50;
        this.krakenStruggle = 0;
        this.krakenShots = 0;
        this.krakenGrabHeld = false;
        this.kraken.startGrab(this.sub.position);
        this.audio.growl(0.8);
        this.hud.showBanner("KRAKEN mendekat!", "Menjauh dari lengan ungu itu!", true, 2600, 2);
      }
    }
    this.kraken.update(step, this.time, this.sub.position, this.reducedMotion);
    if (this.kraken.state === "grab") {
      if (!this.krakenGrabHeld) {
        // Transisi reach->grab: kunci anchor, bunyi & instruksi lolos yang benar.
        this.krakenGrabHeld = true;
        this.krakenAnchor.copy(this.sub.position);
        this.audio.krakenGrab();
        this.hud.showBanner("DICENGKERAM!", "Tahan Shift / tombol BOOST atau tembak laser 3×!", true, 3000, 3);
        // Sesudah showBanner: banner reach yang barusan terantrekan ulang ikut terbuang.
        this.hud.removeQueuedBanner("KRAKEN mendekat!");
      }
      // Sub benar-benar ditahan di dekat anchor (bukan hanya goyangan kamera):
      // posisi ditarik lembut kembali & kecepatan diredam tiap step.
      this.sub.position.lerp(this.krakenAnchor, 1 - Math.exp(-8 * step));
      this.sub.velocity.multiplyScalar(Math.exp(-6 * step));
      this.shake = Math.max(this.shake, 0.22 + this.krakenStruggle * 0.25);
      if (this.input.boosting) this.krakenStruggle += step;
      else this.krakenStruggle = Math.max(0, this.krakenStruggle - step * 0.5);
      // Umpan balik progres: percikan di ujung lengan makin rapat seiring struggle.
      if (this.krakenStruggle > 0.05 && Math.random() < step * (2 + this.krakenStruggle * 8)) {
        this.effects.burst(this.kraken.tipPos, 0x67e8f9, 3, 1.4, 0.3, 0.11);
      }
      if (this.krakenStruggle >= 0.9) this.escapeKraken();
    } else if (this.krakenGrabHeld) {
      this.krakenGrabHeld = false;
    }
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
        if (f === this.favoriteFish) continue; // favorit tidak pernah diburu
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
        const king = this.kingPending;
        this.kingPending = false;
        this.predator.spawn(this.level, king);
        this.audio.alarm();
        this.audio.portalSpawn();
        this.hud.showBanner(
          king ? "KING GLOOP datang!" : "Predator datang!",
          king
            ? "Bos raksasa: makan sampai 3 ikan — kalahkan untuk pecahan egg terjamin!"
            : this.laserLevel > 0
              ? "Tembak dengan klik kanan / G"
              : "Jauhkan ikanmu — laser bisa dibeli di shop (6)",
          true,
          4200,
          2,
        );
      }
    }
    this.predator.update(step, this.time, this.reducedMotion);
  }

  private eatFish(fish: Fish): void {
    if (this.favoriteFish === fish) this.favoriteFish = null;
    if (this.goldenFish === fish) {
      this.goldenFish = null;
      this.goldenWarned = false;
    }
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
    const wasKing = this.predator.isKing;
    const bounty = Math.round((40 + this.level * 15) * (wasKing ? 4 : 1));
    this.stats.predatorsKilled++;
    if (wasKing) {
      this.stats.kingsKilled++;
      this.kingDefeatedLevel = this.level;
    }
    this.checkAchievements();
    // Pecahan egg: King selalu, predator biasa 50%.
    if (wasKing) this.addFragment();
    else if (Math.random() < 0.5) this.addFragment();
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
      wasKing ? "KING GLOOP TUMBANG!" : "Predator musnah!",
      firstKill
        ? `Coin bounty ${bounty} • Wadsworth bergabung!`
        : `Coin bounty ${bounty} berhamburan${wasKing ? " • Pecahan egg terjamin!" : ""}`,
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
    // Kraken yang mencengkeram sub ditembak dari jarak nol: 3 tembakan membebaskan.
    if (this.kraken.state === "grab") {
      this.krakenShots++;
      this.effects.showLaser(nose, this.kraken.tipPos, 0xc084fc);
      this.audio.hit();
      this.effects.burst(this.kraken.tipPos, 0xc084fc, 8, 2.2, 0.35, 0.13);
      if (this.krakenShots >= 3) this.escapeKraken();
      return;
    }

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
      const dmg = this.multishotCharges > 0 ? 2 : 1;
      if (this.multishotCharges > 0) this.multishotCharges--;
      if (this.predator.damage(dmg)) this.killPredator();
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
    if (coinTier(value) >= 3) {
      this.stats.diamonds++;
      this.audio.diamond();
      this.checkAchievements();
    } else {
      this.audio.coin(coinTier(value));
    }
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
    if (!this.eggReady || this.bonusOpen) return;
    this.eggReady = false;
    this.eggGroup.visible = false;
    const need = quotaForLevel(this.level);
    const bonus = levelBonus(this.level); // bonus level yang baru diselesaikan
    this.quotaCur = Math.max(0, this.quotaCur - need); // kelebihan coin terbawa
    this.level += 1;
    this.stats.eggs++;
    this.checkAchievements();
    const newTheme = themeIndexForLevel(this.level);
    const themeChanged = newTheme !== this.themeIdx;
    if (themeChanged) {
      this.themeIdx = newTheme;
      this.world.setTheme(newTheme);
    }
    if (this.level % 10 === 0) this.kingPending = true;
    this.coins += bonus;
    this.hud.pulseCoins();
    this.eggGroup.scale.setScalar(1);
    this.audio.levelUp();
    this.effects.burst(this.eggGroup.position, 0xfbbf24, 46, 5.5, 1.1, 0.2);
    const gifted = this.spawnFish("guppy", this.tmpV.set(0, 9, 0));
    if (gifted) this.effects.burst(gifted.position, 0xa5f3fc, 12, 2, 0.5, 0.14);
    const themeNote = themeChanged ? ` Tema baru: ${TANK_THEME_NAMES[newTheme]}!` : "";
    const prestigeNote = this.level >= 50 ? " PRESTIGE tersedia di HUD!" : "";
    this.hud.showBanner(
      `Level ${this.level}!`,
      (gifted ? `Bonus ${bonus} coin + 1 Guppy gratis` : `Bonus ${bonus} coin (tangki penuh: tanpa Guppy gratis)`) +
        themeNote +
        prestigeNote,
      false,
      4200,
      2,
    );
    this.sub.setUpgradeVisuals(this.foodLevel, this.engineLevel, this.laserLevel);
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
    if (!this.started || this.bonusOpen) return;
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
    if (!this.started || this.bonusOpen) return;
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
    if (!this.started || this.bonusOpen) return;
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
    this.sub.setUpgradeVisuals(this.foodLevel, this.engineLevel, this.laserLevel);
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
    s.fragments = this.eggFragments;
    s.ultrabait = this.ultrabaitCount;
    s.prestigeReady = this.level >= 50;
    s.prestigeArmed = this.level >= 50 && this.time - this.prestigeArmedAt <= 5;
    s.favoriteOn = this.favoriteFish !== null;
    const rawDepth = TANK.height - this.sub.position.y;
    s.depthM = Math.max(0, Math.round(rawDepth));
    // Tema berbaur halus menuju episode berikutnya seiring kuota terisi.
    // Langkah dibatasi ±0,02 per refresh dan mengejar target secara konvergen:
    // collect bernilai besar (diamond 200) tidak men-snap seluruh palet
    // dalam satu frame, melainkan berbaur ~3 detik.
    const blendTarget = this.eggReady
      ? 1
      : s.quotaNeed > 0
        ? THREE.MathUtils.clamp(this.quotaCur / s.quotaNeed, 0, 1)
        : 0;
    const blendIdxChanged = this.themeIdx !== this.lastThemeBlendIdx;
    const appliedBlend =
      this.lastThemeBlend < 0 || blendIdxChanged
        ? blendTarget
        : this.lastThemeBlend +
          THREE.MathUtils.clamp(blendTarget - this.lastThemeBlend, -0.02, 0.02);
    if (blendIdxChanged || appliedBlend !== this.lastThemeBlend) {
      this.lastThemeBlend = appliedBlend;
      this.lastThemeBlendIdx = this.themeIdx;
      this.world.setThemeBlend(this.themeIdx, appliedBlend);
      // setThemeBlend menulis intensitas dasar; terapkan lagi dim kedalaman
      // saat ini agar frame ini tidak berkedip terang tak ter-dim.
      this.world.applyDepthDim(THREE.MathUtils.clamp(rawDepth / TANK.height, 0, 1));
    }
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
    // Golden Guppy adalah pengunjung transien: tidak pernah masuk save,
    // supaya reload tidak mengubahnya menjadi ikan emas permanen gratis.
    const savedFish = this.fish.filter((f) => f !== this.goldenFish);
    const data: SaveData = {
      v: 1,
      coins: this.coins,
      level: this.level,
      quotaCur: this.quotaCur,
      foodLevel: this.foodLevel,
      engineLevel: this.engineLevel,
      laserLevel: this.laserLevel,
      fish: savedFish.map((f) => ({ kind: f.kindId, eaten: f.eaten, mutant: f.mutant })),
      eggReady: this.eggReady,
      wadsworth: this.wadsworthOwned,
      // Bonus yang belum dipilih harus bertahan dari reload: selama modal
      // pending/terbuka, save menulis 3 (rekonstruksi bonusPending saat load).
      eggFragments: this.bonusPending || this.bonusOpen ? 3 : this.eggFragments,
      beetoven: this.beetovenOwned,
      ultrabait: this.ultrabaitCount,
      multishotCharges: this.multishotCharges,
      stats: this.stats,
      achievements: [...this.unlockedAchievements],
      prestigeCount: this.prestigeCount,
      kingDefeatedLevel: this.kingDefeatedLevel,
      favoriteIndex: this.favoriteFish ? savedFish.indexOf(this.favoriteFish) : -1,
      bonusChoices: this.bonusPending || this.bonusOpen ? (this.bonusChoices ?? undefined) : undefined,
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
        if (entry.mutant > 0) fish.applyMutant(entry.mutant);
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
    this.eggFragments = p.eggFragments >= 3 ? 0 : p.eggFragments;
    this.bonusPending = p.eggFragments >= 3;
    this.bonusChoices = p.bonusChoices;
    this.beetovenOwned = p.beetoven;
    this.pets.setBeetovenVisible(p.beetoven);
    this.ultrabaitCount = p.ultrabait;
    this.multishotCharges = p.multishotCharges;
    this.stats = p.stats;
    this.unlockedAchievements = new Set(p.achievements);
    this.prestigeCount = p.prestigeCount;
    this.kingDefeatedLevel = p.kingDefeatedLevel;
    if (p.favoriteIndex >= 0 && p.favoriteIndex < this.fish.length) {
      this.favoriteFish = this.fish[p.favoriteIndex];
    }
    this.themeIdx = themeIndexForLevel(this.level);
    this.world.setTheme(this.themeIdx);
    // King hanya bila level kelipatan 10 ini belum dikalahkan (anti-farm reload).
    this.kingPending = this.level % 10 === 0 && this.level > this.kingDefeatedLevel;
    this.sub.setUpgradeVisuals(this.foodLevel, this.engineLevel, this.laserLevel);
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
    for (let pass = 0; pass < 4; pass++) {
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
      // Pass terakhir tanpa re-clamp: clamp di akhir bisa mendorong kamera
      // kembali ke dalam bola collider dekat dinding (temuan audit kontrol).
      if (pass < 3) {
        desired.x = THREE.MathUtils.clamp(desired.x, -(TANK.halfX - 0.3), TANK.halfX - 0.3);
        desired.y = THREE.MathUtils.clamp(desired.y, 0.5, TANK.height - 0.3);
        desired.z = THREE.MathUtils.clamp(desired.z, -(TANK.halfZ - 0.3), TANK.halfZ - 0.3);
      }
    }

    // Clamp lunak terakhir: boleh sedikit di luar kaca (1 unit) tapi tidak
    // pernah menembus lantai — kompromi antara di dalam batu vs di luar tangki.
    desired.x = THREE.MathUtils.clamp(desired.x, -(TANK.halfX + 1), TANK.halfX + 1);
    desired.y = THREE.MathUtils.clamp(desired.y, 0.5, TANK.height + 0.5);
    desired.z = THREE.MathUtils.clamp(desired.z, -(TANK.halfZ + 1), TANK.halfZ + 1);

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
