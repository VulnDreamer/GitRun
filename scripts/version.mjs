import fs from "node:fs";
import assert from "node:assert/strict";
const read = (p) => fs.readFileSync(p, "utf8");
const json = (p) => JSON.parse(read(p));
const v = json("package.json").version;
assert.match(v, /^\d+\.\d+\.\d+$/);
for (const x of [
  json("package-lock.json").version,
  json("package-lock.json").packages[""].version,
  json("src-tauri/tauri.conf.json").version,
  read("src-tauri/Cargo.toml").match(/^version = "([^"]+)"/m)[1],
  read("src-tauri/Cargo.lock").match(
    /name = "gitrun"\s+version = "([^"]+)"/,
  )[1],
  read("android/AndroidManifest.xml").match(/versionName="([^"]+)"/)[1],
])
  assert.equal(x, v);
assert.ok(
  read("src/main.tsx").includes(">v" + v) ||
    read("src/main.tsx").includes("v" + v),
);
assert.ok(
  Number(read("android/AndroidManifest.xml").match(/versionCode="(\d+)"/)[1]) >
    1,
);
if (process.env.GITHUB_REF_TYPE === "tag")
  assert.equal(process.env.GITHUB_REF_NAME, "v" + v);
console.log("Version OK", v);
