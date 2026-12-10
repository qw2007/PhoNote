# PhoNote

**给上网课的人用的 Windows 截图笔记本。** 老师从定义翻到例题时，按一次 `Ctrl+Alt+P` 就能留下当前画面。等讲解告一段落，再把同一道题的板书和解法放进一篇 Markdown 笔记，补上自己的推导和疑问。截图、编辑、批注和导出都可以在本机完成，AI 按需开启。

[下载 Windows 版](https://github.com/qw2007/PhoNote/releases) · [跟一节网课试用](#跟一节网课试用) · [从源码运行](#从源码运行)

![PhoNote 网课笔记工作区：左侧是文件树和截图缓冲区，中间打开了导数的几何意义，右侧是复习批注](docs/images/course-workspace.png)

*本分支的桌面界面。示例把切线图、课堂推导和课后要回答的问题放在同一篇笔记里。*

## 上课前安装

1. 在发布页展开目标版本的 **Assets**，下载 `PhoNote-Setup-<版本>-x64.exe`，双击安装，从开始菜单打开 **PhoNote**。Windows x64 安装版自带后端和 Python 运行时。当前构建未签名，请核对下载来源。[GitHub Releases](https://github.com/qw2007/PhoNote/releases)
2. 打开右上角 **设置**，勾选 **使用内置后端**。默认笔记目录是 `%USERPROFILE%\PhoNote`，默认 AI 模式是 `off`。保存后重新打开设置，看到 **本机服务：已就绪** 就可以开始。
3. 在课件窗口按一次 `Ctrl+Alt+P`，切回 PhoNote 检查左下方 **图片区（缓冲区）** 有没有缩略图。若快捷键被占用，在 **设置 → 截图热键 → 录制** 中按下含修饰键的新组合并保存。多显示器环境会截取 Electron 枚举到的第一块屏幕，正式上课前可用这一步确认课件位置。

## 跟一节网课试用

以高等数学的《导数的几何意义》为例。下面四步可以在 AI 关闭时走完。

1. **听讲时留图。** 老师先画出经过两点的割线，再演示第二个点靠近切点。让课件停留在前台，在这两个时刻各按一次截图热键。两张图先存在缓冲区，可以继续听课。
2. **按知识点组成笔记。** 回到 PhoNote，在图片区依次点选刚才的两张图，缩略图角标会变成 **已选**。在上方标题框填入“导数的几何意义”，点 **组成笔记**。新笔记会自动打开，用到的图会从待整理区移入笔记。
3. **写下老师没有留在图上的那句话。** 在中央正文记录“割线的斜率是平均变化率，取极限才得到切线斜率”，点顶部 **保存笔记**。再到右侧批注区选 **整篇**，填入“课后练习：用定义求出 y = x² 在 x = 1 的切线斜率”，点 **添加批注**。正文和批注分开保存。目前文字选区和图片区域只记录锚点类型，复习提示用整篇批注即可。
4. **课后验算并带走笔记。** 从文件树重新打开这篇笔记，再做一遍批注中的题。在正文补上推导并保存，点 **导出 Markdown**，粘到本地 Markdown 编辑器。导出内容包括标题、已保存的正文和图片的本机绝对路径。发给同学时，随文复制图片并把链接改成相对路径。改错正文时，**查看版本** 可看历史条数和最近时间，**回滚到最新版本** 可恢复最近一次留存的正文。

下面是这节课保存后的正文节选。

```markdown
## 例题｜求 y = x² 在 (1, 1) 处的切线
取第二个点 (1+h, (1+h)²)，其中 h ≠ 0。
割线斜率 = ((1+h)² − 1) / h = 2 + h。
令 h 趋于 0，得切线斜率 2，切线方程为 y − 1 = 2(x − 1)。

## 易错点
约去 h 之后再求极限。直接把 h = 0 代入原来的差商会得到 0/0。
```

## 用 AI 复习这篇笔记

先保存正文，再到 **设置 → AI 模式** 选择一种方式。使用内置后端时，保存 AI 设置会重启本机服务。打开笔记，在下方 **讨论区** 输入“根据两张图，解释为什么求导时要先约去 h”，点 **发送**。也可以直接点 **让 AI 总结**。

| 模式 | 怎样使用 |
| --- | --- |
| `off`（默认） | 保持关闭即可完成整套课堂流程。 |
| `manual` | “让 AI 总结”会把含正文、批注和任务的文本复制到剪贴板。粘给自己选的模型，需要看图时手动附图。读完回复，将要保留的内容粘回笔记正文并保存。 |
| `openai` / `anthropic` | 选好服务后填入 **AI API Key**，可指定模型和 Base URL。提问时，后端会将笔记上下文和最多六张截图发给配置的服务。模型可给出摘要以及修改前后的文字，先看预览，再点 **套用补丁** 或 **丢弃**。 |

**套用补丁** 会依次处理本次预览中的建议。替换文字须在已保存的正文中唯一匹配，找不到或重复出现的片段会跳过，状态栏会显示结果。在线模式的自动化测试使用模拟模型响应，实际接入还取决于服务地址、模型和密钥。AI 密钥保存在本机应用设置中。

## 在手机上补拍习题

1. 让手机和运行 PhoNote 的电脑连到同一可信 Wi-Fi。在桌面 **设置** 勾选 **允许手机访问** 并保存，等服务就绪后重新打开设置。
2. 在手机浏览器输入“手机上打开”显示的完整地址（结尾是 `/notes/api/m`）。内置服务每次启动会选择端口，请使用当前显示的地址。
3. 点 **从相册 / 相机导入**，选图、填标题，再点 **组成笔记**。手机与桌面使用同一个笔记库。内置服务开放局域网后，同网内可连接服务的设备无需登录即可读写，使用完可关闭该选项。

## 导出与备份

**打开目录** 会打开设置中的笔记目录。`phonote.db` 保存正文、树、批注、版本和讨论记录，`media/` 保存按内容哈希命名的图片。同一张截图可以被引用，媒体文件只需存一份。

要带走整门课的笔记库，可在应用运行时用 PowerShell 调用备份。输入 **设置 → 本机服务** 显示的当前端口，返回的 `path` 指向 `backups/` 中包含数据库快照和图片的 ZIP。

```powershell
$port = Read-Host "本机服务端口"
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$port/notes/api/backup"
```

插件还提供 WebDAV 单主设备同步，通过后端配置和 API 使用。对真实 WebDAV 服务的兼容性需按服务验证。[DRiver-api 文档](https://github.com/qw2007/DRiver-api)

## 从源码运行

Windows 开发环境需要 Git、Node.js ≥ 22.12 和 Python ≥ 3.11。将 PhoNote 与 DRiver-api 两份源码置于同一父目录。下面在 **PhoNote 仓库根目录** 用 PowerShell 操作，按本分支的锁文件选择配套的后端版本。请在专用于 PhoNote 的 DRiver-api 副本中切换提交。[后端锁文件](backend/backend-lock.json)

**终端一**安装后端依赖并启动本机服务。下面使用单独的开发笔记目录。

```powershell
$lock = Get-Content .\backend\backend-lock.json -Raw | ConvertFrom-Json
git -C ..\DRiver-api switch --detach $lock.commit
python -m venv ..\DRiver-api\.venv
$python = "..\DRiver-api\.venv\Scripts\python.exe"
& $python -m pip install -e "../DRiver-api[images]"
& $python .\backend\sidecar.py --port 8000 --data-dir "$env:USERPROFILE\PhoNote-dev"
```

**终端二**仍从 PhoNote 根目录启动桌面端。

```powershell
npm ci
npm start
```

开发模式通过 HTTP 使用已启动的后端。在桌面 **设置** 取消勾选 **使用内置后端**，平台地址填 `http://127.0.0.1:8000`，将笔记目录设为与 `--data-dir` 相同的实际路径，保存后可试一次截图。上述本机服务默认只监听回环地址，平台 API Key 可留空。如果自行部署启用了鉴权的 DRiver-api，需启用 `pho_note` 插件和 `DRIVER_NOTES_UI=1`，使用带 `notes_read`、`notes_write` 作用域的钥匙读写。投屏设备可配只含 `notes_read` 的钥匙并在界面勾选 **只读模式**。

**构建 Windows 发行包**时，从同一 PhoNote 根目录运行以下命令。构建脚本先核对 DRiver-api 的远端地址、提交、工作树及版本，再写出后端 EXE 和来源元数据。

```powershell
& "..\DRiver-api\.venv\Scripts\python.exe" -m pip install -e "../DRiver-api[build,images]"
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-backend.ps1 -Platform ..\DRiver-api
npm run package
npm run installer
```

便携 ZIP 在 `dist/`，NSIS 安装程序在 `dist-installer/`。如果 npm 已安装依赖但缺少 Electron 二进制，可运行 `node node_modules/electron/install.js` 再试。[构建脚本](scripts/build-backend.ps1) · [CI 检查](.github/workflows/ci.yml)

## 和 DRiver-api 的关系

PhoNote 桌面端负责全局热键、屏幕采集、剪贴板和界面。Electron 主进程把笔记操作发给 DRiver-api 的 `pho_note` 插件，插件管理图片、笔记、批注、版本、AI 和备份。桌面版打包时选载这一项业务插件，手机页面也从它读取同一份数据。这就是 **plugins means functions** 在一款网课工具里的用法。[驱动库](https://github.com/qw2007/DRiver-api) · [产品设计与数据模型](docs/design/PhoNote.md) · [MIT 许可证](LICENSE)
