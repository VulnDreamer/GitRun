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
  source: "内置示例",
  raw: 'services:\n  welcome:\n    image: nginx:alpine\n    ports:\n      - "127.0.0.1:18880:80"\n',
};
function analyze(text: string) {
  if (new TextEncoder().encode(text).length > size)
    throw Error("文件不能超过 192 KiB。");
  const doc = parseDocument(text, { prettyErrors: false, uniqueKeys: true });
  if (doc.errors.length || doc.warnings.length)
    throw Error("YAML 格式不受支持，请检查缩进、标签和重复字段。");
  const data = doc.toJS({ maxAliasCount: 0 });
  const services = data?.services;
  if (
    !services ||
    typeof services !== "object" ||
    Array.isArray(services) ||
    Object.keys(services).length === 0
  )
    throw Error("没有找到有效的 services 服务列表。");
  const flags = new Set<string>(),
    ports = new Set<number>();
  if (Object.keys(services).length > 16)
    flags.add("桌面版最多导入 16 个服务。");
  if (
    Object.keys(data).some(
      (k) => !["name", "version", "services", "volumes"].includes(k),
    )
  )
    flags.add("顶层有桌面版未支持的配置。");
  if (
    Object.values(data.volumes || {}).some(
      (v) => v !== null && (typeof v !== "object" || Object.keys(v).length > 0),
    )
  )
    flags.add("仅支持无参数的命名卷。");
  const rows = Object.keys(services).map((name) => {
    const s = services[name];
    if (!s || typeof s !== "object" || Array.isArray(s))
      throw Error("服务配置应为对象。");
    if (!s.image || typeof s.image !== "string")
      flags.add("服务需要已发布的镜像。");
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
        flags.add(name + " · 暂不支持 " + k);
    }
    if (s.env_file) flags.add("服务环境文件需在电脑上手动关联。");
    if (s.environment) flags.add("含环境变量，请检查是否有私密内容。");
    if (s.command || s.entrypoint) flags.add("包含自定义命令，运行前请核对。");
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
      flags.add("含宿主目录或未声明的卷，桌面端可能拒绝启动。");
    if (s.ports && !Array.isArray(s.ports)) throw Error("ports 应为列表。");
    for (const m of s.ports || []) {
      if (String(m).includes("$")) continue;
      const match =
        typeof m === "string" &&
        /^(?:(?:127\.0\.0\.1|0\.0\.0\.0):)?(\d+):(\d+)(?:\/tcp)?$/.exec(m);
      if (!match || [+match[1], +match[2]].some((n) => n < 1 || n > 65535))
        flags.add("存在不支持的端口映射。");
      else {
        if (ports.has(+match[1])) flags.add("端口重复 " + match[1]);
        ports.add(+match[1]);
      }
    }
    return {
      name,
      image: typeof s.image === "string" ? s.image : "无可用镜像",
      ports: (s.ports || []).map(String).join(" · "),
    };
  });
  if (JSON.stringify(data).includes("$"))
    flags.add("请在桌面版填写项目变量，再检查最终配置。");
  return { rows, flags: [...flags] };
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
    throw Error("请输入公开 GitHub 仓库或 YAML 文件页面地址。");
  const [owner, repo, kind, ref, ...dirs] = parts;
  let names = [
    "compose.yaml",
    "compose.yml",
    "docker-compose.yaml",
    "docker-compose.yml",
  ];
  if (kind && (!["tree", "blob"].includes(kind) || !ref))
    throw Error("仅支持仓库、tree 目录和 blob 文件链接。");
  if (kind === "blob") {
    const n = dirs.pop();
    if (!n || !/\.ya?ml$/.test(n)) throw Error("请选择 YAML 文件。");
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
      if (!r.ok) throw Error("GitHub 请求失败，HTTP " + r.status);
      if (!r.body) throw Error("未收到文件内容。");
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
          throw Error("文件不能超过 192 KiB。");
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
  throw Error("未找到公开的 Compose 配置，请检查目录。");
}
function App() {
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
  async function inspect(data: Entry | Promise<Entry>) {
    setError("");
    setBusy(true);
    try {
      const e = await data;
      const res = analyze(e.raw);
      setResult(res);
      setSelected(e);
      setView("inspect");
      window.scrollTo(0, 0);
    } catch (err) {
      setError(
        err instanceof TypeError
          ? "无法读取文件，请检查网络和 UTF-8 编码。"
          : String(err).replace(/^Error: /, ""),
      );
    } finally {
      setBusy(false);
    }
  }
  function favorite() {
    if (sensitive && !saved) {
      setError("此原文可能含密钥，请先移除敏感信息再收藏。");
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
      setError("存储空间不足，请先移除部分收藏。");
    }
  }
  function send(asFile: boolean) {
    if (!window.GitRunOutput) {
      setError("请在 Android 客户端中使用系统分享与导出。");
      return;
    }
    window.GitRunOutput.send(selected.raw, asFile);
  }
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
            返回项目库
          </button>
        )}
      </header>
      <main>
        {view === "home" && (
          <>
            <section className="hero">
              <Stack />
              <h1>检查项目配置</h1>
              <p>在手机上预览，交给电脑运行。</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  inspect(github(url));
                }}
              >
                <Github size={18} />
                <input
                  aria-label="GitHub 地址"
                  placeholder="GitHub 仓库或目录链接"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  spellCheck={false}
                />
                <button aria-label="分析地址" disabled={busy}>
                  {busy ? <LoaderCircle size={19} /> : <ArrowRight size={19} />}
                </button>
              </form>
            </section>
            <div className="actions">
              <button disabled={busy} onClick={() => file.current?.click()}>
                <FileUp size={19} />
                导入 YAML
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  setView("paste");
                  setError("");
                }}
              >
                <Clipboard size={18} />
                粘贴配置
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
                  setError("请导入 192 KiB 以内的 YAML 文件。");
                  return;
                }
                inspect(
                  f.arrayBuffer().then((b) => ({
                    name: f.name,
                    source: "本地文件",
                    raw: new TextDecoder("utf-8", { fatal: true }).decode(b),
                  })),
                );
              }}
            />
            {alert}
            <h2>
              我的收藏 <span>{items.length}</span>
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
                <b>还没有收藏</b>
                <p>打开配置后点星标，即可离线查看。</p>
              </div>
            )}
            <h2>快速体验</h2>
            <button
              className="row"
              disabled={busy}
              onClick={() => inspect(example)}
            >
              <Box size={23} />
              <div>
                <strong>Nginx</strong>
                <p>内置示例 · 1 个服务</p>
              </div>
              <ChevronRight size={17} />
            </button>
            <p className="foot">配置仅保存在此设备。请勿收藏含密钥的文件。</p>
          </>
        )}
        {view === "paste" && (
          <>
            <h1>粘贴 Compose 原文</h1>
            <textarea
              aria-label="配置原文"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={example.raw}
              spellCheck={false}
            />
            {alert}
            <button
              className="primary"
              onClick={() =>
                inspect({ name: "粘贴的配置", source: "手动输入", raw: input })
              }
            >
              检查配置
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
                {saved ? "取消收藏" : "收藏"}
              </button>
            </div>
            <p className="source">{selected.source}</p>
            {alert}
            <h2>
              服务 <span>{result.rows.length}</span>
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
                基础检查未发现常见问题。运行前仍需在电脑端核对镜像和配置。
              </div>
            )}
            <h2>原始配置</h2>
            <pre>
              {sensitive
                ? "疑似敏感配置已隐藏，导出或分享时仍包含原文。"
                : selected.raw}
            </pre>
            <p className="foot">
              导出或分享会包含完整原文。请先移除密码和令牌。
            </p>
            <div className="actions">
              <button onClick={() => send(true)}>
                <Download size={17} />
                导出 YAML
              </button>
              <button className="primary" onClick={() => send(false)}>
                <Share2 size={17} />
                分享配置
              </button>
            </div>
          </>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
