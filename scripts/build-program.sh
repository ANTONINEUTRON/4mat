#!/bin/bash
# Builds and tests the Solana program inside WSL. Works on a copy in the Linux home folder, because building on /mnt/c is slow.
# Usage (from Windows): wsl -e bash scripts/build-program.sh [test|build|svm]
set -e
SRC="$(cd "$(dirname "$0")/.." && pwd)"
OUT=~/4mat-build
export PATH=~/tools/bin:~/.cargo/bin:~/.local/share/solana/install/active_release/bin:$PATH
export RUSTUP_TOOLCHAIN=1.89.0
mkdir -p $OUT/programs
cp "$SRC/scripts/host-linker.sh" $OUT/ && chmod +x $OUT/host-linker.sh
export CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER=$OUT/host-linker.sh
cp -r "$SRC/programs/." $OUT/programs/
cp -r "$SRC/shared" "$SRC/tests-svm" "$SRC/Anchor.toml" "$SRC/Cargo.toml" $OUT/
[ -f "$SRC/Cargo.lock" ] && cp "$SRC/Cargo.lock" $OUT/
cd $OUT
case "${1:-build}" in
  test) cargo test -p fourmat --lib ;;
  svm)
    # MagicSVM needs libsodium. Link the copy Ubuntu ships, because building it needs make.
    mkdir -p $OUT/lib && ln -sf /usr/lib/x86_64-linux-gnu/libsodium.so.23 $OUT/lib/libsodium.so
    export SODIUM_LIB_DIR=$OUT/lib SODIUM_SHARED=1 RUSTUP_TOOLCHAIN=stable; cd tests-svm && cargo test -- --test-threads=2 ${2:-}; cp Cargo.lock "$SRC/tests-svm/"; exit ;;
  # Devnet only accepts new programs built for bytecode version 3 (SIMD-0500).
  build)
    cargo build-sbf --arch v3 --tools-version v1.57 --manifest-path programs/fourmat/Cargo.toml
    mkdir -p "$SRC/app/src/idl"
    anchor-1.0.2 idl build -o target/fourmat.json -t target/fourmat.ts
    cp target/fourmat.json target/fourmat.ts "$SRC/app/src/idl/" ;;
esac
cp Cargo.lock "$SRC/"
