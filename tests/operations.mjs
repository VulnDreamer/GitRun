import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
await mkdir("out", { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1180, height: 800 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__TAURI_INTERNALS__ = {
      invoke: async (key) => {
        if (key === "library") return [];
        if (key === "status")
          return { engine: "", states: {}, error: "Docker 未连接" };
        throw Error(key);
      },
    };
  });
  await page.goto(pathToFileURL(resolve("dist/index.html")).href);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click({ timeout: 4000 });
  await click("运行中心");
  await click("查看演示");
  await page.screenshot({ path: "out/operations.png", fullPage: true });
  assert.match(await page.innerText(".io-panel"), /6.40 MiB/);
  await click("导出备份");
  await click("关闭预览");
  await click("回滚");
  assert.equal(await page.getByText("演示模式 · 禁止写入").isDisabled(), true);
  await page.screenshot({ path: "out/rollback.png", fullPage: true });
  await click("关闭预览");
  await click("对比新配置");
  assert.match(await page.innerText(".op-diff"), /redis:8-alpine/);
  for (const width of [740, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.screenshot({
      path: "out/ops-" + width + ".png",
      fullPage: true,
    });
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  }
  await click("关闭预览");
  await click("恢复副本");
  await click("关闭预览");
  await click("返回本机");
  page.on("dialog", (d) => d.accept());
  await click("EN");
  await click("Operations");
  await click("Demo");
  await page.setViewportSize({ width: 1180, height: 850 });
  await page.screenshot({ path: "out/operations-en.png", fullPage: true });
  assert.deepEqual(errors, []);
  console.log("operations UI passed");
} finally {
  await browser.close();
}
