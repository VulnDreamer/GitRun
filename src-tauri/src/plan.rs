use crate::source::MAX_BYTES;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Plan {
    pub config: String,
    pub digest: String,
    pub images: Vec<String>,
    pub ports: Vec<u16>,
    pub notes: Vec<String>,
    pub count: usize,
}

type Object = Map<String, Value>;
fn valid_name(name: &str) -> bool {
    name.len() <= 80
        && name
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
}
fn keys(map: &Object, allowed: &[&str], context: &str) -> Result<(), String> {
    for k in map.keys() {
        if !allowed.contains(&k.as_str()) {
            let reason = match k.as_str() {
                "build" => "需要本地构建，请改用已发布的镜像",
                "env_file" | "include" | "extends" | "configs" | "secrets" => {
                    "需要额外文件，GitRun 只读取一份配置"
                }
                "privileged" | "devices" | "cap_add" | "network_mode" | "pid" | "ipc" => {
                    "要求额外主机权限或资源"
                }
                _ => "此版本暂不支持这个字段",
            };
            return Err(format!("{context} · {k}：{reason}。"));
        }
    }
    Ok(())
}

fn port(s: &str) -> Result<u16, String> {
    s.parse::<u16>()
        .ok()
        .filter(|p| *p > 0)
        .ok_or_else(|| "端口必须是 1 到 65535 之间的整数。".into())
}
fn bind(value: &Value) -> Result<(u16, String), String> {
    let text = value
        .as_str()
        .ok_or("端口请使用「主机端口:容器端口」格式。")?;
    let (body, protocol) = text.split_once('/').unwrap_or((text, "tcp"));
    if protocol != "tcp" {
        return Err("目前仅支持 TCP 端口。".into());
    }
    let parts: Vec<_> = body.split(':').collect();
    let (host, target) = match parts.as_slice() {
        [host, target] | ["127.0.0.1" | "0.0.0.0", host, target] => (port(host)?, port(target)?),
        _ => return Err(format!("不支持端口 {text}，请用「主机端口:容器端口」。")),
    };
    Ok((host, format!("127.0.0.1:{host}:{target}")))
}

const ALLOWED: &[&str] = &[
    "image",
    "ports",
    "volumes",
    "environment",
    "command",
    "entrypoint",
    "depends_on",
    "restart",
    "container_name",
    "working_dir",
    "user",
    "read_only",
    "init",
    "expose",
    "healthcheck",
];
fn normalize_service(
    name: &str,
    value: &Value,
    volumes: &Object,
    ports: &mut BTreeSet<u16>,
    notes: &mut BTreeSet<String>,
) -> Result<Object, String> {
    if !valid_name(name) {
        return Err("服务名应以字母或数字开头，且只含英文、数字、点、横线或下划线。".into());
    }
    let mut s = value.as_object().ok_or("服务配置应为对象。")?.clone();
    keys(&s, ALLOWED, name)?;
    let image = s
        .get("image")
        .and_then(Value::as_str)
        .ok_or_else(|| format!("{name} 缺少 image。"))?;
    if image.len() > 255
        || !image
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
        || !image
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._/:@-".contains(&b))
    {
        return Err(format!("{name} 的镜像名称无效，请使用完整的镜像名称。"));
    }
    for key in ["container_name", "restart"] {
        if s.remove(key).is_some() {
            notes.insert(format!("已移除 {key}，由 GitRun 管理名称和启停。"));
        }
    }
    if let Some(v) = s.get_mut("ports") {
        for item in v.as_array_mut().ok_or("ports 应为列表。")? {
            let (host, mapping) = bind(item)?;
            if !ports.insert(host) {
                return Err(format!("端口 {host} 被多个服务重复使用。"));
            }
            *item = json!(mapping);
        }
    }
    if let Some(v) = s.get("volumes") {
        for item in v.as_array().ok_or("volumes 应为列表。")? {
            let chunks: Vec<_> = item.as_str().unwrap_or_default().split(':').collect();
            match chunks.as_slice() {
                [id,target]|[id,target,"ro"|"rw"] if valid_name(id) && volumes.contains_key(*id) && target.starts_with('/')=>(),
                _=>return Err(format!("{name} · volumes：不支持宿主机目录、匿名卷或长语法。仅支持在本文件声明的 Docker 命名卷。"))
            }
        }
        notes.insert("命名卷独立创建。移除项目后仍保留卷数据。".into());
    }
    if let Some(env) = s.get("environment") {
        let explicit = match env {
            Value::Array(a) => a.iter().all(|v| {
                v.as_str()
                    .and_then(|s| s.split_once('='))
                    .is_some_and(|(k, _)| valid_name(k))
            }),
            Value::Object(o) => o
                .iter()
                .all(|(k, v)| valid_name(k) && (v.is_string() || v.is_number() || v.is_boolean())),
            _ => false,
        };
        if !explicit {
            return Err("环境变量必须显式赋值，禁止继承本机环境。".into());
        }
        notes.insert("快照为明文存储，自动识别可能遗漏敏感项。请勿保存真实密钥。".into());
    }
    if let Some(health) = s.get("healthcheck") {
        keys(
            health.as_object().ok_or("healthcheck 应为对象。")?,
            &[
                "test",
                "interval",
                "timeout",
                "retries",
                "start_period",
                "disable",
                "start_interval",
            ],
            "healthcheck",
        )?;
    }
    for k in ["entrypoint", "command"] {
        if let Some(c) = s.get(k) {
            if !(c.is_string() || c.as_array().is_some_and(|a| a.iter().all(Value::is_string))) {
                return Err(format!("{k} 需要字符串或字符串列表。"));
            }
            notes.insert("容器设置了自定义启动命令，请在下方核对。".into());
        }
    }
    Ok(s)
}

fn parse(yaml: &str) -> Result<Value, String> {
    if yaml.len() > MAX_BYTES {
        return Err("配置文件超过 192 KiB。".into());
    }
    let input: Value = serde_yaml_ng::from_str(yaml).map_err(|err| match err.location() {
        Some(pos) => format!(
            "YAML 格式错误，请检查第 {} 行第 {} 列。",
            pos.line(),
            pos.column()
        ),
        None => "无法解析 YAML，请检查文件内容。".into(),
    })?;
    Ok(input)
}

#[cfg(test)]
pub fn normalize(yaml: &str) -> Result<Plan, String> {
    import(yaml, &Default::default()).map(|(p, _, _)| p)
}

pub fn import(
    yaml: &str,
    opts: &crate::inputs::Inputs,
) -> Result<(Plan, crate::inputs::Fields, Vec<String>), String> {
    let mut input = parse(yaml)?;
    diagnostics(&input)?;
    let fields = crate::inputs::resolve(&mut input, opts)?;
    let mut values = Vec::new();
    for (svc, key) in &fields {
        let v = &mut input["services"][svc]["environment"][key];
        if !(v.is_string() || v.is_boolean() || v.is_number()) {
            return Err("敏感环境变量必须显式赋值。".into());
        }
        values.push(
            v.as_str()
                .map(str::to_string)
                .unwrap_or_else(|| v.to_string()),
        );
        *v = json!("••••••");
    }
    let mut p = validated(&input)?;
    if !fields.is_empty() {
        p.notes
            .push("敏感项已隐藏，不写入快照。重新启动时需重新填写。".into());
    }
    Ok((p, fields, values))
}

fn diagnostics(doc: &Value) -> Result<(), String> {
    let mut issues = vec![];
    if let Some(root) = doc.as_object() {
        for k in root
            .keys()
            .filter(|k| !matches!(k.as_str(), "services" | "name" | "version" | "volumes"))
        {
            issues.push(format!("顶层 · {k} 暂不支持，请使用独立配置文件。"))
        }
    }
    if let Some(services) = doc.get("services").and_then(Value::as_object) {
        for (name, svc) in services {
            let Some(map) = svc.as_object() else { continue };
            for (k, v) in map {
                if k == "env_file" {
                    continue;
                }
                if k == "volumes"
                    && v.as_array().is_some_and(|a| {
                        a.iter().any(|x| {
                            x.as_str().is_none_or(|s| {
                                s.split_once(':')
                                    .is_none_or(|(n, _)| !valid_name(n) && !n.contains('$'))
                            })
                        })
                    })
                {
                    issues.push(format!(
                        "{name} · volumes：禁止宿主机目录、匿名卷及长语法，请改用项目命名卷。"
                    ))
                }
                if let Err(e) = keys(&Map::from_iter([(k.clone(), Value::Null)]), ALLOWED, name) {
                    issues.push(e)
                }
            }
        }
    }
    if issues.is_empty() {
        Ok(())
    } else {
        Err(issues.join("\n"))
    }
}

pub fn validated(input: &Value) -> Result<Plan, String> {
    let root = input.as_object().ok_or("配置应包含 services。")?;
    keys(root, &["services", "volumes", "version", "name"], "顶层")?;
    let services = input["services"]
        .as_object()
        .filter(|obj| !obj.is_empty() && obj.len() <= 16)
        .ok_or("需要 1 到 16 个服务，请检查 services。")?;
    let empty = Object::new();
    let volumes = match root.get("volumes") {
        None => &empty,
        Some(v) => v.as_object().ok_or("volumes 应为对象。")?,
    };
    if volumes.iter().any(|(k, v)| {
        !valid_name(k) || !(v.is_null() || v.as_object().is_some_and(|o| o.is_empty()))
    }) {
        return Err("只支持空声明的命名卷，不允许外部卷、驱动或自定义卷名。".into());
    }
    let mut ports = BTreeSet::new();
    let mut notes = BTreeSet::new();
    let mut images = Vec::new();
    let mut normalized = Object::new();
    for (name, svc) in services {
        let s = normalize_service(name, svc, volumes, &mut ports, &mut notes)?;
        images.push(s["image"].as_str().unwrap().to_owned());
        normalized.insert(name.to_string(), Value::Object(s));
    }
    let mut result = json!({"services":normalized});
    if !volumes.is_empty() {
        result["volumes"] = json!(volumes);
    }
    let config = serde_json::to_string_pretty(&result).map_err(|e| e.to_string())?;
    if config.contains('$') {
        return Err("配置含有变量替换。请改用明确的值，GitRun 不会读取环境文件。".into());
    }
    if config.len() > MAX_BYTES {
        return Err("展开后的配置过大。".into());
    }
    let digest = format!("{:x}", Sha256::digest(config.as_bytes()));
    Ok(Plan {
        config,
        digest,
        images,
        ports: ports.into_iter().collect(),
        notes: notes.into_iter().collect(),
        count: services.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn normalized_and_stable() {
        let p=normalize("services:\n  web:\n    image: nginx:alpine\n    ports: ['8080:80']\n    container_name: old\n    restart: always").unwrap();
        assert_eq!(p.ports, [8080]);
        assert!(p.config.contains("127.0.0.1:8080:80"));
        assert!(!p.config.contains("restart"));
        assert_eq!(normalize(&p.config).unwrap().digest, p.digest);
    }
    #[test]
    fn reject_unsafe_or_ambiguous_fields() {
        for line in [
            "privileged: true",
            "build: .",
            "network_mode: host",
            "env_file: local",
            "environment: [PATH]",
            "environment: {KEY: null}",
            "environment: {KEY: '$HOME'}",
            "volumes: ['/var/run/docker.sock:/app']",
            "volumes: [{type: bind, source: /, target: /app}]",
            "ports: ['1:80', '1:90']",
            "devices: ['/dev/sda']",
            "ports: ['1234:80/udp']",
            "ports: ['99999:80']",
            "extends: {file: test.yaml}",
            "post_start: []",
            "labels: [a=b]",
        ] {
            assert!(
                normalize(&format!("services:\n  test:\n    image: test\n    {line}")).is_err(),
                "{line}"
            );
        }
        for doc in [
            "include: [other.yaml]",
            "services: {}",
            "---\nservices: {}\n---\nx: 1",
            "services: [",
            "volumes: {data: {external: true}}\nservices: {s: {image: a}}",
        ] {
            assert!(normalize(doc).is_err());
        }
    }
    #[test]
    fn scoped_storage() {
        let p=normalize("services: {db: {image: 'redis:7-alpine', volumes: ['data:/data']}}\nvolumes: {data: {}}").unwrap();
        assert_eq!(p.count, 1);
        assert_eq!(p.notes.len(), 1);
    }
}
