# Latin Modern Math 1.959

- 字体与原始说明来自 TeX Live 2026 的 lm-math 包。[CTAN 发布页](https://ctan.org/pkg/lm-math)与[完整原始发行包](https://mirrors.ctan.org/fonts/lm-math.zip)可供核对。
- 字体作者为 Bogusław Jackowski、Piotr Strzelczyk 和 Piotr Pianowski。版权年份为 2012–2014。
- 字体按 [GUST Font License](https://ctan.org/license/gfl) 发行，适用 [LPPL 1.3c](https://www.latex-project.org/lppl/lppl-1-3c/) 或更高版本。本目录保留上游 OTF、许可、说明和清单，完整发行包中的测试文档不随编辑器分发。
- latinmodern-math.otf 的 SHA-256 为 6075562b771f8b82f0c179e363389684f2dd09de30038269e2628e504bd7be0f。
- Rillmark 的构建脚本将全部 OpenType 表按原顺序无损压缩为 WOFF 1.0，再以 data URL 嵌入应用和含公式的带样式 HTML。未修改字体名称、字形、字距或数学布局数据。文件内的 CSS 注释保留许可与上游完整包地址。
- 字体仅应用于 MathML。普通文档无需加载和解码数学字体。构建和使用都不需要 TeX、外部字体服务或字体转换工具。

封装遵循 [W3C WOFF 1.0](https://www.w3.org/TR/WOFF/)。tests/math-font.mjs 会解压所有表，核对上游 OTF 的每个字节。
