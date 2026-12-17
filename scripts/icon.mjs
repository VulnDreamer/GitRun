// A rounded square and a play symbol branching out of a Git graph.
import { deflateSync, crc32 } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
const folder = new URL("../src-tauri/icons/", import.meta.url);
mkdirSync(folder, { recursive: true });
const int = (value) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(value);
  return b;
};
const chunk = (name, data) => {
  const body = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([int(data.length), body, int(crc32(body))]);
};
function pixel(x, y) {
  const corner = Math.hypot(
    Math.max(Math.abs(x - 32) - 18, 0),
    Math.max(Math.abs(y - 32) - 18, 0),
  );
  if (corner > 14) return [0, 0, 0, 0];
  const dot = (a, b) => Math.hypot(x - a, y - b) < 5;
  if (
    dot(19, 17) ||
    dot(19, 47) ||
    dot(33, 17) ||
    (Math.abs(x - 19) < 2 && y > 17 && y < 47) ||
    (Math.abs(Math.hypot(x - 20, y - 17) - 13) < 2 && x >= 20 && y >= 17)
  )
    return [9, 45, 44, 255];
  if (x >= 31 && x <= 53 && Math.abs(y - 39) < (53 - x) * 0.63)
    return [9, 45, 44, 255];
  return [98 - y * 0.8, 241 - y * 0.48, 190, 255];
}
const n = 256,
  raw = Buffer.alloc(n * (n * 4 + 1));
for (let y = 0; y < n; y++)
  for (let x = 0; x < n; x++) {
    const i = (n * 4 + 1) * y + x * 4 + 1;
    const rgba = pixel((x * 64) / n, (y * 64) / n);
    raw.set(rgba, i);
  }
const png = Buffer.concat([
  Buffer.from("89504e470d0a1a0a", "hex"),
  chunk("IHDR", Buffer.concat([int(n), int(n), Buffer.from([8, 6, 0, 0, 0])])),
  chunk("IDAT", deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);
const header = Buffer.from(
  "00000100010000000000010020000000000016000000",
  "hex",
);
header.writeUInt32LE(png.length, 14);
writeFileSync(new URL("icon.png", folder), png);
writeFileSync(new URL("icon.ico", folder), Buffer.concat([header, png]));
