use std::sync::Arc;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use deadpool_postgres::Pool;
use serde_json::{json, Value};

use crate::db;
use crate::models::{
    ApiResponse, ChatProxyRequest, CreateModelRequest, ManagedModelView, ModelActionRequest,
    ProbeResult, ToggleBody, UpdateModelRequest, VisionAnalyzeRequest,
};
use crate::upstream::UpstreamExecutor;

#[derive(Clone)]
pub struct AppState {
    pub pool: Pool,
    pub executor: Arc<UpstreamExecutor>,
}

fn json_err(status: StatusCode, msg: impl Into<String>) -> (StatusCode, Json<ApiResponse<Value>>) {
    (status, Json(ApiResponse::err(status.as_u16(), msg)))
}

pub async fn health(State(state): State<AppState>) -> impl IntoResponse {
    match db::list_models(&state.pool).await {
        Ok(models) => {
            let live_count = models
                .iter()
                .filter(|m| m.base_url.as_deref().map(|u| !u.is_empty()).unwrap_or(false))
                .count();
            let healthy_live = models
                .iter()
                .filter(|m| {
                    m.is_active
                        && m.is_healthy
                        && m.base_url.as_deref().map(|u| !u.is_empty()).unwrap_or(false)
                })
                .count();
            (
                StatusCode::OK,
                Json(json!({
                    "status": "ok",
                    "service": "rust-llm-gateway",
                    "modelsTotal": models.len(),
                    "liveModelsCount": live_count,
                    "healthyLiveModelsCount": healthy_live,
                    "timestamp": chrono::Utc::now().to_rfc3339(),
                })),
            )
        }
        Err(err) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "status": "error",
                "service": "rust-llm-gateway",
                "error": err.to_string(),
            })),
        ),
    }
}

pub async fn list_models(State(state): State<AppState>) -> impl IntoResponse {
    match db::list_models(&state.pool).await {
        Ok(rows) => {
            let views: Vec<ManagedModelView> = rows.iter().map(|r| r.to_view()).collect();
            (StatusCode::OK, Json(ApiResponse::ok(views))).into_response()
        }
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),
    }
}

pub async fn create_model(
    State(state): State<AppState>,
    Json(req): Json<CreateModelRequest>,
) -> impl IntoResponse {
    if req.model_name.trim().is_empty() || req.provider_code.trim().is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "modelName 与 providerCode 不能为空")
            .into_response();
    }
    match db::create_model(&state.pool, &req).await {
        Ok(created) => {
            state.executor.guard.reset(&created.model_name);
            (StatusCode::CREATED, Json(ApiResponse::created(created.to_view()))).into_response()
        }
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),
    }
}

pub async fn update_model_by_path(
    State(state): State<AppState>,
    Path(model_name): Path<String>,
    Json(req): Json<UpdateModelRequest>,
) -> impl IntoResponse {
    update_model_inner(state, &model_name, req).await
}

pub async fn update_model_by_body(
    State(state): State<AppState>,
    Json(req): Json<UpdateModelRequest>,
) -> impl IntoResponse {
    let model_name = match req.model_name.clone().filter(|s| !s.trim().is_empty()) {
        Some(n) => n,
        None => {
            return json_err(StatusCode::BAD_REQUEST, "请求体缺少 modelName").into_response();
        }
    };
    update_model_inner(state, &model_name, req).await
}

async fn update_model_inner(
    state: AppState,
    model_name: &str,
    req: UpdateModelRequest,
) -> Response {
    match db::update_model(&state.pool, model_name, &req).await {
        Ok(Some(updated)) => {
            if updated.is_healthy {
                state.executor.guard.reset(&updated.model_name);
            }
            (StatusCode::OK, Json(ApiResponse::ok(updated.to_view()))).into_response()
        }
        Ok(None) => json_err(
            StatusCode::NOT_FOUND,
            format!("模型 {model_name} 不存在"),
        )
        .into_response(),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),
    }
}

pub async fn delete_model_by_path(
    State(state): State<AppState>,
    Path(model_name): Path<String>,
) -> impl IntoResponse {
    delete_model_inner(state, &model_name).await
}

pub async fn delete_model_by_body(
    State(state): State<AppState>,
    Json(req): Json<ModelActionRequest>,
) -> impl IntoResponse {
    delete_model_inner(state, &req.model_name).await
}

async fn delete_model_inner(state: AppState, model_name: &str) -> Response {
    match db::soft_delete_model(&state.pool, model_name).await {
        Ok(true) => {
            state.executor.guard.reset(model_name);
            (
                StatusCode::OK,
                Json(ApiResponse::ok(json!({ "deleted": true, "modelName": model_name }))),
            )
                .into_response()
        }
        Ok(false) => json_err(StatusCode::NOT_FOUND, format!("模型 {model_name} 不存在")).into_response(),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),
    }
}

pub async fn toggle_model_by_path(
    State(state): State<AppState>,
    Path(model_name): Path<String>,
    Json(body): Json<ToggleBody>,
) -> impl IntoResponse {
    let active = body.is_active.unwrap_or(true);
    toggle_model_inner(state, &model_name, active).await
}

pub async fn toggle_model_by_body(
    State(state): State<AppState>,
    Json(req): Json<ModelActionRequest>,
) -> impl IntoResponse {
    let active = req.is_active.unwrap_or(true);
    toggle_model_inner(state, &req.model_name, active).await
}

async fn toggle_model_inner(state: AppState, model_name: &str, is_active: bool) -> Response {
    match db::set_model_active(&state.pool, model_name, is_active).await {
        Ok(Some(updated)) => {
            (StatusCode::OK, Json(ApiResponse::ok(updated.to_view()))).into_response()
        }
        Ok(None) => json_err(StatusCode::NOT_FOUND, format!("模型 {model_name} 不存在")).into_response(),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),
    }
}

pub async fn set_health_by_path(
    State(state): State<AppState>,
    Path(model_name): Path<String>,
    Json(body): Json<ToggleBody>,
) -> impl IntoResponse {
    let healthy = body.is_healthy.unwrap_or(true);
    set_health_inner(state, &model_name, healthy).await
}

pub async fn set_health_by_body(
    State(state): State<AppState>,
    Json(req): Json<ModelActionRequest>,
) -> impl IntoResponse {
    let healthy = req.is_healthy.unwrap_or(true);
    set_health_inner(state, &req.model_name, healthy).await
}

async fn set_health_inner(state: AppState, model_name: &str, is_healthy: bool) -> Response {
    if is_healthy {
        state.executor.guard.reset(model_name);
    }
    match db::set_model_health(&state.pool, model_name, is_healthy).await {
        Ok(Some(_)) => match db::list_models(&state.pool).await {
            Ok(all) => {
                let views: Vec<ManagedModelView> = all.iter().map(|r| r.to_view()).collect();
                (StatusCode::OK, Json(ApiResponse::ok(views))).into_response()
            }
            Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),
        },
        Ok(None) => json_err(StatusCode::NOT_FOUND, format!("模型 {model_name} 不存在")).into_response(),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),
    }
}

pub async fn probe_model_by_path(
    State(state): State<AppState>,
    Path(model_name): Path<String>,
) -> impl IntoResponse {
    probe_model_inner(state, &model_name).await
}

pub async fn probe_model_by_body(
    State(state): State<AppState>,
    Json(req): Json<ModelActionRequest>,
) -> impl IntoResponse {
    probe_model_inner(state, &req.model_name).await
}

async fn probe_model_inner(state: AppState, model_name: &str) -> Response {
    let model = match db::get_model(&state.pool, model_name).await {
        Ok(Some(m)) => m,
        Ok(None) => {
            return json_err(StatusCode::NOT_FOUND, format!("模型 {model_name} 不存在")).into_response();
        }
        Err(err) => {
            return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response();
        }
    };
    let result = state.executor.probe_model(&state.pool, &model).await;
    (StatusCode::OK, Json(ApiResponse::ok(result))).into_response()
}

pub async fn probe_all_models(State(state): State<AppState>) -> impl IntoResponse {
    let models = match db::list_models(&state.pool).await {
        Ok(m) => m,
        Err(err) => {
            return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response();
        }
    };

    let live_models: Vec<_> = models
        .into_iter()
        .filter(|m| m.is_active && m.base_url.as_deref().map(|u| !u.trim().is_empty()).unwrap_or(false))
        .collect();

    let mut handles = Vec::with_capacity(live_models.len());
    for m in live_models {
        let exec = state.executor.clone();
        let pool = state.pool.clone();
        handles.push(tokio::spawn(async move { exec.probe_model(&pool, &m).await }));
    }

    let mut results: Vec<ProbeResult> = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(r) = h.await {
            results.push(r);
        }
    }

    (StatusCode::OK, Json(ApiResponse::ok(results))).into_response()
}

pub async fn sync_env_models(State(state): State<AppState>) -> impl IntoResponse {
    // Re-load .env if modified at runtime.
    let _ = dotenvy::dotenv_override();
    match db::sync_env_models(&state.pool).await {
        Ok(synced) => match db::list_models(&state.pool).await {
            Ok(all) => {
                let views: Vec<ManagedModelView> = all.iter().map(|r| r.to_view()).collect();
                (
                    StatusCode::OK,
                    Json(ApiResponse::ok(json!({
                        "syncedModels": synced,
                        "models": views,
                    }))),
                )
                    .into_response()
            }
            Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),
        },
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response(),
    }
}

pub async fn chat_completions_proxy(
    State(state): State<AppState>,
    Json(req): Json<ChatProxyRequest>,
) -> Response {
    match state
        .executor
        .forward_chat_completion(&state.pool, req)
        .await
    {
        Ok(resp) => resp,
        Err(err) => json_err(StatusCode::BAD_GATEWAY, err.to_string()).into_response(),
    }
}

pub async fn vision_analyze(
    State(state): State<AppState>,
    Json(req): Json<VisionAnalyzeRequest>,
) -> impl IntoResponse {
    match state.executor.analyze_vision(&state.pool, req).await {
        Ok(data) => (StatusCode::OK, Json(ApiResponse::ok(data))).into_response(),
        Err(err) => json_err(StatusCode::BAD_GATEWAY, err.to_string()).into_response(),
    }
}
