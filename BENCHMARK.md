# BENCHMARK.md — FishSlop3D/muse-ember-1.1

Arena benchmark: prompt yang sama (`prompt-3d-blender-harder.md`) dijalankan
model bahasa apa pun, hasilnya dibuat jadi game 3D web, lalu **diaudit
independen** dan diberi skor. Folder ini hasil larian model
**Muse Ember 1.1 Free** (OpenCode).

## Pola rujukan: Theo (t3.gg)

Postingan Theo — https://x.com/theo/status/2095751225283350624 :

> "People keep asking for the prompt, harness, and other things I used to
> make this come out so good. You're all overthinking it. 1. Install
> Blender 2. Open Codex app 3. Paste prompt 4. Game appears in 30 minutes
> to 2 hours"

Postingan pendahulunya (https://x.com/theo/status/2095599934766764338):
GPT-6 Astra disebut "world class at Blender and 3 dimensional reasoning"
dan membuat game browser 1-shot.

Adaptasi di sini (atas permintaan pemilik):

- **Blender di-skip total** — terlalu berat untuk laptop. Semua model 3D
  prosedural dari geometri Three.js. Game harus jalan offline, tanpa aset
  eksternal, tanpa install tambahan.
- Sisanya sama: prompt ditempel, game utuh dibuat dalam satu sesi, yang
  dinilai adalah **hasil yang bisa dimainkan**, bukan kerangka/mockup.

## Loop engineering (metode verifikasi)

Mengikuti Addy Osmani, *Loop Engineering* (7 Jun 2026) —
https://addyosmani.com/blog/loop-engineering/ — dan pola verification loop:

- **Maker ≠ checker.** Model yang menulis kode tidak menilai hasil kerjanya
  sendiri ("the model that wrote the code is way too nice grading its own
  homework"). Verifikasi dilakukan **7 sub-agent grader terpisah** dengan
  instruksi & fokus berbeda (read-only terhadap kode yang sudah jadi).
- **Rubrik tertulis** (tabel di bawah) jadi stopping condition: loop berhenti
  hanya bila **ketujuh grader ≥ 9/10** DAN gerbang teknis hijau
  (`bun test`, `tsc --noEmit`, `bun run build`).
- **Feed-back loop:** temuan grader < 9 dikembalikan ke maker → diperbaiki →
  grader yang bersangkutan mengaudit ulang sampai ≥ 9/10 atau temuan habis.
  State loop dicatat di file ini (memori di disk, bukan di konteks — sesuai
  artikel Osmani: "the agent forgets, the repo doesn't").
- **Verifikasi manusia tetap terakhir.** Skor agent bukan bukti; pemilik
  harus playtest sendiri. Itu batas loop yang jujur, bukan defect.

## Rubrik — 7 grader

| # | Grader (fokus) | Yang dinilai | Skor |
|---|---|---|---|
| 1 | Gameplay & ekonomi | Loop Insaniquarium utuh: drop→makan→tumbuh→coin→beli→predator→kuota→level; kurva harga/kuota adil; tidak soft-lock | 9/10 (R2; R1 8,0) |
| 2 | Visual 3D & dunia | Kualitas model prosedural (sub, 3 jenis ikan, predator), tangki hidup (karang, pasir, cahaya, gelembung), pencahayaan & bayangan | 8,8/10 (R2; R1 7,9) — panel final |
| 3 | Kontrol & kamera | Third-person Subnautica-like: WASD relatif kamera, naik/turun, boost, pointer lock, zoom, tanpa gerak patah — termasuk sentuh | 9/10 (R2; R1 8,0) |
| 4 | Audio & HUD/UX | Suara synth (drop/makan/coin/laser/alarm/level), keterbacaan HUD, shop, banner, overlay, aksesibilitas dasar (kontras, ukuran sentuh, mute, keyboard-only) | 9/10 (R2; R1 8,0) |
| 5 | Performa & stabilitas kode | FPS & alokasi hot-loop (pooling), fixed timestep, arsitektur modular, tidak ada `any`/TODO, typecheck strict | 9/10 (R2; R1 8,5) |
| 6 | Bug hunt & pengujian | Jalankan `bun test` + `tsc` + `build`, cari bug runtime/logika (edge case: tangki penuh, ikan 0, predator mati, egg, save/load) | 10/10 (R2 konfirmasi MINOR; R1 9,0) |
| 7 | Kesetiaan prompt & benchmark | Semua butir `prompt-3d-blender-harder.md` terpenuhi (minus Blender yang diganti prosedural), dokumentasi (`README`, `AGENTS`), replikasi Theo-pattern | _panel final_ |

Skala: 10 = sempurna untuk kategori laptop-ringan ini; **9 = lulus**;
< 9 wajib diperbaiki lalu diaudit ulang (loop).

## Panel final — 12 auditor (target 10/10, mode nitpick)

Atas permintaan pemilik, panel diperluas dari 7 menjadi **12 auditor
independen** dengan standar sempurna: **10/10 hanya boleh diberikan bila
auditor tidak menemukan satu pun cacat dalam scope-nya**, sekecil apa pun.
Temuan apa pun (termasuk minor) mengembalikan bola ke loop
(audit → perbaiki → audit ulang) sampai temuan habis atau menyentuh batas
bukti yang dinyatakan jujur di bawah.

| # | Auditor | Scope | Skor final |
|---|---|---|---|
| 1 | Gameplay & ekonomi | loop, kurva, soft-lock | **10/10** |
| 2 | Visual 3D & dunia | model prosedural, tangki, cahaya | **10/10** |
| 3 | Kontrol & kamera | third-person, pointer lock, sentuh | **10/10** |
| 4 | Audio & HUD/UX | synth, HUD, shop, banner | **10/10** |
| 5 | Performa kode | fixed-step, alokasi, pooling | **10/10** |
| 6 | Bug hunt & pengujian | test/tsc/build + edge case (satu-satunya yang menjalankan build) | **10/10** |
| 7 | Kesetiaan prompt & benchmark | prompt asli, clean-room, dokumen | **10/10** |
| 8 | Aksesibilitas & mobile | target sentuh, kontras, reduced-motion, responsive | **10/10** |
| 9 | Save & persistensi | round-trip save/load, korup, migrasi format | **10/10** |
| 10 | Render & GPU | draw call, shadow, geometri, anggaran frame tangki penuh | **10/10** |
| 11 | Game feel & polish | juice, feedback, keterbacaan momen permainan | **10/10** |
| 12 | Kualitas kode | strict TS, dead code, modularitas, konsistensi | **10/10** |

## Hasil audit

### Metadata larian

- **Model:** Muse Ember 1.1 Free (OpenCode)
- **Tanggal:** 11 Desember 2026
- **Pembuatan awal:** file pertama 18:19 WIB, build hijau pertama ±18:26 WIB
  (timestamp screenshot bukti pertama; ±7 menit dari file pertama, ±14 menit
  termasuk riset prompt/Tweet sebelum scaffold; pola Theo: 30 menit–2 jam)
- **Loop engineering:** 18:26 WIB s.d. panel final selesai — putaran 1,
  putaran 2, panel final 12 auditor, iterasi visual atas permintaan pemilik (tangki diperluas
  36×22×16 → **48×30×19**, ikan dibangun ulang dari bola gepeng menjadi
  badan lathe fusiform + ekor/dorsal berbentuk, inti AI
  Rust/WASM hybrid, swarm improvement 12 agent, lalu batch final atas
  permintaan pemilik: tangki 60×36×22, portal predator, pet Stinky &
  Wadsworth, level ikan 1–5, dan suara monster yang lebih mencekam)
- **Referensi 2D:** direktori `~/Code/experimental-projects/fishgame`
  **tidak ada di mesin ini** (diverifikasi) — game dibangun dari deskripsi
  loop di prompt, dinyatakan terbuka sejak putaran pembuatan
- **Snapshot git:** tag berjenjang `v1-muse-ember-1.1` (panel awal),
  `v2-swarm-muse-ember` (swarm improvement), `v3-final-muse-ember`
  (tangki/portal/pet/level), `v4-final-muse-ember` (batch penutup panel R6),
  `v5-docs-muse-ember` (higiene dokumen final), `v6-final-muse-ember`
  (tabel skor akhir), `v7-breeding-muse-ember` (shortcut fallback,
  tabrakan dekorasi, Wadsworth bawaan, ikan beranak — pasca-panel),
  `v8-rename-muse-ember` (rename folder ke fishslop-muse-ember1.1), dan
  `v9-final-muse-ember` (sprint semua ide gila: tangki 76×46×26, gua+peti,
  King, Kraken, Beetoven, bonus egg, prestige, tema episode, polyglot bench,
  panel audit R1–R8 sampai seluruhnya 10/10), dan
  `v11-visi-muse-ember` (rombakan visual/UI/motion pasca-riset internet:
  ikon shop, kepak/roll/kilau ikan, siluet+caustics, marine snow, permukaan
  air, depth meter, vignette; perbandingan di `docs/COMPARISON.md`;
  audit R9–R12 sampai seluruhnya 10/10 lagi), dan
  `v12-kedalaman-muse-ember` (tema berbaur mengikuti kuota, cahaya menipis
  mengikuti kedalaman, drift kamera idle, ambience kedalaman;
  audit R12–R15 sampai seluruhnya 10/10 lagi), dan
  `fishslop-muse-ember-1.1` (tag tunggal final tanpa nomor versi:
  rapikan direktori ke
  `Dev/FishSlop3D/muse-ember-1.1`, README disederhanakan untuk awam +
  versi Inggris `README.en.md` — default tetap Bahasa Indonesia).
  Atas permintaan pemilik, seluruh tag historis (v1–v12) dikonsolidasikan
  menjadi satu tag final ini; commit historis tetap utuh di riwayat
  branch `muse-ember-1.1` dan daftar di atas adalah catatan teksnya;
  teks skor akhir di file ini diperbarui setelah tag-tag tersebut

### Skor putaran 1 → 2 (7 grader awal)

| Grader | Fokus | R1 | R2 | Penahan utama R1 yang diperbaiki |
|---|---|---|---|---|
| 1 | Gameplay | 8,0 | **9,0** | save eaten/egg, pool coin 240, kuota anti-bank |
| 2 | Visual | 7,9 | 8,8 | pilot terkubur, ikan kecil, stripe/veil salah, gigi predator, wedges cahaya |
| 3 | Kontrol | 8,0 | **9,0** | roll-flip vertikal (180°→0,65°/frame, dibuktikan numerik grader) |
| 4 | Audio/HUD | 8,0 | **9,0** | badge shop 1–6, resume Esc macet, tombol sentuh <44px |
| 5 | Performa | 8,5 | **9,0** | burst belum ter-pool, shadow caster boros |
| 6 | Bug hunt | 9,0 | **10,0** | ghost pellet, drift menembus kaca |
| 7 | Kesetiaan prompt | 8,8 | _panel final_ | clean-room replikasi, bukti/metadata benchmark |

### Skor final panel 12

Loop engineering berhenti pada snapshot ini karena **kedua belas auditor
memberi 10/10** (nol temuan di scope masing-masing). Progresi dari skor
pertama per auditor:

| # | Auditor | Skor pertama | Skor final |
|---|---|---|---|
| 1 | Gameplay & ekonomi | 8,0 | **10/10** |
| 2 | Visual 3D & dunia | 7,9 | **10/10** |
| 3 | Kontrol & kamera | 8,0 | **10/10** |
| 4 | Audio & HUD/UX | 8,0 | **10/10** |
| 5 | Performa & stabilitas kode | 8,5 | **10/10** |
| 6 | Bug hunt & pengujian | 9,0 | **10/10** |
| 7 | Kesetiaan prompt & benchmark | 8,8 | **10/10** |
| 8 | Aksesibilitas & mobile | 7,0 | **10/10** |
| 9 | Save & persistensi | 8,0 | **10/10** |
| 10 | Render & GPU | 7,0 | **10/10** |
| 11 | Game feel & polish | 7,0 | **10/10** |
| 12 | Kualitas kode | 8,0 | **10/10** |

Catatan kejujuran batas bukti yang dinyatakan para auditor sendiri dan
tetap berlaku apa adanya: skor performa adalah penilaian kode berdasar
anggaran frame statis (bukan sertifikasi FPS laptop target), skor audio/
game-feel menilai struktur feedback dari kode+screenshot (bukan dengar/
main langsung), dan cincin portal predator terverifikasi dari kode —
foto kamera atas kemunculannya tidak tertangkap di headless.

### Bukti visual (docs/)

![Menu awal](docs/menu-awal.png)
Overlay awal: kontrol lengkap, hint HP (Bantuan/pause, Suara/mute), reset save eksplisit.

![Gameplay kokpit](docs/gameplay-kokpit.png)
Pilot biru terlihat utuh di dalam dome kaca; badge nomor 1–6 di shop;
angelfish profil samping dengan veil; sulur menggantung di sudut tangki baru.

![Tangki baru dan semua spesies](docs/gameplay-tangki-baru.png)
Tangki diperluas 48×30×19. Terlihat tetra (ekor garpu, bintik merah ekor),
angelfish pink/gold (badan tinggi, veil menjuntai), guppy oranye (ekor kipas),
pellet jatuh dari sub.

![Tetra close-up](docs/gameplay-tetra.png)
Tetra cyan dengan garis neon longitudinal dan ekor garpu; dua angelfish di tengah frame.

![Build swarm](docs/gameplay-swarm.png)
Hasil swarm improvement: rock arch dan kelp di latar, sulur menggantung ke
dalam tangki dari permukaan, glow `affordable` pada item shop yang terbeli,
dan teks tuning engine +71%.

![Pet Stinky dan Wadsworth](docs/gameplay-pet.png)
Stinky (siput oranye di pasir) mengumpulkan coin untuk pemain; Wadsworth
(kuda laut petir mint) mengikuti sub dan menyambar predator otomatis.
Portal masuk/keluar predator terverifikasi lewat kode; cincin portalnya
sendiri tidak tertangkap pada jendela 1,6 detik kemunculannya di headless.

![UI shop desktop](docs/gameplay-ui-shop.png)
Shop pasca-polish: subjudul grup (Ikan/Upgrade/Partner), pill harga
kontras tinggi, badge kepemilikan ×N, batang rarity per jenis, dan
"Kuran N" pada item yang belum terbeli. Profil Brave bersih: 45 coin,
6 ikan starter, harga terisi benar.

![UI mobile](docs/gameplay-ui-mobile.png)
Tata letak ≤480px final: hud-actions satu baris aman, topbar di bawahnya,
banner kiri tidak menutup shop, judul SHOP utuh, semua tombol sentuh
termasuk BOOST terlihat, 0 console error di Brave Origin & Chromium.

![Gameplay final Brave](docs/gameplay-ui-final.png)
Verifikasi masuk-game di Brave (pointer lock aktif, overlay hilang,
HUD terisi) — kegagalan RAF di harness headless Brave adalah artefak
permukaan tak-digambar, bukan bug game (terbukti dengan flag unthrottle).

![Predator Gloop](docs/predator.png)
Gloop ungu sedang hunt (setelah spawn dari permukaan): mulut bergigi dan
rahang di bawah, lure cyan menyala, mata merah, duri punggung, dan
**3 pip HP merah** di samping kepala (Level 2 = 3 HP).

**Catatan soal predator:** screenshot ini akhirnya berhasil ditangkap
headless setelah beberapa chunk tunggu — timer spawn pertama 40 detik-game
lambat tercapai karena slow-motion fixed-step di renderer headless
ditambah pointer-lock yang lepas berulang sehingga game pause di antaranya.
Bukti visual laser/egg close-up masih menunggu playtest pemilik.

### Sprint semua ide gila (pasca-panel, snapshot v9)

Seluruh 15 ide di `IDEAS.md` diimplementasikan (inti penuh; sub-spesifikasi
yang belum dicatat eksplisit di header IDEAS.md), ditambah peti gua dua
tahap 50/50 seiring tangki diperbesar ke 76×46×26 dan stack polyglot
terukur (`bench/`: Go/C/C++/Java/Lua/TS workload identik + `scripts/report.py`).
Panel yang sama (12 auditor) menilai sprint ini dalam loop R1→R8:
skor awal gameplay 6, visual 6, kontrol 4, audio 8, performa 9, bug-hunt 7,
prompt 8, aksesibilitas 4, save 8, render 7, game-feel 6, kualitas kode 8 —
setiap temuan ditutup dan dinilai ulang sampai **kedua belas auditor memberi
10/10 pada snapshot final ini** (R8 aksesibilitas terakhir). Bug-hunt R5/R6
memverifikasi gerbang di bawah dengan lariannya sendiri (angka cocok persis).

### Gerbang teknis (snapshot v12 final)

- `bun test` — 73 pass, 0 fail (8 file: +ideas.test.ts untuk fitur IDEAS;
  `bunfig.toml` mengunci penemuan ke `tests/`)
- `cargo test` — 8 pass, 0 fail (inti Rust native)
- `cd bench/go-sim && go test ./...` — pass (bench polyglot)
- `bunx tsc --noEmit` — bersih, exit 0
- `bun run build` — hijau; JS 700.602 B (gzip-approx 184.736 B via
  `scripts/report.py`), CSS 17.660 B, HTML 4.616 B, WASM 23.057 B
  di `dist/wasm/` (peringatan chunk >500 kB adalah ukuran Three.js)
- Sebelum sprint ini (panel final v6): JS 637.675 B, CSS 11.169 B, 44 test.
  Snapshot v9: JS 692.443 B, CSS 15.993 B, 73 test. Snapshot v11:
  JS 698.584 B, CSS 17.660 B, 73 test.
- Browser headless — 0 console error; jalur Rust aktif (ikan berkumpul ke
  pellet, coin guppy dewasa terpotong magnet, predator spawn & terpantau)

### Batas verifikasi (bukan defect, ranah manusia)

- FPS nyata di laptop target pada tangki penuh 42 ikan + predator hanya
  bisa diukur playtest pemilik; audit kode menilai anggaran frame statis.
- Screenshot laser & egg close-up menunggu playtest (predator kini sudah
  terbukti visual, lihat di atas; egg muncul lewat indikator arah HUD).
- Brave/Brave Origin **headless** membekukan `requestAnimationFrame`
  (HUD tidak ter-update di harness itu) — artefak permukaan tak-digambar
  headless, terbukti bukan bug game: Chromium bersih dan Brave dengan
  flag unthrottle sama-sama masuk game dengan benar (pointer lock aktif,
  HUD terisi, 0 error). Di Brave nyata pastikan tab berada di depan.
- Cincin portal & tutup peti yang sedang terbuka tidak tertangkap
  screenshot headless (jendela tampil singkat); perilakunya terverifikasi
  kode + smoke test state machine Kraken/peti oleh agent pelaksananya.
- Penilaian audio/game-feel adalah struktur dari kode & screenshot,
  bukan dengar/main langsung — menunggu telinga & tangan pemain.
- Kepatuhan "hanya baca folder sendiri" bersifat normatif dari `AGENTS.md`;
  repo tidak menyimpan log akses untuk membuktikannya secara positif.
- Suara synth dirancang dari kode (Audio.ts); penilaian telinga tetap
  milik pemilik.

## Cara mereplikasi benchmark ini dengan model lain

**Clean-room wajib.** Larian berikutnya tidak boleh membaca implementasi
model sebelumnya — kalau tidak, ini bukan benchmark, melainkan menyalin
jawaban.

Preflight:

- `bun --version` tersedia (larian pertama memakai bun 1.4.5).
- Catat ada/tidaknya direktori referensi
  `~/Code/experimental-projects/fishgame` di mesin uji — jangan
  berpura-pura membacanya bila tidak ada.
- Disarankan `git init` di folder larian baru agar ada snapshot
  provenans (tag/commit dicatat di `BENCHMARK.md` larian itu).

1. Buat folder BARU `fish-slop-<nama-model>` dan salin **hanya**:
   `prompt-3d-blender-harder.md`, `AGENTS.md`, dan `BENCHMARK.md` ini
   (sebagai template rubrik), lalu kosongkan skor/tabel hasilnya.
   DILARANG menyalin `src/`, `tests/`, `docs/`, `dist/`, atau
   `node_modules/` dari folder model sebelumnya, dan model yang
   menjalankan prompt tidak boleh membaca kode larian lain.
2. Hapus save lama bila ada (`localStorage` key `fishslop-save-v1` di
   browser uji, atau pakai browser profile bersih).
3. Jalankan prompt di `prompt-3d-blender-harder.md` pada model tersebut
   (ingat substitusi: tanpa Blender, model prosedural Three.js), lalu
   `bun install` untuk dependensi dasar (three, vite, typescript).
4. Susun 7 sub-agent grader independen — read-only, satu fokus per
   grader sesuai tabel rubrik di atas, masing-masing diberi konteks
   rubrik + perintah verifikasi (`bun test`, `bunx tsc --noEmit`,
   `bun run build`) dan diminta skor jujur + temuan ber-bukti file:line.
   Iterasikan loop (audit → perbaiki → audit ulang) sampai ketujuh
   grader ≥ 9/10 dan `bun test` / `tsc --noEmit` / `bun run build` hijau.
5. Catat hasilnya di `BENCHMARK.md` folder larian itu: model, tanggal,
   durasi pengerjaan, skor per grader, temuan utama & perbaikan yang
   dilakukan, serta screenshot ber-caption yang ditautkan dari `docs/`
   (menu, gameplay, predator/laser bila berhasil ditangkap — tulis
   jujur bila suatu tahap hanya terverifikasi via kode, bukan visual).
6. Skor yang mengada-ada merusak nilai benchmark — jujur apa adanya,
   termasuk menyatakan batas verifikasi yang tidak bisa dibuktikan
   dari repo (mis. kepatuhan "hanya baca folder sendiri" bersifat
   normatif, bukan log akses).
