# Ide Gila — Peta Jalan fishslop Menjadi Matang

> **Status: inti seluruh Tier S/A/B sudah diimplementasikan** dalam sprint
> besar "semua ide gila", ditambah peti gua dua tahap 50/50 seiring tangki
> yang diperbesar ke 76×46×26. Sub-spesifikasi yang menyusul/belum
> (tercatat jujur, bukan disembunyikan): Ultrabait belum bisa dibeli di
> shop & tanpa cooldown; berlian L5 polos hanya dari angel (guppy/tetra L5 polos belum mencapai
> ambang 75 coin); King tanpa gelembung pengganggu & unlock dekorasi
> permanen; belum ada mode screensaver khusus (attract menu yang ada);
> tema episode mengubah cahaya, tint pasir/karang (belum siluet dekorasi
> khas); Red Tide memanggil satu predator lebih cepat (bukan dua); laser
> Lv2 belum menyebar visual; mode foto belum kamera bebas; favorit belum
> mengikuti/menggigil (hanya coin + kebal buruan). Daftar di bawah adalah
> catatan asal-usul ide; status per fitur mengikuti kode di `src/game/`.

Dokumen ide untuk sprint-sprint berikutnya. Semua ide sengaja ala
**Insaniquarium Deluxe** (itu memang DNA game ini), disesuaikan dengan
keunikan kita: pemain mengendarai submarine third-person, bukan klik
memberi makan. Yang sudah ada **tidak** diulang di sini:
portal predator, pet Stinky + Wadsworth, level ikan 1–5, Feeding Frenzy,
tabrakan dekorasi, shortcut shop `1`–`7` + fallback drag-mouse, dan
**ikan beranak** (guppy ~15 dtk, tetra ~35 dtk, angel ~70 dtk).

## Tier S — Sprint Berikutnya (paling menaikkan kedewasaan)

### 1. Egg Fragment & Pilih Bonus (sistem khas Deluxe)

Persis seperti aslinya: predator yang dikalahkan / golden guppy menjatuhkan
**pecahan egg**. Kumpulkan 3 pecahan → muncul layar "Pilih 1 dari 3 bonus":
misalnya Ultrabait, Beetoven, Multishot, atau coin jackpot. Ini memberi
game *meta-progression* selain kuota level yang sekarang linier — pemain
punya alasan mengejar predator, bukan hanya menghindarinya.

### 2. Ultrabait — pellet legendaris

Makanan spesial (bisa dibeli / dari bonus egg): pellet berkilau yang
dimakan satu ikan → ikan itu **langsung naik satu tahap tumbuh** dan
menjatuhkan coin besar. Sekali pakai, cooldown panjang. Mengubah keputusan
"siapa yang saya besarkan" jadi momen yang disengaja, bukan sekadar spam F.

### 3. Golden Guppy & Coin Berlian

Event acak langka: seekor **guppy emas** melintas (atau bayi hasil breeding
bermutasi emas 2%): tembak/sentuh dia dengan sub sebelum kabur keluar
tangki → hujan coin + 1 pecahan egg. Coin **berlian** super-langka jatuh
dari ikan LEGENDARY L5. Momen kejar-kejaran dengan sub terasa jauh lebih
hidup karena sub memang bisa bergerak — ini keunggulan format kita
dibanding klik aslinya.

### 4. King Gloop — bos tiap 10 level

Di level kelipatan 10, **King Gloop** raksasa masuk lewat portal ganda:
HP besar, memakan sampai 3 ikan, dan memanggil gelembung pengganggu.
Mengalahkannya = bounty shower + pecahan egg terjamin + dekorasi tangki
baru terbuka permanen. Memberi puncak episode yang sekarang belum ada
(kuota naik terus tanpa muara).

### 5. Tema Tangki per Episode

Di Deluxe tiap "tank" punya tema. Kita bisa murah: palet cahaya, warna
pasir, dan dekorasi khas per episode — hutan kelp (L1–9), karang senja
(L10–19), gua bioluminescent (L20–29), lalu terus berputar. Submarine
kartu truf kita: kamera third-person membuat tema terasa seperti tempat,
bukan latar datar.

## Tier A — Dalam (memperdalam sistem yang sudah ada)

### 6. Cinta & Kembar (breeding+)

Dua dewasa sejenis yang berenang berdekatan memunculkan gelembung hati dan
**mempercepat** kelahiran berikutnya; 10% kelahiran adalah **kembar**.
Sekali-sekali bayi "mutan" lahir: rainbow (coin ×2) atau mini-raksasa.
Breeding yang sekarang sudah jalan jadi sistem yang bisa dimainkan,
bukan sekadar timer.

### 7. Beetoven — kuda laut musik

Pet ketiga: senandungnya membuat semua ikan dalam radius **menari dan
tumbuh +1 gigitan** tiap beberapa detik (dengan cooldown visual berupa
gelombang suara). Lawan kata Wadsworth yang agresif: Beetoven adalah
pet ekonomi.

### 8. Ikan Psikis Penembak

Angelfish L5 memperoleh kemampuan "psychic zap" pelan ke predator dari
jauh (peluru kecil, damage pecahan) — memberi alasan membesarkan angel
sampai LEGENDARY selain coin-nya, dan klimaks visual yang lucu.

### 9. Peristiwa Tangki Acak

- **Plankton bloom**: 30 detik semua ikan tumbuh 2× lebih cepat.
- **Red tide**: predator muncul dua-duanya / lebih dekat.
- **Arus permukaan**: pellet hanyut menyamping, sub terbawa pelan.
- **Gempa kecil**: batu runtuh dari dinding (jadi collider hidup) —
  memanfaatkan sistem fisik dekorasi yang sudah ada.

### 10. Upgrade Sub yang Terlihat

Badan sub berubah mengikuti upgrade: tangki pellet membesar (Food),
baling-baling menyala (Engine), laras laser ganda (Laser Lv2 = tembakan
menyebar). Pemain *melihat* progresinya di modelnya sendiri — murah,
hanya material/mesh tambahan kecil per level.

## Tier B — Gila Sekalian

### 11. Lengan Kraken

Sesekali lengan kraken raksasa masuk dari celah batu, menyambar sub dan
menggoyang kamera (bisa dilepas dengan boost / laser). Sub kita yang
membuat ini mungkin, di game klik asli tidak.

### 12. Mode Foto & Tank Screensaver

Tombol foto: sembunyikan HUD, kamera bebas. Mode attract yang sudah ada
dibangun jadi "virtual aquarium" screensaver dengan ikan-ikanmu sendiri.

### 13. Prestasi & Statistik Seumur Hidup

"100 bayi lahir", "10 predator dikalahkan", "coin berlian pertama" —
disimpan seperti save lain, lencana kecil di layar awal. Murah, awet
dimainkan ulang.

### 14. Ikan Favorit

Klik seekor ikan → ia jadi "favorit": mengikutimu dari jauh, bonus coin
kecil, dan *tidak* bisa dimakan predator (tapi ikut gemetar ketakutan).
Emosi pemain menempel ke individu, bukan ke angka populasi.

### 15. Prestige Vault

Setelah level 50: opsi "New Game+" — tangki reset, level ikan reset,
tetapi koleksi dekorasi & lencana permanen. Alasan untuk tidak berhenti.

## Rekomendasi Urutan Implementasi

1. **Egg Fragment + Pilih Bonus** — satu sistem, membuka semua bonus lain
   (Ultrabait & Beetoven cukup jadi kartu bonus dulu, belum perlu pet baru).
2. **Golden Guppy** — event murah, memanfaatkan sub yang bisa bergerak.
3. **King Gloop tiap 10 level** — memakai portal + HP pip yang sudah ada.
4. Baru setelah itu tema tangki per episode & ide Tier A/B.

Prinsip penjaga: setiap ide baru wajib patuh aturan proyek — prosedural
tanpa aset eksternal, pool objek tanpa alokasi per frame, state baru ikut
tersimpan, dan lewat gerbang `bun test` + `cargo test` + `tsc` + `build`.
