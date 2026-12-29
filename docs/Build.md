# Build Rillmark on macOS

[Home](../README.md) · [Quick start](Quickstart.md) · [简体中文](构建与测试.md)

Use a Mac with the Xcode Command Line Tools, Python 3.10 or later, and rustup. From the directory containing the top-level `Cargo.toml`, run the following commands. The Rust documentation component supplies license texts for the application bundle.

```sh
rustup toolchain install 1.99.1 --profile minimal --component rust-docs
rustup target add --toolchain 1.99.1 wasm32-unknown-unknown aarch64-apple-darwin x86_64-apple-darwin
python3 -B mac/release.py
```

The script builds both targets, verifies their signatures and the embedded editor after extraction, and prints SHA-256 digests. The two single-architecture archives are in `dist/`. It does not upload anything. To build a universal app for local development, run `python3 -B tools/notices.py` followed by `bash mac/package.sh`.

## Run the tests

The Rust and packaging tests use the same locked dependencies as the build.

```sh
python3 -B -m unittest discover -s mac
python3 -B -m unittest discover -s tests/bench -p '*_test.py'
cargo +1.99.1 test --locked --lib
cargo +1.99.1 test --locked --manifest-path native/Cargo.toml --lib
cargo +1.99.1 test --locked --manifest-path native/Cargo.toml --bin rillmark-native
```

The following browser checks require Node.js and Playwright. They run against `dist/index.html` from the packaging step.

```sh
npm ci
export PLAYWRIGHT_BROWSERS_PATH="$PWD/target/browsers"
npx playwright install webkit
export RILLMARK_ENGINE=webkit
node tests/run.cjs --reuse --engine=webkit mac-heading-input mac-quote-input mac-html-links mac-picture mac-html-editor mac-relative-file math-fixed-accents
node tests/bench/mac-readme.mjs
node tests/bench/mac-boat.mjs
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_HTML_ONLY=1 node tests/bench/history-threshold.mjs
```

To exercise scrolling, edits, deletion, undo, redo and saving with a 1 GiB test file, allow several GiB of temporary disk space. The native test opens a disposable window and compares each saved file with its expected bytes.

```sh
mkdir -p target/preview
cp dist/index.html target/preview/index.html
python3 -B tests/native-windows.py target/preview/index.html --rendered 1024
```

## Recreate the README demo

With `cwebp` and `img2webp` on your PATH, run `RILLMARK_ENGINE=webkit node tests/bench/readme-demo.mjs`. The recorder opens [Echo in the Valley](Echo.md) in the local editor, selects the fraction, types the heading and quote, and checks that the result matches the original note. The English capture hides the localized word count. It saves the animated and still WebP images under `test-results/valley-en/`.

With Pandoc installed, run `RILLMARK_ENGINE=webkit node tests/bench/readme-page.mjs` to check the layout, local links and architecture-specific downloads. Add `--zh` to either script to use the Chinese edition.
