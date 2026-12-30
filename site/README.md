# Rillmark Pages

The public site is a static download page in English and Simplified Chinese.
The example pages use HTML and MathML emitted by the release's Rust renderer.
Rendering happens at build time. No WebAssembly, third-party fonts or
tracking code are sent to visitors.

## Prepare a build

1. Generate the desktop assets from `mac/mark.svg`. Keep the tab icon and
   the application icon in sync.
2. Build the release snapshot with `bash build.sh`. Use the root of that
   snapshot as the second argument to the site builder.
3. Verify the two release files and record their byte counts, SHA-256
   digests and version in `site/release.mjs`. The local test expects the
   DMGs in `preview/<version>-mac/`.

From the project root, choose a new output directory for every build.

```sh
mkdir -p test-results
work=$(mktemp -d test-results/site.XXXXXX)
node site/build.mjs "$work/Rillmark" "$release_snapshot"
node tests/bench/site.mjs "$work/Rillmark" "$work"
RILLMARK_ENGINE=webkit node tests/bench/site.mjs "$work/Rillmark"
RILLMARK_ENGINE=firefox node tests/bench/site.mjs "$work/Rillmark"
```

## Publish

Only the eight files inside the generated `Rillmark/` directory belong in
the root of the independent `gh-pages` branch. Keep the site free of build
sources, test output, installer files and local history. Pages serves
static files directly with `.nojekyll`. Each download points to the
corresponding architecture-specific GitHub Release.

After deployment, run `node tests/bench/site.mjs https://xiaozilee.github.io/Rillmark/`
and independently compare both public DMGs with the verified local files.
