# Mac startup measurements

[English](../README.md#performance) · [简体中文](../README.zh-CN.md#性能)

These measurements use the two **0.33.37** ZIPs from [Apple silicon](https://github.com/XiaoziLee/Rillmark/releases/tag/v0.33.37-macos-arm64) and [Intel](https://github.com/XiaoziLee/Rillmark/releases/tag/v0.33.37-macos-x86_64). The extracted executables matched the ZIP contents. Both ran on one Apple silicon Mac. Rosetta translated the Intel build. Results on Intel hardware may differ.

Each cell below measures milliseconds from the app’s own startup timer to its first frame signal. The editor sends that signal after two animation callbacks. It can still be indexing the rest of a large file. The timer excludes operating system work before the app starts, and the display may present the frame later.

Each round starts a fresh process for each document in the order shown. The first blank launch is included. System caches were left intact. The 100 MiB single line tests a different layout cost from the same size split into short paragraphs.

两个安装包都在同一台 Apple 芯片 Mac 上运行，Intel 版本通过 Rosetta 转译。每个数字的单位是毫秒。每轮按表中顺序分别启动独立进程，包含首次空白启动，保留系统缓存。首屏信号由两次动画回调触发，应用开始计时前的系统工作、实际屏幕刷新和全文件索引完成时间均未计入。

## Apple silicon

| Document | 1 | 2 | 3 | 4 | 5 | Median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Blank | 1951 | 586 | 544 | 560 | 544 | **560** |
| Short note | 834 | 567 | 546 | 546 | 535 | **546** |
| 1 MiB | 747 | 665 | 592 | 583 | 622 | **622** |
| 100 MiB | 569 | 644 | 551 | 532 | 552 | **552** |
| 1 GiB | 557 | 612 | 541 | 535 | 558 | **557** |
| 100 MiB on one line | 731 | 779 | 645 | 651 | 664 | **664** |

ZIP SHA-256 for `Rillmark-0.33.37-macOS-arm64.zip`

`46927c2c434a3ab11b422b83b3db7048832b9a07a18036d64a7309813eb5c817`

## Intel via Rosetta

| Document | 1 | 2 | 3 | 4 | 5 | Median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Blank | 2530 | 684 | 787 | 648 | 800 | **787** |
| Short note | 947 | 676 | 714 | 662 | 752 | **714** |
| 1 MiB | 718 | 700 | 724 | 689 | 721 | **718** |
| 100 MiB | 684 | 654 | 691 | 684 | 664 | **684** |
| 1 GiB | 677 | 661 | 838 | 658 | 665 | **665** |
| 100 MiB on one line | 855 | 768 | 857 | 965 | 796 | **855** |

ZIP SHA-256 for `Rillmark-0.33.37-macOS-x86_64.zip`

`936c21e6a9cee5cf35ac6fe116400ff042090e2f7936036f0068fd2dec780c6d`

## Repeat the measurement

The [startup probe](../tests/startup.py) uses a copy of [a short note](动能与速度.md) and generated files in a temporary directory. Run it from the project root after extracting each ZIP into a separate directory. The system path option restricts the app to macOS system command directories.

```sh
python3 -B tests/startup.py 5 --extended --system-path --arch arm64 --app arm64/Rillmark.app
python3 -B tests/startup.py 5 --extended --system-path --arch x86_64 --app x86_64/Rillmark.app
```
