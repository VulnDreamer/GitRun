use super::*;
use std::net::{Ipv4Addr, TcpListener};

#[derive(Deserialize)]
struct Case {
    name: String,
    yaml: String,
    #[serde(flatten)]
    inputs: inputs::Inputs,
}

fn cases() -> Vec<Case> {
    serde_json::from_str(include_str!("../../tests/matrix.json")).unwrap()
}

#[test]
fn compatibility() {
    let set = cases();
    assert_eq!(set.len(), 28);
    for case in set {
        let actual = make_project(
            case.name.clone(),
            "fixture".into(),
            &case.yaml,
            &case.inputs,
        );
        assert_eq!(
            actual.is_ok(),
            !case.name.starts_with("reject"),
            "{} {:?}",
            case.name,
            actual.err()
        );
    }
}

#[test]
fn multiple_issues() {
    let err = plan::normalize(
        "services: {demo: {image: nginx, build: ., volumes: ['./data:/data'], privileged: true}}",
    )
    .unwrap_err();
    for k in ["build", "volumes", "privileged"] {
        assert!(err.contains(k))
    }
}

#[test]
fn safe_snapshot() {
    let (p, values) = make_project(
        "test".into(),
        "fixture".into(),
        "services: {app: {image: nginx, environment: {API_KEY: sampleSecret, DB: '${TOKEN}'}}}",
        &inputs::Inputs {
            vars: "TOKEN=secretTwo".into(),
            ..Default::default()
        },
    )
    .unwrap();
    let persisted = serde_json::to_string(&p).unwrap();
    assert_eq!(values.len(), 2);
    assert!(values.iter().all(|v| !persisted.contains(v)));
    assert!(persisted.contains("••••"));
}

#[test]
fn legacy_sqlite() {
    let (p, _) = make_project(
        "old".into(),
        "fixture".into(),
        include_str!("../../examples/compose.yaml"),
        &Default::default(),
    )
    .unwrap();
    let mut old = serde_json::to_value(&p).unwrap();
    for k in ["fields", "events"] {
        old.as_object_mut().unwrap().remove(k);
    }
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir(&dir).unwrap();
    db(&dir)
        .unwrap()
        .execute(
            "INSERT INTO projects VALUES(?1,?2)",
            params![p.id, old.to_string()],
        )
        .unwrap();
    let read = lookup(&dir, &p.id).unwrap();
    assert_eq!(read.plan.digest, p.plan.digest);
    assert!(read.plan.digest.starts_with("a11f395a43a9"));
    assert!(read.fields.is_empty() && read.events.is_empty());
    std::fs::remove_file(dir.join("library.sqlite")).unwrap();
    std::fs::remove_dir(dir).unwrap();
}

#[test]
fn multiple_ports() {
    let a = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let b = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let list = [
        a.local_addr().unwrap().port(),
        b.local_addr().unwrap().port(),
    ];
    let next = ports::suggest(&list).unwrap();
    assert_ne!(next[&list[0]], next[&list[1]]);
    assert!(next.values().all(|n| !list.contains(n)));
}

#[test]
#[ignore = "explicit, local Docker only, runs temporary image-based services"]
fn real_matrix() {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir(&dir).unwrap();
    let client = reqwest::blocking::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(2))
        .build()
        .unwrap();
    let mut failed = vec![];
    for case in cases()
        .into_iter()
        .filter(|c| !c.name.starts_with("reject"))
    {
        let (mut p, _) = make_project(
            case.name.clone(),
            "fixture".into(),
            &case.yaml,
            &case.inputs,
        )
        .unwrap();
        let old = p.plan.ports[0];
        let _busy = case
            .name
            .starts_with("occupied")
            .then(|| TcpListener::bind((Ipv4Addr::LOCALHOST, old)).unwrap());
        let next = ports::suggest(&p.plan.ports).unwrap();
        if !next.is_empty() {
            ports::apply(&mut p, &next).unwrap();
            assert!(p.plan.ports[0] > old)
        }
        let http = format!("http://127.0.0.1:{}/", p.plan.ports[0]);
        let start = perform(&dir, p.clone(), "start", &[], None);
        let ok = start.is_ok()
            && (0..20).any(|_| {
                std::thread::sleep(std::time::Duration::from_millis(250));
                client
                    .get(&http)
                    .send()
                    .is_ok_and(|r| r.status().is_success())
            });
        let down = docker::execute(&dir, &p, "down");
        println!(
            "{} {} {} HTTP={} down={} {:?}",
            case.name,
            p.id,
            http,
            ok,
            down.is_ok(),
            start.err()
        );
        if !ok || down.is_err() {
            failed.push(case.name)
        }
    }
    std::fs::remove_dir(dir).unwrap();
    assert!(failed.is_empty(), "{failed:?}");
}

// Windows-generated sanitized snapshot, checked on both CI hosts.
fn portable_project(eol: &str) -> Project {
    let yaml="services:\n  web:\n    image: nginx:${TAG}\n    ports: ['${PORT:-18880}:80']\n    env_file: ./team/web.vars\n    environment:\n      API_KEY: ${TOKEN}\n".replace('\n',eol);
    let variables = inputs::Inputs {
        files: std::collections::BTreeMap::from([
            (
                ".env".into(),
                format!("TAG=alpine{eol}TOKEN=fake-fixture{eol}"),
            ),
            ("team/web.vars".into(), format!("MODE=demo{eol}LOG=quiet\n")),
        ]),
        ..Default::default()
    };
    let (mut p, _) =
        make_project("portable".into(), "compose.yaml".into(), &yaml, &variables).unwrap();
    let old = p.id.clone();
    p.id = "gr-0000000000000300".into();
    for command in p.commands.values_mut() {
        *command = command.replace(&old, &p.id)
    }
    p
}

#[test]
fn portable_snapshot() {
    let win = portable_project("\r\n");
    let linux = portable_project("\n");
    assert_eq!(win.plan.digest, linux.plan.digest);
    let serialized = serde_json::to_string(&win).unwrap();
    assert!(!serialized.contains("fake-fixture"));
    assert_eq!(win.fields.len(), 1);
    let fixture = include_str!("../../tests/windows-snapshot.json").trim();
    assert_eq!(serialized, fixture);
    assert_eq!(decode(fixture).unwrap().plan.digest, linux.plan.digest);
}
