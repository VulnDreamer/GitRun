## GitRun 0.3.0

Linux desktop port for x86_64. The AppImage and DEB are unsigned. Run `chmod +x GitRun_0.3.0_x86_64.AppImage` and then `./GitRun_0.3.0_x86_64.AppImage` on a compatible system. Use a local Docker Engine with Compose v2. Docker Desktop for Linux is unverified. WSLg GUI and native CI Docker tests were separate. Package-manager installation, actual socket denial and an end-to-end desktop run are unverified at publication. See [validation limits](https://github.com/VulnDreamer/GitRun/blob/v0.3.0/docs/verification.md). Windows and Android keep the 0.2 feature set.

[English](https://github.com/VulnDreamer/GitRun/blob/v0.3.0/README.md) · [简体中文](https://github.com/VulnDreamer/GitRun/blob/v0.3.0/README.zh-CN.md)

- Fill in project variables, explicitly link environment files and review the resulting Compose configuration. GitRun only looks for a public variable template on GitHub. It does not fetch real environment files.
- Review all detected unsupported fields together. For a busy port, apply a free loopback port, check the changed configuration and confirm before starting.
- Values recognized as sensitive are masked and excluded from new desktop snapshots. Re-enter them on restart. Other values are stored in plain text. Review raw files before sharing.
- Android shows variable and file requirements. Docker runs on the desktop.

**Windows x64** requires WebView2 and a local Docker engine to run projects. The NSIS EXE has no Authenticode signature. The optional MSIX uses a self-signed test certificate. **MSIX installation has not been tested.** Installation requires Windows to trust the signer. Use the EXE to keep certificate trust unchanged.

**Android 8+** uses the previous test signing identity. Check the EXE, MSIX, public CER, APK, AppImage and DEB against the single SHA256SUMS.txt before installing.

## 简体中文

本版移植到 Linux x86_64，Windows、Android 保持原有功能。AppImage 和 DEB 均未签名。在兼容环境下执行 `chmod +x GitRun_0.3.0_x86_64.AppImage`，再运行 `./GitRun_0.3.0_x86_64.AppImage`。建议使用本地 Docker Engine 和 Compose v2。Docker Desktop for Linux 未验证。WSLg 界面与 CI 容器分开测试。发布时未验证系统安装、真实权限拒绝及桌面全流程。请查看[验证范围](https://github.com/VulnDreamer/GitRun/blob/v0.3.0/docs/verification.md)。

- 支持填写项目变量、手动关联环境文件、预览解析结果。GitHub 端只探测公开变量模板，不自动下载真实环境文件。
- 一次展示不支持的字段。端口占用时，可应用新的本机端口，复核后再确认启动。
- 识别出的敏感值默认打码，不写入新快照，再次启动需重新填写。普通字段仍明文保存。分享前请检查原文。
- Android 提示变量与关联文件需求，仍由电脑运行容器。

Windows x64 运行项目需要 WebView2 和本地 Docker 引擎。EXE 未做 Authenticode 签名。MSIX 使用自签名测试证书，**未做 MSIX 安装实测**。安装 MSIX 前 Windows 需要信任签名者。希望保留当前信任设置时，请选择 EXE。

Android 8 及以上沿用旧版测试签名。请使用 SHA256SUMS.txt 核对 EXE、MSIX、公开 CER、APK、AppImage 和 DEB。
