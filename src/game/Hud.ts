import {
  BONUS_DEFS,
  FISH_KINDS,
  SHOP_ORDER,
  UPGRADES,
  fishCost,
  quotaForLevel,
  upgradeCost,
  type BonusId,
  type FishKindId,
  type UpgradeDef,
} from "./types";

interface HudCallbacks {
  onBuyFish: (kind: FishKindId) => void;
  onBuyUpgrade: (id: UpgradeDef["id"]) => void;
  onBuyWadsworth: () => void;
  onEgg: () => void;
  onMuteToggle: () => void;
  onHelp: () => void;
  onTouch: (key: string, down: boolean) => void;
  onBonusChoice: (id: BonusId) => void;
  onFavorite: () => void;
  onPhoto: () => void;
  onPrestige: () => void;
  onUltrabait: () => void;
}

export interface HudState {
  coins: number;
  level: number;
  quotaCur: number;
  quotaNeed: number;
  fishCount: number;
  counts: Record<FishKindId, number>;
  /** 0..1 kesiapan drop makanan (1 = siap). */
  foodFrac: number;
  foodLevel: number;
  engineLevel: number;
  laserLevel: number;
  eggReady: boolean;
  muted: boolean;
  /** Arah relatif egg terhadap kamera dalam derajat (0 = lurus depan), null bila egg terlihat/tidak siap. */
  eggDirDeg: number | null;
  wadsworthOwned: boolean;
  wadsworthCost: number;
  fragments: number;
  ultrabait: number;
  prestigeReady: boolean;
  prestigeArmed: boolean;
  favoriteOn: boolean;
  /** Kedalaman sub dalam meter dari permukaan (dibulatkan Game). */
  depthM: number;
}

interface BannerItem {
  main: string;
  sub: string;
  danger: boolean;
  durMs: number;
  priority: number;
}

/** Ikon SVG inline kartu shop: siluet prosedural per jenis, warna dari CSS
 *  (data-tier untuk ikan, cyan di CSS untuk upgrade). Tanpa aset eksternal. */
const FISH_ICONS: Record<FishKindId, string> = {
  // Guppy: badan lonjong dengan ekor kipas lebar di kiri.
  guppy: `<svg class="shop-item-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.2 8.2 2.6 5.2v13.6l4.6-3c-.5-1.2-.7-2.5-.7-3.8s.2-2.6.7-3.8Z" fill="currentColor"/><path d="M8.4 6.2c2.9-1.3 6.1-1 8.8.7 1.8 1.1 3.3 2.8 4.5 5.1-1.2 2.3-2.7 4-4.5 5.1-2.7 1.7-5.9 2-8.8.7-2.2-1.2-3.6-3.3-3.6-5.8s1.4-4.6 3.6-5.8Z" fill="currentColor"/><circle cx="17.7" cy="10.8" r="1.15" fill="#062a3a"/></svg>`,
  // Tetra: badan ramping dengan ekor garpu bercelah di tengah.
  tetra: `<svg class="shop-item-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 9.3 2.4 6.4v4.3h2.8v2.6H2.4v4.3L7 14.7c-.4-.9-.6-1.8-.6-2.7s.2-1.8.6-2.7Z" fill="currentColor"/><path d="M8.6 8.6c2.7-1.1 5.8-.9 8.5.6 1.6.9 3 1.9 4.1 2.8-1.1.9-2.5 1.9-4.1 2.8-2.7 1.5-5.8 1.7-8.5.6-1.5-.8-2.4-2-2.4-3.4s.9-2.6 2.4-3.4Z" fill="currentColor"/><circle cx="17.9" cy="11" r="1" fill="#062a3a"/></svg>`,
  // Angel: badan cakram tinggi dengan veil panjang menjuntai ke bawah.
  angel: `<svg class="shop-item-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.4 14.2 3.7 21h2.5l1.6-4.8c-.6-.6-1.1-1.3-1.4-2ZM9.3 17.6l-1.8 3.6h2.3l1.2-2.8c-.6-.2-1.2-.5-1.7-.8Z" fill="currentColor" opacity=".72"/><path d="M12 2.7c3.1 0 5.7 2 7 4.9.8 1.4 1.2 2.9 1.2 4.4s-.4 3-1.2 4.4c-1.3 2.9-3.9 4.9-7 4.9-2.5 0-4.7-1.2-6.1-3.2-.7-1.1-1.2-2.4-1.5-3.8-.2-.8-.2-1.6 0-2.6.3-1.4.8-2.7 1.5-3.8C7.3 3.9 9.5 2.7 12 2.7Z" fill="currentColor"/><circle cx="16.1" cy="10.4" r="1.1" fill="#062a3a"/></svg>`,
};

/** Petir dipakai kartu Engine dan pet Wadsworth. */
const LIGHTNING_ICON = `<svg class="upgrade-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M13.2 2.4 4.6 13.8h6L9.2 21.6l8.6-11.4h-6Z" fill="currentColor"/></svg>`;

/** Ikon kecil upgrade di baris nama; warna diatur CSS (.upgrade-icon). */
const UPGRADE_ICONS: Record<UpgradeDef["id"], string> = {
  // Food: tetesan pellet.
  food: `<svg class="upgrade-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.8c3.1 4.3 6.2 7.9 6.2 11.4a6.2 6.2 0 1 1-12.4 0C5.8 10.7 8.9 7.1 12 2.8Z" fill="currentColor"/><circle cx="10" cy="14.9" r="1.4" fill="#062a3a" opacity=".55"/></svg>`,
  engine: LIGHTNING_ICON,
  // Laser: crosshair/target.
  laser: `<svg class="upgrade-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/></g><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>`,
};

/** HUD DOM murni: topbar statistik, shop, banner, kontrol sentuh. */
export class Hud {
  private coinsEl: HTMLElement;
  private coinsStatEl: HTMLElement;
  private levelEl: HTMLElement;
  private quotaTextEl: HTMLElement;
  private quotaFillEl: HTMLElement;
  private quotaStatEl: HTMLElement;
  private quotaMilestoneTimer = 0;
  private fishEl: HTMLElement;
  private fragEl: HTMLElement;
  private foodFillEl: HTMLElement;
  private foodStatEl: HTMLElement;
  private depthEl: HTMLElement;
  private eggBtn: HTMLButtonElement;
  private ultraBtn: HTMLButtonElement;
  private ultraLabelEl: HTMLElement;
  private favBtn: HTMLButtonElement;
  private photoBtn: HTMLButtonElement;
  private prestigeBtn: HTMLButtonElement;
  private bonusOverlayEl: HTMLElement;
  private bonusCardsEl: HTMLElement;
  private shopEl: HTMLElement;
  private rootEl: HTMLElement;
  private cb: HudCallbacks;
  private muteBtn: HTMLButtonElement;
  private bannerEl: HTMLElement;
  private bannerMainEl: HTMLElement;
  private bannerSubEl: HTMLElement;
  private bannerTimer = 0;
  private bannerTimerStartedAt = 0;
  private bannerDuration = 0;
  private bannerPausedRemaining = -1;
  private currentPriority = 0;
  private currentItem: BannerItem | null = null;
  private bannerQueue: BannerItem[] = [];
  private quotaBarEl: HTMLElement;
  private foodBarEl: HTMLElement;
  private eggDirEl: HTMLElement;
  private eggArrowEl: HTMLElement;

  private fishBtns = new Map<FishKindId, { btn: HTMLButtonElement; cost: HTMLElement; need: HTMLElement; owned: HTMLElement }>();
  private upgradeBtns = new Map<UpgradeDef["id"], { btn: HTMLButtonElement; cost: HTMLElement; need: HTMLElement; desc: HTMLElement; name: HTMLElement }>();
  private petBtn: HTMLButtonElement | null = null;
  private petCostEl: HTMLElement | null = null;
  private petNeedEl: HTMLElement | null = null;

  private lastCoins = -1;
  private lastLevel = -1;
  private lastQuotaCur = -1;
  private lastQuotaNeed = -1;
  /** Frac kuota terakhir; -1 = belum pernah dilihat (frame pertama hanya kalibrasi). */
  private lastQuotaFrac = -1;
  private lastFish = -1;
  private lastEgg = false;
  private lastMuted = false;
  private lastFragments = -1;
  private lastUltrabait = -1;
  private lastPrestigeReady = false;
  private lastPrestigeArmed = false;
  private lastFavoriteOn = false;
  private lastFoodPct = -1;
  private lastDepth = -1;
  private lastShopKey = "";
  /** Elemen terfokus sebelum modal bonus; fokus dikembalikan setelah memilih. */
  private bonusReturnFocus: HTMLElement | null = null;

  constructor(root: HTMLElement, cb: HudCallbacks) {
    // Disimpan untuk setPhotoMode: root adalah #hud, kelas photo-mode hidup di sana.
    this.rootEl = root;
    this.cb = cb;
    root.innerHTML = `
      <div class="crosshair"></div>
      <div class="vignette" aria-hidden="true"></div>
      <div class="topbar">
        <div class="stat coins" id="statCoins">
          <span class="coin-icon"></span>
          <span class="value" id="coinsVal" aria-label="Jumlah coin">0</span>
        </div>
        <div class="stat quota" id="statQuota">
          <div class="row"><span class="label" id="levelLbl">Level 1</span><span class="label" id="quotaTxt">0/${quotaForLevel(1)}</span></div>
          <div class="quota-bar" id="quotaBar" role="progressbar" aria-label="Kemajuan kuota level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="quota-fill" id="quotaFill"></div></div>
        </div>
        <div class="stat"><span class="label">Ikan</span><span class="value" id="fishVal">0</span></div>
        <div class="stat"><span class="label">Pecahan</span><span class="value" id="fragVal">◆ 0/3</span></div>
        <div class="stat depth"><span class="label">Kedalaman</span><span class="value" id="depthVal">0m</span></div>
        <div class="stat foodcd">
          <span class="label">Makanan</span>
          <div class="foodcd-bar" id="foodBar" role="progressbar" aria-label="Kesiapan makanan" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><div class="foodcd-fill" id="foodFill"></div></div>
        </div>
      </div>
      <div class="hud-actions">
        <button class="icon-btn" id="eggBtn" type="button">Ambil Egg <span class="key-hint">(Enter)</span></button>
        <button class="icon-btn" id="ultraBtn" type="button"><span class="ultra-label">Ultrabait: 0</span> <span class="key-hint">(Q)</span></button>
        <button class="icon-btn" id="favBtn" type="button">★ Favorit <span class="key-hint">(V)</span></button>
        <button class="icon-btn" id="photoBtn" type="button" aria-pressed="false">Foto <span class="key-hint">(H)</span></button>
        <button class="icon-btn prestige-btn" id="prestigeBtn" type="button" style="display:none">PRESTIGE</button>
        <button class="icon-btn" id="muteBtn" type="button" aria-pressed="false">Suara: ON</button>
        <button class="icon-btn" id="helpBtn" type="button">Bantuan</button>
      </div>
      <div class="banner" id="banner" aria-live="polite" aria-atomic="true">
        <div class="main"></div>
        <div class="sub"></div>
      </div>
      <div class="egg-dir" id="eggDir" aria-hidden="true"><span id="eggArrow">&#8593;</span> EGG</div>
      <aside class="shop" id="shop" aria-label="Shop">
        <h2>Shop <span class="key-hint">· tombol 1–7</span></h2>
        <div id="shopFish"><h3 class="shop-group-title">Ikan</h3></div>
        <div id="shopUpgrades"><h3 class="shop-group-title">Upgrade</h3></div>
        <div id="shopPet"><h3 class="shop-group-title">Partner</h3></div>
      </aside>
      <div class="bonus-overlay" id="bonusOverlay" hidden><div class="bonus-panel" role="dialog" aria-modal="true" aria-label="Pilih bonus egg"><h2>Pilih Bonus Egg!</h2><p>3 pecahan egg terkumpul — pilih satu:</p><div class="bonus-cards" id="bonusCards"></div></div></div>
      <div class="touch-controls">
        <div class="touch-cluster dpad">
          <span></span><button class="touch-btn" data-touch="forward" type="button" aria-label="Maju">&#9650;</button><span></span>
          <button class="touch-btn" data-touch="left" type="button" aria-label="Kiri">&#9664;</button>
          <button class="touch-btn" data-touch="back" type="button" aria-label="Mundur">&#9660;</button>
          <button class="touch-btn" data-touch="right" type="button" aria-label="Kanan">&#9654;</button>
        </div>
        <div class="touch-cluster vertical">
          <button class="touch-btn small" data-touch="up" type="button" aria-label="Naik">NAIK</button>
          <button class="touch-btn small" data-touch="down" type="button" aria-label="Turun">TURUN</button>
        </div>
        <div class="touch-cluster actions">
          <button class="touch-btn small" data-touch="drop" type="button" aria-label="DROP — jatuhkan makanan">DROP</button>
          <button class="touch-btn small" data-touch="laser" type="button" aria-label="LASER — tembak laser">LASER</button>
          <button class="touch-btn small" data-touch="boost" type="button" aria-label="BOOST — dorong sub / lepas dari kraken">BOOST</button>
        </div>
      </div>
    `;

    const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector(sel) as T;
    this.coinsEl = $("#coinsVal");
    this.coinsStatEl = $("#statCoins");
    this.levelEl = $("#levelLbl");
    this.quotaTextEl = $("#quotaTxt");
    this.quotaFillEl = $("#quotaFill");
    this.quotaStatEl = $("#statQuota");
    this.fishEl = $("#fishVal");
    this.fragEl = $("#fragVal");
    this.foodFillEl = $("#foodFill");
    this.foodStatEl = $(".stat.foodcd");
    this.depthEl = $("#depthVal");
    this.eggBtn = $("#eggBtn") as HTMLButtonElement;
    this.ultraBtn = $("#ultraBtn") as HTMLButtonElement;
    this.ultraLabelEl = $("#ultraBtn .ultra-label");
    this.favBtn = $("#favBtn") as HTMLButtonElement;
    this.photoBtn = $("#photoBtn") as HTMLButtonElement;
    this.prestigeBtn = $("#prestigeBtn") as HTMLButtonElement;
    this.bonusOverlayEl = $("#bonusOverlay");
    this.bonusCardsEl = $("#bonusCards");
    this.shopEl = $("#shop");
    this.muteBtn = $("#muteBtn") as HTMLButtonElement;
    this.bannerEl = $("#banner");
    this.bannerMainEl = $("#banner .main");
    this.bannerSubEl = $("#banner .sub");
    this.quotaBarEl = $("#quotaBar");
    this.foodBarEl = $("#foodBar");
    this.eggDirEl = $("#eggDir");
    this.eggArrowEl = $("#eggArrow");
    // Label tombol egg adaptif: perangkat sentuh tidak punya tombol Enter.
    if (window.matchMedia("(pointer: coarse)").matches) {
      this.eggBtn.textContent = "Ambil Egg";
    }

    // Jebakan fokus modal bonus: Tab/Shift+Tab berputar hanya antar kartu;
    // klik backdrop (fokus yang jatuh ke body) mengembalikan fokus ke kartu.
    this.bonusOverlayEl.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const cards = [...this.bonusCardsEl.querySelectorAll<HTMLButtonElement>(".bonus-card")];
      if (cards.length === 0) return;
      const first = cards[0];
      const last = cards[cards.length - 1];
      const active = document.activeElement;
      const inside = cards.includes(active as HTMLButtonElement);
      if (e.shiftKey && (active === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    });
    // Klik di mana pun di overlay selain kartu (backdrop/panel) mengembalikan
    // fokus ke kartu pertama — klik panel juga menjatuhkan fokus ke body.
    this.bonusOverlayEl.addEventListener("click", (e) => {
      if (!(e.target as HTMLElement).closest(".bonus-card")) {
        this.bonusCardsEl.querySelector<HTMLButtonElement>(".bonus-card")?.focus();
      }
    });
    this.eggBtn.addEventListener("click", () => cb.onEgg());
    this.ultraBtn.addEventListener("click", () => cb.onUltrabait());
    this.favBtn.addEventListener("click", () => cb.onFavorite());
    this.photoBtn.addEventListener("click", () => cb.onPhoto());
    this.prestigeBtn.addEventListener("click", () => cb.onPrestige());
    this.muteBtn.addEventListener("click", () => cb.onMuteToggle());
    $("#helpBtn").addEventListener("click", () => cb.onHelp());

    // Tombol beli ikan.
    const fishWrap = $("#shopFish");
    (Object.keys(FISH_KINDS) as FishKindId[]).forEach((kind) => {
      const def = FISH_KINDS[kind];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shop-item";
      // data-tier memberi aksen rarity per jenis ikan lewat CSS (batang kiri kartu).
      btn.dataset.tier = kind;
      btn.innerHTML = `
        <span class="name"><kbd>${SHOP_ORDER.indexOf(kind) + 1}</kbd> ${FISH_ICONS[kind]} ${def.name} <span class="owned"></span></span>
        <span class="desc">${def.blurb}</span>
        <span class="cost"></span>
        <span class="need" aria-hidden="true"></span>`;
      btn.addEventListener("click", () => cb.onBuyFish(kind));
      fishWrap.appendChild(btn);
      this.fishBtns.set(kind, {
        btn,
        cost: btn.querySelector(".cost") as HTMLElement,
        need: btn.querySelector(".need") as HTMLElement,
        owned: btn.querySelector(".owned") as HTMLElement,
      });
    });

    // Tombol upgrade.
    const upWrap = $("#shopUpgrades");
    UPGRADES.forEach((def) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shop-item";
      btn.innerHTML = `
        <span class="name"><kbd>${SHOP_ORDER.indexOf(def.id) + 1}</kbd> ${UPGRADE_ICONS[def.id]} ${def.name}</span>
        <span class="desc"></span>
        <span class="cost"></span>
        <span class="need" aria-hidden="true"></span>`;
      btn.addEventListener("click", () => cb.onBuyUpgrade(def.id));
      upWrap.appendChild(btn);
      this.upgradeBtns.set(def.id, {
        btn,
        cost: btn.querySelector(".cost") as HTMLElement,
        need: btn.querySelector(".need") as HTMLElement,
        desc: btn.querySelector(".desc") as HTMLElement,
        name: btn.querySelector(".name") as HTMLElement,
      });
    });

    // Tombol pet Wadsworth (kuda laut penyambar, shortcut 7).
    const petWrap = $("#shopPet");
    const petBtn = document.createElement("button");
    petBtn.type = "button";
    petBtn.className = "shop-item";
    petBtn.innerHTML = `
        <span class="name"><kbd>7</kbd> ${LIGHTNING_ICON} Wadsworth</span>
        <span class="desc">Kuda laut petir menyambar predator otomatis</span>
        <span class="cost"></span>
        <span class="need" aria-hidden="true"></span>`;
    petBtn.addEventListener("click", () => cb.onBuyWadsworth());
    petWrap.appendChild(petBtn);
    this.petBtn = petBtn;
    this.petCostEl = petBtn.querySelector(".cost") as HTMLElement;
    this.petNeedEl = petBtn.querySelector(".need") as HTMLElement;

    // Tombol sentuh: tekan-lepas meng-set flag di Input lewat callback.
    root.querySelectorAll<HTMLButtonElement>("[data-touch]").forEach((btn) => {
      const key = btn.dataset.touch as string;
      const press = (e: Event) => {
        e.preventDefault();
        // Tangkap pointer agar geseran kecil jempol tidak melepas tombol.
        try {
          btn.setPointerCapture((e as PointerEvent).pointerId);
        } catch {
          // Pointer sudah lepas; handler up/cancel tetap membersihkan.
        }
        btn.classList.add("held");
        cb.onTouch(key, true);
      };
      const release = (e: Event) => {
        e.preventDefault();
        btn.classList.remove("held");
        cb.onTouch(key, false);
      };
      btn.addEventListener("pointerdown", press);
      btn.addEventListener("pointerup", release);
      btn.addEventListener("pointerleave", release);
      btn.addEventListener("pointercancel", release);
      btn.addEventListener("lostpointercapture", release);
      btn.addEventListener("contextmenu", (e) => e.preventDefault());
    });
  }

  /**
   * Banner berprioritas dengan antrean: danger=3, info penting=2, info=1.
   * Pesan berprioritas lebih tinggi menimpa yang tampil; yang lebih rendah
   * diantrekan (bukan dibuang) dan tampil setelahnya.
   */
  showBanner(main: string, sub = "", danger = false, durMs = 3400, priority?: number): void {
    // Pengaman lapis HUD: banner yang sama persis tidak ditampilkan ulang
    // saat masih tampil atau sudah ada di antrean (spam info sudah
    // diagregasi di Game; ini mencegah duplikat lolos ke antrean).
    // Dedupe hanya di pintu masuk ini — item yang tergeser oleh prioritas
    // lebih tinggi diantrekan ulang lewat enqueueBanner di displayBanner,
    // dan saat itu item tersebut masih currentItem, jadi cek currentItem
    // di enqueueBanner akan salah menolak dirinya sendiri.
    if (this.isDuplicateBanner(main, sub)) return;
    const prio = priority ?? (danger ? 3 : 1);
    if (this.bannerEl.classList.contains("show") && prio < this.currentPriority) {
      this.enqueueBanner({ main, sub, danger, durMs, priority: prio });
      return;
    }
    this.displayBanner({ main, sub, danger, durMs, priority: prio });
  }

  /** Duplikat persis berdasarkan main+sub, terhadap banner tampil maupun antrean. */
  private isDuplicateBanner(main: string, sub: string): boolean {
    if (
      this.currentItem &&
      this.bannerEl.classList.contains("show") &&
      this.currentItem.main === main &&
      this.currentItem.sub === sub
    ) {
      return true;
    }
    return this.bannerQueue.some((item) => item.main === main && item.sub === sub);
  }

  private enqueueBanner(item: BannerItem): void {
    this.bannerQueue.push(item);
    if (this.bannerQueue.length > 8) {
      let worst = 0;
      for (let i = 1; i < this.bannerQueue.length; i++) {
        if (this.bannerQueue[i].priority < this.bannerQueue[worst].priority) worst = i;
      }
      this.bannerQueue.splice(worst, 1);
    }
  }

  /** Buang item antrean dengan teks utama persis ini (mis. banner berakhir yang tak lagi relevan). */
  removeQueuedBanner(main: string): void {
    this.bannerQueue = this.bannerQueue.filter((b) => b.main !== main);
  }

  private displayBanner(item: BannerItem): void {
    // Item yang tergeser oleh prioritas SETARA atau lebih tinggi diantrekan
    // ulang, bukan dibuang senyap (mis. banner Prestige lalu prestasi terbuka).
    if (this.currentItem && this.bannerEl.classList.contains("show") && item.priority >= this.currentPriority) {
      this.enqueueBanner(this.currentItem);
    }
    this.currentPriority = item.priority;
    this.currentItem = item;
    this.bannerMainEl.textContent = item.main;
    this.bannerSubEl.textContent = item.sub;
    // aria-live STATIS "polite" dari markup: mengganti politeness di tick yang
    // sama dengan teks membuat pengumuman pertama memakai nilai sebelumnya —
    // lebih buruk daripada satu mode yang konsisten.
    this.bannerEl.classList.toggle("danger", item.danger);
    this.bannerEl.classList.add("show");
    window.clearTimeout(this.bannerTimer);
    this.bannerPausedRemaining = -1;
    this.bannerTimerStartedAt = performance.now();
    this.bannerDuration = item.durMs;
    this.bannerTimer = window.setTimeout(() => this.expireBanner(), item.durMs);
  }

  private expireBanner(): void {
    this.bannerEl.classList.remove("show");
    this.bannerMainEl.textContent = "";
    this.bannerSubEl.textContent = "";
    this.currentItem = null;
    this.currentPriority = 0;
    // Tampilkan item antrean berprioritas tertinggi berikutnya.
    if (this.bannerQueue.length > 0) {
      let best = 0;
      for (let i = 1; i < this.bannerQueue.length; i++) {
        if (this.bannerQueue[i].priority > this.bannerQueue[best].priority) best = i;
      }
      const next = this.bannerQueue.splice(best, 1)[0];
      this.displayBanner(next);
    }
  }

  /** Jeda timer banner (modal bonus terbuka): banner pemicu tidak hangus di balik modal. */
  pauseBanner(): void {
    if (this.bannerPausedRemaining >= 0 || !this.currentItem) return;
    window.clearTimeout(this.bannerTimer);
    this.bannerPausedRemaining = Math.max(0, this.bannerDuration - (performance.now() - this.bannerTimerStartedAt));
  }

  resumeBanner(): void {
    if (this.bannerPausedRemaining < 0) return;
    const remaining = this.bannerPausedRemaining;
    this.bannerPausedRemaining = -1;
    this.bannerTimerStartedAt = performance.now();
    this.bannerDuration = remaining;
    this.bannerTimer = window.setTimeout(() => this.expireBanner(), remaining);
  }

  pulseCoins(): void {
    this.coinsStatEl.classList.remove("pulse");
    void this.coinsStatEl.offsetWidth; // restart animasi CSS
    this.coinsStatEl.classList.add("pulse");
  }

  /** Glow sesaat stat kuota (kelas `milestone`, styling di CSS); lepas setelah ~600ms. */
  private triggerQuotaMilestone(): void {
    this.quotaStatEl.classList.remove("milestone");
    void this.quotaStatEl.offsetWidth; // restart animasi CSS bila milestone beruntun (50% -> 100%)
    this.quotaStatEl.classList.add("milestone");
    window.clearTimeout(this.quotaMilestoneTimer);
    this.quotaMilestoneTimer = window.setTimeout(() => {
      this.quotaStatEl.classList.remove("milestone");
    }, 600);
  }

  /** Tampilkan pilihan bonus egg; klik kartu menutup modal lalu memberi tahu Game. */
  showBonus(choices: BonusId[]): void {
    this.bonusCardsEl.replaceChildren(
      ...choices.map((id) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "bonus-card";
        btn.innerHTML = `<span class="bonus-card-name">${BONUS_DEFS[id].name}</span><span class="bonus-card-desc">${BONUS_DEFS[id].desc}</span>`;
        btn.addEventListener("click", () => {
          this.hideBonus();
          this.cb.onBonusChoice(id);
        });
        return btn;
      }),
    );
    this.bonusReturnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.bonusOverlayEl.hidden = false;
    // Fokus kartu pertama + jebakan Tab di dalam modal selama terbuka.
    this.bonusCardsEl.querySelector<HTMLButtonElement>(".bonus-card")?.focus();
  }

  hideBonus(): void {
    this.bonusOverlayEl.hidden = true;
    const back = this.bonusReturnFocus;
    this.bonusReturnFocus = null;
    if (back && document.contains(back)) back.focus();
  }

  /** Mode foto: CSS menyembunyikan semua chrome HUD saat kelas ini aktif di root. */
  setPhotoMode(on: boolean): void {
    this.rootEl.classList.toggle("photo-mode", on);
    this.photoBtn.setAttribute("aria-pressed", String(on));
  }

  update(s: HudState): void {
    if (s.coins !== this.lastCoins) {
      this.lastCoins = s.coins;
      this.coinsEl.textContent = String(s.coins);
    }
    if (s.level !== this.lastLevel) {
      this.lastLevel = s.level;
      this.levelEl.textContent = `Level ${s.level}`;
    }
    if (s.quotaCur !== this.lastQuotaCur || s.quotaNeed !== this.lastQuotaNeed) {
      this.lastQuotaCur = s.quotaCur;
      this.lastQuotaNeed = s.quotaNeed;
      this.quotaTextEl.textContent = `${Math.min(s.quotaCur, s.quotaNeed)}/${s.quotaNeed}`;
      const frac = s.quotaNeed > 0 ? Math.min(1, s.quotaCur / s.quotaNeed) : 0;
      this.quotaFillEl.style.width = `${frac * 100}%`;
      this.quotaFillEl.classList.toggle("full", frac >= 1);
      this.quotaBarEl.setAttribute("aria-valuenow", String(Math.round(frac * 100)));
      // Milestone hanya pada transisi naik melewati 50%/100%; frac turun
      // (mis. kuota reset naik level) mengkalibrasi ulang sehingga milestone
      // bisa terpicu lagi di level berikutnya. Frame pertama dilewati agar
      // save lama tidak langsung memicu milestone saat dimuat.
      const prevFrac = this.lastQuotaFrac;
      this.lastQuotaFrac = frac;
      if (
        prevFrac >= 0 &&
        ((prevFrac < 0.5 && frac >= 0.5) || (prevFrac < 1 && frac >= 1))
      ) {
        this.triggerQuotaMilestone();
      }
    }
    if (s.fishCount !== this.lastFish) {
      const prevFish = this.lastFish;
      this.lastFish = s.fishCount;
      this.fishEl.textContent = String(s.fishCount);
      // Pop hanya saat jumlah naik (ikan baru datang/dibeli), re-trigger
      // animasi seperti pulseCoins; frame pertama dan penurunan tidak memicu.
      if (prevFish >= 0 && s.fishCount > prevFish) {
        this.fishEl.classList.remove("pop");
        void this.fishEl.offsetWidth; // restart animasi CSS
        this.fishEl.classList.add("pop");
      }
    }
    if (s.depthM !== this.lastDepth) {
      this.lastDepth = s.depthM;
      this.depthEl.textContent = `${s.depthM}m`;
    }
    const foodPct = Math.round(Math.min(1, Math.max(0, s.foodFrac)) * 100);
    if (foodPct !== this.lastFoodPct) {
      this.lastFoodPct = foodPct;
      this.foodFillEl.style.width = `${foodPct}%`;
      this.foodBarEl.setAttribute("aria-valuenow", String(foodPct));
      // Glow emas statis di CSS saat makanan siap ditembak (foodPct penuh).
      this.foodStatEl.classList.toggle("ready", foodPct >= 100);
    }

    if (s.eggReady !== this.lastEgg) {
      this.lastEgg = s.eggReady;
      this.eggBtn.style.display = s.eggReady ? "block" : "none";
    }
    if (s.muted !== this.lastMuted) {
      this.lastMuted = s.muted;
      this.muteBtn.textContent = s.muted ? "Suara: OFF" : "Suara: ON";
      this.muteBtn.setAttribute("aria-pressed", String(s.muted));
    }

    if (s.eggDirDeg === null) {
      this.eggDirEl.style.display = "none";
    } else {
      this.eggDirEl.style.display = "flex";
      this.eggArrowEl.style.transform = `rotate(${Math.round(s.eggDirDeg)}deg)`;
    }

    // Pecahan/Ultrabait/Prestige di-refresh di sini, sebelum early-return
    // shopKey di bawah — nilainya bisa berubah tanpa coin/shop ikut berubah.
    if (s.fragments !== this.lastFragments) {
      this.lastFragments = s.fragments;
      this.fragEl.textContent = `◆ ${s.fragments}/3`;
    }
    if (s.ultrabait !== this.lastUltrabait) {
      this.lastUltrabait = s.ultrabait;
      // Hanya label dinamis yang diubah; span.key-hint (Q) statis tetap utuh
      // dan bisa disembunyikan CSS di perangkat sentuh.
      this.ultraLabelEl.textContent = `Ultrabait: ${s.ultrabait}`;
      this.ultraBtn.disabled = s.ultrabait === 0;
    }
    if (s.prestigeReady !== this.lastPrestigeReady) {
      this.lastPrestigeReady = s.prestigeReady;
      this.prestigeBtn.style.display = s.prestigeReady ? "inline-flex" : "none";
    }
    if (s.prestigeArmed !== this.lastPrestigeArmed) {
      this.lastPrestigeArmed = s.prestigeArmed;
      this.prestigeBtn.classList.toggle("armed", s.prestigeArmed);
      this.prestigeBtn.textContent = s.prestigeArmed ? "PRESTIGE?" : "PRESTIGE";
    }
    if (s.favoriteOn !== this.lastFavoriteOn) {
      this.lastFavoriteOn = s.favoriteOn;
      this.favBtn.classList.toggle("favorite-on", s.favoriteOn);
    }

    // Refresh harga & status tombol shop hanya bila hal yang mempengaruhinya berubah.
    const shopKey = `${s.coins}|${s.counts.guppy},${s.counts.tetra},${s.counts.angel}|${s.foodLevel},${s.engineLevel},${s.laserLevel}|${s.wadsworthOwned ? 1 : 0}`;
    if (shopKey === this.lastShopKey) return;
    this.lastShopKey = shopKey;
    // Panel shop menyala emas lembut bila ada yang bisa dibeli sekarang.
    let anyAffordable = false;
    for (const kind of Object.keys(FISH_KINDS) as FishKindId[]) {
      const entry = this.fishBtns.get(kind);
      if (!entry) continue;
      const cost = fishCost(kind, s.counts[kind]);
      entry.cost.textContent = `${cost} coin`;
      entry.owned.textContent = s.counts[kind] > 0 ? `×${s.counts[kind]}` : "";
      entry.btn.disabled = s.coins < cost;
      // Ikan tidak punya status MAX (harga selalu angka), jadi cukup cek coin.
      entry.btn.classList.toggle("affordable", s.coins >= cost);
      if (s.coins >= cost) anyAffordable = true;
      // Alasan tak mampu tampil eksplisit, bukan hanya tombol yang nonaktif.
      const shortfall = cost - s.coins;
      entry.need.textContent = shortfall > 0 ? `Kurang ${shortfall}` : "";
      if (shortfall > 0) {
        const ownedNote = s.counts[kind] > 0 ? `, dimiliki ×${s.counts[kind]}` : "";
        entry.btn.setAttribute(
          "aria-label",
          `${FISH_KINDS[kind].name}, ${FISH_KINDS[kind].blurb}${ownedNote}, harga ${cost} coin, kurang ${shortfall}`,
        );
      } else {
        entry.btn.removeAttribute("aria-label");
      }
    }

    const levelOf = (id: UpgradeDef["id"]) =>
      id === "food" ? s.foodLevel : id === "engine" ? s.engineLevel : s.laserLevel;
    for (const def of UPGRADES) {
      const entry = this.upgradeBtns.get(def.id);
      if (!entry) continue;
      const level = levelOf(def.id);
      const cost = upgradeCost(def.id, level);
      if (cost === null) {
        entry.cost.textContent = "MAX";
        entry.btn.disabled = true;
        entry.btn.classList.add("maxed");
        entry.btn.classList.remove("affordable");
        entry.need.textContent = "";
        entry.btn.removeAttribute("aria-label");
      } else {
        entry.cost.textContent = `${cost} coin — Lv${level} → ${level + 1}`;
        entry.btn.disabled = s.coins < cost;
        entry.btn.classList.remove("maxed");
        entry.btn.classList.toggle("affordable", s.coins >= cost);
        if (s.coins >= cost) anyAffordable = true;
        const shortfall = cost - s.coins;
        entry.need.textContent = shortfall > 0 ? `Kurang ${shortfall}` : "";
        if (shortfall > 0) {
          entry.btn.setAttribute(
            "aria-label",
            `${def.name}, ${def.describe(level)}, naik dari Lv${level} ke Lv${level + 1}, harga ${cost} coin, kurang ${shortfall}`,
          );
        } else {
          entry.btn.removeAttribute("aria-label");
        }
      }
      entry.desc.textContent = level === 0 && def.id === "laser" ? def.describe(0) : def.describe(level);
    }

    if (this.petBtn && this.petCostEl) {
      if (s.wadsworthOwned) {
        this.petCostEl.textContent = "Sudah bergabung";
        this.petBtn.disabled = true;
        this.petBtn.classList.remove("affordable");
        if (this.petNeedEl) this.petNeedEl.textContent = "";
        this.petBtn.removeAttribute("aria-label");
      } else {
        this.petCostEl.textContent = `${s.wadsworthCost} coin`;
        this.petBtn.disabled = s.coins < s.wadsworthCost;
        this.petBtn.classList.toggle("affordable", s.coins >= s.wadsworthCost);
        if (s.coins >= s.wadsworthCost) anyAffordable = true;
        const shortfall = s.wadsworthCost - s.coins;
        if (this.petNeedEl) this.petNeedEl.textContent = shortfall > 0 ? `Kurang ${shortfall}` : "";
        if (shortfall > 0) {
          this.petBtn.setAttribute(
            "aria-label",
            `Wadsworth, kuda laut petir menyambar predator otomatis, harga ${s.wadsworthCost} coin, kurang ${shortfall}`,
          );
        } else {
          this.petBtn.removeAttribute("aria-label");
        }
      }
    }
    this.shopEl.classList.toggle("has-affordable", anyAffordable);
  }
}
