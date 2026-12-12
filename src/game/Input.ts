interface TouchState {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  drop: boolean;
  laser: boolean;
  boost: boolean;
}

/**
 * Input terpadu: keyboard + mouse pointer-lock + drag sentuh + tombol sentuh.
 * Game membaca lookDelta & wheel lewat consume*() supaya tidak ada delta
 * yang terpakai dua kali dalam satu frame.
 */
export class Input {
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private lookDX = 0;
  private lookDY = 0;
  private wheelSteps = 0;
  private dropHeld = false;
  private laserHeld = false;
  private lockedState = false;
  /** Dimatikan Game saat attract mode (menu) agar input pemain diabaikan. */
  enabled = true;
  /** Di-set Game saat pointer lock ditolak permanen (fallback drag-mouse):
   *  klik drop/laser dan wheel zoom tetap hidup tanpa lock. */
  mouseFallback = false;

  /** Bersihkan semua state sesaat (keys, justPressed, held, flag sentuh). */
  private resetTransient(): void {
    this.keys.clear();
    this.justPressed.clear();
    this.dropHeld = false;
    this.laserHeld = false;
    this.lookDX = 0;
    this.lookDY = 0;
    this.wheelSteps = 0;
    this.dragId = null;
    const t = this.touch;
    t.forward = false;
    t.back = false;
    t.left = false;
    t.right = false;
    t.up = false;
    t.down = false;
    t.drop = false;
    t.laser = false;
    t.boost = false;
  }

  /** Di-set oleh HUD dari tombol sentuh di layar. */
  touch: TouchState = {
    forward: false,
    back: false,
    left: false,
    right: false,
    up: false,
    down: false,
    drop: false,
    laser: false,
    boost: false,
  };

  private dragId: number | null = null;
  private dragSensitivity = 2.2;
  private lastDragX = 0;
  private lastDragY = 0;

  constructor(private canvas: HTMLElement) {
    window.addEventListener("keydown", (e) => {
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) this.justPressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.resetTransient());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.resetTransient();
    });

    document.addEventListener("pointerlockchange", () => {
      this.lockedState = document.pointerLockElement === this.canvas;
      document.body.classList.toggle("locked", this.lockedState);
      if (!this.lockedState) {
        this.dropHeld = false;
        this.laserHeld = false;
        // Jangan biarkan tombol yang ditekan saat pause tereksekusi saat resume.
        this.justPressed.clear();
      }
    });

    window.addEventListener("mousemove", (e) => {
      if (!this.lockedState) return;
      this.lookDX += e.movementX;
      this.lookDY += e.movementY;
    });

    canvas.addEventListener("mousedown", (e) => {
      if (!this.lockedState && !this.mouseFallback) return;
      if (e.button === 0) this.dropHeld = true;
      if (e.button === 2) this.laserHeld = true;
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.dropHeld = false;
      if (e.button === 2) this.laserHeld = false;
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (!this.lockedState && !this.mouseFallback) return;
        e.preventDefault();
        this.wheelSteps += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      },
      { passive: false },
    );

    // Drag untuk sentuh DAN fallback mouse tanpa pointer lock (mis. webview
    // editor yang menolak pointer lock): seret = lihat sekeliling.
    canvas.addEventListener("pointerdown", (e) => {
      if (this.lockedState) return;
      // Jari kedua tidak boleh membajak drag jari pertama.
      if (this.dragId !== null) return;
      this.dragId = e.pointerId;
      // Tangkap pointer ke canvas: lepas di luar elemen tetap mengakhiri drag.
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Capture tak tersedia di sebagian webview — listener window di bawah tetap membersihkan.
      }
      this.dragSensitivity = e.pointerType === "mouse" ? 1.4 : 2.2;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    });
    canvas.addEventListener("pointermove", (e) => {
      if (this.dragId !== e.pointerId) return;
      this.lookDX += (e.clientX - this.lastDragX) * this.dragSensitivity;
      this.lookDY += (e.clientY - this.lastDragY) * this.dragSensitivity;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    });
    const endDrag = (e: PointerEvent) => {
      if (this.dragId === e.pointerId) this.dragId = null;
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    // Jaring pengaman: lepas di atas HUD/luar canvas juga membersihkan dragId,
    // supaya pointer berikutnya tidak ditolak guard dragId selamanya.
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
  }

  isDown(code: string): boolean {
    return this.enabled && this.keys.has(code);
  }

  clearJustPressed(): void {
    this.justPressed.clear();
  }

  /** True sekali read untuk tombol yang baru ditekan frame ini. */
  consumeJustPressed(code: string): boolean {
    if (!this.justPressed.has(code)) return false;
    this.justPressed.delete(code);
    return true;
  }

  consumeLook(out: { dx: number; dy: number }): { dx: number; dy: number } {
    // Clamp akumulasi: gerak mouse saat RAF beku (tab background/headless)
    // tidak boleh menjadi lompatan kamera raksasa pada frame resume.
    out.dx = Math.max(-500, Math.min(500, this.lookDX));
    out.dy = Math.max(-500, Math.min(500, this.lookDY));
    this.lookDX = 0;
    this.lookDY = 0;
    return out;
  }

  consumeWheel(): number {
    // Ternormalisasi: ~120 unit delta penonton = 1 langkah zoom penuh, di-clamp.
    const w = Math.max(-3, Math.min(3, this.wheelSteps / 120));
    this.wheelSteps = 0;
    return w;
  }

  get boosting(): boolean {
    return this.enabled && (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.touch.boost);
  }

  get dropping(): boolean {
    return this.enabled && (this.dropHeld || this.keys.has("KeyF") || this.touch.drop);
  }

  get lasering(): boolean {
    return this.enabled && (this.laserHeld || this.keys.has("KeyG") || this.touch.laser);
  }
}
