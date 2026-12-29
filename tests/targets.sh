#!/bin/sh
# Compile the reusable core only. A Rust rlib is not a linked desktop program.
set -eu
cd "$(dirname "$0")/.."
for target in aarch64-pc-windows-msvc x86_64-pc-windows-msvc aarch64-unknown-linux-gnu x86_64-unknown-linux-gnu x86_64-apple-darwin aarch64-apple-darwin; do
  cargo +1.99.1 rustc --locked --release --target "$target" --lib --crate-type rlib
  test -s "target/$target/release/librillmark.rlib"
done
