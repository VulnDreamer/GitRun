//! Linux paths are resolved once from absolute XDG overrides. Windows keeps Tauri's app_local_data_dir.
#![cfg(target_os = "linux")]
use std::{
    env, io,
    os::unix::{fs::FileTypeExt, net::UnixStream},
    path::{Path, PathBuf},
};
fn base(value: Option<PathBuf>, fallback: PathBuf) -> PathBuf {
    value.filter(|p| p.is_absolute()).unwrap_or(fallback)
}
fn paths(home: &Path, config: Option<PathBuf>, data: Option<PathBuf>) -> (PathBuf, PathBuf) {
    (
        base(config, home.join(".config")).join("gitrun"),
        base(data, home.join(".local/share")).join("gitrun"),
    )
}
pub fn directories() -> io::Result<(PathBuf, PathBuf)> {
    let home = env::home_dir().ok_or_else(|| io::Error::other("无法确定用户目录"))?;
    let pair = paths(
        &home,
        env::var_os("XDG_CONFIG_HOME").map(Into::into),
        env::var_os("XDG_DATA_HOME").map(Into::into),
    );
    std::fs::create_dir_all(&pair.0)?;
    std::fs::create_dir_all(&pair.1)?;
    Ok(pair)
}
const DENIED:&str="Docker socket 已存在，当前账户没有访问权限。若使用系统 Docker，请先核实 socket 所属组。仅对完全信任的账户，可由你在终端自行执行 sudo usermod -aG docker $USER，然后注销并重新登录。docker 组权限等效于 root。GitRun 不会代为执行。";
const STOPPED:&str="未找到可连接的 Docker socket。请检查本机 Docker Engine 是否已启动，或核对 DOCKER_HOST 和 rootless 服务。";
fn message(mode: &str, e: io::ErrorKind) -> String {
    match (mode, e) {
        ("Engine", io::ErrorKind::PermissionDenied) => DENIED.into(),
        (_, io::ErrorKind::PermissionDenied) => {
            format!("{mode} socket 拒绝访问。请核对当前账户、用户服务和 socket 路径。")
        }
        _ => STOPPED.into(),
    }
}
fn explicit(host: &str) -> Result<PathBuf, String> {
    let p = host
        .strip_prefix("unix://")
        .filter(|s| {
            s.starts_with('/')
                && !s.starts_with("//")
                && !s.contains(['?', '#'])
                && !s.split('/').any(|x| x == "..")
        })
        .ok_or("只支持本机 unix:/// 绝对路径。请取消远程 DOCKER_HOST。")?;
    Ok(p.into())
}
fn probe(list: Vec<(&str, PathBuf)>) -> Result<(String, String), String> {
    let mut denied = None;
    for (mode, path) in list {
        let attempt = std::fs::metadata(&path).and_then(|m| {
            if !m.file_type().is_socket() {
                return Err(io::Error::other("非 socket"));
            }
            UnixStream::connect(&path)
        });
        match attempt {
            Ok(_) => {
                return Ok((
                    format!("unix://{}", path.to_str().ok_or("socket 路径需要 UTF-8")?),
                    mode.into(),
                ))
            }
            Err(e) if e.kind() == io::ErrorKind::PermissionDenied && denied.is_none() => {
                denied = Some(message(mode, e.kind()))
            }
            _ => (),
        }
    }
    Err(denied.unwrap_or_else(|| STOPPED.into()))
}
pub fn endpoint() -> Result<(String, String), String> {
    let uid = std::os::unix::fs::MetadataExt::uid(
        &std::fs::metadata("/proc/self").map_err(|_| "无法确定用户编号")?,
    );
    let runtime = base(
        env::var_os("XDG_RUNTIME_DIR").map(Into::into),
        PathBuf::from(format!("/run/user/{uid}")),
    )
    .join("docker.sock");
    let mut list = vec![
        ("Engine", PathBuf::from("/var/run/docker.sock")),
        ("rootless", runtime),
    ];
    if let Some(home) = env::home_dir() {
        list.push(("Desktop", home.join(".docker/desktop/docker.sock")))
    }
    if let Some(host) = env::var_os("DOCKER_HOST").filter(|s| !s.is_empty()) {
        let p = explicit(host.to_str().ok_or("DOCKER_HOST 需要 UTF-8")?)?;
        let mode = list.iter().find(|(_, x)| x == &p).map(|x| x.0).unwrap_or(
            if p == Path::new("/run/docker.sock") {
                "Engine"
            } else {
                "本机"
            },
        );
        return probe(vec![(mode, p)]);
    }
    probe(list)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn xdg() {
        let h = Path::new("/home/test");
        assert_eq!(
            paths(h, None, Some("relative".into())),
            (h.join(".config/gitrun"), h.join(".local/share/gitrun"))
        );
        assert_eq!(
            paths(h, Some("/a".into()), Some("/b".into())),
            ("/a/gitrun".into(), "/b/gitrun".into())
        )
    }
    #[test]
    fn fault_classes() {
        assert_ne!(super::super::docker::MISSING, STOPPED);
        assert_ne!(DENIED, STOPPED);
        assert!(DENIED.contains("root"));
        assert!(message("Desktop", io::ErrorKind::PermissionDenied).contains("Desktop"));
    }
    #[test]
    fn sockets() {
        for h in [
            "tcp://localhost:123",
            "ssh://remote",
            "unix://host/sock",
            "unix:////server/socket",
            "unix:///p/../q",
        ] {
            assert!(explicit(h).is_err())
        }
        assert_eq!(
            explicit("unix:///var/run/docker.sock").unwrap(),
            Path::new("/var/run/docker.sock")
        );
        let p = env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        assert!(probe(vec![("Engine", p.clone())])
            .unwrap_err()
            .contains("已启动"));
        let listener = std::os::unix::net::UnixListener::bind(&p).unwrap();
        assert_eq!(
            probe(vec![
                ("Engine", p.with_extension("missing")),
                ("rootless", p.clone())
            ])
            .unwrap()
            .1,
            "rootless"
        );
        drop(listener);
        std::fs::remove_file(p).unwrap();
        assert!(message("Engine", io::ErrorKind::PermissionDenied).contains("注销"));
        assert!(!message("rootless", io::ErrorKind::PermissionDenied).contains("usermod"));
    }
    #[test]
    fn portable_keys() {
        use crate::inputs::safe_path;
        for x in [
            "../outside",
            "/absolute",
            "C:/Windows",
            "a\\b",
            "bad/./x",
            "a//b",
            "x/../../out",
            "x:stream",
        ] {
            assert!(safe_path(x).is_err())
        }
        assert_ne!(safe_path("A/a").unwrap(), safe_path("a/a").unwrap());
        let tmp = env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&tmp).unwrap();
        let link = tmp.join("ref");
        std::os::unix::fs::symlink("/dev/null", &link).unwrap();
        assert!(safe_path(link.to_str().unwrap()).is_err());
        // File labels are keys in the explicit inputs map. No filesystem dereference.
        assert!(
            crate::plan::normalize("services: {web: {image: nginx, env_file: ref}}")
                .unwrap_err()
                .contains("缺少")
        );
        std::fs::remove_file(link).unwrap();
        std::fs::remove_dir(tmp).unwrap();
    }
}
