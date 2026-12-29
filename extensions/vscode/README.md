# 在 Rillmark 中打开

适用于本机 VS Code 和 Cursor 桌面端。离线安装 Rillmark 桌面应用和此 VSIX 后，从文件树、编辑标签页的右键菜单或命令面板选择「在 Rillmark 中打开」。文件树多选时只处理右击的那一项。命令面板使用当前编辑文稿。

首次安装时，在编辑器的扩展视图中打开「…」，选择「从 VSIX 安装」并指定 `Rillmark-VSCode-Cursor.vsix`。扩展标识为 `rillmark-local.open-in-rillmark`，不需要登录或发布服务。受限工作区、未命名文稿和远程地址不支持。打开前如有未保存修改，可选保存、只打开磁盘版本，或取消并保留编辑。

## 应用位置

| 系统 | 默认查找位置 |
| --- | --- |
| macOS | `/Applications/Rillmark.app`、`~/Applications/Rillmark.app` |
| Windows | 当前用户的 `%LOCALAPPDATA%\Programs\Rillmark\Rillmark.exe`、系统 Program Files 下的 `Rillmark\Rillmark.exe` |
| Ubuntu 或其他 Linux | `/usr/bin/rillmark`、`/usr/local/bin/rillmark`、`~/.local/bin/rillmark`、`/opt/rillmark/rillmark` |

便携版可在编辑器「用户设置」中搜索 `rillmark.executable`，填写本机绝对路径。例如 Mac 上选择 `/Users/yourname/Applications/Rillmark.app`。Windows 选择解压目录内的 `Rillmark.exe`，保持随包 DLL 在原处。路径不会作为命令解释，不拼接选项，也不展开环境变量或 `~`。在 macOS 上传入应用包时调用系统 `open -a`，其余情况把文稿路径直接交给程序。

`rillmark.extensions` 允许定义文本扩展名列表，默认包含 `md`、`markdown`、`mdown`、`mkd`、`mdwn`、`mkdn`、`mkdown`、`txt`。忽略扩展名大小写及前导点。只读取用户级设置，不使用仓库中的设置来指定启动程序。运行时没有第三方依赖、联网请求或后台扫描。扩展只把当前本地文稿的绝对路径交给应用。

## 从本地源码复核

在 Rillmark 仓库根目录执行以下命令。产物默认位于 `target/extensions/Rillmark-VSCode-Cursor.vsix`。使用 Python 3.10 及以上和 Node.js 18 及以上，无需安装打包器。

```sh
node --test tests/vscode-extension.mjs
python3 tools/vsix.py
python3 tests/vsix.py
```

可用 `python3 tests/vsix.py --cli "/path/to/code" --cli "/path/to/cursor"` 加做临时用户目录与扩展目录的安装、列出、卸载验证。命令位置和上下文参数依据 [VS Code 菜单贡献点](https://code.visualstudio.com/api/references/contribution-points#contributes.menus)，安装开关见 [VS Code 命令行说明](https://code.visualstudio.com/docs/configure/command-line#_working-with-extensions)。CLI 验证不包含在编辑器窗口里实际点按菜单。
