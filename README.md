<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/stream-dark.png">
    <img src="docs/images/stream-light.png" width="92" alt="Rillmark stream and sunrise">
  </picture>
</p>
<h1 align="center">Rillmark</h1>
<p align="center"><strong>A live Markdown editor for macOS</strong></p>
<p align="center">
  <img src="docs/images/mac-preview.png" width="297" alt="Preview 0.33.37 · macOS 13 or later · Rust core">
</p>

<p align="center">
  <strong>Download</strong> &nbsp; <a href="https://github.com/XiaoziLee/Rillmark/releases/download/v0.33.37-macos-arm64/Rillmark-0.33.37-macOS-arm64.zip"><strong>Apple silicon ↓</strong></a> &nbsp;·&nbsp; <a href="https://github.com/XiaoziLee/Rillmark/releases/download/v0.33.37-macos-x86_64/Rillmark-0.33.37-macOS-x86_64.zip"><strong>Intel ↓</strong></a>
</p>

<p align="center">
  <a href="#quick-start">Start</a> · <a href="#writing-examples">Examples</a> · <a href="#features">Features</a> · <a href="#performance">Speed</a> · <a href="#faq">FAQ</a> · <a href="README.zh-CN.md">简体中文</a>
</p>

Write directly on the formatted page. Type `###` and a space for a heading, or click a fraction to edit its TeX. Press Esc and keep writing. Your document stays a plain `.md` file.

> **Downloads · 0.33.37** · The interface is in Simplified Chinese. Apple hasn’t notarized these builds, so macOS may block the first launch. [Read the installation notes](docs/Quickstart.md) and try a copy of your document first.

## See it in action

### Edit an equation in place

<picture>
  <source media="(max-width: 560px) and (prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/echo-en-dark-narrow-still.webp">
  <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/images/echo-en-light-narrow-still.webp">
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/echo-en-dark-still.webp">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/echo-en-light-still.webp">
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/images/echo-en-dark-narrow.webp">
  <source media="(max-width: 560px)" srcset="docs/images/echo-en-light-narrow.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/echo-en-dark.webp">
  <img src="docs/images/echo-en-light.webp" width="100%" alt="Editing an equation in Rillmark, then typing a heading and a block quote in the same note.">
</picture>

What if the echo takes **three seconds** to return? Open [Echo in the Valley](docs/Echo.md) and click the fraction. Type `\frac{340\times 3}{2}=510` to update the distance. Rillmark typesets the equation as you go.

### Make a table with Tab

Type `|Time|Distance|` and press Return. Enter `1 s`, press Tab, then enter `170 m`. Another Tab adds a row. Press **⌘/** to switch between the two views below.

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/images/table-en-dark-narrow.webp">
  <source media="(max-width: 560px)" srcset="docs/images/table-en-light-narrow.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/table-en-dark.webp">
  <img src="docs/images/table-en-light.webp" width="100%" alt="Two views of the same note. Markdown source and the formatted table showing echo times of 1, 2 and 3 seconds.">
</picture>

## Writing examples

In **0.33.37**, long quotes keep their formatting while you edit. Try the sample below with either Mac download or [build from source](docs/Build.md).

### Add a line to the 02:00 entry

Open [The night watch](docs/mac-0.33.37/Night-watch.md), a lighthouse keeper’s log. At **02:00**, click after `east.` and press **Shift+Return**. Type `A second light follows.`

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.37/night-watch-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.37/night-watch-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.37/night-watch-dark.png">
  <img src="docs/mac-0.33.37/night-watch-light.png" width="540" alt="The cursor sits after the new line at 02:00. The quote rule continues past the next timestamp.">
</picture>

Both lights belong to the same entry. Press **⌘/** to see the Markdown. Each line starts with `>`. A line containing just `>` separates the **02:10** entry.

<details>
<summary><strong>Try seven more examples</strong></summary>

### Edit frame 65 of 144

Open [A day in six seconds](docs/mac-0.33.36/River-day.md) and scroll to **10:40**. Click inside `cormorant` and press **⌘D** to select the word.

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.36/shot-log-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.36/shot-log-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.36/shot-log-dark.png">
  <img src="docs/mac-0.33.36/shot-log-light.png" width="420" alt="Frames 61 to 69 of a time-lapse shot log, with cormorant selected in frame 65 at 10:40.">
</picture>

Type `heron`. The timestamps stay bold and the list keeps its numbering. Press **⌘Z** to undo, then **⌘/** to see how the file is written. Every line in the list starts with `1.`.

### Move from code to prose and back

Open [A drifting buoy](docs/mac-0.33.34/Drift.md). Click `speed` on the last line of code. Press **↓** to select the language name.

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.34/drift-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.34/drift-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.34/drift-dark.png">
  <img src="docs/mac-0.33.34/drift-light.png" width="772" alt="The language name javascript is selected below three lines of code that calculate the buoy’s speed.">
</picture>

Press **↓** again to reach the sentence below. Press **↑** twice and the cursor lands back in `speed`.

### How far off was the forecast?

Open [A buoy off course](docs/mac-0.33.35/Off-course.md) with inline math on. The buoy missed its mark by 3 meters and drifted 5 meters in all.

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.35/buoy-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.35/buoy-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.35/buoy-dark.png">
  <img src="docs/mac-0.33.35/buoy-light.png" width="772" alt="The table gives the forecast and measured drift. Below, a fraction compares the position error with the distance from the pier.">
</picture>

Click the bottom of the fraction and paste `\frac{3}{5}=60\%`. Press Esc to see the result. **⌘Z** brings back the formula with its TeX selected.

### Change a heading in place

Open [A square garden](docs/mac-0.33.33/Garden.md) with inline math on. Click **Adding a path** and press **⌘3**. The heading gets smaller and the cursor stays in the title.

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.33/garden-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.33/garden-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.33/garden-dark.png">
  <img src="docs/mac-0.33.33/garden-light.png" width="772" alt="The cursor sits at the end of Adding a path. Below it, a fraction compares the garden’s area before and after adding the path.">
</picture>

Press **⌘/** to see what changed. The line of dashes is gone and the title reads `### Adding a path`. Press **⌘Z** to restore the underline.

### One footnote, two ways back

Open [A bend in the river](docs/mac-0.33.32/Bend.md). Both sentences cite the same map. Hover over the second `map` to read the note, then **⌘-click** it to jump there.

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.32/bend-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.32/bend-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.32/bend-dark.png">
  <img src="docs/mac-0.33.32/bend-light.png" width="772" alt="Two sentences cite the same map. While the footnote is being edited, both return arrows stay beside it.">
</picture>

Change *mile 3* to *mile 4*. Click **↩2** to return to **dusk**. The first arrow takes you back to **dawn**.

### Edit a picture without losing sight of it

Open [Twice as wide](docs/images/River.md) in the source folder and click the river. Rillmark selects **River at dawn** above the picture. Type `Sunrise`, then press **⌘Z** once. The original words come back, still selected.

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.31/river-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.31/river-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.31/river-dark.png">
  <img src="docs/mac-0.33.31/river-light.png" width="772" alt="The picture stays visible while its alt text is selected. The fraction below shows why doubling the width of a square takes four times as many pixels.">
</picture>

To swap the picture, click the underlined filename, type `./stream-dark.png` and press Esc. The river turns turquoise.

### Two edits in a table

**Change one picture without touching the other.** Open [One mark, two sizes](docs/images/Logo.md) from the source tree. Click the larger river. Its Markdown appears above the picture. [Click the path below it](docs/mac-0.33.30/picture.png), type `./stream-dark.png` and press Tab. Only the larger river turns turquoise.

**Edit a long formula in a narrow cell.** Click in the TeX above the fraction to move the cursor or drag to select text. The table stays in place.

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.28/detail-dark.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.28/detail.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.28/narrow-dark.png">
  <img src="docs/mac-0.33.28/narrow.png" width="756" alt="The table cell is too narrow for the expression. A popover shows the full TeX and the typeset ratio of sine to cosine.">
</picture>

Try it in [How tall is the pine?](docs/mac-0.33.27/Shadow.md) with inline math on. Click the denominator in **Height per meter** to select the TeX between the dollar signs. Type `\tan\theta` in one go. Press **⌘Z** once to bring back the fraction and its selection.

</details>

## Quick start

1. Open **Apple menu → About This Mac**. Choose **Apple silicon** for an M-series chip or **Intel** for an Intel processor.
2. Download the matching ZIP from [Releases](https://github.com/XiaoziLee/Rillmark/releases), unzip it and move `Rillmark.app` to Applications.
3. Open a local Markdown file with **⌘O**. Start a quote with `>` and a space. Press Return twice to get back to the paragraph below.

## Features

- **Write on the page.** Start headings, lists and checkboxes with Markdown. Click a formatted word to reveal its markers.
- **Mix text and math.** Edit inline TeX or type `$$` and press Return for a display equation. Press ⌘Return to continue below it.
- **Work with images.** Drop a picture into a paragraph and edit its Markdown path or description.
- **Move through long documents.** Jump to a heading in the outline or a line with ⌃L. Rillmark lays out the visible paragraphs while it indexes the rest.
- **Keep writing during a save.** In a large file, ⌘S saves a snapshot. Later keystrokes stay marked as unsaved until the next save.

## Performance

Time from app startup to the first document frame signal for the **0.33.37** downloads.

| Document | Apple silicon | Intel via Rosetta |
| --- | ---: | ---: |
| Short note | 546 ms | 714 ms |
| 100 MiB | 552 ms | 684 ms |
| 1 GiB | 557 ms | 665 ms |
| 100 MiB on one line | 664 ms | 855 ms |

Medians of five launches on one Apple silicon Mac. Large files load in sections, so indexing continues after the first frame. The first blank launch took 1.95 s on Apple silicon and 2.53 s under Rosetta. [Method and individual runs](docs/Launch.md)

## FAQ

**Can I use my existing Markdown folder?**

Yes. Open a file directly. You can edit the same plain text in another editor later.

**Does Rillmark need Node.js?**

No. The Mac app uses the system WebKit view. Rust handles file access and the Markdown engine runs as WebAssembly. The browser tests use Node.js.

**What if macOS blocks the app?**

The preview is not notarized. See the [quick start and known limitations](docs/Quickstart.md) or [build from source](docs/Build.md).

**What should I include in a bug report?**

Include the app version, macOS version, chip and shortest sequence of steps that reproduces it. Replace any private text or file paths with a small invented example before posting in [Issues](https://github.com/XiaoziLee/Rillmark/issues).
