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
