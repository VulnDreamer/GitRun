use reqwest::{blocking::Client, redirect::Policy, StatusCode};
use std::{io::Read, time::Duration};

pub const MAX_BYTES: usize = 192 * 1024;
const CANDIDATES: [&str; 4] = [
    "compose.yaml",
    "compose.yml",
    "docker-compose.yaml",
    "docker-compose.yml",
];

#[derive(Debug)]
pub struct Repo {
    pub title: String,
    prefix: String,
    files: Vec<String>,
}

fn segment(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 120
        && !s.starts_with('.')
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
}

pub fn parse(input: &str) -> Result<Repo, String> {
    let raw = input.trim().trim_end_matches('/');
    let suffix = raw.strip_prefix("https://github.com/").unwrap_or(raw);
    let parts: Vec<_> = suffix.split('/').collect();
    if raw.len() > 512 || !parts.iter().all(|s| segment(s)) || parts.len() < 2 {
        return Err(
            "请输入公开的 GitHub 地址或 owner/repo，暂不支持查询参数、空格和特殊字符。".into(),
        );
    }
    let owner = parts[0];
    let repo = parts[1].strip_suffix(".git").unwrap_or(parts[1]);
    let mut title = repo.to_owned();
    let mut prefix = format!("https://raw.githubusercontent.com/{owner}/{repo}");
    let mut files = CANDIDATES.map(str::to_string).to_vec();
    match &parts[2..] {
        [] => prefix.push_str("/HEAD"),
        ["tree", branch, dirs @ ..] => {
            prefix.push_str(&format!("/{branch}"));
            for dir in dirs {
                prefix.push_str(&format!("/{dir}"));
            }
            if let Some(last) = dirs.last() {
                title = last.to_string();
            }
        }
        ["blob", branch, dirs @ .., file] if file.ends_with(".yml") || file.ends_with(".yaml") => {
            prefix.push_str(&format!("/{branch}"));
            for dir in dirs {
                prefix.push_str(&format!("/{dir}"));
            }
            if let Some(last) = dirs.last() {
                title = last.to_string();
            }
            files = vec![file.to_string()];
        }
        _ => return Err("请粘贴 GitHub 仓库、目录或 YAML 文件页面地址。".into()),
    }
    Ok(Repo {
        title,
        prefix,
        files,
    })
}

pub fn download(input: &str) -> Result<(String, String, String), String> {
    let repo = parse(input)?;
    let client = Client::builder()
        .user_agent("GitRun/0.2")
        .timeout(Duration::from_secs(12))
        .redirect(Policy::none())
        .build()
        .map_err(|_| "无法初始化 HTTPS 客户端")?;
    for file in &repo.files {
        let url = format!("{}/{file}", repo.prefix);
        let res = client
            .get(&url)
            .send()
            .map_err(|_| "连接 GitHub 失败。请检查网络，或导入本地 YAML 文件。")?;
        if res.status() == StatusCode::NOT_FOUND {
            continue;
        }
        if !res.status().is_success() {
            return Err(format!(
                "GitHub 返回 HTTP {}，请确认仓库公开可访问。",
                res.status()
            ));
        }
        let mut buf = Vec::new();
        res.take((MAX_BYTES + 1) as u64)
            .read_to_end(&mut buf)
            .map_err(|_| "下载 Compose 文件失败")?;
        if buf.len() > MAX_BYTES {
            return Err("配置文件超过 192 KiB。".into());
        }
        let yaml = String::from_utf8(buf).map_err(|_| "需要 UTF-8 编码的 YAML 文件")?;
        return Ok((repo.title, url, yaml));
    }
    Err(
        "当前目录未找到 Compose 文件。请确认仓库公开可访问，尝试 docker、deploy 或 examples 子目录。若项目没有用 Compose 发布，GitRun 暂时无法运行它。"
            .into(),
    )
}

// Only fixed public template names are queried. Never request a real environment file.
pub fn template(url: &str) -> Option<String> {
    let (dir, _) = url.rsplit_once('/')?;
    let res = Client::builder()
        .timeout(Duration::from_secs(5))
        .redirect(Policy::none())
        .build()
        .ok()?
        .get(format!("{dir}/.env.example"))
        .send()
        .ok()?
        .error_for_status()
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let mut data = String::new();
    res.take(32768).read_to_string(&mut data).ok()?;
    let keys = data
        .lines()
        .filter_map(|l| l.trim().split_once('='))
        .map(|(k, _)| k.trim())
        .filter(|k| {
            !k.is_empty()
                && k.len() < 128
                && k.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
        })
        .take(50)
        .collect::<Vec<_>>();
    Some(keys.join("、"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_public_github_paths() {
        let r =
            parse("https://github.com/docker/awesome-compose/tree/master/nginx-golang").unwrap();
        assert_eq!(
            r.prefix,
            "https://raw.githubusercontent.com/docker/awesome-compose/master/nginx-golang"
        );
        assert_eq!(parse("a/b.git").unwrap().files.len(), 4);
        assert_eq!(
            parse("https://github.com/a/b/blob/main/qa/dev.yml")
                .unwrap()
                .files,
            ["dev.yml"]
        );
        for bad in [
            "http://localhost/repo",
            "https://github.com.evil/x/y",
            "https://user@github.com/x/y",
            "a/b/tree/x/..",
            "a/b/blob/main/.env",
            "a/b/blob/main/%2e%2e/private.yml",
            "a/b?token=x",
            "a/b/blob/x/test.txt",
        ] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }
    #[test]
    #[ignore = "contacts public GitHub"]
    fn github_live() {
        let (name, url, yaml) = download("https://github.com/louislam/uptime-kuma").unwrap();
        assert_eq!(name, "uptime-kuma");
        assert!(url.ends_with("/compose.yaml"));
        assert!(yaml.contains("services:"));
        assert!(crate::plan::normalize(&yaml).is_err());
    }
}
