mod db;
mod guard;
mod handlers;
mod models;
mod upstream;

use std::env;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::routing::{get, post, put};
use axum::Router;
use tower_http::cors::{Any, CorsLayer};
use tracing::{error, info, warn};
use tracing_subscriber::EnvFilter;

use crate::handlers::AppState;
use crate::upstream::UpstreamExecutor;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let _ = dotenvy::dotenv();

    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let database_url = env::var("DATABASE_URL").unwrap_or_else(|_| {
        "postgres://postgres:postgres@127.0.0.1:5432/aidemo_smart_route".to_string()
    });
    let host = env::var("RUST_LLM_HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
    let port: u16 = env::var("RUST_LLM_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8081);
    let probe_interval_secs: u64 = env::var("RUST_LLM_PROBE_INTERVAL_SECS")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(120);
    let cb_failure_threshold: i32 = env::var("RUST_LLM_CB_FAILURE_THRESHOLD")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(3);
    let cb_cooldown_secs: u64 = env::var("RUST_LLM_CB_COOLDOWN_SECS")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(30);

    let pool = db::create_pg_pool(&database_url)?;

    // Sync Qwen4 + .env models (DeepSeek Official & SiliconFlow) on startup.
    match db::sync_env_models(&pool).await {
        Ok(synced) => info!(?synced, "Synced Qwen4 & .env models into PostgreSQL"),
        Err(err) => warn!(error = %err, "Startup env model sync encountered an issue"),
    }

    let executor = Arc::new(UpstreamExecutor::new(cb_failure_threshold, cb_cooldown_secs)?);

    // Background periodic health probe for active live models.
    if probe_interval_secs > 0 {
        let bg_pool = pool.clone();
        let bg_exec = executor.clone();
        tokio::spawn(async move {
            // Initial probe shortly after boot.
            tokio::time::sleep(Duration::from_secs(2)).await;
            loop {
                match db::list_models(&bg_pool).await {
                    Ok(models) => {
                        for m in models.into_iter().filter(|m| {
                            m.is_active
                                && m.base_url
                                    .as_deref()
                                    .map(|u| !u.trim().is_empty())
                                    .unwrap_or(false)
                        }) {
                            let res = bg_exec.probe_model(&bg_pool, &m).await;
                            info!(
                                model = %res.model_name,
                                healthy = res.healthy,
                                latency_ms = res.latency_ms,
                                used_fallback = res.used_fallback_endpoint,
                                "Background health probe completed"
                            );
                        }
                    }
                    Err(err) => error!(error = %err, "Background health probe failed to list models"),
                }
                tokio::time::sleep(Duration::from_secs(probe_interval_secs)).await;
            }
        });
    }

    let state = AppState { pool, executor };

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any)
        .expose_headers(Any);

    let app = Router::new()
        .route("/health", get(handlers::health))
        // Model CRUD & lifecycle management (both REST path & body action routes for slash model IDs)
        .route(
            "/api/smart-route/models",
            get(handlers::list_models).post(handlers::create_model),
        )
        .route("/api/smart-route/models/update", put(handlers::update_model_by_body))
        .route("/api/smart-route/models/probe-all", post(handlers::probe_all_models))
        .route("/api/smart-route/models/sync-env", post(handlers::sync_env_models))
        .route("/api/smart-route/models/action/toggle", post(handlers::toggle_model_by_body))
        .route("/api/smart-route/models/action/health", post(handlers::set_health_by_body))
        .route("/api/smart-route/models/action/probe", post(handlers::probe_model_by_body))
        .route("/api/smart-route/models/action/delete", post(handlers::delete_model_by_body))
        .route(
            "/api/smart-route/models/{model_name}",
            put(handlers::update_model_by_path).delete(handlers::delete_model_by_path),
        )
        .route(
            "/api/smart-route/models/{model_name}/toggle",
            post(handlers::toggle_model_by_path),
        )
        .route(
            "/api/smart-route/models/{model_name}/health",
            post(handlers::set_health_by_path),
        )
        .route(
            "/api/smart-route/models/{model_name}/probe",
            post(handlers::probe_model_by_path),
        )
        // Real upstream chat & multimodal vision proxy
        .route(
            "/api/rust-llm/chat/completions",
            post(handlers::chat_completions_proxy),
        )
        .route(
            "/api/rust-llm/vision/analyze",
            post(handlers::vision_analyze),
        )
        .layer(cors)
        .with_state(state);

    let addr: SocketAddr = format!("{host}:{port}").parse()?;
    info!("Rust LLM Gateway listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;
    Ok(())
}
