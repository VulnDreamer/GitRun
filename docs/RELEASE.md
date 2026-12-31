## GitRun 0.4.0

- Windows and Linux add Operations, with per-project CPU and memory, total network and block I/O counters, configuration comparisons, snapshots and rollback. Compare a local file or explicitly check a GitHub source. A change takes effect on the next start.
- Check images sends eligible public image names and tags to Docker Hub via Buildx. It compares digests without pulling. Different digests can reflect different platforms.
- Stop services before copying named volumes. Restore creates a separate project. Export writes unencrypted TAR archives and a manifest to the app data directory. The copy helper needs a trusted local nginx:alpine image. Backups stay on the same engine until exported. Export before removing the project. There is no archive import wizard. Rollback does not restore data or image bytes.
- Android compares services and volume names with a favorite or the upstream file. It still cannot control Docker. All three clients offer Chinese and English controls. Some native diagnostics remain in Chinese.

Windows x64 needs WebView2. The NSIS installer and Linux AppImage and DEB are unsigned. MSIX uses a self-signed test certificate. Android 8+ retains the original test signing identity. Verify SHA256SUMS.txt before installing. MSIX installation and physical Android devices are unverified.

## GitRun 0.4.0 使用说明

- Windows 和 Linux 的运行中心显示项目 CPU、内存及网络和磁盘读写累计值。支持手动检查 GitHub 上游、对比本地配置、创建快照和回滚。变更在下次启动时生效。
- 检查镜像会通过 Buildx 向 Docker Hub 发送符合条件的镜像名与标签，只比较摘要，不自动拉取。平台差异也可能造成摘要不同。
- 备份命名卷前请先停止服务，并准备可信的本地 nginx:alpine 镜像。恢复会创建独立项目和数据卷。卷副本仍在同一引擎内，移除项目前请先导出。导出文件位于应用数据目录，包含明文 TAR 和清单，请妥善保管。暂未提供从 TAR 自动导入的向导。配置回滚不会恢复镜像和数据。
- Android 可与收藏或上游配置对比服务字段和卷名，仍由桌面端管理 Docker。三端支持中英文界面，部分原生提示保留中文。

Windows x64 需要 WebView2。EXE、AppImage 和 DEB 未签名。MSIX 使用自签名测试证书，Android 8+ 沿用原测试签名。安装前请核对 SHA256SUMS.txt。未验证 MSIX 安装及 Android 实体手机。
