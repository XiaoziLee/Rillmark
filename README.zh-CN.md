<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/rillmark-dark.png">
    <img src="docs/images/rillmark-light.png" width="248" alt="Rillmark">
  </picture>
</p>

<p align="center">
  Rillmark · 溪墨　在 Mac 上写 Markdown，边写边排版。
</p>

<p align="center">
  <a href="docs/开始使用.md"><strong>开始使用</strong></a>　·　<a href="docs/山谷里的回声.md">试写样稿</a>　·　<a href="README.md">English</a>
</p>

<picture>
  <source media="(max-width: 560px) and (prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/echo-dark-narrow-still.webp">
  <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="docs/images/echo-light-narrow-still.webp">
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/echo-dark-still.webp">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/echo-light-still.webp">
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/images/echo-dark-narrow.webp">
  <source media="(max-width: 560px)" srcset="docs/images/echo-light-narrow.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/echo-dark.webp">
  <img src="docs/images/echo-light.webp" width="100%" alt="Rillmark 编辑《山谷里的回声》。点分式查看 TeX，输入三个井号和空格写小标题，再用大于号和空格写引用。">
</picture>

## 下载 Rillmark

**0.33.8 试写版** · macOS 13 及以上 · 中文界面

| 你的 Mac | 下载 |
| --- | --- |
| Apple 芯片 · M 系列 | [下载 Apple 芯片版 ↓](https://github.com/XiaoziLee/Rillmark/releases/download/v0.33.8-macos-arm64/Rillmark-0.33.8-macOS-arm64.zip) |
| Intel 处理器 · x86-64 | [下载 Intel 版 ↓](https://github.com/XiaoziLee/Rillmark/releases/download/v0.33.8-macos-x86_64/Rillmark-0.33.8-macOS-x86_64.zip) |

在苹果菜单里打开「关于本机」，按芯片或处理器选择一个 ZIP。两个安装包均采用本地临时签名，尚未经过 Apple 公证，首次打开时系统可能会阻止启动。请先阅读[安装说明和已知限制](docs/开始使用.md)，用副本试写。

## 在原文里改公式

如果回声要 **3 秒** 才能听见，石壁有多远？

打开[《山谷里的回声》](docs/山谷里的回声.md)，点一下分式，输入 `\frac{340\times 3}{2}=510`。下方实时显示排版结果。按 Esc 回到正文。

## 从空白页到长稿

- **标题和引用**　行首键入 `###` 加空格写标题，回车后井号收起。键入 `>` 加空格，左侧出现引用线。
- **表格**　键入 `|时间|距离|` 后回车建表。按 Tab 换格，在最后一格按 Tab 续行。
- **长文档**　大文件先排版可见段落，后台继续索引。保存期间继续输入的文字会标为未保存，按 ⌘S 再次写入。

Rillmark 使用 Rust 构建，界面使用系统 WebKit。运行应用无需安装 Node.js。

[写作指南](docs/写作指南.md) · [构建与测试](docs/构建与测试.md) · [图文与公式示例](docs/风中的纸船.md)
