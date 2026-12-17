import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
await build({
  entryPoints: ["src/mobile.tsx"],
  bundle: true,
  minify: true,
  outdir: "out/assets",
  platform: "browser",
  target: "chrome80",
  jsx: "automatic",
  legalComments: "eof",
  define: { "process.env.NODE_ENV": '"production"' },
});
await copyFile("android/index.html", "out/assets/index.html");
