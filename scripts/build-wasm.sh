#!/bin/sh
# Bangun inti Rust/WASM (rust/fishslop-core) ke public/wasm/fishslop-core.wasm.
# Bila cargo tersedia, SELALU cargo build: cargo inkremental membuatnya murah
# saat sumber tak berubah, dan artefak tidak pernah basi terhadap lib.rs.
# Tanpa cargo, fallback ke artefak yang tersimpan di public/wasm/.
set -e
cd "$(dirname "$0")/.."
OUT="public/wasm/fishslop-core.wasm"
if command -v cargo >/dev/null 2>&1; then
  rustup target add wasm32-unknown-unknown >/dev/null 2>&1 || true
  cargo build --release --target wasm32-unknown-unknown --manifest-path rust/fishslop-core/Cargo.toml
  mkdir -p public/wasm
  cp rust/fishslop-core/target/wasm32-unknown-unknown/release/fishslop_core.wasm "$OUT"
  echo "WASM dibangun dari sumber Rust: $OUT"
  exit 0
fi
if [ -f "$OUT" ]; then
  echo "cargo tidak ditemukan; memakai artefak WASM tersimpan: $OUT"
  exit 0
fi
echo "Tidak ada cargo dan tidak ada artefak WASM di $OUT — install Rust dulu." >&2
exit 1
