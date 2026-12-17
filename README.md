# GitRun

Review a Docker Compose file from GitHub, see what will run, and start it locally on Windows. Built with Tauri, Rust, React and SQLite.

GitRun 从公开 GitHub 仓库或本地 YAML 文件导入简单的 Compose 项目。你可以核对镜像、端口、配置和命令，再决定是否启动。

[下载安装包](https://github.com/VulnDreamer/GitRun/releases) · [支持范围](#支持范围) · [从源码构建](#从源码构建) · [MIT](LICENSE)

![GitRun 桌面端管理本机 Nginx 示例](docs/desktop.png)

## 用一分钟试跑 Nginx

1. 在 Windows x64 上启动 Docker Desktop，使用本机 Linux 容器。打开 GitRun，进入「环境检查」确认引擎和 Compose 可用。
2. 在「项目库」点击 Nginx，或粘贴 `https://github.com/VulnDreamer/GitRun/tree/main/examples`，点击「分析项目」。
3. 展开实际配置，确认镜像来源与命令。点击「保存并启动」。首次运行可能需要下载镜像。
4. 等容器启动后访问 [本机 18880 端口](http://127.0.0.1:18880/)，再从「运行日志」查看请求记录。
5. 点击「停止」可保留容器。点项目名称，选择「移除项目」可移除容器、项目网络和本地记录。容器可写层的文件会丢失，镜像和命名卷会保留。

关闭 GitRun 窗口不会停止容器。「运行中」表示容器进程在运行，服务可能还在初始化。

## 支持范围

| 输入或操作 | 首版行为 |
| --- | --- |
| 公开仓库 | 支持 owner/repo、仓库主页、tree 目录、blob 文件页面。分支名须为单段，路径仅支持英文、数字、点、横线和下划线。 |
| 文件 | 依次尝试 compose.yaml、compose.yml、docker-compose.yaml、docker-compose.yml。单个 UTF-8 文件上限 192 KiB。 |
| 服务 | 1 至 16 个基于现有镜像的服务。支持显式赋值的环境变量、TCP 短端口映射和简单命名卷。 |
| 运行 | 在本机独立项目名下执行 Compose。仅绑定 127.0.0.1，忽略原容器名称与重启策略。 |
| 暂不支持 | 私有仓库、源码构建、宿主目录、外部卷、特权模式、多文件合并、环境文件和变量替换。 |
| 无 Docker 时 | 可以导入、检查和保存。启动与日志功能需要本机引擎。 |

## 运行前请留意

- GitRun 仅读取指定配置。配置经过字段检查和规范化，预览展示实际传给 Compose 的内容。启动时使用保存的快照。仓库更新后请重新导入。
- 配置检查无法证明镜像可信。镜像可执行代码、访问网络并占用本机资源。标签可能变化，配置摘要不代表镜像摘要。优先使用自己核验的镜像和固定摘要。参阅 [Docker Compose 信任模型](https://docs.docker.com/compose/trust-model/)。
- Windows 端在 `%LOCALAPPDATA%\app.gitrun.desktop\library.sqlite` 明文保存项目配置。请勿导入携带密钥或其他敏感信息的文件。移除项目前请自行备份数据。
- 遇到端口冲突时，请先检查原服务或调整本地 YAML 的主机端口。GitRun 不会自动关闭占用端口的程序。

## 从源码构建

准备 Node.js 22 或更新版本、Rust stable MSVC、Visual Studio C++ Build Tools、Windows SDK 与 WebView2。参考 [Tauri 开发环境](https://v2.tauri.app/start/prerequisites/)。

```powershell
npm ci
npm run dev
npm test
npm run test:ui
npm run installer
```

`test:ui` 需要 Microsoft Edge，使用模拟的离线环境。单独运行 `cargo test --manifest-path src-tauri/Cargo.toml -- --ignored` 可检查公开 GitHub 下载行为。安装包输出到 `src-tauri/target/release/bundle/nsis/`。单独生成 Windows 程序可使用 `npm run build`。

## English quick start

Start Docker Desktop with a local Linux engine. Open GitRun, choose **Nginx** or paste the [example directory](https://github.com/VulnDreamer/GitRun/tree/main/examples), and review the normalized configuration. Confirm to start, then open [localhost](http://127.0.0.1:18880/). Use the log view to check requests. Stop the project when finished.

The interface is in Chinese. Only simple, single-file, image-based Compose projects are supported. Containers can access the network. Inspect the images and commands before launching. Configuration is stored locally in plain text. Avoid secrets. Removing a project preserves named volumes and images.

## Contributing

欢迎提交可复现的兼容性问题。请提供版本、错误信息和脱敏后的最小配置。请勿附上凭据、私有配置或完整日志。
