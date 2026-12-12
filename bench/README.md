# Benchmark Go (native) vs TypeScript/bun — steering ikan

Eksperimen terukur untuk keputusan bahasa. **Bukan bagian runtime game** —
hasilnya hanya ada di folder ini dan tidak diintegrasikan ke game.

## Cara menjalankan

```bash
# Go (native)
cd bench/go-sim
go run .          # mencetak: steps=20000 checksum=<x> elapsedMs=<n>
go test ./...     # deterministik (2 run 100 step) + tidak NaN setelah 500 step

# TypeScript/bun (dari root repo)
bun bench/ts-sim/sim.ts   # mencetak format persis sama
```

Ukuran WASM Go (data keputusan, artefak **tidak** disimpan di repo):

```bash
cd bench/go-sim
GOOS=js GOARCH=wasm go build -o /tmp/opencode/go-sim-main.wasm .
ls -l /tmp/opencode/go-sim-main.wasm   # lalu hapus file artefaknya
rm /tmp/opencode/go-sim-main.wasm
```

## Workload (identik di kedua bahasa)

- 42 ikan (pos+vel `float64`), 160 pellet tetap, 1 predator melingkar
  deterministik: `angle = step*0.01`, pos `(30*cos(angle), 10+3*sin(angle*2), 12*sin(angle))`.
- LCG seed 12345 (`state = state*1664525 + 1013904223` wrap uint32, `rand = state/2^32`);
  inisialisasi ikan lalu pellet berurutan dari LCG sama (x[-38,38], y[1,25], z[-23,23]), vel awal 0.
- Per step (dt=1/60, 20000 step), per ikan berurutan: cari pellet terdekat (jarak kuadrat);
  predator bila jarak kuadrat < 72.25 → `d = pos-pred; d.y += 1.2; normalize(d)*5`, resp 6;
  else pellet → `normalize(pellet-pos)*2.6` (guard panjang < 1e-9 → desired 0), resp default 2.6
  (mengikuti pola default `Fish.ts`); else desired 0. Lalu gaya dinding (margin 3; x/z koefisien 2,
  y: <2.5 / >22.5 koefisien 2.6), `vel += (desired-vel)*(1-exp(-resp*dt))`, `pos += vel*dt`,
  clamp pos margin 0.8 (x ±37.2, z ±22.2, y [2.3, 23.7]).
- Checksum: jumlah semua komponen pos, masing-masing dibulatkan ke 3 desimal, total dicetak `%.3f`.
  `elapsedMs` hanya loop utama (tanpa init), ×5 run bergantian Go/TS, median dilaporkan.
- Total kerja: 20000 × 42 × 160 ≈ 134 juta evaluasi jarak pellet.

## Hasil nyata (diukur di mesin ini, linux/amd64, go1.27.4, bun 1.4.5)

| Run | Go `elapsedMs` | TS/bun `elapsedMs` |
|-----|----------------|--------------------|
| 1 | 1074 | 2119 |
| 2 | 1015 | 2095 |
| 3 | 1282 | 2613 |
| 4 | 1353 | 2189 |
| 5 | 1317 | 2006 |
| **Median** | **1282** | **2119** |

- Rasio median TS/Go ≈ **1,65×** (Go native lebih cepat untuk workload ini di luar browser).
- Checksum akhir: Go `724.541`, TS `724.537` — beda **0,004** pada total 126 komponen, di setiap run sama.
- Ukuran artefak WASM Go terukur: **2.548.866 byte (±2,5 MB)**. Bandingkan Rust/WASM game yang sudah ada:
  `public/wasm/fishslop-core.wasm` = **23.057 byte (±23 KB)** — WASM Go ±110× lebih besar.

### Soal selisih checksum 0,004 (diselidiki, bukan disembunyikan)

Kedua implementasi menjalankan urutan operasi yang sama, dan checksum **identik sampai ~1000 step**
(terukur sama pada 9 desimal sampai step 1000). Di sekitar step ±1060 muncul selisih orde 1e-9 —
konsisten dengan perbedaan ≤1 ulp pada fungsi transendental/libm (`sin/cos/exp`) antar engine
Go vs JavaScriptCore (bun) — lalu teramplifikasi oleh keputusan diskret (pellet terdekat / ambang
predator) menjadi selisih total 0,004 di akhir; steering yang dissipatif membuat keduanya
konvergen lagi mendekati posisi pellet. Jadi: untuk workload dengan fungsi transendental,
**bit-exact lintas bahasa/engine tidak bisa dijanjikan**; yang konsisten adalah satu jalur yang
dimuat (persis seperti jalur Rust/WASM vs fallback TS di game saat ini).

## Kesimpulan

Untuk runtime browser, bahasa yang masuk akal adalah yang **sudah dipakai: Rust/WASM untuk inti
performa** — bukan karena Go kalah cepat (Go native justru ±1,65× lebih cepat dari bun/JSC di
benchmark ini), melainkan karena keunggulan itu tidak ikut pindah ke browser: WASM Go terukur
±2,5 MB (≈110× artefak Rust 23 KB yang sudah ada) dan berjalan tanpa JIT, sementara Rust/WASM
memberi kecepatan mendekati native dalam artefak kecil; di skala game ini pun selisihnya tidak
relevan — per step (±0,06 ms Go, ±0,11 ms TS dari angka di atas) jauh di bawah budget frame
16,7 ms pada 60 Hz, jadi ukuran artefak dan kesederhanaan jalur yang sudah terpasang seharusnya
menentukan keputusan, dan keduanya menunjuk ke Rust/WASM yang sudah ada.

## Tambahan: C, C++, Lua, Java (agent kedua)

Workload **identik persis** dengan go-sim/ts-sim di atas (termasuk clamp y `[2.3, 23.7]`
versi Go/TS dan urutan init ikan-lalu-pellet dari LCG yang sama). Diukur 3 run berurutan
per bahasa **tanpa diselingi**, di mesin yang sama tetapi sedang dipakai bersamaan sesi lain
— jadi beda kecil antar-bahasa native di bawah ini masih dalam noise, bukan ranking presisi.
Baris Go/TS di tabel atas dibiarkan apa adanya; tabel ini hanya menambah bahasa baru.

```bash
gcc -O2 -o bench/c-sim/sim bench/c-sim/sim.c -lm && bench/c-sim/sim   # binary dihapus setelah dicatat
g++ -O2 -o bench/cpp-sim/sim bench/cpp-sim/sim.cpp -lm && bench/cpp-sim/sim
lua bench/lua-sim/sim.lua        # Lua 5.5.1 biasa (bukan LuaJIT); timing pakai os.clock() (CPU)
java bench/java-sim/Sim.java     # OpenJDK 27, source-file launcher; timing System.nanoTime()
```

| Bahasa | Checksum | elapsedMs (3 run) | Median |
|--------|----------|-------------------|--------|
| C (`gcc -O2`, 16.2.1) | 724.537 | 726 / 806 / 1056 | 806 |
| C++ (`g++ -O2`, 16.2.1, `std::vector`) | 724.537 | 789 / 699 / 696 | 699 |
| Lua 5.5.1 (interpreter murni) | 724.537 | 35791 / 39523 / 39848 | 39523 |
| Java 27 (source-file launcher) | 724.547 | 811 / 675 / 731 | 731 |

- C, C++, dan Lua memakai libm C yang sama, jadi checksum-nya **persis sama** dengan TS/bun di atas
  (`724.537`). Java selisih **0,010** (`724.547`, deterministik antar-run) — pola yang sama dengan
  selisih Go yang didokumentasikan di atas: urutan operasi di kode sama persis, tetapi intrinsik
  `Math.sin/cos/exp` HotSpot berbeda ≤1 ulp dari libm dan selisih orde-ulp itu teramplifikasi
  keputusan diskret (pellet terdekat/ambang predator) menjadi selisih akhir 0,010.
- Waktu Java di atas **termasuk pemanasan JIT di dalam loop yang diukur** (tidak ada warmup
  terpisah), dan tetap satu klaster dengan C/C++.
- **C# tidak dikerjakan:** mesin ini hanya punya runtime .NET 10.0.14 dan **tidak ada SDK**
  (`dotnet --info`: "No SDKs were found"; tidak ada `csc`/`mcs`/`mono` di PATH), jadi `dotnet new`
  mustahil tanpa mengunduh SDK — di luar izin tugas ini. Bila SDK terinstall nanti, portingnya
  tinggal meniru file keempat bahasa di atas dengan BCL saja.

### Kesimpulan tambahan

Di workload ~134 juta evaluasi jarak ini, **klaster native tercepat diukur sekaligus**:
C/C++/Java/Go 0,7–1,3 detik median (perbedaannya masih noise pengukuran bersama),
TS/bun ±2,1 detik, dan Lua interpreter murni ±39,5 detik — sekitar **50× lebih lambat** dari
native, karena setiap iterasi membayar dispatch interpreter dan akses tabel. Tetapi angka ini
**tidak otomatis berarti apa pun untuk runtime browser**: binary native, JVM, dan interpreter Lua
tidak bisa dikirim ke browser sebagai bagian dari halaman; yang relevan di sana hanya jalur WASM,
dengan metrik yang berbeda — ukuran artefak yang harus diunduh (Go/WASM ±2,5 MB vs Rust/WASM yang
sudah ada ±23 KB, lihat di atas), waktu startup/kompilasi modul, dan ketiadaan JIT gaya JVM.
Lagi pula per-step semua bahasa yang masuk akal di sini hanya ±0,04–0,11 ms, jauh di bawah budget
frame 16,7 ms pada 60 Hz, jadi throughput mentah bukan penentunya — ukuran artefak dan jalur yang
sudah terpasang yang menentukan, dan keduanya tetap menunjuk ke Rust/WASM yang sudah dipakai game.

### Bahasa yang sengaja tidak ada di bench ini

- **Zig** — tidak terinstall di mesin dev ini; memasangnya butuh paket
  sistem baru (`sudo`/AUR), di luar mandat bench tanpa install. Di atas
  kertas ia kandidat core WASM kedua yang paling masuk akal (kecil, tanpa
  GC), tetapi tanpa toolchain terpasang tidak ada angka jujur yang bisa
  dilaporkan — dan Rust yang sudah jalan tidak menunjukkan kekurangan
  yang bisa ditutup Zig untuk game ini.
- **AssemblyScript** — butuh paket npm `assemblyscript` baru (dev
  dependency) yang tidak diizinkan tanpa konfirmasi terpisah; sintaksnya
  mirip TS dan output WASM-nya kecil, tetapi ekosistemnya sempit dan
  peran yang sama sudah diisi Rust dengan artefak 23 KB.
- **Dart** — SDK tidak terinstall; di browser Dart lama sudah tidak
  didukung (diganti kompilasi JS), jadi tidak ada jalur runtime yang
  masuk akal untuk game halaman ini.
- **C#** — mesin ini hanya punya runtime .NET tanpa SDK (lihat catatan di
  atas), jadi `dotnet new` mustahil tanpa mengunduh SDK.
