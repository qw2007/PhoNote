# 核验 PhoNote 的 Windows 下载

[下载 v1.0.0](https://github.com/qw2007/PhoNote/releases/tag/v1.0.0) · [Windows 测试记录](https://github.com/qw2007/PhoNote/actions/runs/50055670576) · [GitHub 签名测试证明](https://github.com/qw2007/PhoNote/attestations/82843942) · [真实模型测试](https://github.com/qw2007/PhoNote/actions/runs/50060271513)

**v1.0.0 的 EXE 和 ZIP 内的程序没有 Windows 发布者签名。** GitHub 的证明把两个下载文件的 SHA-256 和通过测试的记录关联起来。它不提供 Windows 的发布者身份，也不涵盖视频或校验文件。

## 检查下载的文件

从 [GitHub Release](https://github.com/qw2007/PhoNote/releases/tag/v1.0.0) 下载安装包或便携版。在下载目录打开 PowerShell，按实际文件名运行下面的命令。

```powershell
Get-FileHash -Algorithm SHA256 .\PhoNote-Setup-1.0.0-x64.exe
```

| 文件 | SHA-256 |
| --- | --- |
| `PhoNote-Setup-1.0.0-x64.exe` | `b5eb0dce6a8cb0e8fd43fad70baad11f0db2bc4ea797ed53ca88d0e958887de7` |
| `PhoNote-1.0.0-win32-x64.zip` | `35e9e0cced331c0a72f85555f999bd424cf799aee380ce20e2e05d92e1707e6d` |

请逐位核对，大小写不影响结果。若不一致，请停止运行并重新下载。演示视频的校验值见 [SHA256SUMS](https://github.com/qw2007/PhoNote/releases/download/v1.0.0/PhoNote-1.0.0-SHA256SUMS.txt)。

### 用 GitHub CLI 核验签名测试证明

安装并登录 [GitHub CLI](https://cli.github.com/)，把下方的 `$file` 改成已下载的文件名。命令限定了仓库、工作流、执行分支和测试工作流所在的提交。验证两个文件时请分别运行。

```powershell
$file = '.\PhoNote-Setup-1.0.0-x64.exe'
$verified = gh attestation verify $file --repo qw2007/PhoNote --predicate-type https://in-toto.io/attestation/test-result/v0.1 --signer-workflow qw2007/PhoNote/.github/workflows/windows-release.yml --source-ref refs/heads/master --source-digest de8da997136dd3269596ddaf4f7a46e0b4a861ad --deny-self-hosted-runners --format json
if ($LASTEXITCODE) { throw 'GitHub 证明验证失败' }
$result = ($verified | ConvertFrom-Json)[0].verificationResult.statement.predicate
if ($result.result -ne 'PASSED' -or $result.failedTests.Count -or $result.passedTests.Count -ne 4) {
    throw '未找到四条通过的测试记录'
}
$result | Select-Object result, passedTests, url
```

这里验证的是 [in-toto 测试结果](https://github.com/in-toto/attestation/blob/main/spec/predicates/test-result.md)。[v1.0.0 源码](https://github.com/qw2007/PhoNote/tree/v1.0.0) 与后续用于检查已发布文件的[测试工作流](https://github.com/qw2007/PhoNote/blob/de8da997136dd3269596ddaf4f7a46e0b4a861ad/.github/workflows/windows-release.yml) 各有独立提交。[GitHub CLI 参数说明](https://cli.github.com/manual/gh_attestation_verify)

## 实际验证了什么

四台独立的 Windows Server 2025 测试机从公开下载地址取回文件，先与[仓库中固定的 SHA-256](../tests/releases/1.0.0.json) 比对，再运行程序。安装版使用当前账户静默安装，逐项检查系统卸载项、版本、桌面和开始菜单快捷方式。测试结束后执行卸载，确认程序、内置后端、快捷方式和卸载项已移除。

| 路径 | 运行内容 |
| --- | --- |
| 全新安装 | 从安装目录启动 PhoNote，运行工作区、截图、时间轴、工作台、课堂交互、阅读和对照复习七组测试。 |
| 0.3.1 → 1.0.0 | 实装旧版，再运行新版安装程序。检查升级后的应用登记、课程文件夹、编辑保存、批注和重启。 |
| 0.9.1 → 1.0.0 | 实装升级，并用旧版程序生成临时课程。检查 Markdown、图片关联、批注和课堂事件 ID，补写思路后重启再查。 |
| 便携 ZIP | 完整解压，在独立笔记库运行七组桌面测试，确认未创建系统安装项。 |

这些记录对应 Windows x64 当前账户的静默安装。不同 Windows 版本的交互式安装向导、企业安全策略和管理员安装需要分别检查。

### AI 与图片

[视觉测试工作流](../.github/workflows/vision.yml) 使用公开发布的便携版，在一次性 Windows 环境启动 [Qwen3-VL-2B-Instruct](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF) 和 llama.cpp。模型服务只监听本机回环地址。固定文字题和红蓝绿三色图通过后，同一张写着四位数字的图片会分别以原始 PNG 和笔记库默认 WebP 进入笔记问答。检查返回的数字和原文，确认回复没有直接改动笔记。

模型和解码工具只下载到测试机，不随 PhoNote 分发。使用此版本的 llama.cpp 自建服务时，若设置页看图通过、实际截图返回 HTTP 400，请检查模型服务能否读取 WebP，以及服务进程能否找到 `ffmpeg` 和 `ffprobe`。[解码实现](https://github.com/ggml-org/llama.cpp/blob/b13368/tools/mtmd/mtmd-helper.cpp#L561-L566)

## 维护者构建带 Windows 签名的版本

1. 按 [源码构建步骤](../README.md#从源码运行) 准备依赖和锁定版本的内置后端。将受信任的代码签名证书配置到 Windows 个人证书存储，确保签名账户能使用其私钥。硬件令牌按签发机构要求连接和解锁。不要提交证书包、密码或私钥。
2. 从 PhoNote 仓库根目录在 PowerShell 中选择目标证书的指纹，先预检，再构建。

```powershell
Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Select-Object Subject, Thumbprint, NotAfter
Get-ChildItem Cert:\LocalMachine\My -CodeSigningCert | Select-Object Subject, Thumbprint, NotAfter
$env:PHONOTE_SIGNING_THUMBPRINT = '替换为选定证书的40位指纹'
npm run package:signed -- -PreflightOnly
npm run package:signed
```

[签名构建脚本](../scripts/package-signed.ps1) 按指纹选择证书，要求签名成功，使用 SHA-256 和 [RFC 3161 时间戳](https://learn.microsoft.com/en-us/windows/win32/seccrypto/time-stamping-authenticode-signatures)。它检查安装包、启动程序、内置后端和提权辅助程序的签名、时间戳和签名人，从同一份程序生成便携 ZIP，重新解压验签并运行桌面测试。结果单独放入 `dist/signed/<版本>/<本次构建目录>/`，不会自动上传。

3. 签名会改变文件的哈希。发布新的签名构建时，重新生成校验文件，若同时发布演示视频请补入视频的哈希。在 `tests/releases/<版本>.json` 记录下载文件的 SHA-256，设置 `signed` 为 `true` 并填写 `signerThumbprint`。保留旧版本的公开记录。
4. 从默认分支手动运行 [Windows release verification](https://github.com/qw2007/PhoNote/actions/workflows/windows-release.yml)。带签名的版本还会检查安装后的卸载程序。所有 Windows 测试通过后，独立的签名任务为该次测试结果出具证明。视觉模型联测可单独运行 [Offline vision smoke test](https://github.com/qw2007/PhoNote/actions/workflows/vision.yml)。
