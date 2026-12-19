use crate::source::MAX_BYTES;
use serde::Deserialize;
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet};

type Vars = BTreeMap<String, String>;
#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Inputs {
    pub vars: String,
    pub files: Vars,
    pub acknowledged: bool,
}

pub fn sensitive(k: &str) -> bool {
    let name = k.to_ascii_uppercase();
    [
        "PASS",
        "SECRET",
        "TOKEN",
        "KEY",
        "CREDENTIAL",
        "AUTH",
        "PRIVATE",
        "DATABASE_URL",
        "DSN",
    ]
    .iter()
    .any(|s| name.contains(s))
}
fn identifier(k: &str) -> bool {
    k.len() <= 128
        && k.as_bytes()
            .first()
            .is_some_and(|c| c.is_ascii_alphabetic() || *c == b'_')
        && k.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
}
// These are portable, case-sensitive map keys, never OS paths. Reject Linux-valid backslashes,
// colons and trailing dots to avoid changing the meaning when a snapshot moves to Windows.
pub fn safe_path(s: &str) -> Result<&str, String> {
    let s = s.strip_prefix("./").unwrap_or(s);
    if s.len() > 200
        || s.split('/').any(|seg| {
            seg.is_empty()
                || seg.starts_with("..")
                || seg == "."
                || seg.ends_with('.')
                || !seg
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        })
    {
        return Err("env_file 只允许项目内的相对路径。请去掉绝对路径、反斜线或上级目录。".into());
    }
    Ok(s)
}

// Parse values only. The process environment is deliberately not a variable source.
fn expand(input: &str, vars: &Vars, depth: usize, secret: &mut bool) -> Result<String, String> {
    if depth > 12 {
        return Err("变量嵌套超过 12 层。".into());
    }
    let mut rest = input;
    let mut out = String::new();
    while let Some((before, after)) = rest.split_once('$') {
        out.push_str(before);
        if let Some(next) = after.strip_prefix('$') {
            out.push('$');
            rest = next;
            continue;
        }
        let braced = after.starts_with('{');
        let inside = if braced {
            let mut level = 0;
            let end = after
                .char_indices()
                .find_map(|(i, c)| {
                    if c == '{' {
                        level += 1
                    }
                    if c == '}' {
                        level -= 1;
                        if level == 0 {
                            return Some(i);
                        }
                    }
                    None
                })
                .ok_or("变量缺少结束花括号。")?;
            rest = &after[end + 1..];
            &after[1..end]
        } else {
            let end = after
                .bytes()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == b'_')
                .count();
            if end == 0 || after.as_bytes()[0].is_ascii_digit() {
                out.push('$');
                rest = after;
                continue;
            }
            rest = &after[end..];
            &after[..end]
        };
        let end = inside
            .bytes()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == b'_')
            .count();
        let (name, op) = inside.split_at(end);
        if !identifier(name) {
            return Err("变量名应由字母、数字或下划线组成，不能以数字开头。".into());
        }
        *secret |= sensitive(name);
        let value = vars.get(name);
        let missing =
            value.is_none() || (op.starts_with(':') && value.is_some_and(String::is_empty));
        let op = op.strip_prefix(':').unwrap_or(op);
        let branch = match op.as_bytes().first() {
            None if end == inside.len() => None,
            Some(b'-') if missing => Some(&op[1..]),
            Some(b'+') if !missing => Some(&op[1..]),
            Some(b'+') => Some(""),
            Some(b'-' | b'?') => None,
            _ => return Err(format!("{name} 的变量表达式暂不支持。")),
        };
        if let Some(nested) = branch {
            out.push_str(&expand(nested, vars, depth + 1, secret)?)
        } else if missing {
            let msg = if let Some(x) = op
                .strip_prefix('?')
                .filter(|x| !x.is_empty() && !sensitive(name) && !x.contains('$'))
            {
                format!("（{}）", x.chars().take(100).collect::<String>())
            } else {
                String::new()
            };
            return Err(format!(
                "缺少必填变量 {name}{msg}。请在「项目变量」中填写 {name}=值，再重新分析。"
            ));
        } else if let Some(v) = value {
            out.push_str(v)
        }
        if out.len() > MAX_BYTES {
            return Err("变量展开过大。".into());
        }
    }
    out.push_str(rest);
    Ok(out)
}

fn parse_file(text: &str, vars: &Vars) -> Result<Vars, String> {
    let mut result = Vars::new();
    let mut total = 0;
    for (i, line) in text.trim_start_matches('\u{feff}').lines().enumerate() {
        let l = line.trim();
        if l.is_empty() || l.starts_with('#') {
            continue;
        }
        let invalid = || format!("环境配置第 {} 行无效，请按 NAME=value 填写。", i + 1);
        let (k, v) = l
            .strip_prefix("export ")
            .unwrap_or(l)
            .split_once('=')
            .ok_or_else(invalid)?;
        let k = k.trim();
        if !identifier(k) {
            return Err(invalid());
        }
        let v = v.trim();
        let mut secret = false;
        let val = if v.starts_with('\'') || v.starts_with('"') {
            let quote = v.chars().next().unwrap();
            let end = v[1..].rfind(quote).ok_or_else(invalid)? + 1;
            let tail = v[end + 1..].trim();
            if !tail.is_empty() && !tail.starts_with('#') {
                return Err(invalid());
            }
            let content = &v[1..end];
            if quote == '\'' {
                content.to_string()
            } else {
                expand(content, vars, 0, &mut secret)?
            }
        } else {
            expand(
                v.split_once(" #").map_or(v, |x| x.0).trim_end(),
                vars,
                0,
                &mut secret,
            )?
        };
        if secret && !sensitive(k) {
            return Err(format!(
                "环境配置第 {} 行不能将敏感变量转存到普通字段。",
                i + 1
            ));
        }
        total += val.len() + k.len();
        if total > MAX_BYTES {
            return Err("环境配置过大。".into());
        }
        result.insert(k.into(), val);
    }
    Ok(result)
}

fn walk(v: &mut Value, vars: &Vars, left: &mut usize) -> Result<(), String> {
    match v {
        Value::Object(m) => {
            for item in m.values_mut() {
                walk(item, vars, left)?
            }
        }
        Value::Array(a) => {
            for item in a {
                walk(item, vars, left)?
            }
        }
        Value::String(s) => {
            let mut secret = false;
            *s = expand(s, vars, 0, &mut secret)?;
            if secret {
                return Err("疑似密钥仅能用于服务 environment，请勿写入镜像、端口或命令。".into());
            }
            *left = left.checked_sub(s.len()).ok_or("展开后配置过大。")?;
        }
        _ => (),
    }
    Ok(())
}

pub type Fields = Vec<(String, String)>;
pub fn resolve(doc: &mut Value, options: &Inputs) -> Result<Fields, String> {
    if options.files.len() > 32
        || options.vars.len() + options.files.values().map(String::len).sum::<usize>() > MAX_BYTES
    {
        return Err("环境文件合计不能超过 192 KiB 或 32 份。".into());
    }
    let mut vars = Vars::new();
    if let Some(text) = options.files.get(".env") {
        vars = parse_file(text, &vars)?
    }
    vars.extend(parse_file(&options.vars, &vars)?);
    let mut left = MAX_BYTES;
    let mut protected = vec![];
    if let Some(services) = doc.get_mut("services").and_then(Value::as_object_mut) {
        for (name, service) in services {
            let Some(s) = service.as_object_mut() else {
                continue;
            };
            let files = match s.remove("env_file") {
                Some(Value::Array(a)) => a,
                Some(v) => vec![v],
                None => vec![],
            };
            if files.len() > 32 {
                return Err("单个服务最多 32 份环境文件。".into());
            }
            let mut env = Map::new();
            let mut env_budget = MAX_BYTES;
            let mut hidden = BTreeSet::new();
            for f in files {
                let path = safe_path(f.as_str().ok_or("env_file 请使用相对路径字符串或列表。")?)?;
                let text = options.files.get(path).ok_or_else(|| {
                    format!("{name} · 缺少 env_file 文件 {path}。请手动添加并核对相对路径。")
                })?;
                for (key, v) in parse_file(text, &vars)? {
                    env_budget = env_budget
                        .checked_sub(key.len() + v.len())
                        .ok_or("合并后的环境文件过大")?;
                    env.insert(key, Value::String(v));
                }
            }
            let invalid = "环境变量需要显式赋值，不能从宿主机继承。";
            let explicit = match s.remove("environment") {
                Some(Value::Object(m)) => m,
                Some(Value::Array(a)) => {
                    let mut m = Map::new();
                    for x in a {
                        let (key, v) = x.as_str().and_then(|v| v.split_once('=')).ok_or(invalid)?;
                        m.insert(key.into(), Value::String(v.into()));
                    }
                    m
                }
                None => Map::new(),
                _ => return Err(invalid.into()),
            };
            for (k, mut v) in explicit {
                if let Some(x) = v.as_str() {
                    let mut secret = false;
                    let result = expand(x, &vars, 0, &mut secret)?;
                    env_budget = env_budget
                        .checked_sub(result.len())
                        .ok_or("展开后的环境变量过大")?;
                    v = Value::String(result);
                    if secret {
                        hidden.insert(k.clone());
                    }
                }
                env.insert(k, v);
            }
            for v in s.values_mut() {
                walk(v, &vars, &mut left)?
            }
            for (k, v) in &env {
                left = left
                    .checked_sub(k.len() + v.as_str().map_or(0, str::len))
                    .ok_or("环境配置过大。")?;
                if sensitive(k)
                    || hidden.contains(k)
                    || v.as_str()
                        .is_some_and(|x| x.contains("://") && x.contains('@'))
                {
                    protected.push((name.clone(), k.clone()))
                }
            }
            if !env.is_empty() {
                s.insert("environment".into(), Value::Object(env));
            }
        }
    }
    Ok(protected)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn operators() {
        let m = Vars::from([("X".into(), "ok".into()), ("E".into(), "".into())]);
        let test = |s| expand(s, &m, 0, &mut false);
        for (s, t) in [
            ("${X} $X", "ok ok"),
            ("${E:-a}", "a"),
            ("${E-a}", ""),
            ("${E?err}", ""),
            ("${A-x}", "x"),
            ("${A:-${X}}", "ok"),
            ("${X:+yes}", "yes"),
            ("$$HOME", "$HOME"),
            ("$$${X}", "$ok"),
        ] {
            assert_eq!(test(s).unwrap(), t)
        }
        for s in ["${E:?err}", "${A?err}", "${A}", "$HOME", "${X"] {
            assert!(test(s).is_err())
        }
    }
    #[test]
    fn files() {
        for p in [
            "../secret",
            "C:/file",
            "/etc/config",
            "\\\\host\\path",
            "a/../../secret",
            "file:stream",
        ] {
            assert!(safe_path(p).is_err())
        }
        let mut v = serde_json::json!({"services":{"web":{"image":"nginx:${TAG}","env_file":["a","./sub/b"],"environment":["X=override","A=${TOKEN}"]}}});
        let f = Inputs {
            files: Vars::from([
                (".env".into(), "TAG=alpine\nTOKEN=synthetic".into()),
                ("a".into(), "X=one\nY=one".into()),
                ("sub/b".into(), "Y=two".into()),
            ]),
            ..Default::default()
        };
        assert_eq!(resolve(&mut v, &f).unwrap().len(), 1);
        assert_eq!(
            v["services"]["web"],
            serde_json::json!({"image":"nginx:alpine","environment":{"X":"override","Y":"two","A":"synthetic"}})
        );
    }
}
