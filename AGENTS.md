# AGENTS.md — fish-slop-muse-ember1.1

Game web 3D **fishslop**: Insaniquarium-style fish feeding game, tapi pemain
mengendalikan submarine kecil dari sudut pandang third-person (di belakang
sub, gaya Subnautica) dan menjatuhkan makanan dari sub — bukan klik mouse
untuk memberi makan.

Folder ini juga **arena benchmark**: prompt permainan yang sama
(`prompt-3d-blender-harder.md`) dijalankan model bahasa apa pun, lalu
hasilnya dinilai dengan rubrik di `BENCHMARK.md`. Nama folder memakai nama
model yang menjalankannya (mis. `fish-slop-muse-ember1.1`).

## Aturan wajib

- **Hanya baca/tulis kode dari folder ini.** Jangan cari implementasi game
  sejenis di tempat lain dalam mesin. Referensi permainan asli (Insaniquarium)
  cukup dari deskripsi di `prompt-3d-blender-harder.md`.
- **Tanpa Blender, tanpa aset eksternal.** Laptop pemilik tidak kuat untuk
  Blender. Semua model 3D (submarine, ikan, predator, dekorasi tangki) wajib
  prosedural dari geometri Three.js di dalam kode. Jangan menambah file
  `.glb/.gltf`/tekstur eksternal, jangan menyarankan install Blender.
- **Jangan install package baru tanpa konfirmasi.** Stack: shell Vite +
  TypeScript strict + Three.js (bun), inti AI ikan Rust/WASM
  (`rust/fishslop-core`, tanpa dependensi eksternal) yang dipanggil batch
  dari `src/game/RustCore.ts`. Jangan menambah crate/package tanpa izin.
  ABI buffer Rust↔TS hanya diubah bersamaan di kedua sisi + test-nya.
- **Verifikasi sebelum selesai** (semua harus hijau):
  ```bash
  bun test            # logika TS murni + artefak WASM (tests/)
  cargo test --manifest-path rust/fishslop-core/Cargo.toml   # logika Rust native
  bunx tsc --noEmit   # typecheck strict
  bun run build       # production build (memakai artefak WASM ter-commit)
  bun run dev         # jalankan manual: http://localhost:5173
  ```
  Rebuild WASM paksa: `FORCE_WASM=1 bun run build:wasm`.
  Bila ragu soal perilaku visual, screenshot dengan browser headless dan
  periksa tidak ada error di console.
- Simpan progres pemain otomatis ke `localStorage` (key `fishslop-save-v1`).
  Perubahan state baru harus ikut tersimpan & bisa di-reset dari overlay awal.
  Satu tab aktif diasumsikan: tab lain yang menulis save memicu reload ke
  snapshot terbaru (listener `storage` di Game.ts) — jangan dua tab bermain.
- Komentar kode dalam Bahasa Indonesia, jelaskan "kenapa", bukan "apa".
  Nama file modul game `PascalCase` mengikuti tabel arsitektur di bawah
  (`main.ts`/`types.ts`/`style.css` lowercase), folder `kebab-case`,
  variabel/fungsi `camelCase`, komponen/tipe `PascalCase`,
  konstanta `UPPER_SNAKE_CASE`.

## Arsitektur

```text
src/
  main.ts            entry: buat Game, wiring overlay awal & reset save
  style.css          semua styling HUD/overlay (vanilla CSS, tanpa framework)
  game/
    types.ts         konstanta tangki, definisi ikan/upgrade, fungsi ekonomi
                     murni (fishCost, quotaForLevel, growthStage, ...) + test
    Game.ts          orkestrator: loop fixed-step 60Hz, state (coin/level/
                     upgrade), spawn ikan/predator/egg, kamera third-person,
                     laser, save/load, kolisi coin & telur
    Submarine.ts     model prosedural + controller: gerak relatif kamera,
                     boost, orientasi mengikuti kecepatan, propeller
    Fish.ts          model prosedural per jenis + AI: cari makanan, makan &
                     tumbuh (3 tahap), kabur dari predator, jatuhkan coin
    Predator.ts      "Gloop" angler: masuk dari atas, buru ikan terdekat,
                     makan 1 ikan lalu pergi, kena laser punya HP
    World.ts         tangki kaca, lantai pasir, batu/karang/rumput laut,
                     gelembung (InstancedMesh), plankton, sinar cahaya
    Effects.ts       pool pellet makanan, pool coin, beam laser, burst
                     partikel — semua reuse objek, tanpa alokasi per frame
    Input.ts         keyboard + pointer lock mouse + drag sentuh + tombol
                     sentuh; `justPressed` di-consume per key dan dibersihkan
                     penuh saat attract/pause/blur/hidden
    Audio.ts         efek suara synth WebAudio (tanpa file audio)
    Hud.ts           DOM HUD: coin, kuota level, shop, banner, tombol sentuh
    RustCore.ts      loader WASM inti AI Rust; gagal muat -> jalur TS di Fish
    Pets.ts          pet Stinky pengoleksi coin & Wadsworth penyambar petir
tests/
  economy.test.ts    test bun untuk fungsi murni di types.ts
  fish.test.ts       test bun: ikan makan/tumbuh, coin dewasa, kabur predator
  effects.test.ts    test bun: pool pellet/coin tidak gagal senyap
  save.test.ts       test bun: parser save (migrasi, korup, clamp, egg)
  rustcore.test.ts   test bun: artefak WASM Rust (instantiate + compute)
  predator.test.ts   test bun: state machine predator (damage/leave/HP per level)
  polish.test.ts     test bun: submarine clamp, predator gerak, burst pool
rust/fishslop-core/  crate Rust AI ikan -> public/wasm/fishslop-core.wasm
                     (scripts/build-wasm.sh; artefak ter-commit, 23 KB)
docs/                screenshot bukti benchmark (menu, gameplay, predator)

prompt-3d-blender-harder.md   prompt benchmark (sumber kebenaran request)
BENCHMARK.md                  pola Theo (t3.gg) + rubrik penilaian model
README.md                     cara main & menjalankan
```

Prinsip inti (`Game.ts`): **fixed timestep** akumulator 60 Hz, `dt` di-clamp,
semua pool efek reuse objek. Game harus tetap stabil pada tangki penuh
(maks 42 ikan + predator).

## Loop permainan (jangan diubah tanpa alasan kuat)

1. Pemain menggerakkan sub (WASD relatif kamera, Space naik, C turun,
   Shift boost), kamera orbit third-person via mouse (pointer lock),
   scroll = zoom.
2. Klik kiri / F = drop pellet dari bawah sub. Ikan mengejar, makan,
   tumbuh 3 tahap; ikan dewasa menjatuhkan coin berkala.
3. Coin tenggelam pelan; sentuh dengan sub untuk mengumpulkan.
   Coin dipakai untuk beli ikan (Guppy 80 / Neon Tetra 250 / Angelfish 600,
   harga naik per jenis), upgrade Food Dropper, Engine, Laser.
4. Predator muncul berkala: memangsa 1 ikan lalu pergi. Laser (klik kanan/G,
   setelah upgrade) punya damage; predator mati menjatuhkan coin bounty.
5. Coin terkumpul mencapai kuota level → golden egg muncul → sentuh egg
   (atau Enter) = naik level: bonus coin, predator lebih sering, kuota naik.
6. Bila semua ikan habis dan coin < harga Guppy, beri 1 Guppy gratis
   (rescue) supaya pemain tidak soft-lock.
7. Pet: Stinky (siput bawaan) mengumpulkan coin di lantai; Wadsworth
   (kuda laut petir penyerang, kini bawaan permanen termasuk save lama)
   menyambar predator otomatis. Predator masuk/keluar lewat portal
   horizontal di dekat permukaan tangki. Ikan naik level 1–5
   (`fishLevel`) yang memperbesar skala dan melipatgandakan coin.
8. Ikan dewasa beranak (`Fish.onBreed` → `Game.processBirths`): guppy
   ~15 dtk, tetra ~35 dtk, angel ~70 dtk (acak ±30%, hanya tahap dewasa,
   berhenti saat tangki penuh 42 ikan). Bayi sejenis induknya, tersimpan,
   dan harus makan untuk tumbuh. Ide lanjutan ada di `IDEAS.md`.

## Kontrol

| Aksi | Tetikus+keyboard | Sentuh |
|---|---|---|
| Berenang | W A S D (relatif kamera) | tombol arah di layar |
| Naik / turun | Space / C | tombol naik/turun |
| Boost | Shift | — |
| Lihat kamera | Mouse (pointer lock) | seret layar |
| Drop makanan | Klik kiri / F | tombol DROP |
| Laser | Klik kanan / G (setelah upgrade) | tombol LASER |
| Zoom kamera | Scroll | — |
| Ambil egg | Enter atau sentuh egg | sentuh egg |
| Beli dari shop | `1`–`7` (juga Numpad) | ketuk tombol shop |
| Pause | Esc (keluar pointer lock) | tombol bantu di HUD |
| Mute | M | tombol mute di HUD |

## Benchmark (untuk yang menjalankan prompt ini sebagai model)

1. Baca `prompt-3d-blender-harder.md` — itu request-nya. Abaikan kata
   "Blender" di dalamnya: pemilik menggantinya dengan model prosedural
   Three.js (lihat aturan di atas).
2. Kerjakan di folder ini sampai game benar-benar bisa dimainkan
   end-to-end (bukan mockup): drop food → ikan makan → coin → beli →
   predator → naik level.
3. Catat di `BENCHMARK.md`: model, waktu pengerjaan, skor per kriteria
   rubrik, dan screenshot/video bukti. Jujur — skor mengada-ada merusak
   nilai benchmark bagi pemilik.
4. Pola rujukan: Theo (t3.gg) — https://x.com/theo/status/2095751225283350624
   ("Install Blender → buka coding app → paste prompt → game muncul").
   Di sini langkah Blender diganti model prosedural; sisanya sama:
   sesederhana mungkin, hasilkan game utuh, bukan kerangka.

## Yang dilarang

- Menambah dependensi runtime di luar `three` tanpa izin.
- Memuat aset dari CDN/URL eksternal (game harus jalan offline setelah
  `bun install`).
- Mengubah file di `tests/` tanpa menjalankan `bun test` ulang.
- Menghapus save pemain diam-diam; reset hanya lewat tombol eksplisit.
- `any` di TypeScript, `console.log` debug tertinggal, TODO tanpa tindak lanjut.
