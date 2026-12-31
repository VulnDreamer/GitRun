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
  await page.setViewportSize({ width: 1180, height: 800 });
  await page.locator("nav button").first().click();
  await page.evaluate(() => {
    const prev = window.__TAURI_INTERNALS__.invoke;
    const p = {
      name: "nginx",
      id: "gr-ui",
      origin: "fixture",
      fields: [],
      events: [],
      plan: {
        images: ["nginx:alpine"],
        ports: [18880],
        notes: [],
        digest: "testdigest",
        config: "{}",
        count: 1,
      },
      commands: { check: "check", start: "start" },
    };
    window.__TAURI_INTERNALS__.invoke = async (k, a) => {
      if (k === "analyze") {
        if (!a.opts.vars.includes("TAG=alpine")) throw "缺少必填变量 TAG。";
        if (a.opts.files["config/web"] !== "X=demo") throw "缺少 env_file";
        return p;
      }
      if (k === "advise") {
        if (!a.changes) return [p, { 18880: 18881 }];
        p.plan.ports = [18881];
        p.plan.digest = "newdigest";
        return [p, {}];
      }
      return prev(k, a);
    };
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("分析项目").click();
  await page.getByText(/缺少必填变量 TAG/).waitFor();
  await page.getByLabel("变量值 1").fill("alpine");
  await page.locator("input[multiple]").setInputFiles({
    name: "web",
    mimeType: "text/plain",
    buffer: Buffer.from("X=demo"),
  });
  await page.getByLabel("相对路径").fill("config/web");
  await button("重新分析").click();
  await button("应用推荐端口").click();
  await page.getByText("127.0.0.1:18881", { exact: true }).waitFor();
  assert.equal(await button("保存并启动").isDisabled(), true);
  await button("取消").click();
  await page.evaluate(() => {
    const prev = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (k, a) =>
      k === "status"
        ? {
            linux: true,
            standalone: true,
            compose: "docker-compose 1.29.2",
            engine: "28",
            endpoint: "rootless · unix:///run/user/1000/docker.sock",
            states: {},
            error: "",
          }
        : prev(k, a);
  });
  await page.getByRole("button", { name: "刷新", exact: true }).click();
  await page.getByText(/需要确认独立版/).waitFor();
  await page.locator("nav").getByText("环境检查", { exact: true }).click();
  const opt = page.getByRole("checkbox");
  assert.equal(await opt.isChecked(), false);
  await opt.check();
  await page.getByText(/建议升级到 Compose v2/).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS: offline messages, navigation, viewports 1180 / 740 / 390");
} finally {
  await browser.close();
}
