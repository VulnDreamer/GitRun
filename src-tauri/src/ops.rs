use super::*;

fn err(e: rusqlite::Error) -> String {
    e.to_string()
}
fn init(c: &Connection) -> Result<(), String> {
    c.execute_batch("CREATE TABLE IF NOT EXISTS revisions(seq INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, created TEXT DEFAULT (datetime('now','localtime')),snapshot TEXT NOT NULL,backup TEXT NOT NULL DEFAULT '');").map_err(err)
}
#[derive(Serialize)]
pub struct Revision {
    seq: i64,
    created: String,
    project: Project,
    backup: String,
}

fn list(dir: &Path, id: &str) -> Result<Vec<Revision>, String> {
    let c = db(dir)?;
    init(&c)?;
    let mut stmt = c
        .prepare(
            "SELECT seq,created,snapshot,backup FROM revisions WHERE project=? ORDER BY seq DESC",
        )
        .map_err(err)?;
    let mut rows = stmt.query([id]).map_err(err)?;
    let mut items = vec![];
    while let Some(r) = rows.next().map_err(err)? {
        let project = decode(&r.get::<_, String>(2).map_err(err)?)?;
        if project.id != id {
            return Err("快照项目不匹配".into());
        }
        items.push(Revision {
            seq: r.get(0).map_err(err)?,
            created: r.get(1).map_err(err)?,
            project,
            backup: r.get(3).map_err(err)?,
        });
    }
    Ok(items)
}

fn commit(
    dir: &Path,
    current: &Project,
    next: Option<&Project>,
    backup: &str,
) -> Result<(), String> {
    let mut c = db(dir)?;
    init(&c)?;
    let tx = c.transaction().map_err(err)?;
    let raw: String = tx
        .query_row(
            "SELECT snapshot FROM projects WHERE id=?",
            [&current.id],
            |r| r.get(0),
        )
        .map_err(err)?;
    let old = decode(&raw)?;
    if old.id != current.id || old.plan.digest != current.plan.digest {
        return Err("配置已改变，请刷新".into());
    }
    let encode = |p: &Project| serde_json::to_string(p).map_err(|e| e.to_string());
    tx.execute(
        "INSERT INTO revisions(project,snapshot,backup) VALUES (?,?,?)",
        params![old.id, encode(&old)?, backup],
    )
    .map_err(err)?;
    if let Some(new) = next {
        let mut p = old.clone();
        p.plan = new.plan.clone();
        p.fields = new.fields.clone();
        p.events.push(format!("已切换配置 · {}", p.plan.digest));
        let json = encode(&p)?;
        decode(&json)?;
        tx.execute(
            "UPDATE projects SET snapshot=? WHERE id=?",
            params![json, old.id],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub fn revisions(state: State<'_, Library>, id: String) -> Result<Vec<Revision>, String> {
    list(&state.dir, &id)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn revise(
    state: State<'_, Library>,
    id: String,
    digest: String,
    operation: String,
    seq: Option<i64>,
    candidate: Option<String>,
) -> Result<String, String> {
    let dir = state.dir.clone();
    let writes = state.writes.clone();
    let draft = if operation == "update" {
        Some(
            state
                .draft
                .lock()
                .map_err(|_| "预览不可用")?
                .as_ref()
                .filter(|(p, _)| Some(&p.id) == candidate.as_ref())
                .ok_or("候选配置已过期")?
                .0
                .clone(),
        )
    } else {
        None
    };
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _lock = writes.try_lock().map_err(|_| "请等待其他操作完成")?;
        let old = lookup(&dir, &id)?;
        if old.plan.digest != digest {
            return Err("当前配置已经改变，请刷新".into());
        }
        let pick = || {
            list(&dir, &id)?
                .into_iter()
                .find(|r| Some(r.seq) == seq)
                .ok_or_else(|| "快照不存在".to_string())
        };
        match operation.as_str() {
            "snapshot" => {
                commit(&dir, &old, None, "")?;
                Ok("已保存配置快照".to_string())
            }
            "update" | "rollback" => {
                let p = if let Some(x) = draft {
                    x
                } else {
                    pick()?.project
                };
                if p.plan.digest == old.plan.digest && p.fields == old.fields {
                    return Err("配置相同，无需切换".into());
                }
                commit(&dir, &old, Some(&p), "")?;
                Ok("已保存旧版本并切换配置，容器未改变".into())
            }
            "images" => docker::check_images(&dir, &old),
            "export" => export(&dir, &pick()?),
            "backup" => backup(&dir, &old),
            "restore" => restore(&dir, pick()?),
            _ => Err("不支持该操作".into()),
        }
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Ok(mut cache) = state.once.lock() {
        *cache = None
    }
    Ok(result)
}

pub fn volumes(p: &Project) -> Result<Vec<String>, String> {
    let doc: serde_json::Value = serde_json::from_str(&p.plan.config).map_err(|_| "快照无效")?;
    let v: Vec<String> = doc["volumes"]
        .as_object()
        .map(|o| o.keys().cloned().collect())
        .unwrap_or_default();
    if v.is_empty() || v.len() > 16 {
        return Err("仅支持 1 至 16 个项目命名卷".into());
    }
    Ok(v)
}
fn check_id(id: &str) -> Result<(), String> {
    if id.len() != 19 || !id.starts_with("gr-") || !id[3..].bytes().all(|x| x.is_ascii_hexdigit()) {
        return Err("项目标识不合法".into());
    }
    Ok(())
}

pub fn fork(source: &Project) -> Result<Project, String> {
    let mut p = source.clone();
    p.id = format!("gr-{}", &uuid::Uuid::new_v4().simple().to_string()[..16]);
    p.name = format!("{} · 恢复", source.name);
    p.commands.clear();
    for op in ["check", "start", "stop", "logs", "down"] {
        p.commands.insert(
            op.into(),
            format!("docker {}", docker::args(&p.id, op)?.join(" ")),
        );
    }
    p.events = vec!["由本机卷副本恢复，未启动".into()];
    Ok(p)
}

fn clone_volumes(
    dir: &Path,
    from: &str,
    to: &str,
    keys: &[String],
    restore: bool,
) -> Result<(), String> {
    check_id(from)?;
    check_id(to)?;
    let host = docker::local_host(dir)?;
    let run = |args: &[&str]| docker::local(dir, &host, args, 120);
    let image = run(&["image", "inspect", "nginx:alpine", "--format", "{{.Id}}"])
        .map_err(|_| "缺少本地 nginx:alpine 复制工具镜像，不会自动下载。")?;
    let existing = run(&["volume", "ls", "--format", "{{.Name}}"])?;
    for k in keys {
        let src = format!("{from}_{k}");
        let dst = format!("{to}_{k}");
        if existing.lines().any(|v| v == dst) {
            return Err("目标卷已存在，操作取消。".into());
        }
        let label = if restore {
            "gitrun.backup"
        } else {
            "com.docker.compose.project"
        };
        let owner = run(&[
            "volume",
            "inspect",
            &src,
            "--format",
            &format!("{{{{index .Labels \"{label}\"}}}}"),
        ])
        .map_err(|_| format!("未找到数据卷 {src}"))?;
        if owner != from {
            return Err("数据卷归属不匹配".into());
        }
        if !run(&["ps", "-q", "--filter", &format!("volume={src}")])?.is_empty() {
            return Err("数据卷仍在使用，请先停止相关容器。".into());
        }
    }
    let token = uuid::Uuid::new_v4().to_string();
    let mut created = vec![];
    let result = (|| -> Result<(), String> {
        for k in keys {
            let src = format!("{from}_{k}");
            let dst = format!("{to}_{k}");
            let label = if restore {
                format!("com.docker.compose.project={to}")
            } else {
                format!("gitrun.backup={to}")
            };
            let name = if restore {
                format!("com.docker.compose.volume={k}")
            } else {
                format!("gitrun.source={from}")
            };
            run(&[
                "volume",
                "create",
                "--label",
                &label,
                "--label",
                &name,
                "--label",
                &format!("gitrun.copy={token}"),
                &dst,
            ])?;
            if run(&[
                "volume",
                "inspect",
                &dst,
                "--format",
                r#"{{index .Labels "gitrun.copy"}}"#,
            ])? != token
            {
                return Err("卷创建冲突".into());
            }
            created.push(dst.clone());
            run(&[
                "run",
                "--rm",
                "--pull=never",
                "--network=none",
                "--read-only",
                "--security-opt=no-new-privileges",
                "--mount",
                &format!("type=volume,src={src},dst=/source,readonly,volume-nocopy"),
                "--mount",
                &format!("type=volume,src={dst},dst=/target,volume-nocopy"),
                "--entrypoint",
                "/bin/cp",
                &image,
                "-a",
                "/source/.",
                "/target/",
            ])
            .map_err(|_| format!("卷 {k} 复制失败，请检查空间与镜像。"))?;
        }
        Ok(())
    })();
    if result.is_err() {
        for v in created {
            let _ = run(&["volume", "rm", &v]);
        }
    }
    result
}
fn backup(dir: &Path, p: &Project) -> Result<String, String> {
    let id = format!("gr-{}", &uuid::Uuid::new_v4().simple().to_string()[..16]);
    clone_volumes(dir, &p.id, &id, &volumes(p)?, false)?;
    commit(dir, p, None, &id).map_err(|_| format!("副本已创建于 {id}，索引写入失败"))?;
    Ok("已创建配置和数据卷副本".into())
}
fn export(dir: &Path, r: &Revision) -> Result<String, String> {
    check_id(&r.backup)?;
    let host = docker::local_host(dir)?;
    let path = dir.join(format!("GitRun-{}", uuid::Uuid::new_v4()));
    #[allow(unused_mut)]
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(&path).map_err(|e| e.to_string())?;
    let result = (|| -> Result<(), String> {
        let keys = volumes(&r.project)?;
        for (idx, key) in keys.iter().enumerate() {
            docker::archive(
                dir,
                &host,
                &format!("{}_{}", r.backup, key),
                &r.backup,
                &path.join(format!("volume-{idx}.tar")),
            )?;
        }
        let doc = serde_json::json!({"volumes":keys,"snapshot":r.project.plan,"redacted":r.project.fields});
        std::fs::write(
            path.join("manifest.json"),
            serde_json::to_vec_pretty(&doc).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())
    })();
    if let Err(e) = result {
        return Err(format!("{e} 未完成的目录：{}", path.display()));
    }
    Ok(format!("导出完成：{}", path.display()))
}
fn restore(dir: &Path, r: Revision) -> Result<String, String> {
    let p = fork(&r.project)?;
    clone_volumes(dir, &r.backup, &p.id, &volumes(&p)?, true)?;
    db(dir)?
        .execute(
            "INSERT INTO projects(id,snapshot) VALUES (?,?)",
            params![p.id, serde_json::to_string(&p).map_err(|e| e.to_string())?],
        )
        .map_err(|_| format!("副本已创建于 {}，项目写入失败", p.id))?;
    Ok(format!("已恢复为独立项目 {}，未启动。", p.name))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn setup() -> (PathBuf, Project) {
        let path = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&path).unwrap();
        let p=make_project("Probe".into(),"local".into(),"services: {cache: {image: 'redis:7-alpine', volumes: ['cache:/data']}}\nvolumes: {cache: {}}",&Default::default()).unwrap().0;
        db(&path)
            .unwrap()
            .execute(
                "INSERT INTO projects VALUES (?,?)",
                params![p.id, serde_json::to_string(&p).unwrap()],
            )
            .unwrap();
        (path, p)
    }
    #[test]
    fn versions() {
        let (d, p) = setup();
        let q = make_project(
            "new".into(),
            "local".into(),
            "services: {cache: {image: 'redis:8-alpine'}}",
            &Default::default(),
        )
        .unwrap()
        .0;
        commit(&d, &p, Some(&q), "").unwrap();
        assert!(commit(&d, &p, None, "").is_err());
        let new = lookup(&d, &p.id).unwrap();
        assert_eq!(new.plan.digest, q.plan.digest);
        let rev = list(&d, &p.id).unwrap().remove(0);
        assert_eq!(rev.project.plan.digest, p.plan.digest);
        commit(&d, &new, Some(&rev.project), "").unwrap();
        assert_eq!(lookup(&d, &p.id).unwrap().plan.digest, p.plan.digest);
        assert_eq!(list(&d, &p.id).unwrap().len(), 2);
        std::fs::remove_dir_all(d).unwrap();
    }
    #[test]
    #[ignore]
    fn isolated_volume() {
        let (d, p) = setup();
        let host = docker::local_host(&d).unwrap();
        let run = |a: &[&str]| docker::local(&d, &host, a, 60).unwrap();
        let v = format!("{}_cache", p.id);
        println!("isolated {}", p.id);
        docker::execute(&d, &p, "start").unwrap();
        run(&[
            "run",
            "--rm",
            "--network=none",
            "-v",
            &format!("{v}:/data"),
            "--entrypoint",
            "/bin/sh",
            "nginx:alpine",
            "-c",
            "echo gitrun-fixture > /data/test",
        ]);
        let h = docker::health(&d, std::slice::from_ref(&p));
        println!("probe {:?}", h);
        assert!(h.metrics.contains_key(&p.id));
        assert!(backup(&d, &p).is_err());
        docker::execute(&d, &p, "stop").unwrap();
        backup(&d, &p).unwrap();
        let r = list(&d, &p.id).unwrap().remove(0);
        let b = format!("{}_cache", r.backup);
        assert!(h.metrics[&p.id].network.is_some());
        assert!(h.metrics[&p.id].disk.is_some());
        export(&d, &r).unwrap();
        let dest = std::fs::read_dir(&d)
            .unwrap()
            .flatten()
            .find(|x| x.file_name().to_string_lossy().starts_with("GitRun-"))
            .unwrap()
            .path();
        let bytes = std::fs::read(dest.join("volume-0.tar")).unwrap();
        assert!(bytes.windows(14).any(|b| b == b"gitrun-fixture"));
        assert!(dest.join("manifest.json").exists());
        restore(&d, r).unwrap();
        let id: String = db(&d)
            .unwrap()
            .query_row("SELECT id FROM projects WHERE id<>?", [&p.id], |r| r.get(0))
            .unwrap();
        let copy = format!("{id}_cache");
        let recovered = lookup(&d, &id).unwrap();
        docker::execute(&d, &recovered, "start").unwrap();
        docker::execute(&d, &recovered, "down").unwrap();
        for volume in [&v, &b, &copy] {
            assert_eq!(
                run(&[
                    "run",
                    "--rm",
                    "--network=none",
                    "-v",
                    &format!("{volume}:/data:ro"),
                    "--entrypoint",
                    "/bin/cat",
                    "nginx:alpine",
                    "/data/test"
                ]),
                "gitrun-fixture"
            );
        }
        docker::execute(&d, &p, "down").unwrap();
        run(&["volume", "rm", &v, &b, &copy]);
        std::fs::remove_dir_all(d).unwrap();
    }
}
