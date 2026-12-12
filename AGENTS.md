# AGENTS.md — FishSlop3D/muse-ember-1.1

Game web 3D Insaniquarium-style: pemain mengendalikan submarine third-person
(di belakang sub) dan menjatuhkan makanan dari sub. Folder ini juga arena
benchmark — prompt yang sama (`prompt-3d-blender-harder.md`) dijalankan
model lain lalu dinilai dengan rubrik di `BENCHMARK.md`. Folder kanonis:
`/home/neki/Dev/FishSlop3D/muse-ember-1.1` — subfolder model ini di arena
per-model `Dev/FishSlop3D/<model>/` (sejajar branch GitHub
`muse-ember-1.1` di repo `fishslop-3d`); hanya baca/tulis di sini.

## Aturan keras

- **Tanpa Blender, tanpa aset eksternal/CDN.** Semua model prosedural dari
  Three.js di kode. Laptop pemilik tidak kuat untuk Blender.
- **Tanpa package/crate baru** tanpa konfirmasi. Satu-satunya dependensi
  runtime: `three` (lihat `package.json`). Rust core tanpa dependensi eksternal.
- **Multi-bahasa berbasis bukti — dipilih model itu sendiri per skenario.**
  Tidak ada bahasa yang dimandatkan dari awal (bukan "harus Rust/Python/Go").
  Untuk SETIAP komponen/skenario (AI & simulasi, logika shop/ekonomi,
  efek/render, tooling dev, ML bila ada), model wajib: (1) **deliberasi
  swarm dulu** — spawn sub-agent swarm dari model yang sama, masing-masing
  mengevaluasi kandidat bahasa berbeda untuk skenario itu (kelebihan,
  risiko, kriteria ukur), lalu model utama mensintesis hasil diskusi
  mereka menjadi shortlist kandidat; (2) enumerasi kandidat bahasa yang
  toolchain-nya tersedia di mesin dan bisa jalan di konteks komponen itu
  (mis. WASM untuk runtime browser, Python hanya untuk tooling/offline),
  (3) benchmark workload yang sama di kandidat shortlist itu (kecepatan,
  ukuran artefak, startup; bila komponen tidak bisa dibenchmark langsung,
  nyatakan alasannya), (4) pilih yang tercepat/paling efisien untuk
  skenario itu — **angkalah penentunya, bukan suara swarm atau preferensi
  awal model** — dan catat ringkasan deliberasi + angka + alasannya di
  `BENCHMARK.md`. Bila tool sub-agent tidak tersedia di sesi itu,
  deliberasi ditulis sebagai matriks evaluasi kandidat tertulis di
  `BENCHMARK.md` sebelum memilih; benchmark tetap wajib sesudahnya.
  Hasil pilihan sesi ini (bukan mandat sesi lain): shell TypeScript +
  inti AI Rust/WASM 23 KB dengan fallback TS setara + `bench/` lintas
  bahasa + tooling Python. Bahasa yang kalah ukur di skenarionya tidak
  dipasang di runtime hanya demi label.
- Komentar kode Bahasa Indonesia, soal "kenapa". Tanpa `any`, `console.log`
  debug, atau TODO tak tertindaklanjuti.
- Jangan hapus save pemain diam-diam; reset hanya lewat tombol eksplisit di
  overlay awal. Jangan cari implementasi game sejenis di mesin ini —
  referensi Insaniquarium cukup dari prompt + `IDEAS.md`.

## Perintah (semua harus hijau sebelum selesai)

```bash
bun test                                   # semua test bun (tests/, 8 file)
bun test tests/ideas.test.ts               # satu file — pola yang sama untuk file lain
cargo test --manifest-path rust/fishslop-core/Cargo.toml
bunx tsc --noEmit                          # atau: bun run typecheck
bun run build                              # urutan: build:wasm -> tsc -> vite build
bun run dev                                # http://localhost:5173
cd bench/go-sim && go test ./...           # bench Go native (bukan runtime game)
python3 -B scripts/report.py               # laporan ukuran dist+tag utk BENCHMARK.md
```

- `bunfig.toml` mengunci pencarian test ke `tests/` (`root = "tests"`) dan
  `tsconfig.json` memakai `noEmit` — `bun test` polos tidak akan menyapu
  salinan di `dist/`/`bench/`, dan `tsc` polos tidak meng-emit ke `dist/`.

- `bun run build:wasm` memakai artefak WASM **ter-commit**
  (`public/wasm/fishslop-core.wasm`, 23 KB); rebuild paksa dari sumber Rust:
  `FORCE_WASM=1 bun run build:wasm`.
- Ragu soal visual: screenshot browser headless, pastikan 0 console error.
  Gotcha terverifikasi: **Brave/Brave Origin headless membekukan
  `requestAnimationFrame`** (permukaan tak digambar → HUD tak pernah
  ter-update di harness itu, bukan bug game). Untuk uji masuk-game pakai
  Chromium bersih, atau Brave + flag unthrottle (`--disable-backgrounding-
  occluded-windows --run-all-compositor-stages-before-draw` dst).
- Screenshot bukti benchmark tinggal di `docs/`.

## Arsitektur (yang tidak terlihat dari nama file)

- `src/game/Game.ts` — orkestrator: loop fixed-step 60 Hz (akumulator),
  state ekonomi, kamera, laser, save/load, dan semua sistem pusat
  (breeding queue, golden guppy, peristiwa tangki, kraken, favorit, bonus
  egg, peti gua, prestige). Hampir semua fitur baru bermuara di sini.
- `src/game/types.ts` — **sumber tunggal** konstanta & fungsi murni:
  `TANK`, kapasitas (42 ikan/160 pellet), `growthStage`/`fishLevel`,
  tema episode, `pickBonuses`, prestasi, dan `parseSaveData`.
- `src/game/Fish.ts` — model + AI ikan. Jalur utama memakai inti Rust/WASM
  batch per step (`RustCore.ts`); tersedia fallback TS setara bila WASM
  gagal muat — jangan buat perilaku yang hanya ada di satu jalur.
- `src/game/Predator.ts` — Gloop lewat portal; `spawn(level, king?)`
  (King Gloop: HP+12, skala 1,9, makan sampai 3 ikan, portal ×1,6).
- `src/game/Pets.ts` — Stinky (coin), Wadsworth (petir), Beetoven (pulsa
  musik → `onBeetovenPulse`). Callback di `PetContext` yang menerapkan efek.
- `src/game/Kraken.ts` — lengan kraken state machine
  (`startGrab/release/update`, `state`, `tipPos`); Game yang membaca
  `state === "grab"` dan menangani cara lolos (boost/laser).
- `src/game/World.ts` — tangki + `decorColliders` (dipakai kamera pull-in,
  sub, dan ikan) + tema episode (`setTheme`, `setThemeBlend` mengikuti
  progres kuota, `applyDepthDim` mengikuti kedalaman sub) + gua dan peti
  di dalamnya (`caveChestPos`, `setChestOpen`, `rattleChest`).
- `src/game/Effects.ts` — pool pellet/coin/beam/burst; `spawnPellet(…, ultra?)`,
  `setCurrent(x)` untuk arus, `zap(from,to,color)` untuk ikan psikis.
- `src/game/Submarine.ts` — controller kamera-relatif + tabrakan dekorasi +
  `setUpgradeVisuals(food,engine,laser)` (model berubah mengikuti upgrade).
- `src/game/Hud.ts` — semua DOM HUD/shop/banner/modal bonus dibangun di JS.
  Menambah field `HudState`/callback wajib diubah **bersama** di Game
  (`hudState` + objek callbacks) atau `tsc` gagal.
- `rust/fishslop-core` — AI ikan Rust→WASM. ABI (`FISH_STRIDE` dst.) hanya
  diubah bersamaan di `lib.rs`, `RustCore.ts`, `types.ts` + test-nya.

Prinsip: pool objek reuse, tanpa alokasi per frame di hot loop; game harus
stabil di tangki penuh. Urutan shop `1`–`6` berasal dari
`SHOP_ORDER`/`SHOP_DIGIT_KEYS` di types — jangan hardcode urutan di tempat
lain. Nomor `7` Wadsworth masih hardcode di tiga tempat (shortcut Game,
`<kbd>7</kbd>` Hud, teks overlay main) — ubah ketiganya bila nomornya berubah.

## Loop & state yang mudah salah

- Makan = `eaten` gigitan → `growthStage` (≥3 remaja, ≥8 dewasa) dan
  `fishLevel` 1–5 (≥3/8/20/40). Ukuran & coin dari situ; tersimpan via `eaten`.
- Ikan hanya membesar **karena makan** (bukan timer pasif). Dewasa beranak
  via `FishContext.onBreed` → Game **mengantrekan** lalu `processBirths()`
  setelah loop ikan selesai. Jangan spawn ikan di tengah iterasi `this.fish`.
- Save: `localStorage` key `fishslop-save-v1`. State persisten baru wajib
  lewat `parseSaveData` (sanitasi per-field di types) + `Game.save/loadSave`
  + test. Satu tab aktif: listener `storage` me-reload tab lain.
- Bonus egg: 3 pecahan → modal `Hud.showBonus` + `bonusOpen` menghentikan
  stepping (bukan `paused`). Pecahan dari predator mati (King selalu) dan
  Golden Guppy; pilihan dari `pickBonuses` (types) dan **dipersist**
  (`bonusChoices` di save) supaya reload tidak me-roll ulang.
- Peti gua: percobaan tiap 60–90 dtk oleh `rollChest` (types) — dua gerbang
  50/50 (terbuka? lalu berisi?), hadiah dari `Game.giveChestReward`.
  King anti-farm: `kingDefeatedLevel` tersimpan; spawn King hanya bila
  `level > kingDefeatedLevel`.
- Peristiwa tangki (timer di Game): Bloom = `FishContext.eatMult` 2;
  Red Tide = predator datang segera; Current = `Effects.setCurrent`;
  Quake = goyangan + batu jatuh milik Game (sementara jadi collider).
- Favorit (tombol V): ikan favorit dikecualikan dari target predator —
  jangan kembalikan ia ke daftar buruan di `updatePredator`.
- Pointer lock: gagal 2× → mode fallback drag-mouse (`lockFallback` +
  `input.mouseFallback`); lock yang kemudian sukses membersihkan keduanya
  agar pause Esc normal lagi. Shortcut shop diproses di `loop()` di luar
  gerbang pause agar tetap jalan; key utilitas (Q/H/V) ikut pola yang sama;
  ketiganya tetap digate `!bonusOpen`.

## UI

- Kontrol lengkap ada di `README.md` — jangan duplikasi manual di sini.
- Spacing <480px diatur blok `@media (max-width: 480px)` **kedua** di
  `style.css` (geometri dua-baris: hud-actions wrap, topbar/banner/egg-dir/
  shop digeser konsisten). Blok ≤480px pertama hanya berisi hal non-geometri
  — jangan tambah deklarasi top/flex-wrap/max-height di situ (akan mati
  tertimpa, pernah jadi temuan audit). Verifikasi tiap ubah layout dengan
  screenshot 320/360/390/430px.
- Mode foto (`photo-mode` di root HUD) menyembunyikan chrome **kecuali
  tombol Foto itu sendiri** (jalan keluar sentuh) — elemen baru di HUD
  harus ikut pola itu.
- Game harus terbaca tanpa pointer lock (fallback drag) dan di sentuh.

## Benchmark (menjalankan prompt ini sebagai model)

1. `prompt-3d-blender-harder.md` adalah request — abaikan kata "Blender"
   (diganti prosedural, lihat aturan keras). File itu harus tetap **murni
   22 baris** persis screenshot pemilik; jangan tambahkan anotasi di dalamnya.
2. Selesaikan game end-to-end (drop food → makan → coin → beli → predator →
   naik level), bukan mockup.
3. Catat di `BENCHMARK.md` apa adanya: skor hanya dari laporan auditor
   sungguhan, angka build dari `dist/` terakhir, snapshot via git tag.
   Skor mengada-ada merusak nilai benchmark bagi pemilik.
4. Peta fitur lanjutan ada di `IDEAS.md` (sudah diimplementasikan bertahap;
   cek sebelum mengusulkan/menambah fitur duplikat).

## Arena model baru (template salin)

Untuk model berikutnya tinggal salin file-file ini ke
`Dev/FishSlop3D/<model>/` lalu sesuaikan nama model + path kanonisnya:

- `prompt-3d-blender-harder.md` — **persis, tanpa diubah** (22 baris).
- `AGENTS.md` — aturan arena ini (multi-bahasa berbasis bukti, tanpa
  Blender/aset eksternal, perintah verifikasi); ganti judul, path
  kanonis, dan nama model di dua baris pertama.
- `BENCHMARK.md` — mulai dari rubrik kosongnya (7 grader + panel 12,
  gerbang teknis), **jangan** menyalin skor/riwayat model ini.
- `README.md` + `README.en.md` — format dwibahasa: pemilih bahasa di
  baris atas `English | Bahasa Indonesia` (kiri Inggris, kanan Indonesia,
  keduanya bisa diklik; tanpa ikon bendera), default Bahasa Indonesia.
- `.gitignore` — apa adanya.

Jangan salin `src/`, `docs/`, `bench/`, `scripts/report.py`, atau skor
apa pun dari folder model sebelumnya: setiap model mengerjakan prompt
yang sama **dari nol** dengan caranya sendiri, lalu branch-nya
(`<model>` di repo `fishslop-3d`) menjadi pembandingnya.
