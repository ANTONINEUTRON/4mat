#!/bin/bash
# Solana's Rust passes a garbage-collection hint that Zig's linker rejects. It is optional, so leave it out.
args=()
for a in "$@"; do [ "$a" = "-Wl,-znostart-stop-gc" ] || args+=("$a"); done
exec cc "${args[@]}"
