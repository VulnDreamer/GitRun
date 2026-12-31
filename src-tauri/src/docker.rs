use crate::Project;
use serde::Serialize;
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::Path,
    process::{Command, Stdio},
    thread,
    time::Duration,
};
use wait_timeout::ChildExt;

fn cli(program: &str) -> Command {
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
    for (k, _) in std::env::vars_os() {
        if k.to_string_lossy().to_uppercase().starts_with("COMPOSE_") {
            c.env_remove(k);
        }
    }
    c.env("COMPOSE_DISABLE_ENV_FILE", "1")
        .env("COMPOSE_ANSI", "never")
        .env("COMPOSE_PROGRESS", "plain");
    c
}
fn collect(mut pipe: impl Read) -> String {
    let mut data = Vec::new();
    let mut temp = [0; 8192];
    while let Ok(n) = pipe.read(&mut temp) {
        if n == 0 {
            break;
        }
        data.extend_from_slice(&temp[..n]);
        if data.len() > 256 * 1024 {
            data.drain(0..data.len() - 192 * 1024);
        }
    }
    String::from_utf8_lossy(&data).trim().to_owned()
}

fn run(dir: &Path, args: &[&str], input: &str, timeout: u64) -> Result<String, String> {
    launch(dir, "docker", args, input, timeout, None)
}
fn launch(
    dir: &Path,
    program: &str,
    args: &[&str],
    input: &str,
    timeout: u64,
    host: Option<&str>,
) -> Result<String, String> {
    let mut cmd = cli(program);
    if let Some(host) = host {
        cmd.env_remove("DOCKER_CONTEXT").env("DOCKER_HOST", host);
    }
    let mut child = cmd
        .current_dir(dir)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "找不到 Docker CLI。请安装 Docker Desktop，并重新打开 GitRun。")?;
    let mut stdin = child.stdin.take().unwrap();
    let data = input.as_bytes().to_owned();
    thread::spawn(move || {
        let _ = stdin.write_all(&data);
    });
    let out = child.stdout.take().unwrap();
    let err = child.stderr.take().unwrap();
    let stdout = thread::spawn(move || collect(out));
    let stderr = thread::spawn(move || collect(err));
    let status = match child.wait_timeout(Duration::from_secs(timeout)) {
        Ok(Some(s)) => s,
        _ => {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Docker 响应超时，后台操作可能仍在继续。请刷新项目状态。".into());
        }
    };
    let output = stdout.join().unwrap_or_default();
    let error = stderr.join().unwrap_or_default();
    if status.success() {
        Ok(output)
    } else if error.is_empty() && output.is_empty() {
        Err(format!("Docker 退出码 {status}"))
    } else {
        Err(format!("{error}\n{output}").trim().to_string())
    }
}

#[cfg(not(target_os = "linux"))]
fn endpoint(dir: &Path) -> Result<String, String> {
    let name = if std::env::var_os("DOCKER_CONTEXT").is_none() {
        std::env::var("DOCKER_HOST").ok().filter(|v| !v.is_empty())
    } else {
        None
    };
    let host = match name {
        Some(h) => h,
        None => run(
            dir,
            &[
                "context",
                "inspect",
                "--format",
                "{{.Endpoints.docker.Host}}",
            ],
            "",
            8,
        )?,
    };
    if host.starts_with("unix:///") || host.starts_with("npipe:////./pipe/") {
        Ok(host)
    } else {
        Err("仅支持本机 Docker。请将 Docker 上下文切回本地引擎。".into())
    }
}

#[cfg(target_os = "linux")]
struct Target {
    host: String,
    mode: String,
    label: String,
    standalone: bool,
}
#[cfg(target_os = "linux")]
pub(crate) const MISSING:&str="未找到可用的 Linux Docker CLI。请查看 Docker Engine 官方安装说明或发行版软件仓库，安装引擎和 Compose v2 插件。";
#[cfg(target_os = "linux")]
fn detect(dir: &Path) -> Result<Target, String> {
    let version = run(dir, &["--version"], "", 6).map_err(|_| MISSING)?;
    if version.is_empty() {
        return Err(MISSING.into());
    }
    let (host, mode) = crate::platform::endpoint()?;
    let (label, standalone) = match launch(
        dir,
        "docker",
        &["compose", "version", "--short"],
        "",
        8,
        Some(&host),
    ) {
        Ok(v) if !v.is_empty() => (format!("docker compose {v}"), false),
        _ => {
            let v = launch(
                dir,
                "docker-compose",
                &["version", "--short"],
                "",
                8,
                Some(&host),
            )
            .map_err(|_| "未找到 Docker Compose。请安装 Compose v2 插件。")?;
            (format!("docker-compose {v}"), true)
        }
    };
    Ok(Target {
        host,
        mode,
        label,
        standalone,
    })
}
#[derive(Serialize, Default, Debug)]
pub struct Health {
    pub metrics: HashMap<String, Metric>,
    pub compose: String,
    pub standalone: bool,
    pub linux: bool,
    pub engine: String,
    pub endpoint: String,
    pub error: String,
    pub states: HashMap<String, String>,
}

pub fn health(dir: &Path, projects: &[Project]) -> Health {
    let mut h = Health {
        linux: cfg!(target_os = "linux"),
        ..Default::default()
    };
    let result = (|| -> Result<(), String> {
        #[cfg(not(target_os = "linux"))]
        {
            h.endpoint = endpoint(dir)?;
            h.compose = run(dir, &["compose", "version", "--short"], "", 8)?;
        }
        #[cfg(target_os = "linux")]
        let target = detect(dir)?;
        #[cfg(target_os = "linux")]
        {
            h.endpoint = format!("{} · {}", target.mode, target.host);
            h.compose = target.label.clone();
            h.standalone = target.standalone;
        }
        #[cfg(target_os = "linux")]
        let run = |d: &Path, a: &[&str], i: &str, t: u64| {
            launch(d, "docker", a, i, t, Some(&target.host))
        };
        h.engine = run(dir, &["version", "--format", "{{.Server.Version}}"], "", 10)?;
        if projects.is_empty() {
            return Ok(());
        }
        let data = run(
            dir,
            &[
                "ps",
                "-a",
                "--filter",
                "label=com.docker.compose.project",
                "--format",
                r#"{{.Label "com.docker.compose.project"}}|{{.State}}"#,
            ],
            "",
            10,
        )?;
        for p in projects {
            let list: Vec<_> = data
                .lines()
                .filter_map(|s| s.split_once('|'))
                .filter(|(id, _)| *id == p.id)
                .map(|(_, s)| s)
                .collect();
            let active = list.iter().filter(|s| **s == "running").count();
            let state = if list.is_empty() {
                "ready"
            } else if active == p.plan.count && active == list.len() {
                "running"
            } else if list
                .iter()
                .all(|s| matches!(*s, "exited" | "created" | "dead"))
            {
                "stopped"
            } else {
                "partial"
            };
            h.states.insert(p.id.clone(), state.to_string());
        }
        Ok(())
    })();
    if let Err(e) = result {
        h.error = e;
    }
    if h.error.is_empty() && h.states.values().any(|s| s == "running" || s == "partial") {
        h.metrics = sample(dir, projects).unwrap_or_default();
    }
    h
}

pub fn args<'a>(id: &'a str, op: &str) -> Result<Vec<&'a str>, String> {
    if !id.starts_with("gr-") || id.len() != 19 || !id[3..].bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("无效的项目标识。".into());
    }
    let mut a = vec!["compose", "-p", id, "-f", "-"];
    a.extend(match op {
        "start" => vec!["up", "-d", "--no-build", "--pull", "missing"],
        "stop" => vec!["stop", "--timeout", "10"],
        "logs" => vec!["logs", "--no-color", "--tail", "150"],
        "down" => vec!["down", "--timeout", "10"],
        "check" => vec!["config", "--quiet"],
        _ => return Err("不支持此操作。".into()),
    });
    Ok(a)
}

#[cfg(test)]
pub fn execute(dir: &Path, p: &Project, op: &str) -> Result<String, String> {
    execute_as(dir, p, op, None)
}

pub fn execute_as(
    dir: &Path,
    p: &Project,
    op: &str,
    _choice: Option<&str>,
) -> Result<String, String> {
    #[cfg(not(target_os = "linux"))]
    endpoint(dir)?;
    #[cfg(target_os = "linux")]
    let engine = detect(dir)?;
    #[cfg(target_os = "linux")]
    if (engine.standalone && _choice.is_none()) || _choice.is_some_and(|v| v != engine.label) {
        return Err("Compose 版本发生变化或尚未确认独立版，请刷新环境检查后重试。".into());
    }
    #[cfg(target_os = "linux")]
    let run = |d: &Path, a: &[&str], i: &str, t: u64| {
        if engine.standalone {
            let mut args = a[1..].to_vec();
            args.retain(|x| !matches!(*x, "--pull" | "missing"));
            launch(d, "docker-compose", &args, i, t, Some(&engine.host))
        } else {
            launch(d, "docker", a, i, t, Some(&engine.host))
        }
    };
    if !matches!(op, "start" | "stop" | "logs" | "down") {
        return Err("操作无效。".into());
    }
    let doc = serde_json::from_str(&p.plan.config).map_err(|_| "无效的配置快照")?;
    let actual = crate::plan::validated(&doc)?;
    if actual.digest != p.plan.digest {
        return Err("配置校验失败，请重新导入。".into());
    }
    let cfg = &actual.config.replace('$', "$$");
    if op == "start" {
        run(dir, &args(&p.id, "check")?, cfg, 15)?;
    }
    run(
        dir,
        &args(&p.id, op)?,
        cfg,
        if op == "start" { 300 } else { 50 },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn allowed_commands() {
        assert!(args("gr-0000000000000000", "prune").is_err());
        assert!(args("other-project", "stop").is_err());
        assert!(!args("gr-1234567890abcdef", "down").unwrap().contains(&"-v"));
    }
}
pub fn local_host(dir: &Path) -> Result<String, String> {
    #[cfg(target_os = "linux")]
    {
        Ok(detect(dir)?.host)
    }
    #[cfg(not(target_os = "linux"))]
    {
        endpoint(dir)
    }
}
pub fn local(dir: &Path, host: &str, args: &[&str], timeout: u64) -> Result<String, String> {
    launch(dir, "docker", args, "", timeout, Some(host))
}
#[derive(Serialize, Default, Debug)]
pub struct Metric {
    cpu: f64,
    memory: f64,
    pub network: Option<[f64; 2]>,
    pub disk: Option<[f64; 2]>,
    containers: usize,
}
fn memory_mib(value: &str) -> Option<f64> {
    let val = value.split('/').next()?.trim();
    for (unit, mult) in [
        ("GiB", 1024.),
        ("MiB", 1.),
        ("KiB", 1. / 1024.),
        ("GB", 1e9 / 1048576.),
        ("MB", 1e6 / 1048576.),
        ("TB", 1e12 / 1048576.),
        ("kB", 1e3 / 1048576.),
        ("B", 1. / 1048576.),
    ] {
        if let Some(num) = val.strip_suffix(unit) {
            return Some(num.trim().parse::<f64>().ok()? * mult);
        }
    }
    None
}
fn sample(dir: &Path, projects: &[Project]) -> Result<HashMap<String, Metric>, String> {
    let host = local_host(dir)?;
    let raw = local(
        dir,
        &host,
        &[
            "ps",
            "--filter",
            "label=com.docker.compose.project",
            "--format",
            r#"{{.ID}}|{{.Label "com.docker.compose.project"}}"#,
        ],
        10,
    )?;
    let mut ids = HashMap::new();
    for (id, p) in raw.lines().filter_map(|s| s.split_once('|')) {
        if projects.iter().any(|x| x.id == p)
            && id.len() == 12
            && id.bytes().all(|x| x.is_ascii_hexdigit())
        {
            ids.insert(id, p);
        }
    }
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let mut args = vec![
        "stats",
        "--no-stream",
        "--format",
        "{{.ID}}|{{.CPUPerc}}|{{.MemUsage}}|{{.NetIO}}|{{.BlockIO}}",
    ];
    args.extend(ids.keys().copied());
    let stats = local(dir, &host, &args, 12)?;
    let mut out = HashMap::new();
    for l in stats.lines() {
        let row: Vec<_> = l.split('|').collect();
        if let [id, cpu, mem, net, disk] = row.as_slice() {
            if let (Some(owner), Ok(c), Some(m)) = (
                ids.get(id),
                cpu.trim_end_matches('%').parse::<f64>(),
                memory_mib(mem),
            ) {
                let entry = out.entry(owner.to_string()).or_insert_with(Metric::default);
                entry.cpu += c;
                entry.memory += m;
                let add = |last: Option<[f64; 2]>, value: &str| -> Option<[f64; 2]> {
                    let old = if entry.containers == 0 {
                        [0., 0.]
                    } else {
                        last?
                    };
                    let pair = io_pair(value)?;
                    Some([old[0] + pair[0], old[1] + pair[1]])
                };
                entry.network = add(entry.network, net);
                entry.disk = add(entry.disk, disk);
                entry.containers += 1;
            }
        }
    }
    Ok(out)
}
fn io_pair(value: &str) -> Option<[f64; 2]> {
    let (a, b) = value.split_once('/')?;
    Some([memory_mib(a)?, memory_mib(b)?])
}

pub fn archive(
    dir: &Path,
    host: &str,
    volume: &str,
    owner: &str,
    dest: &Path,
) -> Result<(), String> {
    let label = local(
        dir,
        host,
        &[
            "volume",
            "inspect",
            volume,
            "--format",
            r#"{{index .Labels "gitrun.backup"}}"#,
        ],
        10,
    )?;
    if label != owner {
        return Err("备份标识不匹配".into());
    }
    let file = std::fs::File::create_new(dest).map_err(|e| e.to_string())?;
    let mut child = cli("docker")
        .env_remove("DOCKER_CONTEXT")
        .env("DOCKER_HOST", host)
        .current_dir(dir)
        .args([
            "run",
            "--rm",
            "--pull=never",
            "--network=none",
            "--read-only",
            "--security-opt=no-new-privileges",
            "--mount",
            &format!("type=volume,src={volume},dst=/source,readonly,volume-nocopy"),
            "--entrypoint",
            "/bin/tar",
            "nginx:alpine",
            "-C",
            "/source",
            "-cf",
            "-",
            ".",
        ])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::from(file))
        .spawn()
        .map_err(|e| e.to_string())?;
    match child.wait_timeout(Duration::from_secs(600)) {
        Ok(Some(s)) if s.success() => Ok(()),
        _ => {
            let _ = child.kill();
            let _ = child.wait();
            Err("卷导出失败，请检查空间和本地 nginx:alpine 镜像。".into())
        }
    }
}

pub fn check_images(dir: &Path, p: &Project) -> Result<String, String> {
    let host = local_host(dir)?;
    let mut lines = vec![];
    for image in p
        .plan
        .images
        .iter()
        .collect::<std::collections::BTreeSet<_>>()
    {
        let parts: Vec<_> = image.split('/').collect();
        let name = match parts.as_slice() {
            [name] if !name.contains('@') => format!("docker.io/library/{name}"),
            [user, _]
                if !user.contains(['.', ':']) && *user != "localhost" && !image.contains('@') =>
            {
                format!("docker.io/{image}")
            }
            ["docker.io", ..] if !image.contains('@') => image.to_string(),
            _ => {
                lines.push(format!("{image} · 跳过固定摘要或其他仓库"));
                continue;
            }
        };
        let local_id = local(
            dir,
            &host,
            &[
                "image",
                "inspect",
                image,
                "--format",
                "{{json .RepoDigests}}",
            ],
            8,
        )
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
        .unwrap_or_default();
        let result = if local_id.is_empty() {
            "缺少本地摘要"
        } else {
            match local(
                dir,
                &host,
                &[
                    "buildx",
                    "imagetools",
                    "inspect",
                    &name,
                    "--format",
                    "{{.Manifest.Digest}}",
                ],
                18,
            ) {
                Ok(remote) if remote.starts_with("sha256:") && remote.len() == 71 => {
                    if local_id.iter().any(|s| s.ends_with(&format!("@{remote}"))) {
                        "摘要一致"
                    } else {
                        "摘要不同，请核对平台与标签"
                    }
                }
                _ => "查询失败，请检查网络或 Buildx",
            }
        };
        lines.push(format!("{image} · {result}"));
    }
    Ok(lines.join("\n"))
}

#[cfg(test)]
mod metric_tests {
    #[test]
    fn docker_counters() {
        assert_eq!(
            super::io_pair("1.5MB / 2kB"),
            Some([1500000. / 1048576., 2000. / 1048576.])
        );
        assert_eq!(super::io_pair("-- / --"), None);
    }
}
