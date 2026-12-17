#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod docker;
mod plan;
mod source;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Manager, State};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Project {
    id: String,
    name: String,
    origin: String,
    plan: plan::Plan,
    commands: std::collections::BTreeMap<String, String>,
}

fn make_project(name: String, origin: String, yaml: &str) -> Result<Project, String> {
    let plan = plan::normalize(yaml)?;
    let id = format!("gr-{}", &uuid::Uuid::new_v4().simple().to_string()[..16]);
    let mut commands = std::collections::BTreeMap::new();
    for op in ["check", "start", "stop", "logs", "down"] {
        commands.insert(
            op.to_string(),
            format!("docker {}", docker::args(&id, op)?.join(" ")),
        );
    }
    Ok(Project {
        id,
        name,
        origin,
        plan,
        commands,
    })
}

struct Library {
    dir: PathBuf,
    draft: Mutex<Option<Project>>,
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

fn lookup(dir: &Path, id: &str) -> Result<Project, String> {
    let data: String = db(dir)?
        .query_row("SELECT snapshot FROM projects WHERE id=?1", [id], |r| {
            r.get(0)
        })
        .map_err(|_| "项目不存在，请刷新。")?;
    let p: Project = serde_json::from_str(&data).map_err(|_| "项目记录无法读取。")?;
    if p.id != id {
        return Err("项目标识不匹配。".into());
    }
    Ok(p)
}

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
        out.push(
            serde_json::from_str(&row.map_err(|e| e.to_string())?)
                .map_err(|_| "项目记录无法读取。")?,
        );
    }
    Ok(out)
}

#[tauri::command]
async fn status(state: State<'_, Library>) -> Result<docker::Health, String> {
    let projects = library(state.clone())?;
    let dir = state.dir.clone();
    tauri::async_runtime::spawn_blocking(move || docker::health(&dir, &projects))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn analyze(
    state: State<'_, Library>,
    kind: String,
    value: String,
    text: String,
) -> Result<Project, String> {
    let p=tauri::async_runtime::spawn_blocking(move ||{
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
        make_project(name,url,&yaml)
    }).await.map_err(|e|e.to_string())??;
    *state.draft.lock().map_err(|_| "预览不可用")? = Some(p.clone());
    Ok(p)
}

#[tauri::command]
fn save(state: State<'_, Library>, id: String, name: String) -> Result<Project, String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 64 || name.chars().any(char::is_control) {
        return Err("项目名应为 1 至 64 个可见字符。".into());
    }
    let mut draft = state.draft.lock().map_err(|_| "读取预览失败")?;
    let mut p = draft
        .as_ref()
        .filter(|p| p.id == id)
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
    *draft = None;
    Ok(p)
}

#[tauri::command]
async fn action(
    state: State<'_, Library>,
    id: String,
    digest: String,
    op: String,
) -> Result<String, String> {
    let dir = state.dir.clone();
    let writes = state.writes.clone();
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
        let output = docker::execute(&dir, &p, &op)?;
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

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(Library {
                dir,
                draft: Mutex::new(None),
                writes: Default::default(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library, status, analyze, save, action, open_local
        ])
        .run(tauri::generate_context!())
        .expect("Cannot launch GitRun");
}
