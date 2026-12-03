use anyhow::Context;
use dopa_api::build_router;
use dopa_ledger::ErgoLedger;
use std::net::SocketAddr;
use std::path::PathBuf;
use tracing_subscriber::EnvFilter;

fn resolve_bind_addr(dopa_bind: Option<&str>, port: Option<&str>) -> anyhow::Result<SocketAddr> {
    let raw = match dopa_bind.map(str::trim).filter(|v| !v.is_empty()) {
        Some(bind) => bind.to_string(),
        None => match port.map(str::trim).filter(|v| !v.is_empty()) {
            Some(port) => format!("0.0.0.0:{port}"),
            None => "127.0.0.1:8790".to_string(),
        },
    };
    raw.parse().context("invalid DOPA_BIND or PORT socket address")
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("dopa_api=info,tower_http=info")),
        )
        .init();

    let bind_addr = resolve_bind_addr(
        std::env::var("DOPA_BIND").ok().as_deref(),
        std::env::var("PORT").ok().as_deref(),
    )?;

    let repo_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));

    let data_dir = std::env::var("DOPA_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| repo_root.join(".data"));
    let state_file = data_dir.join("dopa-ledger.json");

    let static_dir = std::env::var("DOPA_STATIC_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| repo_root.join("apps/web/dist"));

    let ledger = ErgoLedger::open(state_file).context("failed to initialize Dopa ledger")?;
    let router = build_router(ledger, Some(static_dir));

    tracing::info!("Dopa Markets API listening on http://{bind_addr}");
    let listener = tokio::net::TcpListener::bind(bind_addr).await?;
    axum::serve(listener, router).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::resolve_bind_addr;

    #[test]
    fn resolves_default_localhost_when_no_env_is_set() {
        let addr = resolve_bind_addr(None, None).expect("default bind address should parse");
        assert_eq!(addr.to_string(), "127.0.0.1:8790");
    }

    #[test]
    fn resolves_all_interfaces_when_port_is_set() {
        let addr = resolve_bind_addr(None, Some("3000")).expect("PORT bind address should parse");
        assert_eq!(addr.to_string(), "0.0.0.0:3000");
    }

    #[test]
    fn explicit_dopa_bind_overrides_port() {
        let addr = resolve_bind_addr(Some("127.0.0.1:9000"), Some("3000"))
            .expect("explicit DOPA_BIND should parse");
        assert_eq!(addr.to_string(), "127.0.0.1:9000");
    }
}
