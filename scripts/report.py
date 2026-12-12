"""Laporan verifikasi artefak build proyek (Markdown siap tempel).

Tool dev saja, bukan runtime game. Semua path diturunkan dari lokasi
script ini (folder parent scripts/ adalah root repo) supaya laporan
tetap benar walau dijalankan dari folder lain, mis. cd /tmp.

Pakai: python3 -B scripts/report.py
Flag -B mencegah pembuatan __pycache__.
"""

import gzip
import json
import re
import subprocess
import sys
from pathlib import Path

# Root repo = parent dari folder scripts/ tempat file ini berada.
# Sengaja berbasis __file__, bukan cwd, agar hasil tidak berubah
# tergantung dari folder mana tool ini dipanggil.
ROOT = Path(__file__).resolve().parent.parent


def baca_package_json(root: Path) -> tuple[str, str]:
    """Ambil name & version; gagal baca bukan alasan crash, cukup laporkan."""
    try:
        data = json.loads((root / "package.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return "tidak tersedia", "tidak tersedia"
    nama = data.get("name") or "tidak tersedia"
    versi = data.get("version") or "tidak tersedia"
    return str(nama), str(versi)


def jalankan_git(args: list[str], root: Path) -> str:
    """Jalankan git tanpa melempar error ke pemakai.

    Git yang hilang/rusak atau repo bukan git adalah kondisi yang
    memang mungkin terjadi di mesin lain; laporan harus tetap jadi,
    hanya baris terkait yang dilabeli "tidak tersedia".
    """
    try:
        hasil = subprocess.run(
            ["git", *args],
            cwd=root,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return "tidak tersedia"
    if hasil.returncode != 0:
        return "tidak tersedia"
    return hasil.stdout.strip()


def kumpulkan_artefak(dist: Path) -> list[Path]:
    """File hasil build yang dilaporkan: html, aset JS/CSS, dan wasm."""
    artefak: list[Path] = []
    index_html = dist / "index.html"
    if index_html.is_file():
        artefak.append(index_html)
    assets = dist / "assets"
    if assets.is_dir():
        for pola in ("*.js", "*.css"):
            artefak.extend(sorted(assets.glob(pola)))
    wasm = dist / "wasm" / "fishslop-core.wasm"
    if wasm.is_file():
        artefak.append(wasm)
    return artefak


def hitung_test_statis(root: Path) -> list[tuple[str, int]]:
    """Hitung kasar kemunculan test( per file test, secara statis.

    Ini hitungan teks (regex sederhana), bukan hasil menjalankan
    bun test — bisa meleset bila ada "test(" di komentar/string.
    Label di output wajib menyebut hal itu.
    """
    pola = re.compile(r"\btest\s*\(")
    hasil: list[tuple[str, int]] = []
    for path in sorted((root / "tests").glob("*.test.ts")):
        try:
            teks = path.read_text(encoding="utf-8")
        except OSError:
            teks = ""
        hasil.append((path.name, len(pola.findall(teks))))
    return hasil


def main() -> int:
    dist = ROOT / "dist"
    if not dist.is_dir():
        print("dist/ belum ada — jalankan bun run build")
        return 2

    nama, versi = baca_package_json(ROOT)
    commit = jalankan_git(["log", "-1", "--oneline"], ROOT)
    tag_teks = jalankan_git(["tag", "-l"], ROOT)
    if tag_teks == "tidak tersedia":
        baris_tag = "tidak tersedia"
    elif tag_teks:
        baris_tag = ", ".join(f"`{tag}`" for tag in tag_teks.splitlines())
    else:
        baris_tag = "(tidak ada tag)"

    baris: list[str] = []
    baris.append(f"## Laporan artefak build — {nama} v{versi}")
    baris.append("")
    baris.append(f"- Paket: `{nama}` versi `{versi}` (package.json)")
    baris.append(f"- Commit terakhir: `{commit}`" if commit != "tidak tersedia" else "- Commit terakhir: tidak tersedia")
    baris.append(f"- Tag: {baris_tag}")
    baris.append("")
    baris.append("### Artefak di dist/")
    baris.append("")
    baris.append("| Artefak | Byte (mentah) | Byte (gzip-approx, level 6) |")
    baris.append("|---|---:|---:|")

    total_mentah = 0
    total_gzip = 0
    for path in kumpulkan_artefak(dist):
        # Ukuran mentah dari byte yang benar-benar terbaca dari file,
        # sehingga selalu cocok dengan stat di filesystem.
        data = path.read_bytes()
        mentah = len(data)
        # gzip-approx: kompres langsung byte file agar angkanya bisa
        # dibandingkan antar-build di mesin yang sama.
        gzip_approx = len(gzip.compress(data, compresslevel=6))
        total_mentah += mentah
        total_gzip += gzip_approx
        relatif = path.relative_to(ROOT).as_posix()
        baris.append(f"| `{relatif}` | {mentah} | {gzip_approx} |")
    baris.append(f"| **Total** | **{total_mentah}** | **{total_gzip}** |")
    baris.append("")
    baris.append(
        "Catatan: ukuran mentah adalah angka otoritatif (cocok dengan stat). "
        "Angka gzip-approx dihitung langsung dari byte file dengan level 6; "
        "angka gzip bergantung metode/alat (level, header, implementasi), "
        "jadi hanya untuk perbandingan kasar, bukan ukuran file di disk."
    )
    baris.append("")

    hitungan_test = hitung_test_statis(ROOT)
    total_test = sum(jumlah for _, jumlah in hitungan_test)
    baris.append("### Ringkasan test (hitungan statis, bukan hasil run)")
    baris.append("")
    baris.append(
        f"Jumlah file test di `tests/*.test.ts`: {len(hitungan_test)} — "
        f"total kasar `test(`: {total_test}. "
        "Ini hitungan statis teks dengan regex sederhana, bukan hasil `bun test`."
    )
    baris.append("")
    baris.append("| File test | `test(` (kasar) |")
    baris.append("|---|---:|")
    for nama_file, jumlah in hitungan_test:
        baris.append(f"| `{nama_file}` | {jumlah} |")
    baris.append(f"| **Total** | **{total_test}** |")

    print("\n".join(baris))
    return 0


if __name__ == "__main__":
    sys.exit(main())
