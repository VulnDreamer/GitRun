import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const example = await readFile("examples/compose.yaml", "utf8");
  await page.route("https://gitrun.invalid/*", (route) => {
    const file = new URL(route.request().url()).pathname.slice(1);
    return ["mobile.css", "mobile.js", "index.html"].includes(file)
      ? route.fulfill({ path: "out/assets/" + file })
      : route.abort();
  });
  await page.route(
    "https://raw.githubusercontent.com/VulnDreamer/GitRun/main/examples/compose.yaml",
    (route) =>
      route.fulfill({
        body: example,
        headers: { "access-control-allow-origin": "*" },
      }),
  );
  await page.addInitScript(() => {
    window.sent = [];
    window.GitRunOutput = {
      send: (data, file) => window.sent.push({ data, file }),
    };
  });
  await page.goto("https://gitrun.invalid/index.html");
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.getByText("还没有收藏").waitFor();
  await page.screenshot({ path: "out/mobile-home.png", fullPage: true });
  await page
    .getByLabel("GitHub 地址")
    .fill("https://github.com/VulnDreamer/GitRun/tree/main/examples");
  await click("分析地址");
  await page.getByText("nginx:alpine", { exact: true }).waitFor();
  await click("收藏");
  await page.screenshot({ path: "out/mobile-preview.png", fullPage: true });
  await click("导出 YAML");
  await click("分享配置");
  assert.deepEqual(await page.evaluate(() => window.sent), [
    { data: example, file: true },
    { data: example, file: false },
  ]);
  await page.reload();
  await click("粘贴配置");
  await page
    .locator("textarea")
    .fill(
      'services: {welcome: {image: nginx:stable, ports: ["18080:80"], environment: {MODE: demoValue}}}',
    );
  await click("检查配置");
  await page.getByLabel("对比收藏版本").selectOption("0");
  await page.locator(".delta").waitFor();
  assert.match(await page.locator(".delta").innerText(), /nginx:stable/);
  assert.ok(!(await page.locator(".delta").innerText()).includes("demoValue"));
  await page.screenshot({ path: "out/mobile-diff.png", fullPage: true });
  await click("返回项目库");
  await page.locator(".row").first().click();
  await click("取消收藏");
  await click("返回项目库");
  await page.locator("input[type=file]").setInputFiles("examples/compose.yaml");
  await page.getByText("nginx:alpine", { exact: true }).waitFor();
  await click("返回项目库");
  await click("粘贴配置");
  const area = page.locator("textarea");
  await area.fill("services: [");
  await click("检查配置");
  await page.getByRole("alert").waitFor();
  await area.fill(
    'services: {web: {image: nginx, privileged: true, volumes: ["./data:/data"]}}',
  );
  await click("检查配置");
  await page.getByText(/暂不支持 privileged/).waitFor();
  await page.getByText(/含宿主目录/).waitFor();
  assert.equal(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    true,
  );
  await click("返回项目库");
  await click("粘贴配置");
  await area.fill(
    "services: {web: {image: nginx, env_file: web.vars, environment: {API_KEY: demoPrivate, MODE: '$MODE'}}}",
  );
  await click("检查配置");
  await page.getByText(/桌面版填写项目变量/).waitFor();
  assert.ok(!(await page.locator("body").innerText()).includes("demoPrivate"));
  await click("收藏");
  await page
    .getByRole("alert")
    .getByText(/请先移除/)
    .waitFor();
  await click("返回项目库");
  page.on("dialog", (d) => d.accept());
  await click("EN");
  await page.getByText("Review Compose").waitFor();
  await page.screenshot({ path: "out/mobile-en.png", fullPage: true });
  assert.deepEqual(errors, []);
  console.log(
    "PASS mobile web: GitHub fixture, upload, paste, validation, favorites, persistence, export and share bridge arguments",
  );
} finally {
  await browser.close();
}
