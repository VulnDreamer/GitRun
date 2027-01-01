#!/usr/bin/env node
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, link, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { join } from "node:path";

const version = "0.4.0";
const files = {
  windows: "x64-setup.exe",
  linux: "x86_64.AppImage",
  deb: "amd64.deb",
  android: "android-test.apk",
  msix: "x64.msix",
  cer: "x64.cer",
};
const root =
  "https://github.com/VulnDreamer/GitRun/releases/download/v" + version + "/";
const args = process.argv.slice(2);
async function get(name) {
  const response = await fetch(root + name, {
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) throw Error("Download failed: HTTP " + response.status);
  return response;
}
async function main() {
  if (args.includes("--version")) return console.log(version);
  const targets = args.filter((a) => a !== "--url");
  const target =
    targets[0] ??
    (process.arch === "x64"
      ? { win32: "windows", linux: "linux" }[process.platform]
      : null);
  if (
    args.includes("--help") ||
    targets.length > 1 ||
    !Object.hasOwn(files, target)
  ) {
    console.log("gitrun-desktop [windows|linux|deb|android|msix|cer] [--url]");
    if (!args.includes("--help")) process.exitCode = 2;
    return;
  }
  const name = "GitRun_" + version + "_" + files[target];
  if (args.includes("--url")) return console.log(root + name);
  const lines = (await (await get("SHA256SUMS.txt")).text())
    .trim()
    .split(/\r?\n/);
  const expected = lines
    .map((s) => s.trim().split(/\s+/))
    .find((parts) => parts[1] === name)?.[0];
  if (!expected) throw Error("Missing SHA-256");
  const dir = await mkdtemp(join(process.cwd(), ".gitrun-"));
  const tmp = join(dir, "download");
  try {
    const hash = createHash("sha256");
    const body = Readable.fromWeb((await get(name)).body);
    body.on("data", (part) => hash.update(part));
    await pipeline(body, createWriteStream(tmp, { flags: "wx" }));
    if (hash.digest("hex") !== expected) throw Error("SHA-256 mismatch");
    await link(tmp, name);
    console.log("SHA-256 OK", name);
  } finally {
    await rm(tmp, { force: true });
    await import("node:fs/promises").then((fs) => fs.rmdir(dir));
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
