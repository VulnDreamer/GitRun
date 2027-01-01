# GitRun

**English** · [简体中文](README.zh-CN.md) · [v0.4.0](https://github.com/VulnDreamer/GitRun/releases/tag/v0.4.0) · [PyPI](https://pypi.org/project/gitrun-desktop/0.4.0/) · [npm](https://www.npmjs.com/package/gitrun-desktop) · [MIT](LICENSE)

Import a Docker Compose project from a public GitHub repository or a local YAML file. Preview, run and manage containers on Windows or Linux. Use Android to inspect, compare and share configurations.

## Download GitRun

| Platform | Files | Requirements |
| --- | --- | --- |
| Windows x64 | [EXE installer](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_x64-setup.exe) · [MSIX](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_x64.msix) · [Public certificate](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_x64.cer) | Requires WebView2. Unsigned EXE and self-signed test MSIX. |
| Linux x86_64 | [AppImage](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_x86_64.AppImage) · [Debian package](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_amd64.deb) | Built on Ubuntu 24.04. Both packages are unsigned. |
| Android 8+ | [APK](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/GitRun_0.4.0_android-test.apk) | Uses the 0.3.0 test certificate. Use an up-to-date Android System WebView. |

Check your download against [SHA256SUMS.txt](https://github.com/VulnDreamer/GitRun/releases/download/v0.4.0/SHA256SUMS.txt). You can import, preview and save projects without Docker. To start containers, verify the local engine and Compose in **Environment**.

[WinGet submission #524365](https://github.com/microsoft/winget-pkgs/pull/524365) is under review. Use the Windows downloads above in the meantime.

### Download from a terminal

The npm and PyPI packages are both called **`gitrun-desktop`**. They download and verify an installer, leaving you to run it. Choose either method and use a writable directory on a filesystem that supports hard links.

**Node.js 22+**

```sh
npx gitrun-desktop@0.4.0 windows
```

**Python 3.10+**

```sh
python -m pip install gitrun-desktop==0.4.0
gitrun-desktop android
```

Choose `windows`, `linux`, `deb`, `android`, `msix` or `cer`. Add `--url` to print the link only. Existing files are never overwritten. [Downloader reference](distribution/README.md)

## Operations

Select **Operations → Demo** to explore sample data without launching containers. In the local view, the foreground dashboard refreshes about every 15 seconds. CPU and memory are samples. Network and disk figures are cumulative totals for running containers.

![Read-only Operations demo showing resources, revisions and volume backups](docs/operations.png)

| Task | What happens |
| --- | --- |
| Update a configuration | Choose **Compare** or **Check upstream**. Confirming saves the old snapshot. The new configuration applies on the next start. |
| Check images | Buildx sends eligible public image names and tags to Docker Hub and compares digests without pulling images. Platform differences can also affect digests. |
| Roll back | Switch the saved configuration. Running containers, image bytes and volume data are unchanged. |
| Back up and restore | Stop all containers using the volume and prepare a trusted local `nginx:alpine` image. Restore creates a separate project and new volumes. Check ports before starting it. |
| Export a backup | GitRun writes one unencrypted TAR per named volume and a `manifest.json`. Move the export to separate storage. There is no TAR import wizard. |

**Export needed backups before removing a project.** Volume copies stay on the same Docker engine. Removing a project makes its history inaccessible from this page.

## Linux desktop · x86_64

Use the unsigned AppImage or Debian package from [Releases](https://github.com/VulnDreamer/GitRun/releases). Check both against SHA256SUMS.txt. Built on Ubuntu 24.04, older glibc versions may not work. Open the DEB with your distribution's package installer. It declares GTK 3, WebKitGTK 4.1 and xdg-utils. To run the AppImage in a desktop session with FUSE support:

```sh
chmod +x GitRun_0.4.0_x86_64.AppImage
./GitRun_0.4.0_x86_64.AppImage
```

Install [Docker Engine and the Compose plugin](https://docs.docker.com/engine/install/) separately. GitRun respects an explicit local Unix DOCKER_HOST and rejects remote endpoints. Otherwise it probes /var/run/docker.sock, the rootless socket under XDG_RUNTIME_DIR (fallback /run/user/UID), then the Docker Desktop user socket. Docker Desktop for Linux is unverified. A standalone docker-compose fallback requires explicit consent in Environment because v1 can interpret variables differently. GitRun does not request elevation or modify the daemon, socket or groups. Check [Docker's account permission guidance](https://docs.docker.com/engine/install/linux-postinstall/) first. Membership in the docker group effectively grants root access.

User directories are `$XDG_CONFIG_HOME/gitrun` and `$XDG_DATA_HOME/gitrun`, defaulting to `~/.config/gitrun` and `~/.local/share/gitrun`. To transfer the project library, close GitRun on both machines, back up the destination and copy library.sqlite and any associated SQLite sidecars. Containers, volumes and images stay on the original engine. See [verification and limitations](docs/verification.md).

For local builds use the dependencies listed in [.github/workflows/build.yml](.github/workflows/build.yml), stable Rust, Node 24 and `npm ci`. Then run `npm test` and `npm exec -- tauri build --bundles deb,appimage`.

## Quick start

The [Windows x64 MSIX](https://github.com/VulnDreamer/GitRun/releases/tag/v0.4.0) targets Windows 10 build 19041 or later and requires WebView2. It uses a self-signed test certificate. MSIX installation has not been tested. Windows must trust that certificate to install the MSIX. Verify the package and public CER using the unified SHA256SUMS.txt before evaluating trust. If you prefer to keep your trust settings unchanged, use the EXE installer. See [Microsoft’s test signing guidance](https://learn.microsoft.com/windows/msix/package/create-certificate-package-signing).

Use **EN** or **中文** to switch languages on Windows, Linux or Android. Switching reloads the page, so save your edits first. Some native messages remain in Chinese.

1. Start a local Docker engine on Linux x86_64 or Docker Desktop with Linux containers on Windows x64. Open **环境检查** (Environment) to check Docker and Compose.
2. In **项目库** (Library), choose the Nginx example. Alternatively, paste `https://github.com/VulnDreamer/GitRun/tree/main/examples` and click **分析项目** (Analyze).
3. Review the images, ports, normalized configuration and commands. Choose **保存并启动** (Save and start) when you trust the project. The first run may download the image.
4. Once Nginx is ready, open [127.0.0.1:18880](http://127.0.0.1:18880/). Check **运行日志** (Logs) to see the request.
5. Choose **停止** (Stop) to keep the container for later. To remove it, click the project name and select **移除项目** (Remove). This removes the containers, project network and local record. Data in a container’s writable layer will be lost. Images and named volumes remain.

Closing the window leaves containers running. The running indicator reports container state. The service inside may still be starting.

## Variables and local ports

Open **项目变量与环境文件**. Link the project's .env file explicitly or enter values. The form takes priority. Assign relative paths such as config/app.vars to the files referenced by a service's env_file list. Later files override earlier ones, and environment entries override the files. Service files do not supply project-level variables. GitRun never follows a path from YAML into your filesystem. GitHub import can suggest field names from a sibling .env.example. Fill the form and use **重新分析** to continue. **生成 .env** exports the form in plain text only after confirmation.

Use single-line NAME=value entries. Supported expressions include `$VAR`, `${VAR}`, `${VAR:-default}`, `${VAR-default}`, `${VAR:?message}`, `${VAR?message}`, alternatives with +, nested defaults and `$$`. Missing variables without a default stop import. No automatic host variable inheritance. Full Compose syntax, multiline dotenv values and long env_file objects are outside this release.

Recognized sensitive environment fields are hidden and omitted from new snapshots. Re-enter the resolved sensitive fields on restart. Raw container logs are hidden for these projects. Credentials in unrecognized fields and old snapshots may still be plain text. Avoid real secrets. A busy TCP port can be remapped to the next available loopback port within 512 positions. Review the changed preview before launch. Port changes appear in Logs.

[Compatibility results and release procedure](docs/verification.md)

## Android companion

Install the test APK on Android 8.0 or newer with an up-to-date Android System WebView. The phone has no remote control over Docker. There is no background sync.

1. Paste a public GitHub URL, choose a local YAML file, or paste the configuration text.
2. Inspect images, port mappings and warnings. Tap **收藏** (Favorite) for offline access. Mobile checks are preliminary. Review the desktop preview before running a project.
3. Tap **导出 YAML** (Export) to save the file, or **分享配置** (Share) to send the original text via the Android share sheet. Transfer the file to your computer and import it in GitRun. Saved and exported configurations are plain text. Keep secrets out of them.

Open a new configuration and select a saved baseline under **Compare favorite**. For GitHub sources, choose **Check upstream**. The comparison shows changed field names, images, ports and volume-name changes. Exports and shares still include the original YAML.

<img width="310" src="docs/mobile-diff.png" alt="Android comparison with a favorite">

## Supported configurations

| Feature | Desktop behavior |
| --- | --- |
| Public GitHub URLs | Accepts owner/repo, repository, tree directory and blob file links. Use single-segment branch names. Path segments support letters, digits, dots, hyphens and underscores. |
| Files | Searches for compose.yaml, compose.yml, docker-compose.yaml and docker-compose.yml in that order. One UTF-8 file up to 192 KiB. |
| Services | 1–16 image-based services. Supports explicit environment values, short TCP port mappings and simple named volumes. |
| Local execution | Generates a separate Compose project name, binds published ports to 127.0.0.1 and removes fixed container names and restart policies. |
| Unsupported | Private repositories, source builds, host mounts, external volumes, privileged mode, includes, automatic host file access and long env_file objects. |
| Without Docker | Import, preview and save configurations. Starting containers and retrieving logs require a local engine. |

## Before you run a project

- GitRun checks the fields and shows the normalized configuration sent to Compose. Starting a saved project uses that snapshot. Use Operations to check for upstream changes.
- A configuration check cannot establish image safety. Containers can run code, access the network and consume local resources. Tags can change. The configuration hash does not identify the image bytes. Prefer verified images pinned by digest. See [Docker’s Compose trust model](https://docs.docker.com/compose/trust-model/).
- On Windows, snapshots are stored in plain text in `%LOCALAPPDATA%\app.gitrun.desktop\library.sqlite`. Avoid importing credentials. Back up data before removing a project.
- If a port is already taken, review the suggested replacement. GitRun leaves other processes alone.

## Build from source

### Windows desktop

Install Node.js 22.12 or later, stable Rust for MSVC, Visual Studio C++ Build Tools, the Windows SDK and WebView2. See [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```powershell
npm ci
npm run dev
npm test
npm run test:ui
node tests/operations.mjs
npm run installer
```

The UI test uses Microsoft Edge and simulates an offline Docker engine. To check live public GitHub downloads, run `cargo test --manifest-path src-tauri/Cargo.toml github_live -- --ignored`. Find the NSIS installer under `src-tauri/target/release/bundle/nsis/`. Use `npm run build` for the executable alone.

### Windows MSIX

After `npm run build`, use PowerShell 7.4+ and the Windows SDK tools MakeAppx and SignTool. Run `./scripts/msix.ps1 -Unsigned` to check packaging and compare the unpacked files. For a signed build, run `./scripts/msix.ps1 -Thumbprint <certificate-thumbprint>` with a code signing certificate in the current user’s personal store. The script writes the installer, public certificate and hashes to `out/msix/`. It does not install the package or change certificate trust.

### Android test APK

Install PowerShell 7.4+, JDK 21, Android SDK Platform 35 and Build Tools 35.0.0. Set `JAVA_HOME` and `ANDROID_HOME` in your terminal. After `npm ci`, run the following commands.

```powershell
npm run test:mobile
./android/build.ps1
```

The build uses the Android SDK tools, verifies the signature and checks alignment. Output goes to `out/GitRun_0.4.0_android-test.apk`. The first build creates a local test key and password file under `.android` in your home directory. Keep both outside the repository. A self-built APK uses a different signing certificate from the release. The browser test uses a local fixture and a simulated sharing interface.

## Contributing

Compatibility reports are welcome. Include the app version, error message and a minimal configuration with sensitive values removed. Please leave out credentials, private files and full logs.
