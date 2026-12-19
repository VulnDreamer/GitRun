import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Check,
  ChevronRight,
  CircleHelp,
  CircleAlert,
  ClipboardList,
  FileCode2,
  FolderOpen,
  Github,
  LayoutGrid,
  LoaderCircle,
  MonitorCog,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  X,
  Container,
  CircleCheck,
  FolderGit2,
  HardDrive,
} from "lucide-react";
import { Logo, Mark, Stack } from "./Art";
import "./main.css";

import { VariablesPanel, options, emptyVariables } from "./Variables";
type Project = {
  fields: [string, string][];
  events: string[];
  id: string;
  name: string;
  origin: string;
  commands: Record<string, string>;
  plan: {
    digest: string;
    config: string;
    images: string[];
    notes: string[];
    ports: number[];
    count: number;
  };
};
type Health = {
  linux?: boolean;
  standalone?: boolean;
  compose: string;
  engine: string;
  endpoint: string;
  error: string;
  states: Record<string, string>;
};
type View = "library" | "logs" | "health" | "guide";
type Mode = "draft" | "details" | "start" | "stop" | "down";
const nav = [
  ["library", "项目库", LayoutGrid],
  ["logs", "运行日志", Terminal],
  ["health", "环境检查", MonitorCog],
  ["guide", "使用指南", CircleHelp],
] as const;
const labels: Record<string, string> = {
  ready: "待启动",
  stopped: "已停止",
  running: "运行中",
  partial: "需检查",
  unknown: "状态未知",
};
const templates = [
  ["nginx", "Nginx", "静态网页服务器", "18880"],
  ["redis", "Redis", "键值数据库", "16379"],
  ["whoami", "Whoami", "查看 HTTP 请求", "18881"],
];
const prompts = {
  draft: "检查项目",
  details: "项目详情",
  start: "确认启动",
  stop: "确认停止",
  down: "移除项目",
};

function App() {
  const [view, setView] = useState<View>("library");
  const [projects, setProjects] = useState<Project[]>([]);
  const [health, setHealth] = useState<Health>();
  const [checking, setChecking] = useState(false);
  const [url, setUrl] = useState("");
  const [search, setSearch] = useState("");
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [modal, setModal] = useState<{ p: Project; mode: Mode }>();
  const [title, setTitle] = useState("");
  const [selected, select] = useState("");
  const [log, setLog] = useState("");
  const [drag, setDrag] = useState(false);
  const [vars, setVars] = useState(emptyVariables);
  const [panel, setPanel] = useState(false);
  const [retry, setRetry] = useState<[string, string, string]>();
  const [moves, setMoves] = useState<Record<string, number>>({});
  const [secrets, setSecrets] = useState<string[]>([]);
  const seq = useRef(0);
  async function advise(p: Project, mode: Mode, apply = false) {
    const version = ++seq.current;
    if (apply) setBusy("正在更新端口…");
    try {
      const [project, m] = await invoke<[Project, Record<string, number>]>(
        "advise",
        { id: p.id, digest: p.plan.digest, changes: apply ? moves : null },
      );
      if (version !== seq.current) return;
      setMoves(m);
      if (apply) {
        setModal({ p: project, mode });
        setError("");
        if (mode === "start") refresh();
      }
    } catch (e) {
      if (version === seq.current) setError(String(e));
    } finally {
      if (apply) setBusy("");
    }
  }
  const picker = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const refreshId = useRef(0);
  const logId = useRef(0);
  const current = projects.find((p) => p.id === selected) || projects[0];
  const [consent, setConsent] = useState("");
  const connected =
    !!health?.engine &&
    !health.error &&
    (!health.standalone || consent === health.compose);
  const status = (p: Project) => health?.states[p.id] || "unknown";
  const running = projects.filter((p) => status(p) === "running").length;
  const filtered = projects.filter(
    (p) =>
      (!active || status(p) === "running") &&
      [p.name, p.origin, ...p.plan.images]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );

  useEffect(() => {
    if (toast) {
      const h = setTimeout(() => setToast(""), 3200);
      return () => clearTimeout(h);
    }
  }, [toast]);
  useEffect(() => {
    if (modal) {
      if (!dialog.current?.open) dialog.current?.showModal();
      dialog.current?.scrollTo(0, 0);
    } else dialog.current?.close();
  }, [modal]);
  async function refresh() {
    const rid = ++refreshId.current;
    setChecking(true);
    try {
      const rows = await invoke<Project[]>("library");
      if (rid === refreshId.current) setProjects(rows);
      const res = await invoke<Health>("status");
      if (rid === refreshId.current) setHealth(res);
    } catch (e) {
      setError(String(e));
    } finally {
      if (rid === refreshId.current) setChecking(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  useEffect(() => {
    const t = setInterval(() => {
      if (!busy && !checking && !document.hidden && projects.length) refresh();
    }, 15000);
    return () => clearInterval(t);
  }, [checking, busy, projects.length]);
  async function logs() {
    if (!current) return;
    if (health?.standalone && consent !== health.compose) {
      setLog("请在环境检查中确认独立版 Compose。");
      return;
    }
    const rid = ++logId.current;
    setLog("正在读取日志…");
    try {
      const value = await run(current, "logs");
      if (rid === logId.current)
        setLog(
          [
            ...(current.events || []),
            value || "暂无输出。启动项目或访问服务后再刷新。",
          ].join("\n"),
        );
    } catch (e) {
      if (rid === logId.current)
        setLog([...(current.events || []), "读取失败", String(e)].join("\n"));
    }
  }
  useEffect(() => {
    if (view === "logs") logs();
  }, [view, current?.id]);
  function go(v: View) {
    setView(v);
    setError("");
    setModal(undefined);
    window.scrollTo(0, 0);
  }
  function show(p: Project, mode: Mode) {
    setModal({ p, mode });
    setMoves({});
    setSecrets([]);
    if (mode === "draft" || mode === "start") advise(p, mode);
    setTitle(p.name.slice(0, 64));
    setError("");
  }
  function dismiss() {
    if (!busy) {
      seq.current++;
      setSecrets([]);
      setModal(undefined);
      setError("");
    }
  }
  async function analyze(
    kind: string,
    value: string,
    text = "",
    again = false,
  ) {
    if (busy || modal) return;
    if (!value.trim()) {
      setError("请先粘贴 GitHub 地址，或选择本地 Compose 文件。");
      return;
    }
    setBusy("正在分析配置…");
    setError("");
    try {
      const opt = options(kind === "example" ? emptyVariables() : vars, again);
      show(
        await invoke<Project>("analyze", {
          kind,
          value: value.trim(),
          text,
          opts: opt,
        }),
        "draft",
      );
      setRetry(undefined);
      setVars(emptyVariables());
      setPanel(false);
    } catch (e) {
      const msg = String(e);
      setError(msg);
      if (kind !== "example") {
        setRetry([kind, value, text]);
        if (/变量|env_file|环境配置|env.example/.test(msg)) {
          setPanel(true);
          const name = msg.match(/缺少必填变量 ([a-zA-Z_][a-zA-Z_0-9]*)/)?.[1];
          if (
            name &&
            vars.pairs.length === 1 &&
            !vars.pairs[0][0] &&
            !vars.pairs[0][1]
          )
            setVars({ ...vars, pairs: [[name, ""]] });
        }
      }
    } finally {
      setBusy("");
    }
  }
  async function readFile(file?: File) {
    if (!file) return;
    if (!/^[^.].*\.ya?ml$/.test(file.name) || file.size > 192 * 1024) {
      setError("请选择不超过 192 KiB 的 .yaml 或 .yml 文件。");
      return;
    }
    try {
      await analyze(
        "file",
        file.name,
        new TextDecoder("utf-8", { fatal: true }).decode(
          await file.arrayBuffer(),
        ),
      );
    } catch {
      setError("无法读取文件，请检查是否为 UTF-8 编码。");
    }
  }
  const run = (p: Project, op: string) =>
    invoke<string>("action", {
      id: p.id,
      digest: p.plan.digest,
      op,
      secrets: op === "start" ? secrets : [],
      client: health?.linux ? health.compose : null,
    });
  async function perform(action: "save" | "start" | "stop" | "down") {
    if (!modal || busy) return;
    setError("");
    setBusy(
      {
        save: "正在保存…",
        start: "正在启动，首次拉取镜像可能需要几分钟…",
        stop: "正在停止…",
        down: "正在移除…",
      }[action],
    );
    let p = modal.p;
    try {
      if (modal.mode === "draft") {
        p = await invoke<Project>("save", {
          id: p.id,
          name: title,
          startNow: action === "start",
        });
        setModal({ p, mode: "start" });
        setUrl("");
        setSearch("");
        setActive(false);
      }
      if (action !== "save") await run(p, action);
      setToast(
        {
          save: "项目已加入项目库",
          start: "已发送启动命令，请查看容器状态",
          stop: "项目已停止",
          down: "项目已移除，未删除数据卷",
        }[action],
      );
      setModal(undefined);
      setSecrets([]);
    } catch (e) {
      if (action === "start") advise(p, "start");
      setError(String(e));
    } finally {
      await refresh();
      setBusy("");
    }
  }
  const problem = error && (
    <div className="warning" role="alert">
      <CircleAlert size={17} />
      <span className="issueList">
        {error.split("\n").map((x, i) => (
          <span key={i}>{x}</span>
        ))}
        {!modal && error.includes("未找到 Compose") && (
          <button className="link" onClick={() => analyze("example", "nginx")}>
            体验 Nginx 示例 →
          </button>
        )}
      </span>
      <button aria-label="关闭提示" onClick={() => setError("")}>
        <X size={15} />
      </button>
    </div>
  );
  const empty = (
    <div className="empty">
      <FolderGit2 size={25} />
      <div>
        <strong>项目库还是空的</strong>
        <p>从 GitHub 导入项目，或选择下方示例体验完整流程。</p>
      </div>
    </div>
  );
  const p = modal?.p;
  const mode = modal?.mode;
  const command = (line: string) =>
    health?.standalone
      ? line
          .replace("docker compose ", "docker-compose ")
          .replace(" --pull missing", "")
      : line;
  return (
    <div className="app">
      <aside>
        <div className="brand">
          <Logo />
          GitRun
        </div>
        <small>工作区</small>
        <nav>
          {nav.map(([v, label, Icon]) => (
            <button
              key={v}
              aria-current={view === v ? "page" : undefined}
              onClick={() => go(v)}
            >
              <Icon size={18} />
              {label}
              {v === "library" && <b>{projects.length}</b>}
            </button>
          ))}
        </nav>
        <div className="bottom">
          <button className="engine" onClick={() => go("health")}>
            <span className={"dot " + (connected ? "on" : "")} />
            <span>
              Docker Engine
              <em>
                {connected
                  ? "已连接 · " + health?.engine
                  : health
                    ? "未连接"
                    : "正在检查…"}
              </em>
            </span>
            <ChevronRight size={15} />
          </button>
          <div className="version">
            <span>GitRun</span>v0.3.0
          </div>
        </div>
      </aside>
      <main>
        <header>
          <h1>{nav.find((n) => n[0] === view)?.[1]}</h1>
          <div className="tools">
            {view === "library" && (
              <>
                <span className="counter">
                  <span className={"dot " + (connected ? "on" : "")} />
                  {connected
                    ? running + " 个运行中"
                    : health
                      ? "Docker 未连接"
                      : "正在检查环境"}
                </span>
                <i />
              </>
            )}
            <button
              className="icon"
              title="刷新"
              aria-label="刷新"
              disabled={checking}
              onClick={() => {
                setError("");
                refresh();
                if (view === "logs") logs();
              }}
            >
              <RefreshCw className={checking ? "spin" : ""} size={17} />
            </button>
            {view === "library" && (
              <button
                className="file"
                disabled={!!busy}
                onClick={() => picker.current?.click()}
              >
                <FolderOpen size={17} />
                导入文件
              </button>
            )}
          </div>
        </header>
        <div className="body">
          {view === "library" && (
            <>
              <section
                className={"hero " + (drag ? "drag" : "")}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  readFile(e.dataTransfer.files[0]);
                }}
              >
                <Stack />
                <div className="heroText">
                  <h2>从 GitHub 运行项目</h2>
                  <p>粘贴公开仓库地址，检查 Compose 配置后在本机启动。</p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      analyze("github", url);
                    }}
                  >
                    <Github size={20} />
                    <input
                      aria-label="GitHub 地址"
                      autoComplete="off"
                      spellCheck="false"
                      placeholder="https://github.com/owner/repo"
                      value={url}
                      onChange={(e) => {
                        setUrl(e.target.value);
                        setRetry(undefined);
                        setVars(emptyVariables());
                        setPanel(false);
                      }}
                    />
                    <button disabled={!!busy}>
                      {busy && !modal ? (
                        <>
                          <LoaderCircle size={16} className="spin" />
                          分析中
                        </>
                      ) : (
                        <>
                          分析项目
                          <ArrowRight size={16} />
                        </>
                      )}
                    </button>
                  </form>
                  <div className="caption">
                    <FileCode2 size={14} />
                    也可拖入本地 compose.yaml 文件
                  </div>
                  <input
                    type="file"
                    accept=".yml,.yaml"
                    ref={picker}
                    hidden
                    onChange={(e) => {
                      readFile(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </div>
              </section>
              <div className="varPanel">
                <button onClick={() => setPanel(!panel)} aria-expanded={panel}>
                  <FileCode2 size={16} />
                  项目变量与环境文件 {panel ? "−" : "＋"}
                </button>
                {panel && (
                  <button
                    className="link"
                    onClick={() => {
                      setVars(emptyVariables());
                      setRetry(undefined);
                      setPanel(false);
                      setError("");
                    }}
                  >
                    清空
                  </button>
                )}
                {panel && (
                  <VariablesPanel
                    disabled={!!busy}
                    value={vars}
                    onChange={setVars}
                    retry={retry ? () => analyze(...retry, true) : undefined}
                  />
                )}
              </div>
              {!modal && problem}
              {(health?.error || (health?.standalone && !connected)) && (
                <button className="offline" onClick={() => go("health")}>
                  <CircleAlert size={16} />
                  {health?.standalone && !health.error
                    ? "需要确认独立版 Compose。"
                    : "暂时无法连接 Docker，仍可分析和保存项目。"}
                  <b>查看原因 →</b>
                </button>
              )}
              <div className="sectionTitle">
                <h2>
                  我的项目 <span>{projects.length}</span>
                </h2>
                {!!projects.length && (
                  <div className="tools">
                    <button
                      className={"filter " + (active ? "highlight" : "")}
                      onClick={() => setActive(!active)}
                    >
                      仅运行中
                    </button>
                    <label className="search">
                      <Search size={15} />
                      <input
                        placeholder="搜索项目"
                        aria-label="搜索项目"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </label>
                  </div>
                )}
              </div>
              {!projects.length ? (
                empty
              ) : !filtered.length ? (
                <div className="empty">
                  没有匹配的项目。
                  <button
                    className="link"
                    onClick={() => {
                      setSearch("");
                      setActive(false);
                    }}
                  >
                    清空筛选
                  </button>
                </div>
              ) : (
                <div className="rows">
                  {filtered.map((item) => {
                    const st = status(item),
                      running = st === "running" || st === "partial";
                    return (
                      <article key={item.id}>
                        <button
                          className="summary"
                          onClick={() => show(item, "details")}
                        >
                          {item.origin.startsWith("内置") ? (
                            <Mark image={item.plan.images[0]} />
                          ) : (
                            <span className="glyph">
                              <Box size={22} />
                            </span>
                          )}
                          <div>
                            <strong>{item.name}</strong>
                            <p>{item.plan.images.join(" · ")}</p>
                          </div>
                        </button>
                        <span className={"tag " + st}>{labels[st]}</span>
                        <div className="ports">
                          {item.plan.ports.slice(0, 2).map((port) => (
                            <button
                              disabled={st !== "running"}
                              key={port}
                              title={"使用 HTTP 打开 127.0.0.1:" + port}
                              onClick={() =>
                                invoke("open_local", {
                                  id: item.id,
                                  port,
                                }).catch((e) => setError(String(e)))
                              }
                            >
                              :{port}
                              {st === "running" && <ArrowUpRight size={13} />}
                            </button>
                          ))}
                        </div>
                        <div className="actions">
                          <button
                            className={"mini " + (running ? "" : "positive")}
                            onClick={() =>
                              show(item, running ? "stop" : "start")
                            }
                          >
                            {running ? (
                              <Square size={14} />
                            ) : (
                              <Play size={14} />
                            )}
                            {running ? "停止" : "启动"}
                          </button>
                          <button
                            className="icon"
                            title="查看日志"
                            aria-label={"日志 " + item.name}
                            onClick={() => {
                              select(item.id);
                              go("logs");
                            }}
                          >
                            <Terminal size={17} />
                          </button>
                          <button
                            className="icon"
                            title="详情与移除"
                            aria-label={"详情 " + item.name}
                            onClick={() => show(item, "details")}
                          >
                            <ChevronRight size={18} />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
              <div className="sectionTitle">
                <h2>快速体验</h2>
                <span className="muted">内置示例 · 需确认后启动</span>
              </div>
              <div className="examples">
                {templates.map(([key, name, desc, port]) => (
                  <button
                    key={key}
                    disabled={!!busy}
                    onClick={() => analyze("example", key)}
                  >
                    <Mark image={key} />
                    <span className="add">
                      <Plus size={17} />
                    </span>
                    <strong>{name}</strong>
                    <p>
                      {desc}
                      <code>:{port}</code>
                    </p>
                  </button>
                ))}
              </div>
            </>
          )}
          {view === "logs" && (
            <>
              {!current ? (
                <>
                  <div className="panel">
                    <h2>暂无日志</h2>
                    <p>先保存一个项目，再回到这里查看最近的容器输出。</p>
                    <button className="primary" onClick={() => go("library")}>
                      前往项目库
                    </button>
                  </div>
                </>
              ) : (
                <section className="terminal">
                  <div className="logbar">
                    <select
                      value={current.id}
                      aria-label="选择项目"
                      onChange={(e) => select(e.target.value)}
                    >
                      {projects.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name} · {row.id.slice(-5)}
                        </option>
                      ))}
                    </select>
                    <span>每个容器最近 150 行</span>
                    <button onClick={logs}>
                      <RefreshCw size={16} />
                      读取日志
                    </button>
                  </div>
                  <pre>{log}</pre>
                </section>
              )}
            </>
          )}
          {view === "health" && (
            <section className="panel">
              <h2>本地运行环境</h2>
              <p>
                {health?.linux
                  ? "仅连接本机 Unix socket。请确认 Docker Engine 和 Compose 已就绪。"
                  : "GitRun 使用当前 Docker 上下文。请启动 Docker Desktop，并切换到本机 Linux 容器。"}
              </p>
              {[
                [HardDrive, "本机连接", health?.endpoint],
                [Container, "Docker Engine", health?.engine],
                [ClipboardList, "Docker Compose", health?.compose],
              ].map(([I, label, v]) => {
                const Icon = I as typeof Box;
                return (
                  <div className="checkrow" key={String(label)}>
                    <Icon size={19} />
                    {String(label)}
                    <code>
                      {String(v || (checking ? "检查中…" : "未检测到"))}
                    </code>
                    {v ? (
                      <CircleCheck color="#078561" size={18} />
                    ) : (
                      <CircleAlert color="#ac7529" size={18} />
                    )}
                  </div>
                );
              })}
              {health?.standalone && (
                <div className="portBox">
                  <label>
                    <input
                      type="checkbox"
                      checked={consent === health.compose}
                      onChange={(e) =>
                        setConsent(e.target.checked ? health.compose : "")
                      }
                    />{" "}
                    使用独立版 {health.compose}。旧版 v1
                    的变量和镜像拉取行为可能不同，建议升级到 Compose v2
                    插件。仅本次会话有效。
                  </label>
                </div>
              )}
              {health?.error && <pre className="issue">{health.error}</pre>}
              <button className="primary" disabled={checking} onClick={refresh}>
                <RefreshCw size={15} className={checking ? "spin" : ""} />
                重新检查
              </button>
            </section>
          )}
          {view === "guide" && (
            <section className="panel guide">
              <h2>第一次使用 GitRun</h2>
              <h3>01　启动 Docker 引擎</h3>
              <p>
                到环境检查页确认本机引擎和 Compose 都可用。没有 Docker
                时仍可导入和预览配置。
              </p>
              <h3>02　选择来源</h3>
              <p>
                在项目库选择 Nginx 即可试跑。也可以粘贴公开 GitHub
                仓库、子目录或 YAML 文件页面的链接，或拖入一份本地
                YAML。仓库根目录会依次尝试 compose.yaml、compose.yml 和
                docker-compose 的两个同名扩展格式。
              </p>
              <h3>03　核对后再运行</h3>
              <p>
                仅导入使用现成镜像的简单项目。支持手动关联环境文件和填写项目变量，暂不支持源码构建和主机目录。请核对镜像、命令、端口与明文配置，只运行可信项目。容器可以访问网络。
              </p>
              <h3>04　访问并管理</h3>
              <p>
                运行中仅代表容器已启动。Web 服务准备好后点击端口，可用 HTTP
                打开本机地址。数据库端口请使用相应客户端。关闭窗口不会停止容器。项目详情中可以移除容器和网络，数据卷及镜像会保留。
              </p>
              <button className="primary" onClick={() => go("library")}>
                返回项目库
                <ArrowRight size={16} />
              </button>
            </section>
          )}
        </div>
      </main>
      <dialog
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault();
          dismiss();
        }}
      >
        {modal && p && mode && (
          <>
            <div className="dialogTop">
              <h2>{prompts[mode]}</h2>
              <button
                className="icon"
                aria-label="关闭"
                disabled={!!busy}
                onClick={dismiss}
              >
                <X size={19} />
              </button>
            </div>
            <div className="dialogBody">
              {mode === "draft" ? (
                <label className="name">
                  项目名称
                  <input
                    maxLength={64}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
              ) : (
                <h3>{p.name}</h3>
              )}
              <p className="source">{p.origin}</p>
              {mode === "stop" ? (
                <p>停止此项目的容器。配置与数据仍会保留，可以稍后重新启动。</p>
              ) : mode === "down" ? (
                <div className="warning">
                  <Trash2 size={17} />
                  将停止并移除此项目的容器、网络和项目记录。容器可写层中的数据会丢失。保留镜像和数据卷。
                </div>
              ) : (
                <>
                  <div className="facts">
                    <div>
                      镜像<b>{p.plan.images.join(" · ")}</b>
                    </div>
                    <div>
                      本机端口
                      <b>
                        {p.plan.ports
                          .map((x) => "127.0.0.1:" + x)
                          .join(" · ") || "无"}
                      </b>
                    </div>
                  </div>
                  {p.events?.map((note, i) => (
                    <p key={i} className="hint">
                      {note}
                    </p>
                  ))}
                  {mode !== "details" && Object.keys(moves).length > 0 && (
                    <section className="portBox">
                      <b>端口已占用</b>
                      {Object.entries(moves).map(([a, b]) => (
                        <p key={a}>
                          127.0.0.1:{a} → 127.0.0.1:{b}
                        </p>
                      ))}
                      <button
                        className="primary"
                        disabled={!!busy}
                        onClick={() => advise(p, mode, true)}
                      >
                        {mode === "draft"
                          ? "应用推荐端口"
                          : "应用并保存推荐端口"}
                      </button>
                      <button disabled={!!busy} onClick={() => advise(p, mode)}>
                        刷新推荐
                      </button>
                    </section>
                  )}
                  {mode === "start" &&
                    p.fields?.map(([svc, k], i) => (
                      <label key={i} className="name">
                        {svc} · {k}
                        <input
                          autoComplete="off"
                          type="password"
                          placeholder="重新填写，值可为空"
                          value={secrets[i] ?? ""}
                          onChange={(e) =>
                            setSecrets(
                              p.fields.map((_, j) =>
                                j === i ? e.target.value : (secrets[j] ?? ""),
                              ),
                            )
                          }
                        />
                      </label>
                    ))}
                  <div className="notice">
                    <ShieldCheck size={18} />
                    <div>
                      仅对本机开放端口。镜像可执行代码并访问网络，请确认来源可信。
                      {p.plan.notes.map((n) => (
                        <div key={n}>· {n}</div>
                      ))}
                    </div>
                  </div>
                  <details>
                    <summary>
                      查看实际配置 · SHA-256 {p.plan.digest.slice(0, 12)}
                    </summary>
                    <pre>{p.plan.config}</pre>
                  </details>
                </>
              )}
              {mode !== "details" && (
                <>
                  <p className="hint">执行命令 · 配置由标准输入传入</p>
                  <pre>
                    {mode === "start" || mode === "draft"
                      ? command(p.commands.check) +
                        "\n" +
                        command(p.commands.start)
                      : command(p.commands[mode])}
                  </pre>
                </>
              )}
              {mode === "details" && <p className="hint">项目标识　{p.id}</p>}
              {problem}
              {!connected && mode !== "details" && (
                <p className="caution">请连接 Docker 后再执行容器操作。</p>
              )}
            </div>
            <div className="dialogBottom">
              {busy ? (
                <span className="wait">
                  <LoaderCircle className="spin" size={18} />
                  {busy}
                </span>
              ) : (
                <>
                  {mode === "details" ? (
                    <button
                      className="dangerLink"
                      onClick={() => show(p, "down")}
                    >
                      <Trash2 size={15} />
                      移除项目
                    </button>
                  ) : (
                    <button onClick={dismiss}>取消</button>
                  )}
                  <span className="grow" />
                  {mode === "draft" && (
                    <button
                      className="file"
                      disabled={!title.trim()}
                      onClick={() => perform("save")}
                    >
                      仅保存
                    </button>
                  )}
                  {mode === "details" ? (
                    <button className="primary" onClick={dismiss}>
                      完成
                    </button>
                  ) : (
                    <button
                      className={mode === "down" ? "danger" : "primary"}
                      disabled={
                        !connected ||
                        ((mode === "draft" || mode === "start") &&
                          Object.keys(moves).length > 0) ||
                        (mode === "draft" && !title.trim())
                      }
                      onClick={() => perform(mode === "draft" ? "start" : mode)}
                    >
                      {mode === "draft"
                        ? "保存并启动"
                        : mode === "down"
                          ? "确认移除"
                          : prompts[mode]}
                    </button>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </dialog>
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
