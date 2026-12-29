#!/bin/bash
# Run after linux-sysroot.py --extract and building the current dist/index.html.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tools=$(cd "${1:?Supply the prepared Linux sysroot directory}" && pwd)
export CARGO_TARGET_DIR="$tools/cargo-target"
toolchain=1.99.1
rustsys=$(rustc "+$toolchain" --print sysroot)
host=$(rustc "+$toolchain" -vV | sed -n 's/^host: //p')
test -s "$root/dist/index.html"
for bin in "$rustsys/lib/rustlib/$host/bin/rust-lld" "$tools/pkgconf-1.8.1/pkgconf"; do test -x "$bin"; done
ln -sf "$rustsys/lib/rustlib/$host/bin/rust-lld" "$tools/ld.lld"
cat > "$tools/pkg-config" <<'SH'
#!/bin/bash
# All Linux bindings are pre-generated Rust FFI. Query actual version,
# variables and dynamic linker flags without asking for C include paths.
set -eu
args=()
for arg; do
  if [[ "$arg" != "--cflags" ]]; then args+=("$arg"); fi
done
exec "$(dirname "$0")/pkgconf-1.8.1/pkgconf" "${args[@]}"
SH
chmod +x "$tools/pkg-config"
cd "$root/native"
for arch in x86_64 aarch64; do
    if [[ "$arch" == x86_64 ]]; then deb=amd64; else deb=arm64; fi
    sysroot="$tools/root-$deb"
    target="$arch-unknown-linux-gnu"
    triple="$arch-linux-gnu"
    cat > "$tools/link-$deb" <<SH
#!/bin/bash
exec /usr/bin/clang --target=$target --sysroot="$sysroot" --gcc-toolchain="$sysroot/usr" -fuse-ld="$tools/ld.lld" "\$@"
SH
    chmod +x "$tools/link-$deb"
    export PKG_CONFIG="$tools/pkg-config"
    export PKG_CONFIG_PATH=
    export PKG_CONFIG_LIBDIR="$sysroot/usr/lib/$triple/pkgconfig"
    export PKG_CONFIG_SYSROOT_DIR="$sysroot"
    export PKG_CONFIG_ALLOW_CROSS=1
    "$PKG_CONFIG" --modversion gtk+-3.0 webkit2gtk-4.1
    linkvar=$(echo CARGO_TARGET_"${target}"_LINKER | tr 'a-z-' 'A-Z_')
    env "$linkvar=$tools/link-$deb" cargo "+$toolchain" build --locked --offline --release --target "$target" --bin rillmark-native
    file "$CARGO_TARGET_DIR/$target/release/rillmark-native"
done
