// Offline presentation tests. Rust and Docker are tested separately.
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

await mkdir("out", { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__TAURI_INTERNALS__ = {
      invoke: async (k) => {
        if (k === "library") return [];
        if (k === "status")
          return {
            compose: "",
            engine: "",
            endpoint: "",
            error: "Docker Desktop 未启动",
            states: {},
          };
        if (k === "analyze") throw new Error("此示例禁止启动");
        throw new Error("unexpected call: " + k);
      },
    };
  });
  await page.goto(pathToFileURL(resolve("dist/index.html")).href);
  for (const [width, height] of [
    [1180, 800],
    [740, 570],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.getByText(/暂时无法连接 Docker/).waitFor();
    assert.equal(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      true,
    );
    await page.screenshot({
      path: "out/offline-" + width + ".png",
      fullPage: true,
    });
  }
  await page
    .getByPlaceholder("https://github.com/owner/repo")
    .fill("example/repo");
  await page.getByRole("button", { name: "分析项目" }).click();
  await page
    .getByRole("alert")
    .getByText(/此示例禁止启动/)
    .waitFor();
  await page.getByText("环境检查", { exact: true }).first().click();
  await page.getByText("Docker Desktop 未启动", { exact: true }).waitFor();
  await page.getByText("运行日志", { exact: true }).first().click();
  await page.getByText("暂无日志").waitFor();
  await page.getByText("使用指南", { exact: true }).first().click();
  await page.getByText("第一次使用 GitRun").waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS: offline messages, navigation, viewports 1180 / 740 / 390");
} finally {
  await browser.close();
}
