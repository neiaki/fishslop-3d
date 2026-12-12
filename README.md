# fishslop (folder: fishslop-muse-ember1.1)

Game web **3D** ala Insaniquarium, tapi kamu mengendalikan **submarine
third-person** di dalam tangki dan menjatuhkan makanan dari perut sub —
bukan klik untuk memberi makan. Ikanmu mengejar pellet, tumbuh besar,
menjatuhkan coin yang harus kamu pungut, lalu coinnya dipakai membeli ikan
baru dan upgrade. Secara berkala predator raksasa ("Gloop") datang memburu
ikanmu. Tangkinya lebar 76×46×26 dengan gua peti harta karun di dinding
kanan — cukup ruang untuk kawanan ikan besar berkeliaran.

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
| Ultrabait | `Q` (pellet emas dari stok bonus) | tombol Ultrabait di HUD |
| Jadikan ikan favorit | `V` (ikan terdekat dari sub: coin ×1,5, tak bisa dimakan predator) | tombol Favorit |
| Mode foto | `H` (sembunyikan HUD) | tombol Foto |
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
7. **Peti gua**: di gua batu pada dinding kanan tangki ada peti harta karun.
   Tiap 60–90 detik peti itu mencoba membuka dengan dua gerbang peluang:
   50% terbuka (gagal = hanya berguncang), lalu 50% berisi atau kosong.
   Isinya bisa emas, mutiara besar, pecahan egg, ikan gratis, Ultrabait,
   atau jackpot berlian — muncul di mulut gua untuk kamu pungut.
8. **Peristiwa & kejutan tangki**: tiap ±45–80 detik terjadi Plankton Bloom
   (tumbuh 2×), Red Tide (predator segera datang), Arus (pellet hanyut),
   atau Gempa (batu runtuh jadi rintangan sementara). **Golden Guppy**
   sesekali berenang melintas — sentuh dengan sub sebelum kabur untuk
   hujan coin + pecahan egg. **Kraken** bisa mencengkeram sub: tahan
   `Shift` ±1 detik atau tembak laser 3× untuk lolos. Angelfish LEGENDARY
   menyambar predator dari jauh (ikan psikis).
9. **Pecahan egg → bonus**: predator yang dikalahkan (King Gloop selalu)
   dan Golden Guppy menjatuhkan pecahan egg. Kumpulkan 3 → pilih satu
   bonus: Ultrabait ×3, Beetoven (pet musik yang menumbuhkan ikan di
   sekitar sub), Multishot ×10, atau jackpot 750 coin.
10. **Episode & Prestige**: tema tangki berganti tiap 10 level (Hutan Kelp →
    Karang Senja → Gua Biolume → Istana Dalam) dan **King Gloop** datang
    di level kelipatan 10. Di level 50 tombol PRESTIGE muncul: dua klik
    untuk lahir baru — level/coin/ikan/upgrade reset, koleksi, Beetoven,
    dan prestasi tetap, coin permanen +10% per prestige.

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
src/game/Pets.ts     pet Stinky, Wadsworth (petir), Beetoven (musik)
src/game/Kraken.ts   lengan kraken state machine (reach/grab/retreat)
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

## Multi-bahasa (polyglot) — apa dipakai di mana, dan kenapa

Bahasa dipilih per-domain berdasarkan pengukuran, bukan ditempel:

| Bahasa | Peran di proyek ini | Kenapa di situ |
|---|---|---|
| TypeScript | Shell game: render Three.js, UI, audio, state | Browser-native, ekosistem Three |
| Rust | Inti AI ikan di browser (WASM 23 KB) | Tercepat & terkecil untuk wasm di browser; tanpa GC pause |
| Go | Benchmark native (`bench/go-sim`) | Native 1,65× TS di luar browser, tapi WASM-nya ±2,5 MB (±110× Rust) — tidak layak runtime |
| C / C++ | Benchmark native (`bench/c-sim`, `bench/cpp-sim`) | Klaster tercepat native (±0,7–0,8 dtk), untuk data keputusan |
| Lua | Benchmark interpreter (`bench/lua-sim`) | ±50× native pada workload yang sama — bukti ia tidak untuk hot loop di sini |
| Java | Benchmark JVM (`bench/java-sim`) | Satu klaster native; checksum beda 0,010 dijelaskan di bench/README |
| Python | Tool laporan dev (`scripts/report.py`) | Cepat dibuat, stdlib saja, tidak membebani game |
| Bash | Build WASM (`scripts/build-wasm.sh`) | Sudah ada sejak awal |

Satu workload steering yang identik dijalankan di semua bench (native, JVM,
dan Lua interpreter — `bench/README.md` berisi angka nyatanya). C# tidak
dikerjakan karena mesin dev ini hanya punya runtime .NET tanpa SDK.
Zig/AssemblyScript/Dart tidak terinstall di mesin ini (Zig butuh paket
sistem, AssemblyScript butuh paket npm baru, Dart SDK absen) dan tidak ada
keunggulan terukur yang dijanjikan untuk runtime browser — lihat bagian
terakhir `bench/README.md`.

```bash
python3 -B scripts/report.py            # laporan ukuran artefak + tag (untuk BENCHMARK.md)
go test ./...                           # di bench/go-sim (perlu cd dulu)
gcc -O2 -o /tmp/sim bench/c-sim/sim.c -lm && /tmp/sim   # contoh bench C
lua bench/lua-sim/sim.lua               # bench Lua (pelan — memang itu hasilnya)
```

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
- **Brave (atau webview editor) terasa beku / tidak bisa masuk:** pastikan
  tab game berada di depan dan terfokus — browser membekukan
  `requestAnimationFrame` pada tab di belakang / panel webview yang
  tertutup, dan loop gamenya ikut berhenti sampai tab terlihat lagi.
  Lakukan hard-refresh (`Ctrl+Shift+R`) untuk membuang cache build lama,
  dan bila Brave menahan pointer lock, game otomatis beralih ke mode
  seret-mouse setelah dua kali penolakan (shortcut `1`–`7` tetap jalan).
