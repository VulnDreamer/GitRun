# GitRun Desktop · installer downloader

[Release files](https://github.com/VulnDreamer/GitRun/releases/tag/v0.4.0) · [npm](https://www.npmjs.com/package/gitrun-desktop) · [PyPI](https://pypi.org/project/gitrun-desktop/0.4.0/) · [中文使用说明](https://github.com/VulnDreamer/GitRun/blob/main/README.zh-CN.md)

Choose either client to fetch a GitRun 0.4.0 installer into the current directory. Both verify the download against the release's [SHA256SUMS.txt](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/SHA256SUMS.txt). Neither runs the installer. Docker is only needed to run containers.

**Node.js 22+**

```sh
npx gitrun-desktop@0.4.0 windows
```

**Python 3.10+**

```sh
python -m pip install gitrun-desktop==0.4.0
gitrun-desktop android
```

| Target | File |
| --- | --- |
| `windows` | Windows x64 NSIS installer |
| `linux` | Linux x86_64 AppImage |
| `deb` | Debian amd64 package |
| `android` | Android 8+ APK with a test signature |
| `msix` | Windows x64 MSIX with a self-signed test certificate |
| `cer` | Public MSIX certificate |

On x64 Windows or Linux, omit the target to select the EXE or AppImage. Elsewhere, specify a target. Add `--url` to print the link without downloading. For example, `gitrun-desktop deb --url` prints the Debian package URL.

Use a writable directory on a filesystem supporting hard links. If a file with the same name exists, choose another directory. The tool never overwrites the existing file. Checksums verify file integrity against the release manifest. The EXE and Linux packages are unsigned.

## 中文说明

选择上方任一命令，将最后的参数换成目标平台。两个工具都会把安装包下载到当前目录并校验 SHA-256，安装由你手动完成。目录需要支持硬链接，遇到同名文件请换一个目录。加 `--url` 只查看下载地址。Windows 的 `cer` 是公开证书，下载不会改变系统信任设置。
