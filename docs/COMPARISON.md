# Perbandingan Visual Side-by-Side — fishslop vs Game Terbaik di Kelasnya

Riset internet (sumber dibuka langsung, bukan dari ingatan):

- **Subnautica — rendering air** (Game Developer):
  <https://www.gamedeveloper.com/design/how-i-subnautica-i-plunges-deeper-into-rendering-realistic-water>
  — cahaya matahari menipis mengikuti kedalaman, godrays volumetrik
  (raymarching dari shadow map), dan warna jenuh ala foto profesional
  (bukan biru pekat ala spektrum fisik).
- **Subnautica — HUD** (<https://wiki.subnautica.com/sn/HUD>): ikon
  minimal + angka persis saat PDA dibuka; depth meter di permukaan 0 m.
- **Redesain UI Insaniquarium Deluxe** (<http://redo.btudesign.com/insaniquariumdeluxe/>):
  shop **tidak boleh disembunyikan** di balik klik tambahan (aliran
  klik-cepat memberi makan & memungut tidak boleh terputus), hierarki
  tipografi per peran (display bold untuk judul/tombol, angka khusus
  currency), dan layout widescreen yang mengisi layar modern.

## Tabel perbandingan

| Dimensi | Insaniquarium Deluxe (2D) | Subnautica (AAA 3D) | fishslop (kita) |
|---|---|---|---|
| Air & cahaya | Latar biru datar + sprite | Volumetrik, godrays sejati, absorpsi kedalaman | God-ray bidang aditif + fog + siluet dinding belakang + caustics bergradien + marine snow + permukaan terang dari bawah (v11) |
| Warna | Cerah, kontras tinggi | Jenuh ala foto (filter merah) | Jenuh per tema episode; belum ada grading pass khusus — celah sadar |
| Ikan | Sprite 2D + animasi makan | Model 3D rigged halus | Model prosedural: wag ekor, kepak pektoral, body roll, kilau, bintik/veil/stripe per jenis, mutan emas/rainbow |
| Lingkungan | Satu tangki layar penuh | Dunia terbuka raksasa | Tangki 76×46×26: gua peti, arch, karang/rumput/kelp merged, plankton |
| HUD | Coin + kuota menonjol | Ikon minimal O₂/health + kedalaman | Coin besar emas, kuota dengan milestone, pecahan, food-ready glow, **kedalaman meter** (v11, layar ≥1024px) |
| Shop | Selalu terlihat, klik cepat | Tidak ada shop (crafting) | Selalu terlihat: ikon SVG per jenis, rarity, pill harga tabular, "Kurang N", grup berlabel, panel menyala saat mampu beli |
| Angka currency | Terbaca besar | — | `tabular-nums` sejak v11 (tidak bergeser saat berubah) |
| Motion kamera | Statis (klik) | Third-person berenang | Third-person halus (lerp), FOV kick saat boost, goyangan kraken, drag-fallback |

## Celah yang ditutup di v11 (dari riset ini)

1. **Marine snow** — partikel melayang di seluruh tangki (isyarat
   kedalaman ala Subnautica), diam saat reduced-motion.
2. **Permukaan air dari bawah** — bidang terang aditif di permukaan
   tangki; terlihat saat kamera/sub menengadah.
3. **Depth meter** di topbar (pola HUD Subnautica), disembunyikan di
   layar sempit agar topbar tidak bertambah baris.
4. **Vignette sinematik** screen-space (gelap lembut di tepi layar).
5. **Angka tabular** untuk currency/statistik (pelajaran tipografi
   redesain Insaniquarium).

## Celah yang tetap dinyatakan jujur

- Godrays kita bidang aditif, bukan volumetrik raymarching — diterima
  demi anggaran frame laptop.
- Tidak ada color-grading pass ala "filter merah foto profesional";
  kejenuhan diatur per tema episode.
- Animasi ikan prosedural tidak menandingi rigging animator profesional;
  gerakannya ditambal terus (flap/roll/kilau v10).
- Foto perbandingan langsung antar-game tidak disertakan (hak cipta);
  perbandingan di atas berbasis artikel & wiki yang dibuka langsung,
  plus screenshot game sendiri di `docs/`.
