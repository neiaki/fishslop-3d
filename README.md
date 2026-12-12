# fishslop 3D

[English](README.en.md) | [Bahasa Indonesia](README.md)

Game browser 3D yang santai dan seru: kamu mengendarai **kapal selam kecil**,
memberi makan ikan-ikanmu, memanen coin dari mereka, lalu memakai coin itu
untuk membeli ikan baru dan upgrade. Sesekali monster raksasa datang memburu
ikanmu — kamu harus melawannya supaya kawananmu tetap aman.

Tidak perlu install apa-apa selain browser. Semua tampilan 3D dibuat dari
kode (tanpa file gambar/model eksternal), jadi game ini ringan dan bisa
dimainkan offline setelah dependensi terpasang.

## Cara Main

1. **Berenanglah** dengan tombol `W A S D`, naik dengan `Space`, turun
   dengan `C`. Gerakkan mouse untuk melihat sekeliling.
2. **Jatuhkan makanan** dengan klik kiri atau tombol `F`. Ikan akan
   mengejar dan memakannya, lalu tumbuh semakin besar.
3. **Pungut coin** yang dijatuhkan ikan dewasa dengan menyentuhnya memakai
   kapal selammu.
4. **Belanjakan coin** di panel shop (kanan bawah) untuk membeli ikan baru
   dan upgrade. Tombol angka `1`–`7` juga bisa dipakai.
5. **Kumpulkan coin sampai kuota level penuh**, sentuh golden egg yang
   muncul untuk naik level.
6. Hati-hati: **predator "Gloop"** muncul lewat portal dan memakan satu
   ikanmu, lalu pergi. Setelah upgrade Laser, kamu bisa menembaknya
   (klik kanan / `G`) sampai mati dan mendapatkan coin hadiah.

Progres tersimpan **otomatis** di browser. Kalau mau mulai dari nol, ada
tombol "Hapus save & mulai ulang" di layar awal.

Di HP, seret layar untuk melihat dan pakai tombol di layar untuk bergerak,
drop makanan, dan laser.

## Kontrol

| Aksi | Tombol |
|---|---|
| Berenang | `W` `A` `S` `D` |
| Naik / turun | `Space` / `C` |
| Lebih cepat | `Shift` |
| Lihat sekeliling | Mouse (klik "Klik untuk bermain" untuk mengunci mouse) |
| Zoom kamera | Scroll mouse |
| Jatuhkan makanan | Klik kiri atau `F` |
| Laser (setelah upgrade) | Klik kanan atau `G` |
| Beli dari shop | Klik tombol shop, atau angka `1`–`7` |
| Ultrabait (makanan spesial) | `Q` |
| Jadikan ikan favorit | `V` |
| Mode foto (sembunyikan HUD) | `H` |
| Ambil golden egg | Sentuh egg-nya, atau `Enter` |
| Pause | `Esc` |
| Suara on/off | `M` |

Kalau browser menolak mode mouse terkunci, game tetap bisa dimainkan:
seret mouse untuk melihat sekeliling.

## Fitur Utama

- **3 jenis ikan** — Guppy yang murah dan cepat beranak, Neon Tetra yang
  gesit, dan Angelfish yang besar dan bernilai. Ikan tumbuh dalam 3 tahap
  dan naik level sampai 5 ("LEGENDARY") makin sering makan.
- **Ikan beranak** — ikan dewasa melahirkan bayi yang akan tumbuh sendiri
  bila diberi makan.
- **3 teman hewan (pet)** — Stinky si siput memungut coin untukmu,
  Wadsworth si kuda laut petir menyambar predator, dan Beetoven si kuda
  laut musik menumbuhkan ikan di sekitarnya.
- **Peti harta karun di gua** — di gua batu dinding kanan ada peti yang
  mencoba membuka sendiri tiap 60–90 detik. Isinya bisa emas, mutiara,
  pecahan egg, ikan gratis, sampai jackpot berlian (atau kosong!).
- **Monster bos** — King Gloop raksasa datang tiap 10 level. Kalahkan dia
  untuk hadiah besar dan pecahan egg.
- **Kejutan tangki** — kadang ada plankton bloom (ikan tumbuh 2× cepat),
  arus kuat, gempa kecil, Guppy Emas yang bisa dikejar, dan kraken yang
  mencengkeram kapal selammu.
- **Tangki yang hidup** — tema tangki berganti tiap 10 level, dan di
  level 50 kamu bisa **Prestige**: mulai lagi dari awal dengan bonus
  coin permanen, sementara koleksi dan prestasi tetap aman.

## Cara Menjalankan

Butuh [bun](https://bun.sh). Di folder proyek ini (terminal):

```bash
bun install     # sekali saja
bun run dev     # lalu buka http://localhost:5173 di browser
```

Perintah lain yang berguna:

```bash
bun test            # jalankan semua tes otomatis
bun run build       # bangun versi produksi ke folder dist/
bun run preview     # jalankan hasil build di http://localhost:4173
```

## Tentang Folder & Repo Ini

- **Di laptop ini:** proyek ditaruh di `Dev/FishSlop3D/<nama-model>/` —
  folder ini adalah milik model **muse-ember-1.1**. Model lain nanti
  mendapat subfoldernya sendiri, jadi hasil tiap model bisa dibandingkan.
- **Di GitHub:** repo publik
  [fishslop-3d](https://github.com/neiaki/fishslop-3d) dengan branch
  bernama model yang sama — branch `muse-ember-1.1` adalah versi ini.

## Teknologi (Singkatnya)

TypeScript + Three.js untuk tampilan dan permainan, inti AI ikan dalam
bahasa Rust (di-compile ke WebAssembly agar cepat), plus benchmark
perbandingan bahasa di folder `bench/` dan tool laporan Python di
`scripts/report.py`. Detail skor audit ada di `BENCHMARK.md`, peta ide
ada di `IDEAS.md`, dan aturan pengembang ada di `AGENTS.md`.

## Troubleshooting

- **Layar terasa beku / tidak bisa masuk:** pastikan tab game berada di
  depan dan terfokus — browser membekukan animasi pada tab di belakang.
  Lalu tekan `Ctrl+Shift+R` untuk membuang cache lama.
- **Tidak ada suara:** klik tombol bermain dulu (browser memblokir suara
  sebelum ada klik), lalu cek tombol Suara di kanan atas.
- **Mau mulai dari nol:** tekan "Hapus save & mulai ulang" di layar awal.
