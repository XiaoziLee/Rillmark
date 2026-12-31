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

### Select through a task and undo the edit

Paste these three blocks in source mode, then press ⌘/ to return to the writing view.

```md
### River

- [x] Lake

> Water below
```

Place the caret before **Lake** and press Shift+← once. Only the break after **River** should light up. Backspace joins the words into one heading, **RiverLake**. Press ⌘Z. The checked task and the backward selection should return. Press Shift+← again to include the final **r** of **River**.

Select the same break again. Start typing with a Chinese input method, then dismiss the candidate before committing it. The checkmark and original selection should return. The editor updates only the preview until you commit. A save requested during composition waits for the result.

Try dragging from the heading into the quotation. Type over the selection, then undo once. Check both ends of the highlight and the checkbox. For long documents, the styled selection supports up to 64 adjacent blocks, 256 rows and 8,192 UTF-16 code units. Tables, fences and incomplete fragments have separate editing paths.

```sh
export RILLMARK_ENGINE=webkit
node tests/run.cjs --reuse --engine=webkit mac-paragraph-shift mac-paragraph-shift-column mac-paragraph-shift-click mac-paragraph-drag mac-paragraph-range-ime mac-paragraph-range-task
node tests/run.cjs --reuse --engine=webkit mac-cancel-replacement mac-marked-runs mac-save-cell mac-save-input
node tests/run.cjs --reuse --engine=webkit mac-paragraph-shift-window mac-pending-paragraph-range mac-quote-mixed-range mac-quote-mixed-column
RILLMARK_MAC_GIB_ONLY=1 node tests/bench/history-threshold.mjs
```

The last command uses the `document_io` example built above. It scrolls through three regions of a temporary 1 GiB manuscript and tests cancelling and committing a replacement while a save is in flight. The native reader compares the complete file with the expected bytes after each save and on reopening.

### Adjust a selection after dragging

In the example above, drag from the middle of **Water** back into **Lake**. Press ⇧↑ to extend the selection into the heading, then ⇧↓ to return to the task. Press ⌘⇧← to reach the first letter after the checkbox. Replace the selection, then press ⌘Z to check the direction and both ends of the highlight.

To check a much larger selection, put the caret in one paragraph, scroll until it leaves the window, then Shift-click in another paragraph. Scroll until both ends leave the window. Use ⇧↓ across a short line and into the next long line. The highlight should return to its original column. In a wrapped paragraph, ⌘⇧→ stops at the end of the displayed line. Moving within a verified page reuses the selection, even when its other end is offscreen.

The reader can hold a verified selection of up to 2 MiB across at most 66 file sections. Visual line movement requires a rendered left-to-right paragraph, heading, quotation or list at the moving end. To check a formula, drag past it and back, then release in the left or right half. Press Delete, then ⌘/ to check that the delimiters were kept or removed together. A direct click still opens the TeX body.

Drag from a fraction to the previous paragraph. Then put the caret just before a picture and press ⇧→. The whole picture should be selected. Replace it, undo, and check its label, address and title. If a Shift step exceeds the selection limit, Backspace leaves the old range untouched. Shorten the selection and let the reader verify it again before editing.

The wide selection test scrolls to both ends of a temporary file. It checks a deletion and a replacement in opposite directions, undo, redo, save and reopen with the Rust file adapter. The last test below straddles a 64 KiB boundary with a heading and a paragraph. It checks both drag directions, a deletion and a Chinese replacement during a delayed save. Allow several GiB of temporary space.

```sh
node tests/run.cjs --reuse --engine=webkit mac-drag-into-edit mac-drag-out-of-text mac-disk-drag-anchor mac-disk-drag-target
node tests/run.cjs --reuse --engine=webkit mac-disk-shift-break mac-disk-shift-column mac-disk-shift-line mac-shift-first-line mac-save-drag
node tests/run.cjs --reuse --engine=webkit mac-glyph-shift mac-disk-glyph-shift math-mac-vertical-selection math-mac-prose-drag mac-disk-formula-drag
node tests/run.cjs --reuse --engine=webkit mac-disk-step-cache mac-disk-wide-line mac-disk-wide-column mac-disk-scroll-index
node tests/run.cjs --reuse --engine=webkit mac-disk-return-line mac-disk-return-glyph mac-disk-step-limit
node tests/run.cjs --reuse --engine=webkit mac-image-shift mac-disk-image-shift mac-disk-image-drag
RILLMARK_ENGINE=webkit RILLMARK_MAC_WIDE_SELECTION_ONLY=1 node tests/bench/history-threshold.mjs
RILLMARK_ENGINE=webkit RILLMARK_MAC_GIB_DRAG_ONLY=1 node tests/bench/history-threshold.mjs
```

In a separate 1 GiB check, scroll through the middle of a document and start writing after an ordinary paragraph. The test types `### `, `> ` and `- [ ] ` one key at a time. It inserts a radical, deletes it, checks undo and redo, then adds punctuation while the first save is pending. After the second save it reopens the file, compares every byte and checks all four rendered blocks.

```sh
RILLMARK_ENGINE=webkit RILLMARK_MAC_GIB_WRITING_ONLY=1 node tests/bench/history-threshold.mjs
```

### Keep writing after scrolling away

Place the caret in a heading, then scroll down until the heading is well out of view. Type or press Backspace. The heading should return with the edit at the original caret. Undo and type immediately. Then select text backwards, scroll away and save. The page should stay where you were reading until you type. Clicking a different paragraph or opening a different document retires the old selection.

Drag from prose to either side of an image or link in a different paragraph. Repeat in reverse. Delete and undo, then check the complete label, title, destination and selection direction. A click still edits text and a Command-click still follows a link.

The last command uses a temporary 1 GiB file and the Rust file adapter. It tests Backspace after wheel scrolling, input immediately after undo, reading during a save and typing during the final write. It compares the entire file on disk after reopening.

```sh
node --test tests/stream-reading.cjs
node tests/run.cjs --reuse --engine=webkit mac-away-input mac-away-actions mac-away-history mac-away-save mac-away-reading
node tests/run.cjs --reuse --engine=webkit mac-image-drag mac-link-drag mac-previous-selection
RILLMARK_ENGINE=webkit RILLMARK_MAC_GIB_AWAY_ONLY=1 node tests/bench/history-threshold.mjs
```

Select part of a cell containing an escaped pipe. Scroll far enough to hide the cell and save. The same row should stay in view. Type to replace the original selection, then undo. The disk test compares the whole 1 GiB file after each save and after reopening. To vary the starting row, set `RILLMARK_GRID_START` to `1201`, `1240` or `1297`.

```sh
node tests/run.cjs --reuse --engine=webkit mac-away-return mac-away-reflow mac-away-cell mac-away-cell-return mac-away-cell-save mac-table-reading
RILLMARK_ENGINE=webkit RILLMARK_MAC_GIB_GRID_AWAY_ONLY=1 node tests/bench/history-threshold.mjs
```

Drag the scroll thumb from the middle of a long file to either end and back. Check the first visible row in reading mode, then repeat with a selection inside a cell. The 1 GiB test covers both a fixed scroll offset and the same fraction of the track. It checks the selected cell, deletes a character, undoes the change and compares the saved bytes, including text entered while saving.

In a long list or quote, select a repeated word and scroll away. Reverse the wheel until the word comes back. Try ⌘J on a second pass. For a forward selection, ⇧← should shrink it by one character. Repeat after switching to source and back with ⌘/ twice.

```sh
node tests/run.cjs --reuse --engine=webkit mac-reading-thumb mac-away-thumb mac-away-line-return mac-jump-selection mac-source-direction
RILLMARK_ENGINE=webkit RILLMARK_MAC_GIB_THUMB_ONLY=1 node tests/bench/history-threshold.mjs
```

### Check a fraction and its square root

Try `\frac{\sqrt{x_i^2+y_i^2}}{n}` and `\sqrt{\frac{x_i^2+y_i^2}{n}}` in inline math. Look for white space between the exponent and the bar. The first command checks the reference dimensions with pdfTeX, amsmath and amssymb. The browser tests compare four text sizes in the editor and exported HTML, then check the painted strokes in the editor.

Try `\frac{1}{\sqrt{2\pi}}`, `\frac{\sqrt{\alpha^2+\beta^2}}{n}` and `\frac{\sqrt{n!}}{\sqrt{k!(n-k)!}}`. Check the gap above each exponent and the space between the parentheses and the fraction rule.

Compare `\frac{\sqrt{x\cdot z}}{2}` with `\frac{\sqrt{x/z}}{2}`. The slash reaches below the baseline and needs a taller radical. In `\frac{\sin(x/2)}{2}`, check the space between the function name and its opening parenthesis.

In `\frac{1}{\sqrt{\sigma_i^2+\tau_i^2}}`, look at the right edge of each slanted letter. The index starts a little to the left of the exponent. At small sizes, check that the scripts and radical bar remain separate.

In `\frac{1.20\times10^{-03}}{0.50^{+10}}`, check that the decimal zeros and exponent signs survive export. In `\frac{x_i^{n+1}}{\sqrt{\sigma_{n-1}^{-1}}}`, check the gap between the two scripts and the clearance below the radical bar.

Compare `\frac{e^{-2x}}{n}` and `\frac{e^{2-x}}{n}`. The sign changes position. In `\frac{x_i^{-0.5}}{\sqrt{e^{-0.50t}}}`, check that the decimal point is clear and the trailing zero survives export.

On macOS, compare `\frac{f^{(n)}(0)}{n!}` and `\binom{n}{2}` at normal zoom. The fraction needs a visible bar and the binomial needs an empty gap. The screen test checks 15 sizes at eight vertical positions at both 1× and 2× pixel density. It also edits the second copy of a formula, undoes the change and checks print and HTML export.

```sh
node --test tests/math-rules.cjs
node tests/run.cjs --reuse --engine=webkit math-mac-rule-ink math-mac-inline-legible
python3 -B tests/bench/verify-fractions.py
node tests/run.cjs --reuse --engine=webkit math-fraction-indexed-surds math-fraction-root-ratios math-fraction-number-spacing
node tests/run.cjs --reuse --engine=webkit math-fraction-operator-surds math-fraction-operators math-fraction-slash math-fraction-function-spacing
node tests/run.cjs --reuse --engine=webkit math-fraction-symbol-surds math-fraction-group-surds math-fraction-factorial-surds math-fraction-greek-indices
node tests/run.cjs --reuse --engine=webkit math-fraction-signed-scripts math-fraction-numeric-bases math-fraction-compound-pairs
node tests/run.cjs --reuse --engine=webkit math-fraction-decimal-scripts math-fraction-signed-products
```

### Add a line inside a long quote

Open [The night watch](mac-0.33.37/Night-watch.md). At the end of the **02:00** entry, press Shift+Return and type `A second light follows.` The new line belongs to the same paragraph. Press ⌘/ to see the marker-only line before **02:10**. Switch back, then undo the sentence and the line break separately.

```sh
export RILLMARK_ENGINE=webkit
node tests/bench/readme-night-watch.mjs
node tests/bench/mac-quote-focus.mjs
node tests/run.cjs --reuse --engine=webkit mac-quote-input mac-click-bottom mac-long-quote mac-long-quote-keys mac-quote-return-edge mac-stream-quote-keys mac-quote-anchor mac-disk-quote-keys mac-quote-formula
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_GIB_QUOTES_ONLY=1 node tests/bench/history-threshold.mjs
RILLMARK_MAC_QUOTE_ONLY=1 node tests/bench/history-threshold.mjs
```

The first disk test needs room for a temporary 1 GiB file and its saves. It scrolls within three regions, inserts and deletes text, replays history, types during a save and checks every byte on reopen. The second scrolls down and back through quoted headings and tasks. The UI tests also place disk boundaries inside emoji, CRLF pairs and quote markers.

The focus check clicks seven different words in quotes of 190 and 2,048 paragraphs. It records the time until the editor receives focus and the time until two animation callbacks. Both include main-thread activity. It also checks the clicked offset, position on screen, text after insertion and exact undo. For an older editor in `target/preview/index.html`, run `RILLMARK_PREVIEW=1 node tests/bench/mac-quote-focus.mjs --observe` to collect the same measurements.

### Compare inline fractions with TeX

With inline math enabled, click `$\frac{n!}{k!(n-k)!}$` and replace the selected TeX with `\frac{9.81}{2.00}`. Both decimal zeros should remain visible after Esc. The first command uses pdfLaTeX with amsmath and amssymb to verify the reference boxes. The browser tests check width, height above the text baseline and depth below it at four sizes in the editor and in exported HTML.

```sh
python3 -B tests/bench/verify-fractions.py
node tests/run.cjs --reuse --engine=webkit math-fraction-slash math-fraction-factorials math-fraction-numbers
```

### Keep your place in a long list

Open [A day in six seconds](mac-0.33.36/River-day.md). Find **10:40** and click inside `cormorant`. Press ⌘D, type `heron`, then press ⌘Z. The word should return in item 65. Press ⌘/ to see all 144 original `1.` markers.

```sh
export RILLMARK_ENGINE=webkit
node tests/bench/readme-shot-log.mjs
node tests/run.cjs --reuse --engine=webkit mac-container-offsets mac-long-list mac-long-list-keys mac-stream-list mac-stream-list-keys mac-disk-list-keys mac-list-anchor
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_GIB_LISTS_ONLY=1 node tests/bench/history-threshold.mjs
```

The browser tests hold back a disk read while the viewport moves, then measure the same word and caret again. The file test writes a temporary 1 GiB document with three long lists. It jumps to each region, scrolls with wheel events and checks the selected row and its displayed number. The native helper compares every byte of the saved file against an independently edited copy, including the text between lists. An extra keystroke during a save belongs to the next save.

### Edit a long program

With wrapping off, scroll to the right in a long code block. Click a word near the right edge and type. Undo and press Esc. The same word should stay under the pointer. Move down across a page boundary and back up to check the column. Open **⋯** in the margin to select or copy a section.

```sh
export RILLMARK_ENGINE=webkit
node tests/run.cjs --reuse --engine=webkit stream-code-mac-reading stream-code-mac-edit stream-code-mac-arrows stream-code-mac-delete stream-code-mac-edge stream-code-mac-scroll stream-code-mac-pan stream-code-mac-pan-pages
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_GIB_PROGRAM_ONLY=1 node tests/bench/history-threshold.mjs
```

The file test uses wheel input in three 2 MiB programs near the start, middle and end of a 1 GiB document. It inserts a character, deletes an emoji and joins two lines across a section boundary. It checks undo and redo after each edit and types again while the first save reply is pending. Five whole-file comparisons include both 509 MiB gaps.

### Edit a norm in a fraction

Enable inline math. In [A buoy off course](mac-0.33.35/Off-course.md), click the denominator and paste `\frac{3}{5}=60\%`. Press Esc and then ⌘Z. The original TeX should be selected. Press Esc to see the two norms again.

```sh
node tests/bench/readme-buoy.mjs
python3 -B tests/bench/verify-fractions.py
RILLMARK_MATH_METRICS=1 node tests/run.cjs --reuse --engine=webkit math-fraction-absolute math-fraction-group-scripts
RILLMARK_MATH_METRICS=1 node tests/run.cjs --reuse --engine=webkit math-fraction-angles math-fraction-rounding
```

Try `$\frac{\langle u,v\rangle}{\lceil x\rceil}$` with inline math on. The angle brackets and ceiling signs have fixed sizes. The tests cover inner products, intervals, floor and ceiling signs in both the numerator and denominator.

The Python check runs pdfTeX locally. The browser checks compare each formula’s width and its distances above and below the baseline in the editor and exported HTML, at four text sizes. They cover fixed signs with subscripts and paired scripts. Scalable delimiters use a separate layout.

### Move between code and prose

Open [A drifting buoy](mac-0.33.34/Drift.md) and click `speed`. Press ↓ once to select `javascript` and once more to move into the sentence below. Two presses of ↑ return to the same letter. Press ↓ again, type `js` and press Return. Use ⌘Z to restore the language and the cursor.

Turn on line numbers and try a long line with wrapping off. Click a word after scrolling sideways. The word should stay under the pointer through editing and undo. These controls require a complete code block with a short opening and closing line. A partial block keeps its source boundaries while the reader loads more of the document.

```sh
export RILLMARK_ENGINE=webkit
node tests/bench/readme-drift.mjs
node tests/run.cjs --reuse --engine=webkit fence-mac-arrows fence-mac-numbers fence-mac-pan fence-mac-reveal fence-mac-toolbar stream-context math-fraction-braces
python3 -B tests/bench/verify-fractions.py
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_CODE_SEAMS_ONLY=1 node tests/bench/history-threshold.mjs
RILLMARK_MAC_GIB_CODE_ONLY=1 node tests/bench/history-threshold.mjs
```

The first file test crosses seven 64 KiB boundaries in a 100 MiB file, including a split language name, emoji and line endings. The second scrolls through three sections of a 1 GiB file, changes a language and types one more character while the save reply is pending. It compares the entire file against the expected bytes before and after reopening. The math checks use pdfTeX from TeX Live and compare fixed braces in the editor and the exported HTML.

### Edit an underlined heading

Open [A square garden](mac-0.33.33/Garden.md) with inline math enabled. Click **Adding a path** and press ⌘3, then ⌘/ to see `### Adding a path`. Press ⌘Z and check that the original line of dashes returns. Switch back with ⌘/ and click the fraction to edit its TeX.

In a rendered heading, Return splits the title at the cursor. At the end it opens a paragraph below the closing marks. Backspace at the beginning turns the title into plain text. These commands apply to complete, single-line titles up to 8,192 UTF-16 units. A partial page or a selection inside the source markers needs the original text.

```sh
export RILLMARK_ENGINE=webkit
node tests/bench/readme-garden.mjs
node tests/run.cjs --reuse --engine=webkit mac-heading-reader mac-heading-markers mac-heading-join math-fraction-brackets math-fraction-function-brackets
python3 -B tests/bench/verify-fractions.py
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_TITLE_SEAMS_ONLY=1 node tests/bench/history-threshold.mjs
RILLMARK_MAC_GIB_TITLES_ONLY=1 node tests/bench/history-threshold.mjs
```

The first file test puts Chinese text, emoji, CRLF and title markers across seven 64 KiB boundaries in 100 MiB. The second uses wheel input in three parts of a 1 GiB document. It types into the last title while the first save reply is pending. Every full-file comparison includes both 509 MiB gaps.

### Follow a footnote back to the second sentence

Open [A bend in the river](mac-0.33.32/Bend.md). Hover over the second `map`, then ⌘-click it. In the footnote, change *mile 3* to *mile 4*. While the caret is still there, click **↩2**. Focus should land beside **dusk**. Click either marker to edit its label in place. Printing or exporting HTML numbers the references and keeps both return links.

The Mac editor shows a label even before its definition exists. An unresolved reference stays literal in a regular HTML export. For files opened in pages, hovering starts a bounded search of up to 16 additional pages. ⌘-click to continue from there. Press Esc to cancel the jump.

```sh
export RILLMARK_ENGINE=webkit
node tests/bench/readme-bend.mjs
node tests/run.cjs --reuse --engine=webkit mac-note-input mac-note-definition mac-note-pages mac-note-export math-fraction-nested
python3 -B tests/bench/verify-fractions.py
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_NOTE_SEAMS_ONLY=1 node tests/bench/history-threshold.mjs
RILLMARK_MAC_GIB_NOTES_ONLY=1 node tests/bench/history-threshold.mjs
```

The typesetting check compares nested inline fractions with a 10 pt pdfTeX document using amsmath and amssymb. The disk checks create temporary 100 MiB and 1 GiB files. Seven 64 KiB boundaries cut through labels, punctuation and multibyte text. In the larger file, the test seeks to three regions, scrolls within each and changes a formula while the first save reply is pending. The native helper checks every byte after each save and after reopening.

### Edit a picture in a paragraph

Open [Twice as wide](images/River.md) beside the two stream icons. Click the river to select its description. Type `Sunrise` in one go. Press ⌘Z to restore both the old wording and its selection. Click the underlined path to replace just the destination. Right-click the picture to change its size.

Clicking an HTML image selects its entire `<img>` tag. To preserve its dimensions, click the value of `alt` or `src` before typing. A shared reference keeps its destination in the definition. With Smart Tab enabled for inline formats, Tab and Shift-Tab move to either side of the picture.

```sh
export RILLMARK_ENGINE=webkit
node tests/bench/readme-river.mjs
node tests/run.cjs --reuse --engine=webkit tests/mac-image-*.mjs math-fraction-groups math-fraction-operators
python3 tests/bench/verify-fractions.py
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_GIB_PICTURES_ONLY=1 node tests/bench/history-threshold.mjs
```

The reference check requires pdfTeX with amsmath and amssymb. The disk test creates a 1 GiB temporary document. It edits the last of three pictures in a paragraph, deletes a sized tag, replaces a fraction and changes a path while a save is pending. The Rust adapter compares the entire file after each save and after reopening.

### Replace one of two identical pictures

Open [One mark, two sizes](images/Logo.md) in its original folder. Both rows use the same PNG. Click the larger picture to select its description. The Markdown appears above the image. [Click the path below the image](mac-0.33.30/picture.png), type `./stream-dark.png` and press Tab. Only the larger image should change. Press ⌘Z to restore the old path and its selection, then ⇧⌘Z to redo the change. Keep both PNGs beside the note if you try this on a copy.

The smaller image has a width set with HTML. Clicking it selects the entire `<img>` tag. Click its caption or path below the picture to narrow the selection before typing. Table cells that mix images with text or equations use a small floating preview.

```sh
RILLMARK_ENGINE=webkit node tests/bench/mac-cell-icon.mjs
node tests/run.cjs --reuse --engine=webkit tests/mac-cell-picture*.mjs mac-cell-retain
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_GIB_GRID_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
```

The last check creates a temporary 1 GiB document. It holds the save acknowledgement while the path changes near the end of the file. The first save must contain the old path. The second save and the reopened document must contain the new path. The next row exercises deleting an HTML image, undoing the deletion and changing its caption during another save. Image replies come from a local test fixture. The Rust adapter checks all the bytes on disk. [0.33.30 results](mac-0.33.30/tests.json)

### Replace a fraction in a table

Enable inline math and open [How tall is the pine?](mac-0.33.27/Shadow.md). Click the denominator in **Height per meter**. Only the TeX between the two dollar signs should be selected. Type `\tan\theta` without pausing. Press ⌘Z once to restore the fraction and the original selection. The editor groups adjacent keystrokes less than 650 ms apart. Moving the cursor, pasting or starting a save ends the group.

Make the window narrower until the source no longer fits. The [preview](mac-0.33.28/narrow.png) now shows the complete TeX. Click before the second `\theta` and Shift-click after it. Only the denominator’s angle should be selected. Test it again by dragging backwards in the preview, replacing the selection and undoing the edit.

```sh
node tests/run.cjs --reuse --engine=webkit tests/mac-cell*.mjs tests/math-fraction*.mjs
RILLMARK_ENGINE=webkit node tests/bench/mac-shadow-cells.mjs
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_GRID_SEAMS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
python3 -B tests/bench/verify-fractions.py
```

The last command requires pdfLaTeX, amsmath and amssymb. It rebuilds 359 reference boxes. The 72 new examples cover signed polynomials, sums of functions and expressions such as `\sin(2x+1)` inside fractions. The browser tests measure width and distances above and below the baseline at four text sizes in the editor and exported HTML. [0.33.29 test data](mac-0.33.29/tests.json)

### Change one word in a table

Open [How far away was the lightning?](mac-0.33.26/Weather.md) in the source build. Select `ridge` on the 06:15 row and press ⌘I. The two asterisks appear around that word. The rest of the cell still shows the bold label and a typeset *t*. Type `summit`, undo twice, redo twice and save with the cell still active. Reopen the document and check that the six equations in the table still render. [See the selection](mac-0.33.26/weather.png)

```sh
node tests/run.cjs --reuse --engine=webkit tests/mac-cell*.mjs mac-heading-input mac-quote-input
RILLMARK_ENGINE=webkit node tests/bench/mac-weather-cells.mjs
RILLMARK_MAC_GRID_SEAMS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
```

The last check writes temporary documents through the native `document_io` example. It holds a save reply while replacing a formatted selection and compares the bytes after each save. [0.33.26 test results](mac-0.33.26/tests.json)

### Add a line inside a table cell

Open [Two dots on a wheel](mac-0.33.25/Wheel.md). Click the inner dot and press Return to select the outer dot’s cell. Click just before `6 cm` and type `Blue`. Press Shift-Return to put the distance on a line of its own. Undo once to join the lines. Redo, press Tab and save. The [0.33.25 checks](macOS-0.33.25.md) cover this sequence and the saved bytes at page boundaries.

```sh
node tests/run.cjs --reuse --engine=webkit mac-table-tab-range mac-table-return mac-cell-lines mac-cell-breaks mac-cell-scroll mac-save-cell grid-breaks math-fraction-chains math-fraction-factor-ink
RILLMARK_ENGINE=webkit node tests/bench/mac-wheel-lines.mjs
python3 -B tests/bench/verify-fractions.py
```

The final command uses local pdfTeX to verify the width, height and depth stored for each reference formula. The browser tests use those measurements directly and can run without TeX.

### Edit a repeated fraction and move across a row

Open [One fold, two triangles](mac-0.33.24/Folds.md). In the 3 cm row, click the second fraction and type `=4.5`. Press Right to pass the closing dollar sign, then Right again to reach the beginning of the total. At the end of that cell, Right takes you to the 4 cm row. Press Left to return to the end of the total. Undo once to restore the second fraction.

The [0.33.24 checks](macOS-0.33.24.md) cover the original row, an empty cell and rows on either side of a repeated header. The fold example also opens the saved Markdown and checks both fractions.

```sh
mkdir -p test-results
export PLAYWRIGHT_BROWSERS_PATH="$PWD/target/browsers" RILLMARK_ENGINE=webkit
node tests/bench/mac-fold-note.mjs
node tests/run.cjs --reuse --engine=webkit grid-mac-horizontal mac-fragment-horizontal mac-cell-equations mac-fragment-caret
```

### Write on both sides of a table

Open [One turn in two seconds](mac-0.33.23/Wheel.md). Click a speed in the last column. Press Up to move to the end of the preceding cell and Down to enter the next cell at its start. Click the angular speed formula in the last paragraph above the displayed equation, change its numerator, then undo.

To try the document boundaries, copy only the table into a new note. Press Command–Up, then Up again. Type `### ` to start a heading above the table. Press Command–Down, then Down again and type `> ` to start a quote below it. Before typing, the opposite arrow returns to the cell and leaves the file unchanged.

```sh
mkdir -p test-results
export PLAYWRIGHT_BROWSERS_PATH="$PWD/target/browsers" RILLMARK_ENGINE=webkit
node tests/bench/mac-wheel-note.mjs
node tests/run.cjs --reuse --engine=webkit grid-mac-leading grid-mac-tail-input mac-fragment-end mac-fragment-leave mac-fragment-arrows mac-fragment-reuse mac-fragment-caret
RILLMARK_MATH_METRICS=1 node tests/run.cjs --reuse --engine=webkit math-fraction-greek-bases math-fraction-differentials math-fraction-products math-fraction-variables
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_GRID_ONLY=1 node tests/bench/history-threshold.mjs
RILLMARK_MAC_GRID_SEAMS_ONLY=1 node tests/bench/history-threshold.mjs
RILLMARK_MAC_END_BLOCKS_ONLY=1 node tests/bench/history-threshold.mjs
```

The wheel replay clicks visible cells in a 3,200-row table, edits in both directions, then types during a save. The seam replay splits an escaped pipe, a four-byte character and a CRLF pair at a 64 KiB page boundary. It checks cell focus and undo across two saves. The last replay checks the ends of tables with up to 15,501 rows. All three compare the edited text and the bytes on disk.

For a 1 GiB file, allow several GiB of temporary space. The two runs below jump between the beginning, middle and end, then scroll within each region. The grid run edits an angular speed, deletes a cell value and types at a page seam while saving. It revisits all three tables after reopening. The Rust helper checks every byte of both 509 MiB gaps.

```sh
node --test tests/history-rebase.cjs tests/sample-regions.cjs
RILLMARK_MAC_GIB_ONLY=1 node tests/bench/history-threshold.mjs
RILLMARK_MAC_GIB_GRID_ONLY=1 node tests/bench/history-threshold.mjs
```

To measure key handling through synchronous layout, run `node tests/bench/mac-grid-step.mjs dist/index.html`. Pass two editor HTML files to alternate between builds. To check all 143 reference boxes against TeX Live 2026, run `python3 -B tests/bench/verify-fractions.py` with `pdflatex`, `amsmath` and `amssymb` installed.

### Edit a formula without moving the rest of the paragraph

Open [Where does the cart turn?](mac-0.33.22/Turn.md). Click the prime in `s'(t)` in the paragraph above the fraction. Type `v(t)`, then undo. The displayed equation below should stay unchanged. To try completion, start a quote with `> `, type `:smi` and press Return. The face should appear on the same line.

The first replay also checks typing `### ` on a blank page. The last two commands write temporary files through the Rust document handler, edit across pages, and compare the saved bytes with independently constructed text.

```sh
mkdir -p test-results
export PLAYWRIGHT_BROWSERS_PATH="$PWD/target/browsers" RILLMARK_ENGINE=webkit
node tests/bench/mac-cart-note.mjs
node tests/run.cjs --reuse --engine=webkit mac-alias-completion mac-code-padding mac-click-words math-mac-inline-blank math-mac-inline-rebase mac-math-late-prose
RILLMARK_MATH_METRICS=1 node tests/run.cjs --reuse --engine=webkit math-primes math-call-arguments math-index-punctuation math-side-limits
cargo +1.99.1 build --locked --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_TOKENS_ONLY=1 node tests/bench/history-threshold.mjs
RILLMARK_MAC_TAGS_ONLY=1 node tests/bench/history-threshold.mjs
```

Run `node tests/bench/mac-inline-prose.mjs dist/index.html` to measure input through synchronous layout with sixteen equations in a single quote. Pass two local HTML files to alternate between builds. The timer ends before the next frame appears.

### Type a heading and edit a quote

Open [One lake, two laps](mac-0.33.21/Laps.md) and change “fell” to “dropped” in the quote. Both time indices should stay in place. Command-click “second lap” to reach the log. The short replay also starts from a blank page and types the heading and quote markers one key at a time.

```sh
mkdir -p test-results
export PLAYWRIGHT_BROWSERS_PATH="$PWD/target/browsers" RILLMARK_ENGINE=webkit
node tests/bench/mac-lap-note.mjs
node tests/run.cjs --reuse --engine=webkit mac-glyph-arrows mac-structured-retain mac-reference-pages mac-reference-seams
node tests/run.cjs --reuse --engine=webkit math-greek-labels math-function-standalone math-fraction-greek
```

### Edit a shared reference next to a formula

Open [Two lines of light](mac-0.33.20/Light.md). Click “first line” and change “first” to “shorter”. The second link and both wavelengths should stay typeset. With Tab set to exit inline formatting, press Tab to close the markers. Command-click the second link to reach the spectrum table.

The first replay below checks the sample and writes a screenshot to `test-results/light-edit.png`. The last command creates a 100 MiB temporary note with its shared link definition on the final page. It scrolls in both directions, edits two labels, deletes text while a save is pending, reopens the note and checks every byte against an independent copy.

```sh
mkdir -p test-results
export PLAYWRIGHT_BROWSERS_PATH="$PWD/target/browsers" RILLMARK_ENGINE=webkit
node tests/bench/mac-light-note.mjs
node tests/run.cjs --reuse --engine=webkit mac-reference-live mac-reference-late mac-reference-command mac-link-follow mac-link-automatic mac-escaped-prose mac-entity-prose mac-prose-mapping
node tests/run.cjs --reuse --engine=webkit math-script-symbols math-mac-display-scripts math-greek-scripts
cargo +1.99.1 build --locked --release --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_REFERENCES_ONLY=1 node tests/bench/history-threshold.mjs dist/index.html native/target/release/examples/document_io
```

Add `RILLMARK_REFERENCE_GIB=1` to that last command to repeat the test with a 1 GiB document. Allow several GiB of temporary space. The timer starts when the editor receives the open document and stops at the first rendered reference. The page count covers body text requested from the host. Native scans are counted separately.

Replace `RILLMARK_MAC_REFERENCES_ONLY=1` with `RILLMARK_MAC_REFERENCE_SEAMS_ONLY=1` to place a fenced example and a split Unicode label on two successive scan boundaries. This test changes the destination, undoes and redoes the edit, saves twice and checks a backwards selection during a delayed read.

### Verify scrolling and saving

To exercise scrolling, edits, deletion, undo, redo and saving with a 1 GiB test file, allow several GiB of temporary disk space. The native test opens a disposable window and compares each saved file with its expected bytes.

```sh
mkdir -p target/preview
cp dist/index.html target/preview/index.html
python3 -B tests/native-windows.py target/preview/index.html --rendered 1024
```

## Edit a long paragraph with repeated equations

Open [A morning tide](mac-0.33.16/Tides.md) to see the finished note. The [typing test](../tests/bench/mac-tide-note.mjs) starts with two identical fractions. It adds a few words before both, clicks the second one, replaces it, and undoes the edit. The test also checks the Markdown in the save request.

The `--retype` run deletes the selected fraction and undoes the deletion. It then types `\fra` and uses Tab to accept the completion and fill both slots. Compare the [command menu](mac-0.33.17/tides-command.png) with the [live preview](mac-0.33.17/tides-editing.png). The adjacent fraction should stay typeset. The second disk run uses `\(…\)` between Chinese words and punctuation without any spaces.

Use the packaged page and the same Playwright installation as above. The native probe opens nine kinds of 100 MiB temporary documents three times each. It verifies the typesetting and measures layout, activation and simple text entry separately. Each run times the first synthetic edit and seven more in the same field, checking the caret, document and pending save after each change. Layout timings exclude startup and do not measure when pixels reach the display.

```sh
mkdir -p target/preview test-results
cp dist/index.html target/preview/index.html
export RILLMARK_ENGINE=webkit
python3 -B tests/input-cases-test.py
python3 -B tests/native-windows.py target/preview/index.html --first-input --rich
node tests/run.cjs --reuse --engine=webkit mac-first-screen mac-equation-cuts mac-long-equations mac-shifted-fragments math-mac-inline-retain flow-layout
node tests/run.cjs --reuse --engine=webkit math-mac-inline-legible math-mac-inline-empty math-mac-inline-replace
node tests/bench/mac-tide-note.mjs
node tests/bench/mac-tide-note.mjs --retype
cargo +1.99.1 build --locked --release --manifest-path native/Cargo.toml --example document_io
RILLMARK_MAC_EQUATION_LINE_ONLY=1 node tests/bench/history-threshold.mjs dist/index.html native/target/release/examples/document_io
RILLMARK_PAREN_LINE=1 RILLMARK_MAC_EQUATION_LINE_ONLY=1 node tests/bench/history-threshold.mjs dist/index.html native/target/release/examples/document_io
RILLMARK_EQUATION_SEAMS=1 RILLMARK_MAC_EQUATION_LINE_ONLY=1 node tests/bench/history-threshold.mjs dist/index.html native/target/release/examples/document_io
RILLMARK_MAC_GIB_FRACTIONS_ONLY=1 node tests/bench/history-threshold.mjs dist/index.html native/target/release/examples/document_io
```

The [boundary test](../tests/bench/mac-equation-seams.mjs) places seven fractions across separate 64 KiB reads. It removes each one, undoes the deletion, and replaces it with an indexed variable. On reopen, it checks every rendered subscript against the visible row label.

The [disk test](../tests/bench/mac-equation-line.mjs) gives each of 7,000 identical equations a visible number. It uses that number to predict the edited bytes independently of the caret. It scrolls, changes two expressions, deletes during a save, steps through history, then reopens the document. The Rust adapter compares the whole 100 MiB file, including untouched regions.

The [1 GiB test](../tests/bench/mac-gib-fractions.mjs) scrolls to paragraphs containing two identical fractions near the start, middle and end. It inserts an emoji and Chinese text before both, then deletes, restores and changes the second fraction. It also tests an edit during an outstanding save. The adapter compares the entire file after each save. On reopen, the test checks both equations and the order of each derivative.

## Reproduce Mac typing and disk checks

The [park exercise](mac-0.33.15/Park.md) starts from a blank note, enters a heading and a quote, completes a square root, and compares the save request with the expected Markdown. The following checks use temporary documents and an optimized Rust adapter.

```sh
mkdir -p test-results
export RILLMARK_ENGINE=webkit
node tests/run.cjs --reuse --engine=webkit mac-text-first math-mac-inline-draft math-mac-inline-dock math-mac-inline-reveal
node tests/bench/mac-park-note.mjs
cargo +1.99.1 build --locked --release --manifest-path native/Cargo.toml --example document_io
adapter=native/target/release/examples/document_io
RILLMARK_MAC_LATE_TEXT_ONLY=1 node tests/bench/history-threshold.mjs dist/index.html "$adapter"
RILLMARK_MAC_INDEX_ONLY=1 node tests/bench/history-threshold.mjs dist/index.html "$adapter"
RILLMARK_MAC_EQUATIONS_ONLY=1 node tests/bench/history-threshold.mjs dist/index.html "$adapter"
```

The late input test edits the last page before delivering the index reply, then deletes a character while a save receipt is pending. The index test moves a fence closer across a page boundary. The equation test reports time to an editable field, the first preview and complete typesetting separately. Its test adapter processes requests in order. The Mac app has separate workers for text and indexing.

For a 1 GiB run, set `RILLMARK_LATE_MIB=1024` on the late input command or `RILLMARK_EQUATION_MIB=1024` on the equation command. Allow several GiB of free space. On a locked Mac, the native test above also accepts `--controlled-rendered 1024` for hidden windows. This drives viewport updates directly and cannot measure visible frames.

## Recreate the README demo

With `cwebp` and `img2webp` on your PATH, run `RILLMARK_ENGINE=webkit node tests/bench/readme-demo.mjs`. The recorder opens [Echo in the Valley](Echo.md) in the local editor, selects the fraction, types the heading and quote, and checks that the result matches the original note. The English capture hides the localized word count. It saves the animated and still WebP images under `test-results/valley-en/`.

Run the remaining checks with Pandoc installed. The table capture types the Markdown heading, formula and table into the editor, visits every cell with Tab and switches to source with ⌘/. It opens the very same text in the second frame. The screenshot compares the two views. The shortcut switches between them in the app.

```sh
export RILLMARK_ENGINE=webkit
node --test tests/readme.cjs
node tests/bench/readme-brand.mjs
node tests/bench/readme-table.mjs
node tests/bench/readme-page.mjs
node tests/bench/mac-readme.mjs
```

Add `--zh` to the demo, table, page and editor checks for the Chinese edition. The brand script takes its version from the download link. Check the new images in `test-results/brand/`, `test-results/table-en/` and `test-results/table-zh/` before updating `docs/images/`. To check a release change, compare both download links and the [launch measurements](Launch.md) against the published ZIPs. In the Mac editor, ⌘-click follows section links and ⌥← returns to the link.
