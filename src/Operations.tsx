import { tr } from "./language";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  Boxes,
  Cpu,
  MemoryStick,
  Archive,
  History,
  FileUp,
  RotateCcw,
  GitCompare,
  Database,
  ArrowRight,
  X,
  CircleCheck,
  Github,
} from "lucide-react";
import type { Project, Health } from "./main";
import "./operations.css";

type Revision = {
  seq: number;
  created: string;
  project: Project;
  backup: string;
};
type Task = { op: string; version?: Revision; next?: Project };
const names: Record<string, string> = {
  snapshot: tr("保存配置快照", "Save snapshot"),
  images: tr("检查镜像", "Check images"),
  export: tr("导出备份", "Export backup"),
  rollback: tr("回滚配置", "Roll back config"),
  update: tr("应用新配置", "Apply update"),
  backup: tr("备份数据卷", "Back up volumes"),
  restore: tr("恢复为新项目", "Restore as new project"),
};
const states: Record<string, string> = {
  running: tr("运行中", "Running"),
  stopped: tr("已停止", "Stopped"),
  ready: tr("待启动", "Ready"),
  partial: tr("需检查", "Check"),
  unknown: tr("状态未知", "Unknown"),
};
function sample(
  id: string,
  name: string,
  image: string,
  port: number,
): Project {
  return {
    id,
    name,
    origin: tr("演示项目", "Demo"),
    events: [],
    fields: [],
    commands: {},
    plan: {
      images: [image],
      config: JSON.stringify({
        services: { app: { image } },
        volumes: id === "cache" ? { cache: {} } : {},
      }),
      ports: [port],
      notes: [],
      count: 1,
      digest: "demo-" + port + "-" + image.split(":")[1][0],
    },
  };
}
const demo = [
  sample("cache", "Redis Cache", "redis:7-alpine", 16379),
  sample("web", "Nginx Gateway", "nginx:alpine", 18880),
  sample("docs", "Docs Preview", "httpd:alpine", 18080),
];
const liveExample = {
  states: { cache: "running", web: "running", docs: "stopped" },
  metrics: {
    cache: {
      cpu: 0.28,
      memory: 6.14,
      network: [4.6, 2.8],
      disk: [1.2, 9.6],
      containers: 1,
    },
    web: {
      cpu: 1.24,
      memory: 18.5,
      network: [1.8, 3.7],
      disk: [0.8, 0.3],
      containers: 1,
    },
  },
};
const old = sample("cache", "Redis Cache", "redis:6-alpine", 16380);
const exampleVersions: Revision[] = [
  {
    seq: 2,
    created: tr("示例 · 今天 10:42", "Demo · Today 10:42"),
    backup: "demo",
    project: demo[0],
  },
  {
    seq: 1,
    created: tr("示例 · 昨天 18:20", "Demo · Yesterday 18:20"),
    backup: "",
    project: old,
  },
];
function parse(p: Project) {
  return JSON.parse(p.plan.config);
}
function Trend({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 0.1) * 1.15;
  const pts = values
    .map((v, i) =>
      [(i * 260) / (values.length - 1), 50 - (v / max) * 48].join(","),
    )
    .join(" ");
  return (
    <svg
      className="spark"
      viewBox="0 0 260 55"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polygon
        points={"0,55 " + pts + " 260,55"}
        fill="currentColor"
        opacity=".12"
      />
      <polyline
        points={pts}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
function Diff({ a, b }: { a: Project; b: Project }) {
  const data = (p: Project) => [
    p.plan.images.join(", "),
    p.plan.ports.join(", "),
    Object.keys(parse(p).services).join(", "),
    Object.keys(parse(p).volumes || {}).join(", "),
    p.fields.map((x) => x.join(".")).join(", "),
  ];
  const x = data(a),
    y = data(b);
  const changes = Object.keys({
    ...parse(a).services,
    ...parse(b).services,
  }).flatMap((k) => {
    const left = parse(a).services[k] || {},
      right = parse(b).services[k] || {};
    return Object.keys({ ...left, ...right })
      .filter((f) => JSON.stringify(left[f]) !== JSON.stringify(right[f]))
      .map((f) => k + "." + f);
  });
  return (
    <div className="op-diff">
      <div>
        <b>{tr("配置项", "Field")}</b>
        <b>{tr("当前", "Current")}</b>
        <b>{tr("候选", "Candidate")}</b>
      </div>
      {[
        tr("镜像", "Images"),
        tr("主机端口", "Host ports"),
        tr("服务", "Services"),
        tr("命名卷", "Volumes"),
        tr("隐藏字段", "Hidden fields"),
      ].map((label, i) => (
        <div key={label} className={x[i] !== y[i] ? "different" : ""}>
          <span>{label}</span>
          <code>{x[i] || "—"}</code>
          <code>{y[i] || "—"}</code>
        </div>
      ))}
      <p>
        {tr("变动字段：", "Changed fields · ")}
        {changes.join("、") || tr("请核对配置摘要", "Review config")}
        {tr("。敏感值不参与展示。", ". Sensitive values omitted here.")}
      </p>
      <details>
        <summary>{tr("查看完整候选配置", "Full candidate config")}</summary>
        <pre>{b.plan.config}</pre>
      </details>
    </div>
  );
}
export function Operations({
  projects,
  health,
  refresh,
  open,
}: {
  projects: Project[];
  health?: Health;
  refresh: () => Promise<void>;
  open: (p: Project) => void;
}) {
  const [sim, setSim] = useState(false),
    [chosen, choose] = useState(""),
    [versions, setVersions] = useState<Revision[]>([]),
    [task, setTask] = useState<Task>(),
    [pending, setPending] = useState(false),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [tick, setTick] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
  const [samples, setSamples] = useState<{ cpu: number; memory: number }[]>([]);
  const rows = sim ? demo : projects;
  const h:
    { states: Health["states"]; metrics?: Health["metrics"] } | undefined = sim
    ? liveExample
    : health;
  const p = rows.find((x) => x.id === chosen) || rows[0];
  const status = (x: Project) => h?.states[x.id] || "unknown";
  const metrics = rows.map((x) => h?.metrics?.[x.id]).filter((x) => !!x);
  const total = (k: "memory" | "cpu") => metrics.reduce((a, v) => a + v[k], 0);
  const io = (kind: "network" | "disk", i: number) =>
    metrics.length && metrics.every((m) => m[kind]?.length === 2)
      ? metrics.reduce((v, m) => v + m[kind]![i], 0).toFixed(2) + " MiB"
      : "—";
  const running = rows.filter((x) => status(x) === "running").length;
  const hasVolumes = p && Object.keys(parse(p).volumes || {}).length > 0;
  const timeline = sim ? (p?.id === "cache" ? exampleVersions : []) : versions;
  const disabled = pending || !!task;
  useEffect(() => {
    if (sim) return;
    if (!metrics.length) {
      setSamples([]);
      return;
    }
    setSamples((prev) => [
      ...prev.slice(-19),
      { cpu: total("cpu"), memory: total("memory") },
    ]);
  }, [health, sim]);
  useEffect(() => {
    let active = true;
    setVersions([]);
    if (p && !sim)
      invoke<Revision[]>("revisions", { id: p.id })
        .then((r) => {
          if (active) setVersions(r);
        })
        .catch((e) => {
          if (active) setError(String(e));
        });
    return () => {
      active = false;
    };
  }, [p?.id, sim, tick]);
  function select(id: string) {
    choose(id);
    setTask(undefined);
    setNote("");
    setError("");
  }
  async function analyze(file?: File) {
    setPending(true);
    setNote("");
    setError("");
    try {
      if (file && file.size > 192 * 1024)
        throw Error(tr("文件超过 192 KiB", "File exceeds 192 KiB"));
      const url = p.origin.replace(
        /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/(.+)$/,
        "https://github.com/$1/$2/blob/$3",
      );
      const b = sim
        ? sample("cache", "Redis Cache", "redis:8-alpine", 16379)
        : await invoke<Project>("analyze", {
            kind: file ? "file" : "github",
            value: file ? file.name : url,
            text: file ? await file.text() : "",
          });
      if (
        b.plan.digest === p.plan.digest &&
        JSON.stringify(b.fields) === JSON.stringify(p.fields)
      )
        setNote(
          tr(
            "当前配置与候选版本相同。镜像标签指向的内容未检查。",
            "Same configuration. Image digests have not been checked.",
          ),
        );
      else setTask({ op: "update", next: b });
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  async function submit() {
    if (!task || sim) return;
    setPending(true);
    setError("");
    setNote("");
    try {
      const result = await invoke<string>("revise", {
        operation: task.op,
        id: p.id,
        digest: p.plan.digest,
        seq: task.version?.seq,
        candidate: task.next?.id,
      });
      setTask(undefined);
      setNote(result);
      setTick((n) => n + 1);
      await refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  const cpu = sim
    ? [
        1, 0.6, 0.72, 0.32, 1.25, 0.52, 0.85, 0.9, 0.67, 1.02, 0.97, 1.41, 0.87,
        1.52,
      ]
    : samples.map((s) => s.cpu);
  const mem = sim
    ? [16, 17, 16, 18, 17, 18, 22, 21, 23, 22, 24, 24, 23, 24.64]
    : samples.map((s) => s.memory);
  const online = sim || (!!health?.engine && !health.error);
  return (
    <div className="ops">
      <div className="op-top">
        <span>
          {sim
            ? tr(
                "演示数据 · 只读，不连接示例容器",
                "Read-only demo · Sample data",
              )
            : online
              ? tr("本机 Docker · 每 15 秒刷新", "Local Docker · Every 15 s")
              : tr(
                  "Docker 未连接 · 可管理配置快照",
                  "Offline · Snapshots available",
                )}
        </span>
        <button
          className="file"
          disabled={pending}
          onClick={() => {
            select("");
            setSim(!sim);
          }}
        >
          {sim ? tr("返回本机", "Local view") : tr("查看演示", "Demo")}
        </button>
      </div>
      <div className="op-grid">
        <div className="op-count">
          <Boxes size={20} />
          {tr("项目总数", "Projects")}
          <strong>{rows.length}</strong>
          <small>
            {tr("运行中 ", "Running ")}
            {online ? running : "—"}　{tr("需检查", "Check")}{" "}
            {rows.filter((x) => status(x) === "partial").length}
          </small>
        </div>
        <div>
          <Cpu size={20} />
          {tr("CPU 使用率", "CPU usage")}
          <strong>
            {metrics.length ? total("cpu").toFixed(2) + " %" : "—"}
          </strong>
          <Trend values={cpu} />
          <small>
            {metrics.length
              ? tr("已采样 ", "Sampled ") +
                metrics.length +
                tr(" 个项目", " projects")
              : tr("暂无运行数据", "No samples")}
          </small>
        </div>
        <div>
          <MemoryStick size={20} />
          {tr("内存占用", "Memory")}
          <strong>
            {metrics.length ? total("memory").toFixed(1) + " MiB" : "—"}
          </strong>
          <Trend values={mem} />
          <small>
            {metrics.length
              ? tr("容器占用合计", "Total usage")
              : tr("暂无运行数据", "No samples")}
          </small>
        </div>
      </div>
      <div className="io-panel">
        {[
          tr("网络接收", "Received"),
          tr("网络发送", "Sent"),
          tr("磁盘读取", "Disk reads"),
          tr("磁盘写入", "Disk writes"),
        ].map((title, i) => (
          <div key={title}>
            {title}
            <b>{io(i < 2 ? "network" : "disk", i % 2)}</b>
          </div>
        ))}
        <small>{tr("运行容器累计值", "Running totals")}</small>
      </div>
      <div className="op-layout">
        <section>
          <h2>
            <Activity />
            {tr("项目状态", "Project status")}
          </h2>
          {!p && (
            <p>
              {tr(
                "项目库为空。可先查看演示，或返回项目库导入 Compose 文件。",
                "Try the demo or import a Compose file from the library.",
              )}
            </p>
          )}
          {rows.map((x) => (
            <button
              key={x.id}
              className={"op-project " + (x.id === p.id ? "chosen" : "")}
              onClick={() => select(x.id)}
              disabled={pending}
            >
              <b>{x.name}</b>
              <span className={"op-status " + status(x)}>
                {states[status(x)]}
              </span>
              <small>
                {h?.metrics?.[x.id]
                  ? h.metrics[x.id].cpu.toFixed(2) +
                    " % CPU　" +
                    h.metrics[x.id].memory.toFixed(1) +
                    " MiB"
                  : x.plan.count +
                    tr(
                      " 个服务",
                      x.plan.count === 1 ? " service" : " services",
                    )}
              </small>
            </button>
          ))}
        </section>
        {p && (
          <section className="op-panel">
            <div className="op-title">
              <h2>{p.name}</h2>
              <code>{p.plan.digest.slice(0, 12)}</code>
            </div>
            <p>
              {p.plan.images.join(" · ")}
              {p.plan.ports.length > 0 &&
                tr("　·　端口 ", " · Ports ") + p.plan.ports.join(", ")}
            </p>
            <div className="op-actions">
              <button
                className="primary"
                disabled={disabled || (sim && p.id !== "cache")}
                onClick={() => (sim ? analyze() : picker.current?.click())}
              >
                <FileUp size={16} />
                {tr("对比新配置", "Compare")}
              </button>
              {p.origin.startsWith("https://raw.githubusercontent.com/") && (
                <button
                  className="file"
                  disabled={disabled}
                  onClick={() => analyze()}
                >
                  <Github size={16} />
                  {tr("检查上游", "Check upstream")}
                </button>
              )}
              <input
                hidden
                ref={picker}
                type="file"
                accept=".yaml,.yml"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) analyze(f);
                  e.target.value = "";
                }}
              />
              <button
                className="file"
                disabled={disabled}
                onClick={() => setTask({ op: "snapshot" })}
              >
                <Archive size={16} />
                {tr("配置快照", "Snapshot")}
              </button>
              {!sim && (
                <button
                  className="file"
                  disabled={disabled || !online}
                  onClick={() => setTask({ op: "images" })}
                >
                  {tr("检查镜像", "Check images")}
                </button>
              )}
              {hasVolumes && (
                <button
                  className="file"
                  disabled={disabled || !online}
                  onClick={() => setTask({ op: "backup" })}
                >
                  <Database size={16} />
                  {tr("备份数据卷", "Back up volumes")}
                </button>
              )}
              {!sim && (
                <button
                  className="file"
                  disabled={disabled}
                  onClick={() => open(p)}
                >
                  {tr("详情", "Details ")}
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
            {error && <p role="alert">{error}</p>}
            {pending && <p>{tr("正在处理，请稍候…", "Working…")}</p>}
            {note && (
              <p className="op-good">
                <CircleCheck size={16} /> {note}
              </p>
            )}
            {task ? (
              <div className="op-task">
                <div className="op-title">
                  <h3>
                    <GitCompare size={18} /> {names[task.op]}
                  </h3>
                  <button
                    aria-label={tr("关闭预览", "Close preview")}
                    disabled={pending}
                    onClick={() => {
                      setTask(undefined);
                      setError("");
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>
                {(task.next || task.version) && (
                  <Diff a={p} b={task.next || task.version!.project} />
                )}
                <p>
                  {
                    {
                      images: tr(
                        "向 Docker Hub 查询公开镜像标签，通过本地 Buildx 比较仓库摘要。将发送镜像名和标签，不会拉取镜像。其他仓库与固定摘要跳过。",
                        "Query Docker Hub through Buildx. Image names and tags will be sent. Excludes pinned digests and other registries. No image will be pulled.",
                      ),
                      export: tr(
                        "导出到本机 GitRun 数据目录，每个卷一个 TAR 文件。归档未加密，可能含敏感数据。请妥善保管。",
                        "Save one plain TAR per volume in the local app data folder. Archives may contain sensitive data.",
                      ),
                      update: tr(
                        "自动保存当前版本。仅切换库中配置，下一次启动生效，不自动拉取镜像。",
                        "Keep the current revision and switch on next start. No automatic pull.",
                      ),
                      rollback: tr(
                        "保留当前配置后回滚，不更改运行中容器或数据卷。",
                        "Keep the current revision. Running containers and volumes remain unchanged.",
                      ),
                      snapshot: tr(
                        "保存配置到本机数据库，不含数据卷。请勿导入真实凭据。",
                        "Save local configuration only. Avoid real credentials.",
                      ),
                      backup: tr(
                        "请先停止服务。使用本机 nginx:alpine 复制全部命名卷。副本保留在同一 Docker 引擎，占用额外磁盘空间。",
                        "Stop services first. Local nginx:alpine copies named volumes on this engine. Additional space is required.",
                      ),
                      restore: tr(
                        "创建独立项目与新卷，不覆盖当前项目。启动前请检查端口冲突。",
                        "Create separate volumes and a project. Check port conflicts before starting.",
                      ),
                    }[task.op]
                  }
                </p>
                <button
                  className="primary"
                  disabled={pending || sim}
                  onClick={submit}
                >
                  {sim
                    ? tr("演示模式 · 禁止写入", "Read-only demo")
                    : tr("确认", "Confirm · ") + names[task.op]}
                </button>
              </div>
            ) : (
              <>
                <h3 className="op-history">
                  <History size={18} />
                  {tr("版本与备份", "Revisions and backups")}
                  <small>
                    {timeline.length} {tr("条", " entries")}
                  </small>
                </h3>
                {timeline.map((r) => (
                  <div key={r.seq} className="op-rev">
                    <div>
                      <b>
                        {r.backup
                          ? tr("配置 + 数据卷", "Config + volumes")
                          : tr("配置快照", "Snapshot")}
                      </b>
                      <small>
                        {r.created} · {r.project.plan.digest.slice(0, 10)}
                      </small>
                    </div>
                    {r.backup && (
                      <button
                        className="file"
                        disabled={disabled || !online}
                        onClick={() => setTask({ op: "export", version: r })}
                      >
                        {tr("导出备份", "Export backup")}
                      </button>
                    )}
                    {r.backup && (
                      <button
                        className="file"
                        disabled={disabled || !online}
                        onClick={() => setTask({ op: "restore", version: r })}
                      >
                        {tr("恢复副本", "Restore copy")}
                      </button>
                    )}
                    {r.project.plan.digest !== p.plan.digest && (
                      <button
                        className="file"
                        disabled={disabled}
                        onClick={() => setTask({ op: "rollback", version: r })}
                      >
                        <RotateCcw size={14} />
                        {tr("回滚", "Rollback")}
                      </button>
                    )}
                  </div>
                ))}
                {!timeline.length && (
                  <p>
                    {tr(
                      "暂无快照。手动保存或切换配置后，版本会显示在这里。",
                      "Save a snapshot or change the configuration to see history.",
                    )}
                  </p>
                )}
                <p className="op-foot">
                  {tr(
                    "配置快照不保存镜像内容。移除项目前请先恢复所需副本，移除后无法从此页访问其历史。",
                    "Snapshots exclude image bytes. Restore or export backups before removing a project. Its history will become inaccessible.",
                  )}
                </p>
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
