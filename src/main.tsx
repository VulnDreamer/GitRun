import { tr, Language } from "./language";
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
  Activity,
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
export type Project = {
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
export type Health = {
  metrics?: Record<
    string,
    {
      cpu: number;
      memory: number;
      containers: number;
      network?: number[];
      disk?: number[];
    }
  >;
  linux?: boolean;
  standalone?: boolean;
  compose: string;
  engine: string;
  endpoint: string;
  error: string;
  states: Record<string, string>;
};
import { Operations } from "./Operations";
type View = "operations" | "library" | "logs" | "health" | "guide";
type Mode = "draft" | "details" | "start" | "stop" | "down";
const nav = [
  ["library", tr("项目库", "Library"), LayoutGrid],
  ["operations", tr("运行中心", "Operations"), Activity],
  ["logs", tr("运行日志", "Logs"), Terminal],
  ["health", tr("环境检查", "Environment"), MonitorCog],
  ["guide", tr("使用指南", "Guide"), CircleHelp],
] as const;
const labels: Record<string, string> = {
  ready: tr("待启动", "Ready"),
  stopped: tr("已停止", "Stopped"),
  running: tr("运行中", "Running"),
  partial: tr("需检查", "Check"),
  unknown: tr("状态未知", "Unknown"),
};
const templates = [
  ["nginx", "Nginx", tr("静态网页服务器", "Static web server"), "18880"],
  ["redis", "Redis", tr("键值数据库", "Key-value store"), "16379"],
  ["whoami", "Whoami", tr("查看 HTTP 请求", "HTTP request viewer"), "18881"],
];
const prompts = {
  draft: tr("检查项目", "Review project"),
  details: tr("项目详情", "Project details"),
  start: tr("确认启动", "Confirm start"),
  stop: tr("确认停止", "Confirm stop"),
  down: tr("移除项目", "Remove project"),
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
    if (apply) setBusy(tr("正在更新端口…", "Updating ports…"));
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
      setLog(
        tr(
          "请在环境检查中确认独立版 Compose。",
          "Confirm standalone Compose in Environment.",
        ),
      );
      return;
    }
    const rid = ++logId.current;
    setLog(tr("正在读取日志…", "Loading logs…"));
    try {
      const value = await run(current, "logs");
      if (rid === logId.current)
        setLog(
          [
            ...(current.events || []),
            value ||
              tr(
                "暂无输出。启动项目或访问服务后再刷新。",
                "No output yet. Start the project or access a service and refresh.",
              ),
          ].join("\n"),
        );
    } catch (e) {
      if (rid === logId.current)
        setLog(
          [
            ...(current.events || []),
            tr("读取失败", "Read failed"),
            String(e),
          ].join("\n"),
        );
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
      setError(
        tr(
          "请先粘贴 GitHub 地址，或选择本地 Compose 文件。",
          "Paste a GitHub URL or select a local Compose file.",
        ),
      );
      return;
    }
    setBusy(tr("正在分析配置…", "Analyzing…"));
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
      setError(
        tr(
          "请选择不超过 192 KiB 的 .yaml 或 .yml 文件。",
          "Select a YAML file up to 192 KiB.",
        ),
      );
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
      setError(
        tr(
          "无法读取文件，请检查是否为 UTF-8 编码。",
          "Check the UTF-8 encoding.",
        ),
      );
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
        save: tr("正在保存…", "Saving…"),
        start: tr(
          "正在启动，首次拉取镜像可能需要几分钟…",
          "Starting. The first image pull can take several minutes.",
        ),
        stop: tr("正在停止…", "Stopping…"),
        down: tr("正在移除…", "Removing…"),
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
          save: tr("项目已加入项目库", "Added to library"),
          start: tr(
            "已发送启动命令，请查看容器状态",
            "Start requested. Check container status.",
          ),
          stop: tr("项目已停止", "Project stopped"),
          down: tr(
            "项目已移除，未删除数据卷",
            "Project removed. Volumes retained.",
          ),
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
            {tr("体验 Nginx 示例 →", "Try Nginx →")}
          </button>
        )}
      </span>
      <button
        aria-label={tr("关闭提示", "Dismiss")}
        onClick={() => setError("")}
      >
        <X size={15} />
      </button>
    </div>
  );
  const empty = (
    <div className="empty">
      <FolderGit2 size={25} />
      <div>
        <strong>{tr("项目库还是空的", "Your library is empty")}</strong>
        <p>
          {tr(
            "从 GitHub 导入项目，或选择下方示例体验完整流程。",
            "Import from GitHub or try an example below.",
          )}
        </p>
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
        <small>{tr("工作区", "Workspace")}</small>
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
                  ? tr("已连接 · ", "Connected · ") + health?.engine
                  : health
                    ? tr("未连接", "Offline")
                    : tr("正在检查…", "Checking…")}
              </em>
            </span>
            <ChevronRight size={15} />
          </button>
          <div className="version">
            <span>GitRun</span>v0.4.0
          </div>
        </div>
      </aside>
      <main>
        <header>
          <h1>{nav.find((n) => n[0] === view)?.[1]}</h1>
          <div className="tools">
            <Language />
            {view === "library" && (
              <>
                <span className="counter">
                  <span className={"dot " + (connected ? "on" : "")} />
                  {connected
                    ? running + tr(" 个运行中", " running")
                    : health
                      ? tr("Docker 未连接", "Docker offline")
                      : tr("正在检查环境", "Checking Docker")}
                </span>
                <i />
              </>
            )}
            <button
              className="icon"
              title={tr("刷新", "Refresh")}
              aria-label={tr("刷新", "Refresh")}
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
                {tr("导入文件", "Import file")}
              </button>
            )}
          </div>
        </header>
        <div className="body">
          {view === "operations" && (
            <Operations
              projects={projects}
              health={health}
              refresh={refresh}
              open={(p) => show(p, "details")}
            />
          )}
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
                  <h2>
                    {tr("从 GitHub 运行项目", "Run projects from GitHub")}
                  </h2>
                  <p>
                    {tr(
                      "粘贴公开仓库地址，检查 Compose 配置后在本机启动。",
                      "Review a public Compose project before running it locally.",
                    )}
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      analyze("github", url);
                    }}
                  >
                    <Github size={20} />
                    <input
                      aria-label={tr("GitHub 地址", "GitHub URL")}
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
                          {tr("分析中", "Analyzing")}
                        </>
                      ) : (
                        <>
                          {tr("分析项目", "Analyze")}
                          <ArrowRight size={16} />
                        </>
                      )}
                    </button>
                  </form>
                  <div className="caption">
                    <FileCode2 size={14} />
                    {tr(
                      "也可拖入本地 compose.yaml 文件",
                      "Or drop a local compose.yaml file",
                    )}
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
                  {tr("项目变量与环境文件", "Variables and files")}
                  {panel ? "−" : "＋"}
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
                    {tr("清空", "Clear")}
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
                    ? tr(
                        "需要确认独立版 Compose。",
                        "Confirm standalone Compose.",
                      )
                    : tr(
                        "暂时无法连接 Docker，仍可分析和保存项目。",
                        "Docker unavailable. Import and save still work.",
                      )}
                  <b>{tr("查看原因 →", "Details →")}</b>
                </button>
              )}
              <div className="sectionTitle">
                <h2>
                  {tr("我的项目", "My projects")}
                  <span>{projects.length}</span>
                </h2>
                {!!projects.length && (
                  <div className="tools">
                    <button
                      className={"filter " + (active ? "highlight" : "")}
                      onClick={() => setActive(!active)}
                    >
                      {tr("仅运行中", "Running only")}
                    </button>
                    <label className="search">
                      <Search size={15} />
                      <input
                        placeholder={tr("搜索项目", "Search projects")}
                        aria-label={tr("搜索项目", "Search projects")}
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
                  {tr("没有匹配的项目。", "No matching projects.")}
                  <button
                    className="link"
                    onClick={() => {
                      setSearch("");
                      setActive(false);
                    }}
                  >
                    {tr("清空筛选", "Clear filters")}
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
                              title={
                                tr(
                                  "使用 HTTP 打开 127.0.0.1:",
                                  "Open via HTTP at 127.0.0.1:",
                                ) + port
                              }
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
                            {running ? tr("停止", "Stop") : tr("启动", "Start")}
                          </button>
                          <button
                            className="icon"
                            title={tr("查看日志", "View logs")}
                            aria-label={tr("日志 ", "Logs ") + item.name}
                            onClick={() => {
                              select(item.id);
                              go("logs");
                            }}
                          >
                            <Terminal size={17} />
                          </button>
                          <button
                            className="icon"
                            title={tr("详情与移除", "Details and removal")}
                            aria-label={tr("详情 ", "Details ") + item.name}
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
                <h2>{tr("快速体验", "Quick start")}</h2>
                <span className="muted">
                  {tr(
                    "内置示例 · 需确认后启动",
                    "Examples · Confirmation required",
                  )}
                </span>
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
                    <h2>{tr("暂无日志", "No logs")}</h2>
                    <p>
                      {tr(
                        "先保存一个项目，再回到这里查看最近的容器输出。",
                        "Save a project first.",
                      )}
                    </p>

                    <button className="primary" onClick={() => go("library")}>
                      {tr("前往项目库", "Go to library")}
                    </button>
                  </div>
                </>
              ) : (
                <section className="terminal">
                  <div className="logbar">
                    <select
                      value={current.id}
                      aria-label={tr("选择项目", "Choose project")}
                      onChange={(e) => select(e.target.value)}
                    >
                      {projects.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name} · {row.id.slice(-5)}
                        </option>
                      ))}
                    </select>
                    <span>
                      {tr(
                        "每个容器最近 150 行",
                        "Last 150 lines per container",
                      )}
                    </span>
                    <button onClick={logs}>
                      <RefreshCw size={16} />
                      {tr("读取日志", "Read logs")}
                    </button>
                  </div>
                  <pre>{log}</pre>
                </section>
              )}
            </>
          )}
          {view === "health" && (
            <section className="panel">
              <h2>{tr("本地运行环境", "Local environment")}</h2>
              <p>
                {health?.linux
                  ? tr(
                      "仅连接本机 Unix socket。请确认 Docker Engine 和 Compose 已就绪。",
                      "Check the local Unix socket, Engine and Compose.",
                    )
                  : tr(
                      "GitRun 使用当前 Docker 上下文。请启动 Docker Desktop，并切换到本机 Linux 容器。",
                      "Start Docker Desktop and select local Linux containers.",
                    )}
              </p>
              {[
                [HardDrive, tr("本机连接", "Local endpoint"), health?.endpoint],
                [Container, "Docker Engine", health?.engine],
                [ClipboardList, "Docker Compose", health?.compose],
              ].map(([I, label, v]) => {
                const Icon = I as typeof Box;
                return (
                  <div className="checkrow" key={String(label)}>
                    <Icon size={19} />
                    {String(label)}
                    <code>
                      {String(
                        v ||
                          (checking
                            ? tr("检查中…", "Checking…")
                            : tr("未检测到", "Not found")),
                      )}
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
                    {tr("使用独立版", "Use standalone ")}
                    {health.compose}
                    {tr(
                      "。旧版 v1\r\n                    的变量和镜像拉取行为可能不同，建议升级到 Compose v2\r\n                    插件。仅本次会话有效。",
                      ". Compose v1 may handle variables and image pulls differently. Prefer v2. Applies for this session only.",
                    )}
                  </label>
                </div>
              )}
              {health?.error && <pre className="issue">{health.error}</pre>}
              <button className="primary" disabled={checking} onClick={refresh}>
                <RefreshCw size={15} className={checking ? "spin" : ""} />
                {tr("重新检查", "Check again")}
              </button>
            </section>
          )}
          {view === "guide" && (
            <section className="panel guide">
              <h2>{tr("第一次使用 GitRun", "Getting started")}</h2>
              <h3>{tr("01　启动 Docker 引擎", "01 Start Docker")}</h3>
              <p>
                {tr(
                  "到环境检查页确认本机引擎和 Compose 都可用。没有 Docker\r\n                时仍可导入和预览配置。",
                  "Verify Docker Engine and Compose. You can preview projects without Docker.",
                )}
              </p>
              <h3>{tr("02　选择来源", "02 Choose source")}</h3>
              <p>
                {tr(
                  "在项目库选择 Nginx 即可试跑。也可以粘贴公开 GitHub\r\n                仓库、子目录或 YAML 文件页面的链接，或拖入一份本地\r\n                YAML。仓库根目录会依次尝试 compose.yaml、compose.yml 和\r\n                docker-compose 的两个同名扩展格式。",
                  "Try Nginx, paste a public repository, folder or file URL, or drop a local Compose file.",
                )}
              </p>
              <h3>{tr("03　核对后再运行", "03 Review before starting")}</h3>
              <p>
                {tr(
                  "仅导入使用现成镜像的简单项目。支持手动关联环境文件和填写项目变量，暂不支持源码构建和主机目录。请核对镜像、命令、端口与明文配置，只运行可信项目。容器可以访问网络。",
                  "Use trusted prebuilt images. Review commands, ports and plain text values. Containers can access the network. Source builds and host mounts are unsupported.",
                )}
              </p>
              <h3>{tr("04　访问并管理", "04 Manage services")}</h3>
              <p>
                {tr(
                  "运行中仅代表容器已启动。Web 服务准备好后点击端口，可用 HTTP\r\n                打开本机地址。数据库端口请使用相应客户端。关闭窗口不会停止容器。项目详情中可以移除容器和网络，数据卷及镜像会保留。",
                  "Running does not mean ready. Open web ports with HTTP and databases with their clients. Closing the window leaves containers running. Removal keeps images and volumes.",
                )}
              </p>
              <h3>
                {tr("05　运行中心与版本管理", "05 Operations and backups")}
              </h3>
              <p>
                {tr(
                  "点击运行中心查看 CPU 和内存。导入新的 Compose\r\n                文件后，确认差异再切换。回滚配置不会回滚数据。请先停止相关容器再备份命名卷，恢复会创建独立项目。请在移除项目之前处理历史备份。",
                  "Check resource usage, compare configuration and stop services before copying volumes. Restoring creates a separate project. Export backups before removal.",
                )}
              </p>
              <button className="primary" onClick={() => go("library")}>
                {tr("返回项目库", "Back to library")}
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
                aria-label={tr("关闭", "Close")}
                disabled={!!busy}
                onClick={dismiss}
              >
                <X size={19} />
              </button>
            </div>
            <div className="dialogBody">
              {mode === "draft" ? (
                <label className="name">
                  {tr("项目名称", "Project name")}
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
                <p>
                  {tr(
                    "停止此项目的容器。配置与数据仍会保留，可以稍后重新启动。",
                    "Stop containers and retain configuration and data.",
                  )}
                </p>
              ) : mode === "down" ? (
                <div className="warning">
                  <Trash2 size={17} />
                  {tr(
                    "将停止并移除此项目的容器、网络和项目记录。容器可写层中的数据会丢失。保留镜像和数据卷。",
                    "Remove containers, networks and project record. Writable container layers are lost. Volumes and images are retained.",
                  )}
                </div>
              ) : (
                <>
                  <div className="facts">
                    <div>
                      {tr("镜像", "Images")}
                      <b>{p.plan.images.join(" · ")}</b>
                    </div>
                    <div>
                      {tr("本机端口", "Local ports")}
                      <b>
                        {p.plan.ports
                          .map((x) => "127.0.0.1:" + x)
                          .join(" · ") || tr("无", "None")}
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
                      <b>{tr("端口已占用", "Port busy")}</b>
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
                          ? tr("应用推荐端口", "Use suggested ports")
                          : tr("应用并保存推荐端口", "Save new ports")}
                      </button>
                      <button disabled={!!busy} onClick={() => advise(p, mode)}>
                        {tr("刷新推荐", "Refresh ports")}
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
                          placeholder={tr(
                            "重新填写，值可为空",
                            "Enter again, may be empty",
                          )}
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
                      {tr(
                        "仅对本机开放端口。镜像可执行代码并访问网络，请确认来源可信。",
                        "Local ports only. Images can execute code and access the network. Check the source.",
                      )}
                      {p.plan.notes.map((n) => (
                        <div key={n}>· {n}</div>
                      ))}
                    </div>
                  </div>
                  <details>
                    <summary>
                      {tr("查看实际配置 · SHA-256", "Configuration · SHA-256 ")}
                      {p.plan.digest.slice(0, 12)}
                    </summary>
                    <pre>{p.plan.config}</pre>
                  </details>
                </>
              )}
              {mode !== "details" && (
                <>
                  <p className="hint">
                    {tr(
                      "执行命令 · 配置由标准输入传入",
                      "Command · Config via stdin",
                    )}
                  </p>
                  <pre>
                    {mode === "start" || mode === "draft"
                      ? command(p.commands.check) +
                        "\n" +
                        command(p.commands.start)
                      : command(p.commands[mode])}
                  </pre>
                </>
              )}
              {mode === "details" && (
                <p className="hint">
                  {tr("项目标识", "Project ID ")}
                  {p.id}
                </p>
              )}
              {problem}
              {!connected && mode !== "details" && (
                <p className="caution">
                  {tr(
                    "请连接 Docker 后再执行容器操作。",
                    "Connect Docker to manage containers.",
                  )}
                </p>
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
                      {tr("移除项目", "Remove project")}
                    </button>
                  ) : (
                    <button onClick={dismiss}>{tr("取消", "Cancel")}</button>
                  )}
                  <span className="grow" />
                  {mode === "draft" && (
                    <button
                      className="file"
                      disabled={!title.trim()}
                      onClick={() => perform("save")}
                    >
                      {tr("仅保存", "Save only")}
                    </button>
                  )}
                  {mode === "details" ? (
                    <button className="primary" onClick={dismiss}>
                      {tr("完成", "Done")}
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
                        ? tr("保存并启动", "Save and start")
                        : mode === "down"
                          ? tr("确认移除", "Confirm removal")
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
