# GitRun

[English](README.md) · **简体中文**

GitRun 从公开 GitHub 仓库或本地 YAML 文件导入简单的 Compose 项目。你可以核对镜像、端口、配置和命令，再决定是否启动。

[下载安装包](https://github.com/VulnDreamer/GitRun/releases) · [支持范围](#支持范围) · [从源码构建](#从源码构建) · [MIT](LICENSE)

![GitRun 桌面端管理本机 Nginx 示例](docs/desktop.png)

## GitRun 0.4.0 使用说明

- Windows 和 Linux 的运行中心显示项目 CPU、内存及网络和磁盘读写累计值。支持手动检查 GitHub 上游、对比本地配置、创建快照和回滚。变更在下次启动时生效。
- 检查镜像会通过 Buildx 向 Docker Hub 发送符合条件的镜像名与标签，只比较摘要，不自动拉取。平台差异也可能造成摘要不同。
- 备份命名卷前请先停止服务，并准备可信的本地 nginx:alpine 镜像。恢复会创建独立项目和数据卷。卷副本仍在同一引擎内，移除项目前请先导出。导出文件位于应用数据目录，包含明文 TAR 和清单，请妥善保管。暂未提供从 TAR 自动导入的向导。配置回滚不会恢复镜像和数据。
- Android 可与收藏或上游配置对比服务字段和卷名，仍由桌面端管理 Docker。三端支持中英文界面，部分原生提示保留中文。

![Operations demo](docs/operations.png)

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

<p><img width="305" src="docs/mobile-home.png" alt="GitRun Android 首页"> &nbsp; <img width="305" src="docs/mobile-preview.png" alt="GitRun Android 配置预览"></p>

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

- GitRun 读取指定配置和用户选择的关联文件。配置经过字段检查和规范化，预览展示实际传给 Compose 的内容。启动时使用保存的快照。仓库更新后请重新导入。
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
