import { tr, Language } from "./language";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { parseDocument } from "yaml";
import { Logo, Stack } from "./Art";
import {
  Github,
  ArrowRight,
  FileUp,
  Clipboard,
  Star,
  Share2,
  Download,
  ChevronLeft,
  Trash2,
  Box,
  ChevronRight,
  LoaderCircle,
  CircleAlert,
} from "lucide-react";
import "./mobile.css";

declare global {
  interface Window {
    GitRunOutput?: { send: (text: string, asFile: boolean) => void };
    dismissPreview?: () => boolean;
  }
}
interface Entry {
  name: string;
  source: string;
  raw: string;
}
const key = "gitrun.favorites.1";
const size = 192 * 1024;
const example: Entry = {
  name: "Nginx",
  source: tr("内置示例", "Example"),
  raw: 'services:\n  welcome:\n    image: nginx:alpine\n    ports:\n      - "127.0.0.1:18880:80"\n',
};
function analyze(text: string) {
  if (new TextEncoder().encode(text).length > size)
    throw Error(tr("文件不能超过 192 KiB。", "File exceeds 192 KiB."));
  const doc = parseDocument(text, { prettyErrors: false, uniqueKeys: true });
  if (doc.errors.length || doc.warnings.length)
    throw Error(
      tr(
        "YAML 格式不受支持，请检查缩进、标签和重复字段。",
        "Check YAML syntax, tags and duplicate keys.",
      ),
    );
  const data = doc.toJS({ maxAliasCount: 0 });
  const services = data?.services;
  if (
    !services ||
    typeof services !== "object" ||
    Array.isArray(services) ||
    Object.keys(services).length === 0
  )
    throw Error(
      tr("没有找到有效的 services 服务列表。", "No valid services found."),
    );
  const flags = new Set<string>(),
    ports = new Set<number>();
  if (Object.keys(services).length > 16)
    flags.add(
      tr("桌面版最多导入 16 个服务。", "Desktop supports up to 16 services."),
    );
  if (
    Object.keys(data).some(
      (k) => !["name", "version", "services", "volumes"].includes(k),
    )
  )
    flags.add(
      tr("顶层有桌面版未支持的配置。", "Unsupported top-level settings."),
    );
  if (
    Object.values(data.volumes || {}).some(
      (v) => v !== null && (typeof v !== "object" || Object.keys(v).length > 0),
    )
  )
    flags.add(tr("仅支持无参数的命名卷。", "Use plain named volumes only."));
  const rows = Object.keys(services).map((name) => {
    const s = services[name];
    if (!s || typeof s !== "object" || Array.isArray(s))
      throw Error(tr("服务配置应为对象。", "Expected a service mapping."));
    if (!s.image || typeof s.image !== "string")
      flags.add(tr("服务需要已发布的镜像。", "A prebuilt image is required."));
    for (const k of Object.keys(s)) {
      if (
        ![
          "image",
          "ports",
          "volumes",
          "environment",
          "env_file",
          "entrypoint",
          "command",
          "restart",
          "container_name",
          "user",
          "working_dir",
          "read_only",
          "init",
          "expose",
          "healthcheck",
          "depends_on",
        ].includes(k)
      )
        flags.add(name + tr(" · 暂不支持 ", " · Unsupported field ") + k);
    }
    if (s.env_file)
      flags.add(
        tr(
          "服务环境文件需在电脑上手动关联。",
          "Link service files on desktop.",
        ),
      );
    if (s.environment)
      flags.add(
        tr(
          "含环境变量，请检查是否有私密内容。",
          "Check environment values for sensitive data.",
        ),
      );
    if (s.command || s.entrypoint)
      flags.add(
        tr(
          "包含自定义命令，运行前请核对。",
          "Check custom commands before starting.",
        ),
      );
    if (
      s.volumes &&
      (!Array.isArray(s.volumes) ||
        s.volumes.some((v: unknown) => {
          if (
            typeof v !== "string" ||
            !/^([\w.-]+):\/[^:]+(?::ro|:rw)?$/.test(v)
          )
            return true;
          return !Object.prototype.hasOwnProperty.call(
            data.volumes || {},
            v.split(":")[0],
          );
        }))
    )
      flags.add(
        tr(
          "含宿主目录或未声明的卷，桌面端可能拒绝启动。",
          "Host paths and undeclared volumes may prevent startup.",
        ),
      );
    if (s.ports && !Array.isArray(s.ports))
      throw Error(tr("ports 应为列表。", "Expected a ports list."));
    for (const m of s.ports || []) {
      if (String(m).includes("$")) continue;
      const match =
        typeof m === "string" &&
        /^(?:(?:127\.0\.0\.1|0\.0\.0\.0):)?(\d+):(\d+)(?:\/tcp)?$/.exec(m);
      if (!match || [+match[1], +match[2]].some((n) => n < 1 || n > 65535))
        flags.add(tr("存在不支持的端口映射。", "Unsupported port mapping."));
      else {
        if (ports.has(+match[1]))
          flags.add(tr("端口重复 ", "Duplicate port ") + match[1]);
        ports.add(+match[1]);
      }
    }
    return {
      name,
      image:
        typeof s.image === "string"
          ? s.image
          : tr("无可用镜像", "Missing image"),
      ports: (s.ports || []).map(String).join(" · "),
    };
  });
  if (JSON.stringify(data).includes("$"))
    flags.add(
      tr(
        "请在桌面版填写项目变量，再检查最终配置。",
        "Set variables on desktop and review before running.",
      ),
    );
  return {
    rows,
    flags: [...flags],
    volumes: Object.keys(data.volumes || {}),
    services,
  };
}

async function github(input: string): Promise<Entry> {
  const parts = input
    .trim()
    .replace(/^https:\/\/github\.com\//, "")
    .replace(/\/+$/, "")
    .split("/");
  if (
    input.length > 512 ||
    parts.length < 2 ||
    parts.some((p) => !/^[a-zA-Z0-9_-][\w.-]{0,119}$/.test(p))
  )
    throw Error(
      tr(
        "请输入公开 GitHub 仓库或 YAML 文件页面地址。",
        "Enter a public GitHub URL.",
      ),
    );
  const [owner, repo, kind, ref, ...dirs] = parts;
  let names = [
    "compose.yaml",
    "compose.yml",
    "docker-compose.yaml",
    "docker-compose.yml",
  ];
  if (kind && (!["tree", "blob"].includes(kind) || !ref))
    throw Error(
      tr(
        "仅支持仓库、tree 目录和 blob 文件链接。",
        "Use a repository, tree or blob link.",
      ),
    );
  if (kind === "blob") {
    const n = dirs.pop();
    if (!n || !/\.ya?ml$/.test(n))
      throw Error(tr("请选择 YAML 文件。", "Choose a YAML file."));
    names = [n];
  }
  for (const n of names) {
    const url =
      "https://raw.githubusercontent.com/" +
      [owner, repo.replace(/\.git$/, ""), ref || "HEAD", ...dirs, n].join("/");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const r = await fetch(url, {
        redirect: "error",
        credentials: "omit",
        signal: controller.signal,
      });
      if (r.status === 404) continue;
      if (!r.ok)
        throw Error(tr("GitHub 请求失败，HTTP ", "GitHub HTTP ") + r.status);
      if (!r.body) throw Error(tr("未收到文件内容。", "Empty response."));
      const reader = r.body.getReader(),
        decoder = new TextDecoder("utf-8", { fatal: true });
      let total = 0,
        raw = "";
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        total += chunk.value.length;
        if (total > size) {
          await reader.cancel();
          throw Error(tr("文件不能超过 192 KiB。", "File exceeds 192 KiB."));
        }
        raw += decoder.decode(chunk.value, { stream: true });
      }
      return {
        name: dirs[dirs.length - 1] || repo,
        source: input.trim(),
        raw: raw + decoder.decode(),
      };
    } finally {
      clearTimeout(timer);
    }
  }
  throw Error(
    tr(
      "未找到公开的 Compose 配置，请检查目录。",
      "No public Compose file found.",
    ),
  );
}
function App() {
  const [baseline, setBaseline] = useState<Entry>();
  const [items, setItems] = useState<Entry[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "[]");
    } catch {
      return [];
    }
  });
  const [view, setView] = useState<"home" | "paste" | "inspect">("home");
  const [url, setUrl] = useState(""),
    [input, setInput] = useState("");
  const [selected, setSelected] = useState<Entry>(example);
  const [result, setResult] = useState(() => analyze(example.raw));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const sensitive =
    /pass|token|secret|key|auth|credential|database_url|dsn/i.test(
      selected.raw,
    );
  const saved = items.some((i) => i.raw === selected.raw);
  function home() {
    setView("home");
    setError("");
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    window.dismissPreview = () => {
      if (view === "home") return false;
      home();
      return true;
    };
  }, [view]);
  async function inspect(data: Entry | Promise<Entry>, previous?: Entry) {
    setError("");
    setBusy(true);
    try {
      const e = await data;
      const res = analyze(e.raw);
      setBaseline(previous);
      setResult(res);
      setSelected(e);
      setView("inspect");
      window.scrollTo(0, 0);
    } catch (err) {
      setError(
        err instanceof TypeError
          ? tr(
              "无法读取文件，请检查网络和 UTF-8 编码。",
              "Check connectivity and UTF-8 encoding.",
            )
          : String(err).replace(/^Error: /, ""),
      );
    } finally {
      setBusy(false);
    }
  }
  function favorite() {
    if (sensitive && !saved) {
      setError(
        tr(
          "此原文可能含密钥，请先移除敏感信息再收藏。",
          "Remove sensitive values before saving.",
        ),
      );
      return;
    }
    const list = saved
      ? items.filter((i) => i.raw !== selected.raw)
      : [selected, ...items];
    try {
      localStorage.setItem(key, JSON.stringify(list));
      setItems(list);
      setError("");
    } catch {
      setError(
        tr(
          "存储空间不足，请先移除部分收藏。",
          "Storage full. Remove favorites first.",
        ),
      );
    }
  }
  function send(asFile: boolean) {
    if (!window.GitRunOutput) {
      setError(
        tr(
          "请在 Android 客户端中使用系统分享与导出。",
          "Use the Android app to export or share.",
        ),
      );
      return;
    }
    window.GitRunOutput.send(selected.raw, asFile);
  }
  const previous = baseline ? analyze(baseline.raw) : undefined;
  const changes = previous
    ? [
        ...new Set([
          ...Object.keys(previous.services),
          ...Object.keys(result.services),
        ]),
      ]
        .map((name) => {
          const a = Object.prototype.hasOwnProperty.call(
            previous.services,
            name,
          )
            ? previous.services[name]
            : undefined;
          const b = Object.prototype.hasOwnProperty.call(result.services, name)
            ? result.services[name]
            : undefined;
          const keys = Object.keys({ ...a, ...b }).filter(
            (k) => JSON.stringify(a?.[k]) !== JSON.stringify(b?.[k]),
          );
          return {
            name,
            detail: !a
              ? tr("新增服务", "Added")
              : !b
                ? tr("移除服务", "Removed")
                : keys.length
                  ? tr("变更字段 · ", "Changed · ") + keys.join("、")
                  : "",
            old: previous.rows.find((r) => r.name === name),
            next: result.rows.find((r) => r.name === name),
          };
        })
        .filter((x) => x.detail)
    : [];
  const volumeChanged =
    previous &&
    JSON.stringify(previous.volumes) !== JSON.stringify(result.volumes);
  const alert = error && (
    <p role="alert" className="alert">
      <CircleAlert size={17} />
      {error}
    </p>
  );
  return (
    <>
      <header>
        {view === "home" ? (
          <>
            <Logo />
            GitRun<span>Android</span>
          </>
        ) : (
          <button onClick={home}>
            <ChevronLeft />
            {tr("返回项目库", "Back to library")}
          </button>
        )}
        <Language />
      </header>
      <main>
        {view === "home" && (
          <>
            <section className="hero">
              <Stack />
              <h1>{tr("检查项目配置", "Review Compose")}</h1>
              <p>
                {tr(
                  "在手机上预览，交给电脑运行。",
                  "Preview on mobile. Run on desktop.",
                )}
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  inspect(github(url));
                }}
              >
                <Github size={18} />
                <input
                  aria-label={tr("GitHub 地址", "GitHub URL")}
                  placeholder={tr(
                    "GitHub 仓库或目录链接",
                    "GitHub repository or folder",
                  )}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  spellCheck={false}
                />
                <button
                  aria-label={tr("分析地址", "Analyze URL")}
                  disabled={busy}
                >
                  {busy ? <LoaderCircle size={19} /> : <ArrowRight size={19} />}
                </button>
              </form>
            </section>
            <div className="actions">
              <button disabled={busy} onClick={() => file.current?.click()}>
                <FileUp size={19} />
                {tr("导入 YAML", "Import YAML")}
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  setView("paste");
                  setError("");
                }}
              >
                <Clipboard size={18} />
                {tr("粘贴配置", "Paste YAML")}
              </button>
            </div>
            <input
              hidden
              type="file"
              ref={file}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (!/^[^.].*\.ya?ml$/i.test(f.name) || f.size > size) {
                  setError(
                    tr(
                      "请导入 192 KiB 以内的 YAML 文件。",
                      "Choose YAML up to 192 KiB.",
                    ),
                  );
                  return;
                }
                inspect(
                  f.arrayBuffer().then((b) => ({
                    name: f.name,
                    source: tr("本地文件", "Local file"),
                    raw: new TextDecoder("utf-8", { fatal: true }).decode(b),
                  })),
                );
              }}
            />
            {alert}
            <h2>
              {tr("我的收藏", "Favorites")}
              <span>{items.length}</span>
            </h2>
            {items.length ? (
              items.map((item, i) => (
                <button
                  key={i}
                  className="row"
                  disabled={busy}
                  onClick={() => inspect(item)}
                >
                  <Star size={19} />
                  <div>
                    <strong>{item.name}</strong>
                    <p>{item.source}</p>
                  </div>
                  <ChevronRight size={17} />
                </button>
              ))
            ) : (
              <div className="empty">
                <Star size={23} />
                <b>{tr("还没有收藏", "No favorites")}</b>
                <p>
                  {tr(
                    "打开配置后点星标，即可离线查看。",
                    "Star a configuration for offline access.",
                  )}
                </p>
              </div>
            )}
            <h2>{tr("快速体验", "Quick start")}</h2>
            <button
              className="row"
              disabled={busy}
              onClick={() => inspect(example)}
            >
              <Box size={23} />
              <div>
                <strong>Nginx</strong>
                <p>{tr("内置示例 · 1 个服务", "Example · 1 service")}</p>
              </div>
              <ChevronRight size={17} />
            </button>
            <p className="foot">
              {tr(
                "配置仅保存在此设备。请勿收藏含密钥的文件。",
                "Saved locally. Avoid credentials.",
              )}
            </p>
          </>
        )}
        {view === "paste" && (
          <>
            <h1>{tr("粘贴 Compose 原文", "Paste Compose YAML")}</h1>
            <textarea
              aria-label={tr("配置原文", "YAML source")}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={example.raw}
              spellCheck={false}
            />
            {alert}
            <button
              className="primary"
              onClick={() =>
                inspect({
                  name: tr("粘贴的配置", "Pasted configuration"),
                  source: tr("手动输入", "Manual"),
                  raw: input,
                })
              }
            >
              {tr("检查配置", "Review")}
              <ArrowRight size={18} />
            </button>
          </>
        )}
        {view === "inspect" && (
          <>
            <div className="heading">
              <h1>{selected.name}</h1>
              <button onClick={favorite}>
                {saved ? <Trash2 size={16} /> : <Star size={16} />}
                {saved ? tr("取消收藏", "Unstar") : tr("收藏", "Star")}
              </button>
            </div>
            <p className="source">{selected.source}</p>
            <div className="summary">
              {[
                [tr("服务数", "Services"), result.rows.length],
                [tr("命名卷", "Volumes"), result.volumes.length],
                [tr("注意事项", "Warnings"), result.flags.length],
              ].map(([label, count]) => (
                <div key={label}>
                  {label}
                  <b>{count}</b>
                </div>
              ))}
            </div>
            {items.some((i) => i.raw !== selected.raw) && (
              <label className="compare">
                {tr("对比收藏版本", "Compare favorite")}
                <select
                  aria-label={tr("对比收藏版本", "Compare favorite")}
                  value={
                    baseline
                      ? items.findIndex((i) => i.raw === baseline.raw)
                      : -1
                  }
                  onChange={(e) => setBaseline(items[Number(e.target.value)])}
                >
                  <option value="-1">
                    {tr("选择旧配置", "Select baseline")}
                  </option>
                  {items.map(
                    (i, n) =>
                      i.raw !== selected.raw && (
                        <option key={n} value={n}>
                          {n + 1} · {i.name}
                        </option>
                      ),
                  )}
                </select>
              </label>
            )}
            {/^(https:\/\/github\.com\/)?[\w.-]+\/[\w./-]+$/.test(
              selected.source,
            ) && (
              <button
                className="row"
                disabled={busy}
                onClick={() => inspect(github(selected.source), selected)}
              >
                <Github size={18} />
                {busy
                  ? tr("正在检查…", "Checking…")
                  : tr("检查上游配置", "Check upstream")}
              </button>
            )}
            {previous && (
              <section className="delta">
                <div className="heading">
                  <strong>
                    {tr("与", "Against ")}
                    {baseline?.name} {tr("对比", "")}
                  </strong>
                  <button onClick={() => setBaseline(undefined)}>
                    {tr("关闭", "Close")}
                  </button>
                </div>
                {changes.map((c) => (
                  <div key={c.name}>
                    <b>{c.name}</b>
                    <p>{c.detail}</p>
                    {c.old && (
                      <code>
                        {tr("原", "Old ")}
                        {c.old.image}　{c.old.ports}
                      </code>
                    )}
                    {c.next && (
                      <code>
                        {tr("现", "New ")}
                        {c.next.image}　{c.next.ports}
                      </code>
                    )}
                  </div>
                ))}
                {volumeChanged && (
                  <p>{tr("命名卷列表有变化", "Volume list changed")}</p>
                )}
                {!changes.length && !volumeChanged && (
                  <p>
                    {tr(
                      "服务和卷名未变更",
                      "Services and volume names unchanged",
                    )}
                  </p>
                )}
                <p>
                  {tr(
                    "仅对比服务字段与卷名，不显示环境变量值。",
                    "Only service fields and volume names are compared. Environment values are omitted from this comparison.",
                  )}
                </p>
              </section>
            )}
            {alert}
            <h2>
              {tr("服务", "Services")}
              <span>{result.rows.length}</span>
            </h2>
            {result.rows.map((r) => (
              <div key={r.name} className="row">
                <Box size={20} />
                <div>
                  <strong>{r.name}</strong>
                  <p>{r.image}</p>
                  {r.ports && <code>{r.ports}</code>}
                </div>
              </div>
            ))}
            {result.flags.length > 0 ? (
              <div className="alert">
                <CircleAlert size={18} />
                <div>
                  {result.flags.map((f) => (
                    <p key={f}>{f}</p>
                  ))}
                </div>
              </div>
            ) : (
              <div className="info">
                {tr(
                  "基础检查未发现常见问题。运行前仍需在电脑端核对镜像和配置。",
                  "No common issues found. Review on desktop before running.",
                )}
              </div>
            )}
            <h2>{tr("原始配置", "Original YAML")}</h2>
            <pre>
              {sensitive
                ? tr(
                    "疑似敏感配置已隐藏，导出或分享时仍包含原文。",
                    "Potential secrets hidden. Export and share still include the original.",
                  )
                : selected.raw}
            </pre>
            <p className="foot">
              {tr(
                "导出或分享会包含完整原文。请先移除密码和令牌。",
                "Exports and shares include the entire file. Remove credentials first.",
              )}
            </p>
            <div className="actions">
              <button onClick={() => send(true)}>
                <Download size={17} />
                {tr("导出 YAML", "Export YAML")}
              </button>
              <button className="primary" onClick={() => send(false)}>
                <Share2 size={17} />
                {tr("分享配置", "Share YAML")}
              </button>
            </div>
          </>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
