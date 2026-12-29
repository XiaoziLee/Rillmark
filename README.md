<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/rillmark-dark.png">
    <img src="docs/images/rillmark-light.png" width="248" alt="Rillmark">
  </picture>
</p>

<p align="center">
  Write Markdown on your Mac. See it take shape as you type.
</p>

<p align="center">
  <a href="docs/Quickstart.md"><strong>Quick start</strong></a>　·　<a href="docs/Echo.md">Try a note</a>　·　<a href="README.zh-CN.md">简体中文</a>
</p>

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

## Get Rillmark

**0.33.8 preview** · macOS 13 or later · Chinese interface

| Your Mac | Download |
| --- | --- |
| Apple silicon · M series | [Rillmark for Apple silicon ↓](https://github.com/XiaoziLee/Rillmark/releases/download/v0.33.8-macos-arm64/Rillmark-0.33.8-macOS-arm64.zip) |
| Intel · x86-64 | [Rillmark for Intel ↓](https://github.com/XiaoziLee/Rillmark/releases/download/v0.33.8-macos-x86_64/Rillmark-0.33.8-macOS-x86_64.zip) |

Find your chip in **Apple menu → About This Mac**. Each ZIP contains one app for one architecture. These builds are ad hoc signed and have not been notarized by Apple. macOS may block the first launch. See the [installation notes and known limitations](docs/Quickstart.md) before using the preview with important files.

## Try it in a minute

Open a copy of [Echo in the Valley](docs/Echo.md). If the echo takes **three seconds** to return, how far away is the cliff?

1. Click the fraction. Replace the expression with `\frac{340\times 3}{2}=510` and watch it update. Press Esc to return to the paragraph.
2. Type `###` and a space on a new line. Write a heading and press Return. The markers fold away.
3. Type `>` and a space to start a quote. Press Return twice to leave it. Use ⌘/ to check the Markdown.

## Inside the editor

- **Tables** · Type `|Time|Distance|` and press Return. Tab moves between cells and adds a row at the end.
- **Long documents** · Rillmark lays out visible paragraphs first and indexes the rest in the background. If you keep typing during a save, the newer changes stay marked as unsaved.
- **Local files** · Rust handles document I/O and compiles the Markdown engine to WebAssembly. The editor uses the system WebKit view. Running the app requires no Node.js installation.

[Build and test](docs/Build.md) · [Writing guide in Chinese](docs/写作指南.md) · [Demo note](docs/Echo.md)
