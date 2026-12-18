use crate::{plan, Project};
use serde_json::Value;
use std::{collections::BTreeMap, net::TcpListener};
pub type Moves = BTreeMap<u16, u16>;
fn available(p: u16) -> bool {
    TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, p)).is_ok()
}
pub fn suggest(ports: &[u16]) -> Result<Moves, String> {
    let mut next = Moves::new();
    for old in ports {
        if available(*old) {
            continue;
        }
        let free = old
            .checked_add(1)
            .into_iter()
            .flat_map(|first| first..=old.saturating_add(512))
            .find(|p| !ports.contains(p) && !next.values().any(|x| x == p) && available(*p))
            .ok_or_else(|| {
                format!("端口 {old} 已占用，附近未找到可用端口，请手动修改主机端口。")
            })?;
        next.insert(*old, free);
    }
    Ok(next)
}
pub fn apply(p: &mut Project, moves: &Moves) -> Result<(), String> {
    if moves.is_empty()
        || moves.keys().any(|x| !p.plan.ports.contains(x))
        || moves.values().any(|x| *x == 0 || !available(*x))
    {
        return Err("端口状态已变化，请刷新推荐。".into());
    }
    let mut doc: Value = serde_json::from_str(&p.plan.config).map_err(|_| "无效快照")?;
    for s in doc["services"]
        .as_object_mut()
        .ok_or("缺少服务")?
        .values_mut()
    {
        if let Some(bindings) = s.get_mut("ports").and_then(Value::as_array_mut) {
            for item in bindings {
                let (old, to) = item
                    .as_str()
                    .and_then(|s| s.strip_prefix("127.0.0.1:"))
                    .and_then(|s| s.split_once(':'))
                    .ok_or("错误的端口映射")?;
                if let Some(new) = moves.get(&old.parse::<u16>().map_err(|_| "端口无效")?) {
                    *item = Value::String(format!("127.0.0.1:{new}:{to}"));
                }
            }
        }
    }
    let mut plan = plan::validated(&doc)?;
    plan.notes = p.plan.notes.clone();
    for (old, new) in moves {
        p.events
            .push(format!("本机端口调整 · 127.0.0.1:{old} → 127.0.0.1:{new}"));
    }
    p.plan = plan;
    Ok(())
}
