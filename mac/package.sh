#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
bash build.sh
for arch in aarch64 x86_64; do
  cargo +1.99.1 build --manifest-path native/Cargo.toml --locked --release --target "$arch-apple-darwin"
done
bundle=dist/Rillmark.app
dest="$bundle/Contents"
mkdir -p "$dest/MacOS" "$dest/Resources"
sh mac/build-icon.sh "$dest/Resources/Rillmark.icns"
cp mac/Info.plist "$dest/"
if [ -s dist/THIRD-PARTY-NOTICES.txt ]; then
  cp dist/THIRD-PARTY-NOTICES.txt "$dest/Resources/"
fi
plutil -lint "$dest/Info.plist"
lipo -create native/target/aarch64-apple-darwin/release/rillmark-native native/target/x86_64-apple-darwin/release/rillmark-native -output "$dest/MacOS/Rillmark"
lipo "$dest/MacOS/Rillmark" -verify_arch arm64 x86_64
codesign --force --sign - "$bundle"
codesign --verify --strict "$bundle"
echo "$bundle"
