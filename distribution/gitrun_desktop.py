"""Download a verified GitRun release without running its installer."""
import argparse
import hashlib
import os
import platform
import sys
import tempfile
from pathlib import Path
from urllib.request import urlopen

VERSION = "0.4.0"
BASE = f"https://github.com/VulnDreamer/GitRun/releases/download/v{VERSION}/"
FILES = {
    "windows": "x64-setup.exe", "linux": "x86_64.AppImage", "deb": "amd64.deb",
    "android": "android-test.apk", "msix": "x64.msix", "cer": "x64.cer",
}


def save(stream, dest, expected):
    if dest.exists():
        raise FileExistsError(f"Already exists: {dest}")
    checksum = hashlib.sha256()
    with tempfile.TemporaryDirectory(dir=dest.parent) as td:
        tmp = Path(td) / "download"
        with tmp.open("xb") as f:
            while chunk := stream.read(1024 * 1024):
                checksum.update(chunk)
                f.write(chunk)
        if checksum.hexdigest() != expected:
            raise ValueError("SHA-256 mismatch")
        os.link(tmp, dest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", action="version", version=VERSION)
    parser.add_argument("target", choices=FILES, nargs="?")
    parser.add_argument("--url", action="store_true", help="Print the URL only")
    args = parser.parse_args()
    target = args.target
    if not target and platform.machine().lower() in ("amd64", "x86_64"):
        target = {"win32": "windows", "linux": "linux"}.get(sys.platform)
    if not target:
        parser.error("Choose windows, linux, deb, android, msix or cer")
    name = f"GitRun_{VERSION}_" + FILES[target]
    if args.url:
        print(BASE + name)
        return
    try:
        with urlopen(BASE + "SHA256SUMS.txt", timeout=30) as r:
            hashes = {line.split()[1]: line.split()[0] for line in r.read(16384).decode().splitlines() if line.strip()}
        with urlopen(BASE + name, timeout=90) as r:
            save(r, Path(name), hashes[name])
        print("SHA-256 OK", name)
    except (OSError, ValueError, KeyError, IndexError) as error:
        parser.exit(1, str(error) + "\n")


if __name__ == "__main__":
    main()
