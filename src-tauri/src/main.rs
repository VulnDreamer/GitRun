#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod docker;
mod ops;
mod inputs;
#[cfg(test)]
mod matrix;
mod plan;
mod platform;
mod ports;
mod source;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};
#[cfg(feature = "desktop")]
use tauri::{Manager, State};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Project {
    id: String,
    name: String,
    origin: String,
    plan: plan::Plan,
    #[serde(default)]
    fields: inputs::Fields,
    #[serde(default)]
    events: Vec<String>,
    commands: std::collections::BTreeMap<String, String>,
}

fn make_project(
    name: String,
    origin: String,
    yaml: &str,
    opts: &inputs::Inputs,
) -> Result<(Project, Vec<String>), String> {
    let (plan, fields, values) = plan::import(yaml, opts)?;
    let id = format!("gr-{}", &uuid::Uuid::new_v4().simple().to_string()[..16]);
    let mut commands = std::collections::BTreeMap::new();
    for op in ["check", "start", "stop", "logs", "down"] {
        commands.insert(
            op.to_string(),
            format!("docker {}", docker::args(&id, op)?.join(" ")),
        );
    }
    Ok((
        Project {
            fields,
            events: vec![],
            id,
            name,
            origin,
            plan,
            commands,
        },
        values,
    ))
}

struct Library {
    dir: PathBuf,
    draft: Mutex<Option<(Project, Vec<String>)>>,
    once: Mutex<Option<(String, Vec<String>)>>,
    writes: std::sync::Arc<Mutex<()>>,
}

fn db(dir: &Path) -> Result<Connection, String> {
    let c = Connection::open(dir.join("library.sqlite")).map_err(|e| e.to_string())?;
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL);",
    )
    .map_err(|e| e.to_string())?;
    Ok(c)
}

fn decode(data: &str) -> Result<Project, String> {
    let mut p: Project = serde_json::from_str(data).map_err(|_| "项目记录无法读取。")?;
    let doc: serde_json::Value = serde_json::from_str(&p.plan.config).map_err(|_| "快照无效")?;
    let checked = plan::validated(&doc)?;
    if checked.digest != p.plan.digest
        || checked.ports != p.plan.ports
        || checked.images != p.plan.images
    {
        return Err("快照完整性检查失败。".into());
    }
    // Old snapshots did not have a redaction map. Re-project before sending to the WebView.
    if !data.contains("\"fields\"") {
        let (safe, fields, _) = plan::import(&p.plan.config, &Default::default())?;
        if !fields.is_empty() {
            p.fields = fields;
            p.plan = safe;
            p.plan
                .notes
                .push("旧记录原文仍在数据库。移除并重新导入可改用脱敏快照。".into());
        }
    }
    Ok(p)
}

fn lookup(dir: &Path, id: &str) -> Result<Project, String> {
    let data: String = db(dir)?
        .query_row("SELECT snapshot FROM projects WHERE id=?1", [id], |r| {
            r.get(0)
        })
        .map_err(|_| "项目不存在，请刷新。")?;
    let p = decode(&data)?;
    if p.id != id {
        return Err("项目标识不匹配。".into());
    }
    Ok(p)
}

#[cfg(feature = "desktop")]
#[tauri::command]
fn library(state: State<'_, Library>) -> Result<Vec<Project>, String> {
    let c = db(&state.dir)?;
    let mut stmt = c
        .prepare("SELECT snapshot FROM projects ORDER BY rowid DESC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for row in rows {
        out.push(decode(&row.map_err(|e| e.to_string())?)?);
    }
    Ok(out)
}

#[cfg(feature = "desktop")]
#[tauri::command]
async fn status(state: State<'_, Library>) -> Result<docker::Health, String> {
    let projects = library(state.clone())?;
    let dir = state.dir.clone();
    tauri::async_runtime::spawn_blocking(move || docker::health(&dir, &projects))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(feature = "desktop")]
#[tauri::command]
async fn analyze(
    state: State<'_, Library>,
    kind: String,
    value: String,
    text: String,
    opts: Option<inputs::Inputs>,
) -> Result<Project, String> {
    let (p,values)=tauri::async_runtime::spawn_blocking(move ||{
        let opts=opts.unwrap_or_default();
        let (name,url,yaml)=match kind.as_str(){
            "github"=>source::download(&value)?,
            "file" if value.len()<=210 && !value.starts_with('.') && (value.ends_with(".yml")||value.ends_with(".yaml"))=>{
                (value.rsplit_once('.').unwrap().0.to_string(),format!("本地文件 · {value}"),text)
            }
            "example"=>match value.as_str(){
                "nginx"=>("Nginx".into(),"内置示例 · Web 服务器".into(),include_str!("../../examples/compose.yaml").into()),
                "redis"=>("Redis".into(),"内置示例 · 键值数据库".into(),"services: {cache: {image: 'redis:7-alpine', ports: ['16379:6379'], volumes: ['cache:/data']}}\nvolumes: {cache: {}}".into()),
                "whoami"=>("Whoami".into(),"内置示例 · HTTP 调试".into(),"services: {echo: {image: 'traefik/whoami:v1.11.0', ports: ['18881:80']}}".into()),
                _=>return Err("示例不存在。".to_string())
            },
            _=>return Err("请导入 .yaml 或 .yml 文件。".to_string())
        };
        if kind=="github"&&!opts.acknowledged{
            if let Some(keys)=source::template(&url){return Err(format!("检测到 .env.example，请在「项目变量」填写后重新分析，可生成 .env。模板变量：{keys}"))}
        }
        make_project(name,url,&yaml,&opts)
    }).await.map_err(|e|e.to_string())??;
    *state.draft.lock().map_err(|_| "预览不可用")? = Some((p.clone(), values));
    Ok(p)
}

#[cfg(feature = "desktop")]
#[tauri::command]
fn save(
    state: State<'_, Library>,
    id: String,
    name: String,
    start_now: Option<bool>,
) -> Result<Project, String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 64 || name.chars().any(char::is_control) {
        return Err("项目名应为 1 至 64 个可见字符。".into());
    }
    let mut draft = state.draft.lock().map_err(|_| "读取预览失败")?;
    let (mut p, values) = draft
        .as_ref()
        .filter(|(p, _)| p.id == id)
        .ok_or("预览已过期，请重新分析。")?
        .clone();
    p.name = name.into();
    let json = serde_json::to_string(&p).map_err(|e| e.to_string())?;
    db(&state.dir)?
        .execute(
            "INSERT INTO projects(id,snapshot) VALUES (?1,?2)",
            params![p.id, json],
        )
        .map_err(|e| e.to_string())?;
    if start_now.unwrap_or(false) && !values.is_empty() {
        *state.once.lock().map_err(|_| "会话不可用")? = Some((id, values));
    }
    *draft = None;
    Ok(p)
}

#[cfg(feature = "desktop")]
#[tauri::command]
async fn action(
    state: State<'_, Library>,
    id: String,
    digest: String,
    op: String,
    secrets: Option<Vec<String>>,
    client: Option<String>,
) -> Result<String, String> {
    let dir = state.dir.clone();
    let writes = state.writes.clone();
    let mut supplied = secrets.unwrap_or_default();
    if op == "start" && supplied.is_empty() {
        let mut cache = state.once.lock().map_err(|_| "会话不可用")?;
        if cache.as_ref().is_some_and(|x| x.0 == id) {
            supplied = cache.take().unwrap().1;
        }
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = if op != "logs" {
            Some(
                writes
                    .try_lock()
                    .map_err(|_| "正在执行其他操作，请稍候。")?,
            )
        } else {
            None
        };
        let p = lookup(&dir, &id)?;
        if p.plan.digest != digest {
            return Err("配置已改变，请刷新。".to_string());
        }
        let output = perform(&dir, p, &op, &supplied, client.as_deref())?;
        if op == "down" {
            db(&dir)?
                .execute("DELETE FROM projects WHERE id=?1", [id])
                .map_err(|e| e.to_string())?;
        }
        Ok(output)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn perform(
    dir: &Path,
    mut p: Project,
    op: &str,
    values: &[String],
    client: Option<&str>,
) -> Result<String, String> {
    if op == "start" {
        if !ports::suggest(&p.plan.ports)?.is_empty() {
            return Err("端口被占用，请应用新的推荐端口后再次确认。".into());
        }
        if !p.fields.is_empty() {
            if values.len() != p.fields.len() {
                return Err("请重新填写隐藏的环境变量。".into());
            }
            let mut doc: serde_json::Value =
                serde_json::from_str(&p.plan.config).map_err(|_| "快照无效")?;
            for ((svc, key), v) in p.fields.iter().zip(values) {
                let slot = doc
                    .pointer_mut(&format!("/services/{svc}/environment/{key}"))
                    .ok_or("环境变量位置无效")?;
                *slot = serde_json::json!(v);
            }
            p.plan = plan::validated(&doc)?;
        }
    }
    if op == "logs" && !p.fields.is_empty() {
        return Ok("此项目含敏感变量，已隐藏容器原始日志。".into());
    }
    docker::execute_as(dir, &p, op, client).map_err(|e| {
        if e.contains("port is already allocated") || e.contains("ports are not available") {
            return "端口被占用，请刷新推荐。".into();
        }
        if !p.fields.is_empty() {
            "Docker 操作失败，已隐藏含敏感变量的诊断。请检查镜像、变量和端口。".into()
        } else {
            e
        }
    })
}
#[cfg(feature = "desktop")]
#[tauri::command]
fn advise(
    state: State<'_, Library>,
    id: String,
    digest: String,
    changes: Option<ports::Moves>,
) -> Result<(Project, ports::Moves), String> {
    let _lock = state.writes.try_lock().map_err(|_| "请等待当前操作完成")?;
    let mut draft = state.draft.lock().map_err(|_| "预览不可用")?;
    let current = draft.as_mut().filter(|(p, _)| p.id == id);
    let mut p = if let Some((item, _)) = &current {
        item.clone()
    } else {
        lookup(&state.dir, &id)?
    };
    if p.plan.digest != digest {
        return Err("配置已改变，请刷新。".into());
    }
    if let Some(m) = changes {
        ports::apply(&mut p, &m)?;
        if let Some((item, _)) = current {
            *item = p.clone()
        } else {
            let data = serde_json::to_string(&p).map_err(|e| e.to_string())?;
            let conn = db(&state.dir)?;
            let prior: String = conn
                .query_row("SELECT snapshot FROM projects WHERE id=?1", [&id], |r| {
                    r.get(0)
                })
                .map_err(|e| e.to_string())?;
            if decode(&prior)?.plan.digest != digest {
                return Err("快照已更新。".into());
            }
            let changed = conn
                .execute(
                    "UPDATE projects SET snapshot=?1 WHERE id=?2 AND snapshot=?3",
                    params![data, id, prior],
                )
                .map_err(|e| e.to_string())?;
            if changed != 1 {
                return Err("配置已变化，请重新打开项目。".into());
            }
        }
    }
    let moves = ports::suggest(&p.plan.ports)?;
    Ok((p, moves))
}
#[cfg(feature = "desktop")]
#[tauri::command]
fn open_local(state: State<'_, Library>, id: String, port: u16) -> Result<(), String> {
    let p = lookup(&state.dir, &id)?;
    if !p.plan.ports.contains(&port) {
        return Err("该端口不属于当前项目。".into());
    }
    let url = format!("http://127.0.0.1:{port}/");
    #[cfg(windows)]
    let opener = "explorer.exe";
    #[cfg(target_os = "macos")]
    let opener = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let opener = "xdg-open";
    std::process::Command::new(opener)
        .arg(url)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(not(feature = "desktop"))]
fn main() {}
#[cfg(feature = "desktop")]
fn main() {
    tauri::Builder::default()
        .setup(|app| {
            #[cfg(not(target_os = "linux"))]
            let dir = app.path().app_local_data_dir()?;
            #[cfg(target_os = "linux")]
            let dir = platform::directories()?.1;
            std::fs::create_dir_all(&dir)?;
            app.manage(Library {
                dir,
                draft: Mutex::new(None),
                once: Mutex::new(None),
                writes: Default::default(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library, status, analyze, save, action, open_local, advise, ops::revisions, ops::revise
        ])
        .run(tauri::generate_context!())
        .expect("Cannot launch GitRun");
}
