// CSS dimuat render-blocking dari <link> di index.html (anti-FOUC);
// sengaja tidak di-import di sini agar tidak dobel.
import { Game } from "./game/Game";
import { ACHIEVEMENTS, SHOP_ORDER } from "./game/types";

const container = document.getElementById("game") as HTMLElement;
const overlay = document.getElementById("overlay") as HTMLElement;
const playBtn = document.getElementById("playBtn") as HTMLButtonElement;
const resetBtn = document.getElementById("resetBtn") as HTMLButtonElement;

const game = new Game(container);

// Teks urutan shop di overlay diturunkan dari SHOP_ORDER (sumber tunggal).
const SHOP_NAMES: Record<(typeof SHOP_ORDER)[number], string> = {
  guppy: "Guppy",
  tetra: "Tetra",
  angel: "Angel",
  food: "Food",
  engine: "Engine",
  laser: "Laser",
};
const shopOrderEl = document.getElementById("shopOrderText");
if (shopOrderEl) {
  shopOrderEl.textContent =
    SHOP_ORDER.map((a, i) => `${i + 1} ${SHOP_NAMES[a]}`).join(" · ") + " · 7 Wadsworth";
}

// Daftar prestasi diturunkan dari ACHIEVEMENTS + status Game, di-render ulang
// tiap overlay tampil agar prestasi baru dari sesi terakhir ikut terlihat.
function renderAchievements(): void {
  const listEl = document.getElementById("achievementsList");
  if (!listEl) return;
  const unlocked = new Set(game.getUnlockedAchievements());
  listEl.replaceChildren(
    ...ACHIEVEMENTS.map((a) => {
      const li = document.createElement("li");
      if (unlocked.has(a.id)) {
        li.textContent = `★ ${a.name} — ${a.desc}`;
      } else {
        li.textContent = `🔒 ${a.name} — ${a.desc}`;
        li.className = "locked";
      }
      return li;
    }),
  );
}

function showOverlay(resumeText: boolean): void {
  playBtn.textContent = resumeText ? "Lanjutkan bermain" : "Klik untuk bermain";
  overlay.classList.remove("hidden");
  // Fokus keyboard ke tombol utama; HUD di balik overlay dibuat inert agar
  // Tab tidak menyusuri tombol yang tak terlihat.
  const hudEl = document.getElementById("hud");
  if (hudEl) hudEl.inert = true;
  renderAchievements();
  requestAnimationFrame(() => playBtn.focus());
}

function hideOverlay(): void {
  overlay.classList.add("hidden");
  document.body.classList.add("started");
  const hudEl = document.getElementById("hud");
  if (hudEl) hudEl.inert = false;
  playBtn.blur();
}

playBtn.addEventListener("click", () => {
  document.body.classList.add("started");
  game.start();
  // Desktop: overlay hanya hilang setelah pointer lock berhasil (onLockChange).
  // Bila browser menolak sesaat, onLockFailed menampilkan overlay lagi untuk retry.
  if (game.isCoarsePointer || !game.lockSupported) hideOverlay();
});

// Pointer lock lepas (Esc) -> tampilkan overlay pause. Terkunci lagi -> sembunyikan.
game.onLockChange = (locked) => {
  if (!game.started) return;
  if (locked) hideOverlay();
  else if (!game.isCoarsePointer && !game.bonusOpen) showOverlay(true);
};

// Gagal kunci mouse (mis. klik terlalu cepat setelah Esc): tampilkan lagi
// overlay dengan teks retry — jangan biarkan pemain menatap layar beku.
game.onLockFailed = () => {
  if (!game.started || game.isCoarsePointer) return;
  if (game.lockFallbackActive) {
    // Lock dua kali ditolak (mis. webview editor): bermain tanpa lock via drag mouse.
    hideOverlay();
    return;
  }
  showOverlay(true);
  playBtn.textContent = "Klik lagi untuk bermain";
};

// Tombol Bantuan di HUD: di desktop keluar dari pointer lock (overlay muncul
// lewat onLockChange); di sentuh, pause manual dan tampilkan overlay.
game.onHelpRequest = () => {
  if (game.isCoarsePointer) {
    game.pauseTouch();
    showOverlay(true);
  } else if (document.pointerLockElement) {
    document.exitPointerLock();
  } else {
    showOverlay(true);
  }
};

resetBtn.addEventListener("click", () => {
  if (window.confirm("Hapus save fishslop dan mulai ulang dari awal?")) {
    game.resetSave();
  }
});

// Presentasi awal memakai jalur yang sama (inert HUD + fokus ke tombol main).
renderAchievements();
showOverlay(false);
