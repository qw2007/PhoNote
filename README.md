# PhoNote

**给上网课的人用的 Windows 截图笔记本。** 老师从定义翻到例题时，按一次 `Ctrl+Alt+P` 就能留下当前画面。等讲解告一段落，再把同一道题的板书和解法放进一篇 Markdown 笔记，补上自己的推导和疑问。截图、编辑、批注和导出都可以在本机完成，AI 按需开启。

[下载 Windows 版](https://github.com/qw2007/PhoNote/releases) · [跟一节网课试用](#跟一节网课试用) · [从源码运行](#从源码运行)

![PhoNote 网课笔记工作区，左侧是高等数学课程目录和待整理截图，右侧正在编辑导数笔记](docs/images/course-workspace.png)

*上课时，正文和板书占据主工作区。点顶部的「问 AI」或「批注」可展开对应面板，应用会记住各自的开关。*

## 上课前安装

1. 在发布页展开目标版本的 **Assets**，下载 `PhoNote-Setup-<版本>-x64.exe`，双击安装，从开始菜单打开 **PhoNote**。Windows x64 安装版自带后端和 Python 运行时。当前构建未签名，请核对下载来源。[GitHub Releases](https://github.com/qw2007/PhoNote/releases)
2. 打开右上角 **设置**，勾选 **使用内置后端**。默认笔记目录是 `%USERPROFILE%\PhoNote`，默认 AI 模式是 `off`。保存后重新打开设置，看到 **本机服务：已就绪** 就可以开始。
3. 在课件窗口按一次 `Ctrl+Alt+P`，切回 PhoNote 检查左下方 **图片区（缓冲区）** 有没有缩略图。用副屏听课时，在 **设置 → 课件屏幕** 按预览图选中播放课件的屏幕并保存。默认跟随系统主屏幕；固定的屏幕断开后，PhoNote 会提示重新选择。若快捷键被占用，可在 **截图热键 → 录制** 中换一个组合。

## 跟一节网课试用

以高等数学的《导数的几何意义》为例。下面四步可以在 AI 关闭时走完。

1. **听讲时留图。** 老师先画出经过两点的割线，再演示第二个点靠近切点。让课件停留在前台，在这两个时刻各按一次截图热键。两张图先存在缓冲区，可以继续听课。
2. **把截图归入课程。** 第一次上课时，选中文件树的 **根目录**，点文件树标题旁的 **＋**，输入“高等数学”并按 Enter。选中这门课，在图片区选中两张图，填入“导数的几何意义”，点 **组成笔记**。新笔记会在该课程下打开，用到的图也会移出缓冲区。以后选中同一门课，点 **新建笔记** 就能在里面写一篇空白笔记。
3. **记下老师口头补充的推导。** 在正文写下“割线的斜率是平均变化率，取极限才得到切线斜率”。停笔后会自动保存，编辑区右上角显示 **已保存**。也可按 `Ctrl+S` 立即写入。点顶部 **批注**，选 **整篇**，填入“用定义求出 y = x² 在 x = 1 的切线斜率”，点 **添加批注**。收起面板即可继续听讲。
4. **课后验算并带走笔记。** 从文件树重新打开这篇笔记，再做一遍批注中的题。在正文补上推导并保存，点 **导出 Markdown**，粘到本地 Markdown 编辑器。导出内容包括标题、已保存的正文和图片的本机绝对路径。发给同学时，随文复制图片并把链接改成相对路径。改错正文时，**查看版本** 可看历史条数和最近时间，**回滚到最新版本** 可恢复最近一次留存的正文。

在文件树中可以用 ↑、↓ 浏览，←、→ 收起或展开目录，Enter 选中，F2 改名。下面是这节课保存后的正文节选。

```markdown
## 例题｜求 y = x² 在 (1, 1) 处的切线
取第二个点 (1+h, (1+h)²)，其中 h ≠ 0。
割线斜率 = ((1+h)² − 1) / h = 2 + h。
令 h 趋于 0，得切线斜率 2，切线方程为 y − 1 = 2(x − 1)。

## 易错点
约去 h 之后再求极限。直接把 h = 0 代入原来的差商会得到 0/0。
```

## 回到板书上看一道题

从 0.6.0 起，可以把问题标在某张截图的具体位置。以前保存的笔记也能添加这种批注。

1. 在笔记里点击截图打开大图。用 **＋**、**−** 调整大小，放大后可拖动画面。←、→ 切换这篇笔记的截图，Esc 回到正文。缩略图旁的 **附给 AI** 单独控制提问时使用哪些图。
2. 看到推导里的 `h ≠ 0` 时，点 **框选批注**，拖出矩形。松开后输入“为什么这里可以约掉 h？”，点 **添加批注**。
3. 下次打开这篇笔记，展开 **批注**，点击这条问题，就能回到同一张截图并看到高亮的公式。给正文做笔记时，也可以先选中一句话，再将批注范围改为 **选中的文字**。

![从批注回到原板书，矩形标出了导数推导里的 h 不等于零](docs/images/board-annotation.png)

## 用 AI 复习这篇笔记

打开笔记，点顶部 **问 AI**。在讨论区选择要附的正文范围，并在编辑区勾选这道题的截图。比如选中差商那一行和割线图，输入“为什么可以先约去 h？”。发送前可以核对选中的字数和图片数。

![导数笔记展开讨论和批注，已选择 DeepSeek 网页版并附上割线斜率的推导截图](docs/images/course-review.png)

**用网页版（无需 API Key）**

1. 选择 **DeepSeek 网页版** 或 **豆包网页版**。从讨论区打开官网，使用自己的账号登录。如应用内窗口无法完成验证码或第三方登录，点 **浏览器打开**。两种打开方式各自保留登录状态，服务和使用额度以官网为准。[DeepSeek 网页版](https://chat.deepseek.com/) · [豆包网页版](https://www.doubao.com/chat/)
2. 点 **复制问题**，先把问题和所选文字粘到网页对话框。如需看板书，勾选一张截图，点 **复制截图**，切回网页粘贴后发送。逐项粘贴可以避免图片覆盖剪贴板里的问题。
3. 复制网页的回答，回到原笔记，点 **导入回复 → 预览回复**。普通文字可以**存为讨论**或**追加到笔记**。如果模型返回了逐段替换建议，还可检查原文和改写内容，再点 **套用修改**。

**用官方 API（在 PhoNote 内直接得到回答）**

1. 在讨论区选择 **DeepSeek API** 或 **豆包 API**，进入 **配置**。使用内置后端时，填入该服务自己的模型 API Key。豆包使用火山方舟的 Key，并需选择账号已开通的模型或接入点 ID。官方 API 按服务商规则计费。[DeepSeek 接入指南](https://api-docs.deepseek.com/zh-cn/) · [火山方舟接入指南](https://docs.volcengine.com/docs/ark/compatible-with-openai-sdk?lang=zh)
2. 点 **保存设置并测试文字与看图**。测试分别发送固定文字和一张测试图，会产生模型请求。如果文字通过、看图失败，可以取消勾选截图后提问，或换用支持图片的模型。
3. 在讨论区点 **发送** 或 **让 AI 总结**。只有选定的正文和截图会随当前问题提交。要修改笔记时先确认预览；有其他窗口改过正文时，重新打开笔记再确认。

也可以选择 OpenAI 兼容服务、Anthropic 或手动复制。Windows 桌面端按服务分别加密保存密钥。使用独立部署的 DRiver-api 时，模型和密钥在该后端配置。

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

便携 ZIP 在 `dist/`，NSIS 安装程序在 `dist-installer/`。以上两个命令在打包后会自动打开桌面程序，在临时笔记库验证课程归档、截图成笔记、保存和面板偏好。也可以运行 `npm run test:workspace -- "安装目录\PhoNote.exe"` 单独检查指定程序。如果 npm 已安装依赖但缺少 Electron 二进制，可运行 `node node_modules/electron/install.js` 再试。[构建脚本](scripts/build-backend.ps1) · [CI 检查](.github/workflows/ci.yml)

## 和 DRiver-api 的关系

PhoNote 桌面端负责全局热键、屏幕采集、剪贴板和界面。Electron 主进程把笔记操作发给 DRiver-api 的 `pho_note` 插件，插件管理图片、笔记、批注、版本、AI 和备份。桌面版打包时选载这一项业务插件，手机页面也从它读取同一份数据。这就是 **plugins means functions** 在一款网课工具里的用法。[驱动库](https://github.com/qw2007/DRiver-api) · [产品设计与数据模型](docs/design/PhoNote.md) · [MIT 许可证](LICENSE)
