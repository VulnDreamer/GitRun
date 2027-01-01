# GitRun

[English](README.md) · **简体中文** · [v0.4.0](https://github.com/VulnDreamer/GitRun/releases/tag/v0.4.0) · [PyPI](https://pypi.org/project/gitrun-desktop/0.4.0/) · [npm](https://www.npmjs.com/package/gitrun-desktop) · [MIT](LICENSE)

从公开 GitHub 仓库或本地 YAML 导入 Docker Compose 项目。Windows 和 Linux 可以预览、启动和管理容器，Android 用于检查、对比与分享配置。

## 下载安装包

| 平台 | 文件 | 运行条件 |
| --- | --- | --- |
| Windows x64 | [EXE 安装程序](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_x64-setup.exe) · [MSIX](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_x64.msix) · [公开证书](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_x64.cer) | 需要 WebView2。EXE 未签名，MSIX 使用自签名测试证书。 |
| Linux x86_64 | [AppImage](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_x86_64.AppImage) · [Debian 包](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_amd64.deb) | 基于 Ubuntu 24.04 构建，两个文件均未签名。 |
| Android 8+ | [APK](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_android-test.apk) | 沿用 0.3.0 测试签名，建议更新 Android System WebView。 |

用 [SHA256SUMS.txt](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/SHA256SUMS.txt) 核对下载文件。没有 Docker 时，桌面端仍可导入、预览和保存项目。启动容器前请在「环境检查」确认本机引擎与 Compose 可用。

[WinGet 收录申请 #524365](https://github.com/microsoft/winget-pkgs/pull/524365) 仍在审核中。请先使用上面的 Windows 安装包。

### 用命令行下载

npm 和 PyPI 的包名都是 **`gitrun-desktop`**。这两个工具会下载并校验安装包，由你决定何时运行。选择其中一种方式，在支持硬链接的可写目录执行。

**Node.js 22+**

```sh
npx gitrun-desktop@0.4.0 windows
```

**Python 3.10+**

```sh
python -m pip install gitrun-desktop==0.4.0
gitrun-desktop android
```

可将目标替换为 `windows`、`linux`、`deb`、`android`、`msix` 或 `cer`。加上 `--url` 只打印链接。工具不会覆盖同名文件。[完整参数](distribution/README.md)

## 运行中心

选择「运行中心 → 查看演示」，无需启动容器即可查看示例。返回本机后，前台约每 15 秒刷新一次。CPU 和内存显示采样值，网络与磁盘显示运行中容器的累计读写量。

![运行中心只读演示，显示资源采样、配置快照和卷备份](docs/operations.png)

| 要做的事 | 操作与影响 |
| --- | --- |
| 更新配置 | 选择「对比新配置」或「检查上游」。确认后自动保存旧快照，新配置在下次启动时生效。 |
| 检查镜像 | 通过 Buildx 向 Docker Hub 发送符合条件的公开镜像名称和标签，比较摘要，不拉取镜像。平台差异也可能导致摘要不同。 |
| 回滚配置 | 切换项目库里的配置，不会还原镜像或数据卷，也不会改变当前运行的容器。 |
| 备份与恢复 | 停止使用该卷的所有容器，准备可信的本地 `nginx:alpine` 镜像。恢复会创建独立项目与新卷，启动前请核对端口。 |
| 导出备份 | 每个命名卷生成一个未加密的 TAR 文件，另附 `manifest.json`。导出后请移到独立存储。当前版本没有 TAR 导入向导。 |

**移除项目前请先导出需要的备份。** 卷副本保存在同一 Docker 引擎中，移除项目后无法从该页面访问历史。

## Linux 桌面端 · x86_64

从[发布页](https://github.com/VulnDreamer/GitRun/releases)下载未签名的 AppImage 或 DEB，用统一的 SHA256SUMS.txt 核对文件。在 Ubuntu 24.04 构建，较旧的 glibc 可能不兼容。DEB 可用发行版的图形安装器打开，依赖 GTK 3、WebKitGTK 4.1 和 xdg-utils。桌面环境支持 FUSE 时，可执行以下命令运行 AppImage。

```sh
chmod +x GitRun_0.4.0_x86_64.AppImage
./GitRun_0.4.0_x86_64.AppImage
```

请另行准备 [Docker Engine 和 Compose 插件](https://docs.docker.com/engine/install/)。显式 DOCKER_HOST 仅接受本机 Unix 路径。默认依次探测 /var/run/docker.sock、XDG_RUNTIME_DIR 下的 rootless socket（缺省使用 /run/user/UID）和 Desktop 用户 socket。Docker Desktop for Linux 未验证。只有独立版 docker-compose 时，须在环境检查页明确同意；v1 变量等语义可能不同。GitRun 不提权、不改组、不改 socket 或引擎配置。docker 组权限等效于 root，请先了解 [Docker 官方权限说明](https://docs.docker.com/engine/install/linux-postinstall/)。

配置和数据分别使用 `$XDG_CONFIG_HOME/gitrun` 与 `$XDG_DATA_HOME/gitrun`，默认位于 `~/.config/gitrun` 和 `~/.local/share/gitrun`。迁移项目库前请关闭两端应用并备份目标数据，再复制 library.sqlite 及其 SQLite 配套文件。容器、卷和镜像仍留在原引擎。[验证范围与限制](docs/verification.md)

本地构建所需系统库见 [Linux 工作流](.github/workflows/build.yml)。准备稳定版 Rust 与 Node 24 后运行 `npm ci`、`npm test` 和 `npm exec -- tauri build --bundles deb,appimage`。

## 用一分钟试跑 Nginx

Windows、Linux 和 Android 都可以点 **EN** 或 **中文** 切换语言。切换时页面会刷新，请提前保存编辑内容。部分原生提示仍为中文。

[Windows x64 MSIX 测试包](https://github.com/VulnDreamer/GitRun/releases/tag/v0.4.0) 面向 Windows 10 内部版本 19041 及以上，需要 WebView2。未做 MSIX 安装实测。此包使用自签名测试证书，Windows 需要信任该证书才能安装。请先用统一的 SHA256SUMS.txt核对安装包和公开 CER，再决定是否信任。希望保持系统信任设置不变时，请使用 EXE 安装包。详见[微软测试签名说明](https://learn.microsoft.com/zh-cn/windows/msix/package/create-certificate-package-signing)。

1. 在 Linux 上启动本地 Docker Engine，或在 Windows x64 上启动使用 Linux 容器的 Docker Desktop。打开 GitRun，进入「环境检查」确认引擎和 Compose 可用。
2. 在「项目库」点击 Nginx，或粘贴 `https://github.com/VulnDreamer/GitRun/tree/main/examples`，点击「分析项目」。
3. 展开实际配置，确认镜像来源与命令。点击「保存并启动」。首次运行可能需要下载镜像。
4. 等容器启动后访问 [本机 18880 端口](http://127.0.0.1:18880/)，再从「运行日志」查看请求记录。
5. 点击「停止」可保留容器。点项目名称，选择「移除项目」可移除容器、项目网络和本地记录。容器可写层的文件会丢失，镜像和命名卷会保留。

关闭 GitRun 窗口不会停止容器。「运行中」表示容器进程在运行，服务可能还在初始化。

## 项目变量与本机端口

展开「项目变量与环境文件」，显式关联同目录的 .env，或在表单手动填写，手填值优先。针对服务的 env_file，选择需要的文件并填写对应相对路径，例如 config/app.vars。多个文件按顺序覆盖，environment 优先级最高。服务文件不提供项目级插值变量。程序不会按 YAML 中的路径自行读取电脑文件。GitHub 导入可提示同目录 .env.example 的字段名，填写后点「重新分析」。「生成 .env」会在确认后将表单明文导出。

支持单行 NAME=value，以及 `$VAR`、`${VAR}`、`${VAR:-默认值}`、`${VAR-默认值}`、`${VAR:?提示}`、`${VAR?提示}`、加号替代、嵌套默认值和 `$$` 转义。缺少无默认值的变量时中止导入，不自动继承宿主机变量。暂不支持完整 Compose 语法、多行环境变量及 env_file 长对象。

识别出的敏感环境字段不写入新快照，重新启动需重填对应字段，原始容器日志会隐藏。未识别字段和旧记录仍可能明文保存，请勿使用真实密钥。端口被占用时可在后续 512 个端口内推荐本机可用端口，应用后再次确认。日志中可查看调整记录。

[兼容性对照和发布流程](docs/verification.md)

## Android 配置助手

Android 8.0 及以上可安装测试 APK。建议使用较新的 Android System WebView。手机用于查看、收藏和分享原始 Compose 文件，电脑负责执行 Docker 命令。两端没有后台同步或远程控制服务。

1. 在手机上粘贴公开 GitHub 地址，选择本地 YAML，或粘贴原文。
2. 核对镜像、端口和检查提示。星标收藏可供离线查看。手机只做基础检查，最终以桌面端预览和 Compose 验证为准。
3. 选择「导出 YAML」保存到文件，或通过系统分享原文。传到电脑后用 GitRun 导入。收藏和导出的内容均未加密，请勿使用含私密信息的文件。

打开新配置后，在「对比收藏版本」选择旧配置。GitHub 来源还可以点「检查上游配置」。对比区只显示服务变更字段、镜像、端口和卷名变化，导出与分享仍包含原文。

<img width="310" src="docs/mobile-diff.png" alt="Android 收藏版本对比">

## 支持范围

| 输入或操作 | 当前行为 |
| --- | --- |
| 公开仓库 | 支持 owner/repo、仓库主页、tree 目录、blob 文件页面。分支名须为单段，路径仅支持英文、数字、点、横线和下划线。 |
| 文件 | 依次尝试 compose.yaml、compose.yml、docker-compose.yaml、docker-compose.yml。单个 UTF-8 文件上限 192 KiB。 |
| 服务 | 1 至 16 个基于现有镜像的服务。支持显式赋值的环境变量、TCP 短端口映射和简单命名卷。 |
| 运行 | 在本机独立项目名下执行 Compose。仅绑定 127.0.0.1，忽略原容器名称与重启策略。 |
| 暂不支持 | 私有仓库、源码构建、宿主目录、外部卷、特权模式、多文件合并、自动读取宿主机文件和 env_file 长对象。 |
| 无 Docker 时 | 可以导入、检查和保存。启动与日志功能需要本机引擎。 |

## 运行前请留意

- GitRun 读取指定配置和用户选择的关联文件。配置经过字段检查和规范化，预览展示实际传给 Compose 的内容。启动时使用保存的快照。仓库更新后可在运行中心检查上游配置。
- 配置检查无法证明镜像可信。镜像可执行代码、访问网络并占用本机资源。标签可能变化，配置摘要不代表镜像摘要。优先使用自己核验的镜像和固定摘要。参阅 [Docker Compose 信任模型](https://docs.docker.com/compose/trust-model/)。
- Windows 端在 `%LOCALAPPDATA%\app.gitrun.desktop\library.sqlite` 明文保存项目配置。请勿导入携带密钥或其他敏感信息的文件。移除项目前请自行备份数据。
- 遇到端口冲突时，可应用推荐端口或调整 YAML。GitRun 不会自动关闭占用端口的程序。

## 从源码构建

准备 Node.js 22.12 或更新版本、Rust stable MSVC、Visual Studio C++ Build Tools、Windows SDK 与 WebView2。参考 [Tauri 开发环境](https://v2.tauri.app/start/prerequisites/)。

```powershell
npm ci
npm run dev
npm test
npm run test:ui
node tests/operations.mjs
npm run installer
```

`test:ui` 需要 Microsoft Edge，使用模拟的离线环境。单独运行 `cargo test --manifest-path src-tauri/Cargo.toml github_live -- --ignored` 可检查公开 GitHub 下载行为。安装包输出到 `src-tauri/target/release/bundle/nsis/`。单独生成 Windows 程序可使用 `npm run build`。

### 构建 Windows MSIX

执行 `npm run build` 后，使用 PowerShell 7.4 及以上版本和 Windows SDK 中的 MakeAppx、SignTool。用 `./scripts/msix.ps1 -Unsigned` 试打包并核对解包结果。正式执行签名时，使用当前用户个人证书区中的代码签名证书，运行 `./scripts/msix.ps1 -Thumbprint <证书指纹>`。脚本把安装包、公开证书和校验清单写入 `out/msix/`，不会安装应用或修改证书信任设置。

### 构建 Android 测试包

准备 PowerShell 7.4+、JDK 21、Android SDK Platform 35 和 Build Tools 35.0.0。在当前终端设置 `JAVA_HOME`、`ANDROID_HOME`，安装 npm 依赖后运行以下命令。

```powershell
npm run test:mobile
./android/build.ps1
```

构建脚本调用 Android SDK 官方工具编译 Java 和网页资源，生成 `out/GitRun_0.4.0_android-test.apk`，并运行签名及对齐校验。首次运行会在用户目录的 `.android` 下创建本地测试密钥和密码文件，请保留在仓库外。自行构建和发布页的签名不同，不能直接覆盖安装。`test:mobile` 使用模拟网络响应和系统分享接口检查前端。

## 参与贡献

欢迎提交可复现的兼容性问题。请提供版本、错误信息和脱敏后的最小配置。请勿附上凭据、私有配置或完整日志。
