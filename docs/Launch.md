# Mac startup measurements

[English](../README.md#performance) · [简体中文](../README.zh-CN.md#性能)

These measurements use the two **0.33.8** ZIPs from [Apple silicon](https://github.com/XiaoziLee/Rillmark/releases/tag/v0.33.8-macos-arm64) and [Intel](https://github.com/XiaoziLee/Rillmark/releases/tag/v0.33.8-macos-x86_64). The extracted executables matched the ZIP contents. Both ran on one Apple silicon Mac. Rosetta translated the Intel build. Results on Intel hardware may differ.

Each cell below measures milliseconds from the app’s own startup timer to its first frame signal. The editor sends that signal after two animation callbacks. It can still be indexing the rest of a large file. The timer excludes operating system work before the app starts, and the display may present the frame later.

Each round starts a fresh process for each document in the order shown. The first blank launch is included. System caches were left intact. The 100 MiB single line tests a different layout cost from the same size split into short paragraphs.

两个安装包都在同一台 Apple 芯片 Mac 上运行，Intel 版本通过 Rosetta 转译。每个数字的单位是毫秒。每轮按表中顺序分别启动独立进程，包含首次空白启动，保留系统缓存。首屏信号由两次动画回调触发，应用开始计时前的系统工作、实际屏幕刷新和全文件索引完成时间均未计入。

## Apple silicon

| Document | 1 | 2 | 3 | 4 | 5 | Median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Blank | 1704 | 532 | 514 | 529 | 575 | **532** |
| Short note | 572 | 524 | 525 | 506 | 518 | **524** |
| 1 MiB | 595 | 582 | 544 | 532 | 545 | **545** |
| 100 MiB | 555 | 519 | 513 | 510 | 533 | **519** |
| 1 GiB | 565 | 522 | 512 | 512 | 518 | **518** |
| 100 MiB on one line | 736 | 673 | 683 | 673 | 685 | **683** |

ZIP SHA-256 `ca79646c7576fcb63b783acf74d7f81cfc321c3c7502f1d62e5e8534022053a1`

## Intel via Rosetta

| Document | 1 | 2 | 3 | 4 | 5 | Median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Blank | 2186 | 629 | 610 | 621 | 651 | **629** |
| Short note | 738 | 632 | 599 | 612 | 613 | **613** |
| 1 MiB | 678 | 654 | 652 | 638 | 654 | **654** |
| 100 MiB | 640 | 632 | 620 | 618 | 607 | **620** |
| 1 GiB | 656 | 628 | 619 | 603 | 608 | **619** |
| 100 MiB on one line | 848 | 770 | 758 | 780 | 781 | **780** |

ZIP SHA-256 `a16e313046413010063c62fdd113307684bf7b4bf91fa1234a9d8151ce5810f7`

## Repeat the measurement

The [startup probe](../tests/startup.py) uses a copy of [a short note](动能与速度.md) and generated files in a temporary directory. Run it from the project root after extracting each ZIP into a separate directory. The system path option restricts the app to macOS system command directories.

```sh
python3 -B tests/startup.py 5 --extended --system-path --arch arm64 --app arm64/Rillmark.app
python3 -B tests/startup.py 5 --extended --system-path --arch x86_64 --app x86_64/Rillmark.app
```
