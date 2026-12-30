# Your first note in Rillmark

[Home](../README.md) · [Build from source](Build.md) · [简体中文](开始使用.md)

## Choose your Mac

Open **Apple menu → About This Mac**. For an Apple M-series chip, choose [Apple silicon](https://github.com/XiaoziLee/Rillmark/releases/tag/v0.33.37-macos-arm64). For an Intel processor, choose [Intel](https://github.com/XiaoziLee/Rillmark/releases/tag/v0.33.37-macos-x86_64). Both builds require macOS 13 or later. The interface is currently in Simplified Chinese.

Download the ZIP under **Assets**. Each release lists its SHA-256 checksum. Expand the ZIP, move `Rillmark.app` to Applications and open it. The preview uses an ad hoc signature and has not been notarized by Apple. If macOS blocks it, you can [build the app locally](Build.md). Intel testing uses Rosetta on Apple silicon. A physical Intel Mac remains unverified.

## Write a paragraph

Open a copy of [Echo in the Valley](Echo.md) with ⌘O. Change the two seconds to three, then click the fraction. Type `\frac{340\times 3}{2}=510` and press Esc. The editor typesets the expression as you write. You supply the arithmetic.

| Try | What happens |
| --- | --- |
| `###` then Space | Start a third-level heading. Press Return to start a new paragraph. |
| `>` then Space | Start a block quote. Press Return twice to leave it. |
| `- [ ]` then Space | Start a checklist. Return adds another item. |
| `⌘/` | Switch between the formatted document and Markdown source. |
| `⌘Z` · `⇧⌘Z` | Undo or redo. |
| `⌘S` · `⇧⌘S` | Save or save a copy under a new name. |

## Before editing important work

Use a copy while evaluating the preview. In earlier tests, clicking a formula occasionally selected text in a neighboring paragraph. An unusually long single line also showed a caret offset. Check the selection before replacing text, especially after a large scroll.

Saving writes the document as it stood when you pressed ⌘S. Edits made while a save is in progress stay marked as unsaved. Press ⌘S again to include them. Recovery drafts are stored locally as plain text. Keep a separate backup of important files.

The preview supports a subset of TeX, diagrams and static HTML. It does not execute scripts in Markdown. Some document layouts may differ from other editors.
