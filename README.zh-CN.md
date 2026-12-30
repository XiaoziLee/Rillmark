<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/stream-dark.png">
    <img src="docs/images/stream-light.png" width="92" alt="溪墨的溪流和朝阳">
  </picture>
</p>
<h1 align="center">Rillmark · 溪墨</h1>
<p align="center"><strong>在 Mac 上写 Markdown，边写边排版。</strong></p>
<p align="center">
  <img src="docs/images/mac-preview.png" width="297" alt="0.33.37 试写版，macOS 13 及以上，Rust 内核">
</p>

<p align="center">
  <strong>下载</strong> &nbsp; <a href="https://github.com/XiaoziLee/Rillmark/releases/download/v0.33.37-macos-arm64/Rillmark-0.33.37-macOS-arm64.zip"><strong>Apple 芯片版 ↓</strong></a> &nbsp;·&nbsp; <a href="https://github.com/XiaoziLee/Rillmark/releases/download/v0.33.37-macos-x86_64/Rillmark-0.33.37-macOS-x86_64.zip"><strong>Intel 版 ↓</strong></a>
</p>

<p align="center">
  <a href="#上手">上手</a> · <a href="#动手试写">试写</a> · <a href="#功能">功能</a> · <a href="#性能">性能</a> · <a href="#常见问题">常见问题</a> · <a href="README.md">English</a>
</p>

键入 `###` 和一个空格，接下来写的就是三级标题。点一下分式，原处就能修改 TeX。按 Esc 收起公式编辑框，接着写下一句。整篇文稿保存为普通的 `.md` 文件。

> **下载版 0.33.37** · 界面为简体中文。安装包使用本地临时签名，尚未经过 Apple 公证。请先看[安装说明](docs/开始使用.md)，用文稿副本试写。

## 看看怎么写

### 在原文里改公式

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

打开[《山谷里的回声》](docs/山谷里的回声.md)。如果 **3 秒**后才听到回声，石壁有多远？点分式，输入 `\frac{340\times 3}{2}=510`，就能看到分数线和数字依次排好。计算结果由你填写。

### 用 Tab 写一张表

键入 `|时间|距离|`，按回车建表。输入 `1 秒`，按 Tab，再输入 `170 米`。再按一次 Tab，表格就多了一行。用 **⌘/** 可以在下面两种视图之间切换。

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/images/table-dark-narrow.webp">
  <source media="(max-width: 560px)" srcset="docs/images/table-light-narrow.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/table-dark.webp">
  <img src="docs/images/table-light.webp" width="100%" alt="同一篇回声记录的 Markdown 源码和排版效果。三行表格分别记录 1、2、3 秒对应的距离。">
</picture>

## 动手试写

**0.33.37** 支持在长引用中直接编辑，输入时保留排版。下载对应的 Mac 版，或[从源码构建](docs/构建与测试.md)，就可以试写下面的样稿。

### 给凌晨两点的记录补一行

打开[《灯塔值班日志》](docs/mac-0.33.37/Night-watch.md)，找到 **02:00**。点在 `east.` 的句号后面，按 **Shift+Return**，输入 `A second light follows.`。

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.37/night-watch-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.37/night-watch-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.37/night-watch-dark.png">
  <img src="docs/mac-0.33.37/night-watch-light.png" width="540" alt="灯塔值班日志。光标停在 02:00 的第二行末尾，左侧引用线贯穿所有记录。">
</picture>

两盏灯的记录写在同一段里。按 **⌘/** 查看原文，两行开头都有 `>`。再往下看，单独一行 `>` 把它们和 **02:10** 的记录隔开了。

<details>
<summary><strong>再试七个例子</strong></summary>

### 在 144 条拍摄记录里改第 65 条

打开[《六秒看完一天》](docs/mac-0.33.36/River-day.md)，滚到 **10:40**。点进 `cormorant`（鸬鹚），按 **⌘D** 选中这个词。

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.36/shot-log-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.36/shot-log-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.36/shot-log-dark.png">
  <img src="docs/mac-0.33.36/shot-log-light.png" width="420" alt="延时拍摄记录的第 61 至 69 条。第 65 条的时间是 10:40，单词 cormorant 已选中。">
</picture>

输入 `heron`（鹭）。时间依旧加粗，列表编号也保持连续。按 **⌘Z** 撤销，再按 **⌘/** 看源码，会发现每条记录都以 `1.` 开头。

### 从代码移到正文，再回到原处

打开[《漂流的浮标》](docs/mac-0.33.34/Drift.md)，点一下最后一行代码里的 `speed`。按 **↓**，右下角的语言名会被选中。

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.34/drift-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.34/drift-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.34/drift-dark.png">
  <img src="docs/mac-0.33.34/drift-light.png" width="772" alt="三行代码算出浮标的平均速度。代码块右下角的语言名 javascript 已选中。">
</picture>

再按 **↓** 进入下面的正文。按两次 **↑**，光标就回到 `speed` 里刚才点过的位置。

### 预报偏了多少？

开启行内公式，打开[《偏离航线的浮标》](docs/mac-0.33.35/Off-course.md)。浮标离预报位置 3 米，离出发的码头 5 米。

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.35/buoy-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.35/buoy-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.35/buoy-dark.png">
  <img src="docs/mac-0.33.35/buoy-light.png" width="772" alt="表格列出浮标的预报位移和实测位移。下面的分式用位置误差除以浮标到码头的距离。">
</picture>

点分母，粘贴 `\frac{3}{5}=60\%`，按 Esc 查看结果。按 **⌘Z**，原公式回来，TeX 源码仍然选中。

### 在原处改标题级别

开启行内公式，打开[《方形花园》](docs/mac-0.33.33/Garden.md)。点一下 **Adding a path**，按 **⌘3**。标题变小了，光标还在标题里。

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.33/garden-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.33/garden-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.33/garden-dark.png">
  <img src="docs/mac-0.33.33/garden-light.png" width="772" alt="光标停在 Adding a path 末尾。下面的分式比较了花园铺路前后的占地面积。">
</picture>

按 **⌘/** 查看源码。标题下方的短横线消失了，标题变成了 `### Adding a path`。按 **⌘Z**，原来的下划线就回来了。

### 同一条脚注，回到不同的句子

打开[《河湾》](docs/mac-0.33.32/Bend.md)。两句话都引用了同一张地图。鼠标停在第二个 `map` 上可以预览脚注，按住 **⌘** 点一下就能跳到脚注正文。

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.32/bend-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.32/bend-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.32/bend-dark.png">
  <img src="docs/mac-0.33.32/bend-light.png" width="772" alt="两句话引用同一张地图。编辑脚注时，两个返回箭头都留在脚注末尾。">
</picture>

把 *mile 3* 改成 *mile 4*，点 **↩2** 就能回到写着 **dusk** 的第二句。点第一个箭头，会回到写着 **dawn** 的第一句。

### 看着图片改说明

打开源码目录里的[《宽度翻倍》](docs/images/River.md)，点一下溪流。图片上方的 **River at dawn** 会自动选中。连续输入 `Sunrise`，再按一次 **⌘Z**，原来的说明和选区就都回来了。

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.31/river-dark-narrow.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.31/river-light-narrow.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.31/river-dark.png">
  <img src="docs/mac-0.33.31/river-light.png" width="772" alt="选中说明时图片仍在原处。下面的分式解释了正方形边长翻倍后，像素数为什么变成四倍。">
</picture>

想换图，点一下带下划线的文件名，输入 `./stream-dark.png`，按 Esc。溪流会变成浅青色。

### 在表格里换图、改公式

**同一张图用了两次，只换其中一处。** 打开源码里的[图标示例](docs/images/Logo.md)，点大图，Markdown 就出现在图片上方。[点图下的路径](docs/mac-0.33.30/picture.png)，输入 `./stream-dark.png`，按 Tab。大图里的溪流变成浅青色，小图保持原色。

**在窄表格里改长公式。** 在分式上方的 TeX 里点一下就能放置光标，拖动就能选中文字，表格留在原位。

<picture>
  <source media="(max-width: 560px) and (prefers-color-scheme: dark)" srcset="docs/mac-0.33.28/detail-dark.png">
  <source media="(max-width: 560px)" srcset="docs/mac-0.33.28/detail.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-0.33.28/narrow-dark.png">
  <img src="docs/mac-0.33.28/narrow.png" width="756" alt="单元格放不下整条公式。浮窗上方显示完整 TeX，下方显示正弦与余弦的比值。">
</picture>

打开[松树有多高？](docs/mac-0.33.27/Shadow.md)，启用行内公式。点 **Height per meter** 这一行的分母，选中两个美元符号之间的 TeX。连续输入 `\tan\theta`，把这个比值简写成正切。按一次 **⌘Z**，分式和原来的选区就一起回来了。

</details>

## 上手

1. 点苹果菜单里的「关于本机」。M 系列芯片选 **Apple 芯片版**，Intel 处理器选 **Intel 版**。
2. 在[下载页](https://github.com/XiaoziLee/Rillmark/releases)选择对应的 ZIP，解压后把 `Rillmark.app` 移到「应用程序」。
3. 按 **⌘O** 打开本地 Markdown 文稿。另起一行输入 `>` 和空格，左侧会出现引用线。连续按两次回车，回到正文。

## 功能

- **在排版后的页面上写作。** 用 Markdown 写标题、列表和任务清单，点一下加粗的词，星号就会重新出现。
- **在句子里穿插公式。** 可以直接修改行内 TeX。输入 `$$` 并回车，另起一行写公式。按 ⌘Return 继续写下文。
- **插入图片。** 把图片拖到段落中，再按需编辑 Markdown 里的路径或说明。
- **在长稿中定位。** 点大纲里的标题，或按 ⌃L 跳到指定行。编辑器优先排版眼前的段落，在后台为后文建立索引。
- **保存时继续写。** 在大文件里按 ⌘S，保存的是按键当时的内容。之后输入的文字仍标为未保存，再按一次 ⌘S 写入。

## 性能

下表记录了 **0.33.37** 两个下载版本从应用开始计时到收到文稿首屏信号的耗时。

| 测试文稿 | Apple 芯片 | Intel 经 Rosetta |
| --- | ---: | ---: |
| 短笔记 | 546 ms | 714 ms |
| 100 MiB | 552 ms | 684 ms |
| 1 GiB | 557 ms | 665 ms |
| 100 MiB 单行 | 664 ms | 855 ms |

在同一台 Apple 芯片 Mac 上分别启动五次，取中位数。长文稿按需读取，首屏出现后仍会继续索引。首次启动空白页时，Apple 芯片版用了 1.95 秒，Intel 转译版用了 2.53 秒。[测量方法与逐次记录](docs/Launch.md)

## 常见问题

**我原来的 Markdown 文件夹还能用吗？**

可以。直接打开原有文稿，保存后仍能用其他编辑器继续写。

**需要安装 Node.js 吗？**

运行 Mac 版无需安装 Node.js。界面使用系统 WebKit，Rust 负责文件读写，Markdown 引擎编译成 WebAssembly。浏览器测试会用到 Node.js。

**macOS 阻止打开时怎么办？**

试写版还没有经过 Apple 公证。请查看[安装说明和已知限制](docs/开始使用.md)，也可以[从源码构建](docs/构建与测试.md)。

**遇到问题，该提供哪些信息？**

请写明应用版本、macOS 版本、芯片和复现步骤。先用虚构的小样稿替换私人内容和文件路径，再到 [Issues](https://github.com/XiaoziLee/Rillmark/issues) 反馈。

[写作指南](docs/写作指南.md) · [构建与测试](docs/构建与测试.md)
