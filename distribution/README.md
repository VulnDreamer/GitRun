# GitRun Desktop · installer downloader

Download a GitRun 0.4.0 installer from the official [GitHub release](https://github.com/VulnDreamer/GitRun/releases/tag/v0.4.0).
Verify SHA-256 against that release's SHA256SUMS.txt. The command writes to the current directory, never overwrites a file, and does not run the installer.
Use a filesystem with hard link support. No Docker daemon is required to download.

```sh
npx gitrun-desktop@0.4.0 windows
# or
python -m pip install gitrun-desktop==0.4.0
gitrun-desktop android
```

Select windows (x64 NSIS), linux (x86_64 AppImage), deb (amd64), android (test APK), msix or cer. With no target the tool selects a native x64 Windows or Linux package. Add --url to only print a link. Python 3.10+ or Node 22+ is required for the respective downloader.

The EXE and Linux packages are unsigned. MSIX and Android use test certificates. Checksums detect mismatches, not compromise of the release publisher.

这是 GitRun 官方安装包下载工具。按指定平台下载到当前目录，核对校验值，不执行安装。运行桌面容器功能仍需本地 Docker。
