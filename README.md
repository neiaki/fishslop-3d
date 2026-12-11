# fishslop (folder: fish-slop-muse-ember1.1)

Game web **3D** ala Insaniquarium, tapi kamu mengendalikan **submarine
third-person** di dalam tangki dan menjatuhkan makanan dari perut sub —
bukan klik untuk memberi makan. Ikanmu mengejar pellet, tumbuh besar,
menjatuhkan coin yang harus kamu pungut, lalu coinnya dipakai membeli ikan
baru dan upgrade. Secara berkala predator raksasa ("Gloop") datang memburu
ikanmu.

Dibangun dengan Vite + TypeScript + Three.js. Semua model 3D prosedural
dari kode — tanpa Blender, tanpa file aset, jalan offline setelah install,
dan ringan untuk laptop.

## Cara main

| Aksi | Kontrol |
|---|---|
| Berenang | `W` `A` `S` `D` (relatif arah kamera) |
| Naik / turun | `Space` / `C` |
| Boost | `Shift` |
| Kamera (third-person di belakang sub) | Mouse — klik "Klik untuk bermain" untuk mengunci mouse |
| Zoom kamera | `Scroll` |
| Drop makanan | Klik kiri atau `F` |
| Laser predator | Klik kanan atau `G` (setelah upgrade Laser) |
| Beli dari shop | Klik tombol shop (saat mouse bebas), atau `1`–`7` kapan saja |
| Ambil golden egg | Sentuh egg-nya atau tekan `Enter` saat kuota penuh |
| Pause | `Esc` |
| Mute | `M` atau tombol Suara di HUD |

Di HP: seret layar untuk melihat, pakai tombol di layar untuk bergerak,
naik/turun, drop, dan laser.

### Loop permainan

1. Drop pellet → ikan mengejar dan makan → tumbuh 3 tahap (kecil → remaja → dewasa).
   Ikan bayi selalu didahulukan pellet-nya; ikan dewasa mengalah.
2. Ikan dewasa beranak seperti Insaniquarium: guppy dewasa melahirkan bayi
   guppy kira-kira tiap 15 detik, tetra ~35 detik, angel ~70 detik (acak
   ±30%). Bayi muncul di badan induknya, ikut tersimpan, dan harus makan
   untuk tumbuh; tangki maksimal 42 ikan, jadi kelahiran berhenti sendiri
   saat tangki penuh.
3. Ikan dewasa menjatuhkan coin berkala. Sentuh coin dengan sub untuk memungutnya
   (ada efek magnet lemah saat sub dekat). Sub dan ikan menabrak batu,
   karang, dan dekorasi besar — tidak menembusnya.
3. Coin untuk beli ikan & upgrade:

   | Item | Harga awal | Efek |
   |---|---|---|
   | Guppy | 80 | Murah, coin 5, cepat beranak |
   | Neon Tetra | 250 | Gesit, coin 13 |
   | Angelfish | 600 | Besar, coin 32, lambat beranak |
   | Food Dropper Lv2/Lv3 | 150 / 400 | Drop 2–3 pellet; Lv3 pellet lebih besar (tumbuh lebih cepat) |
   | Engine Lv2/Lv3 | 200 / 450 | Sub lebih cepat & responsif |
   | Laser Lv1/Lv2 | 500 / 900 | Tembak predator (klik kanan / `G`) |
   | Wadsworth (pet) | bawaan | Kuda laut petir: menyambar predator otomatis. Selalu bersamamu sejak game baru (tombol `7` di shop hanya menyatakan ia sudah bergabung). Pet lain: Stinky (siput) selalu menemanimu mengumpulkan coin |

   Harga ikan naik 30% per ekor sejenis. Maksimal 42 ikan di tangki.
4. Predator Gloop muncul berkala **lewat portal** horizontal di dalam tangki
   dan memburu ikan terdekat. Ia makan 1 ikan lalu pergi lewat portal keluar.
   Laser melukai predator; predator mati menjatuhkan coin bounty.
5. Kumpulkan coin sampai kuota level terpenuhi → golden egg muncul →
   sentuh egg = naik level (bonus coin + 1 Guppy gratis, kuota & frekuensi
   predator naik).
6. Kalau semua ikan habis dan coin tidak cukup untuk Guppy, seekor Guppy
   penyelamat datang otomatis — kamu tidak akan soft-lock.

Progres tersimpan otomatis di browser (`localStorage` key `fishslop-save-v1`).
Tombol **"Hapus save & mulai ulang"** ada di layar awal.

## Menjalankan

Butuh [bun](https://bun.sh). Di folder ini:

```bash
bun install     # sekali saja
bun run dev     # development server -> http://localhost:5173
```

Perintah lain:

```bash
bun test            # test logika murni (tests/: ekonomi, ikan, save, pool, WASM)
cargo test --manifest-path rust/fishslop-core/Cargo.toml   # test inti Rust native
bunx tsc --noEmit   # typecheck TypeScript strict
bun run build       # production build ke dist/
bun run preview     # serve hasil build di http://localhost:4173
```

## Arsitektur singkat

```text
src/main.ts          entry + overlay awal/pause
src/style.css        styling HUD & overlay
src/game/types.ts    konstanta, definisi ikan/upgrade, ekonomi murni (+ test)
src/game/Game.ts     fixed-step loop 60Hz, state, kamera, laser, save/load
src/game/Submarine.ts model prosedural + controller third-person
src/game/Fish.ts     model + AI ikan (cari makan, tumbuh, kabur, drop coin)
src/game/Predator.ts Gloop: spawn, buru, makan, kena laser
src/game/World.ts    tangki, pasir, karang, rumput laut, gelembung instanced
src/game/Effects.ts  pool pellet, pool coin, beam laser, partikel
src/game/Input.ts    keyboard + pointer lock + sentuh
src/game/Audio.ts    suara synth WebAudio (tanpa file audio)
src/game/Hud.ts      DOM HUD: coin, kuota, shop, banner, tombol sentuh
src/game/RustCore.ts loader WASM inti AI Rust (fallback TS bila gagal muat)
rust/fishslop-core/  crate Rust: keputusan AI ikan batch per step -> WASM 23 KB
docs/                screenshot bukti benchmark (menu & gameplay)
```

Detail aturan pengembangannya ada di [`AGENTS.md`](AGENTS.md). Folder ini
adalah arena benchmark model — pola Theo + loop engineering (7 grader awal, panel final 12 auditor) ada di
[`BENCHMARK.md`](BENCHMARK.md), prompt aslinya di
[`prompt-3d-blender-harder.md`](prompt-3d-blender-harder.md). Peta jalan
fitur berikutnya (ide-ide gila ala Insaniquarium Deluxe) ada di
[`IDEAS.md`](IDEAS.md).

## Inti Rust/WASM (hybrid)

Keputusan AI ikan — cari pellet, kabur dari predator, berkeliaran,
soft-steering dinding — dihitung oleh crate Rust di `rust/fishslop-core`
dan dipanggil **batch sekali per step** dari TypeScript shell (rendering,
kamera, input, audio, HUD, ekonomi, dan save tetap di TS). Buffer
`f32` linear menjadi kontrak antar-bahasa; bila WASM gagal dimuat, `Fish`
memakai jalur TypeScript yang setara sehingga game tidak pernah mati
karena Rust.

```bash
bun run build:wasm        # memakai artefak ter-commit public/wasm/fishslop-core.wasm
FORCE_WASM=1 bun run build:wasm   # rebuild paksa dari sumber Rust (butuh target wasm32)
cargo test --manifest-path rust/fishslop-core/Cargo.toml
```

Build biasa (`bun run build`) sudah menjalankan `build:wasm` lebih dulu;
tanpa `FORCE_WASM=1` ia memakai artefak WASM yang ter-commit, jadi build
tetap sukses tanpa cargo. Rebuild paksa butuh rustup target
`wasm32-unknown-unknown` (sudah terinstall di mesin ini).

## Troubleshooting

- **Mouse tidak terkunci / kamera tidak bergerak:** klik tombol bermain dulu
  (browser hanya mengizinkan pointer lock dari klik). Kalau kamu baru saja
  menekan `Esc`, tunggu ~1 detik sebelum klik "Lanjutkan bermain" lagi —
  browser membatasi request pointer lock yang terlalu rapat. Bila browser /
  webview editor menolak pointer lock dua kali, game otomatis lanjut
  bermain tanpa lock: seret mouse untuk melihat sekeliling, dan shortcut
  shop `1`–`7` tetap berfungsi.
- **Tidak ada suara:** klik bermain dulu (browser memblokir audio sebelum
  interaksi). Cek tombol `Suara: ON/OFF` di kanan atas.
- **Save rusak / mau bersih:** tekan "Hapus save & mulai ulang" di layar awal.
