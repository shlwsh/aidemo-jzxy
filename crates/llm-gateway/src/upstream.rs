use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{anyhow, Context, Result};
use axum::body::Body;
use axum::http::{HeaderValue, StatusCode};
use axum::response::Response;
use base64::Engine;
use chrono::Utc;
use deadpool_postgres::Pool;
use futures::StreamExt;
use reqwest::Client;
use serde_json::{json, Value};
use tracing::{info, warn};

use crate::db;
use crate::guard::ModelGuard;
use crate::models::{ChatProxyRequest, ManagedModelRecord, ProbeResult, VisionAnalyzeRequest};

#[derive(Clone)]
pub struct UpstreamExecutor {
    proxy_client: Client,
    no_proxy_client: Client,
    pub guard: Arc<ModelGuard>,
}

impl UpstreamExecutor {
    pub fn new(cb_failure_threshold: i32, cb_cooldown_secs: u64) -> Result<Self> {
        let proxy_client = Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .pool_idle_timeout(Duration::from_secs(60))
            .build()
            .context("failed to build reqwest proxy client")?;

        let no_proxy_client = Client::builder()
            .no_proxy()
            .connect_timeout(Duration::from_secs(10))
            .pool_idle_timeout(Duration::from_secs(60))
            .build()
            .context("failed to build reqwest no_proxy client")?;

        Ok(Self {
            proxy_client,
            no_proxy_client,
            guard: Arc::new(ModelGuard::new(cb_failure_threshold, cb_cooldown_secs)),
        })
    }

    fn client_for(&self, no_proxy: bool) -> &Client {
        if no_proxy {
            &self.no_proxy_client
        } else {
            &self.proxy_client
        }
    }

    /// Probes a single model endpoint (and its fallback endpoint if primary fails),
    /// persisting live health and latency back to PostgreSQL.
    pub async fn probe_model(&self, pool: &Pool, model: &ManagedModelRecord) -> ProbeResult {
        let primary_base = match model.base_url.as_deref().map(str::trim) {
            Some(u) if !u.is_empty() => u.to_string(),
            _ => {
                return ProbeResult {
                    model_name: model.model_name.clone(),
                    endpoint_tested: String::new(),
                    used_fallback_endpoint: false,
                    healthy: false,
                    latency_ms: 0,
                    status_code: None,
                    discovered_models: vec![],
                    error: Some("未配置上游 base_url（仅元数据演示模型）".to_string()),
                    checked_at: Utc::now().to_rfc3339(),
                };
            }
        };

        let primary_res = self
            .probe_endpoint(
                &primary_base,
                model.api_key.as_deref(),
                &model.upstream_model,
                model.no_proxy,
                15000,
            )
            .await;

        let (final_res, endpoint_tested, used_fallback) = match primary_res {
            Ok(ok) => (Ok(ok), primary_base, false),
            Err(primary_err) => {
                if let Some(fb_base) = model
                    .fallback_base_url
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    let fb_model = model
                        .fallback_upstream_model
                        .as_deref()
                        .unwrap_or(&model.upstream_model);
                    let fb_key = model.fallback_api_key.as_deref().or(model.api_key.as_deref());
                    match self
                        .probe_endpoint(fb_base, fb_key, fb_model, model.no_proxy, 15000)
                        .await
                    {
                        Ok(ok) => (Ok(ok), fb_base.to_string(), true),
                        Err(fb_err) => (
                            Err(anyhow!("主端点失败: {primary_err}; 备端点失败: {fb_err}")),
                            primary_base,
                            false,
                        ),
                    }
                } else {
                    (Err(primary_err), primary_base, false)
                }
            }
        };

        match final_res {
            Ok((status, latency_ms, discovered)) => {
                let (cs, fails) = self.guard.record_success(&model.model_name);
                let _ = db::record_call_outcome(
                    pool,
                    &model.model_name,
                    true,
                    Some(latency_ms as i32),
                    cs.as_str(),
                    fails,
                    None,
                )
                .await;
                ProbeResult {
                    model_name: model.model_name.clone(),
                    endpoint_tested,
                    used_fallback_endpoint: used_fallback,
                    healthy: true,
                    latency_ms,
                    status_code: Some(status),
                    discovered_models: discovered,
                    error: None,
                    checked_at: Utc::now().to_rfc3339(),
                }
            }
            Err(err) => {
                let err_msg = err.to_string();
                let (cs, fails) = self.guard.record_failure(&model.model_name);
                let _ = db::record_call_outcome(
                    pool,
                    &model.model_name,
                    false,
                    None,
                    cs.as_str(),
                    fails,
                    Some(&err_msg),
                )
                .await;
                ProbeResult {
                    model_name: model.model_name.clone(),
                    endpoint_tested,
                    used_fallback_endpoint: used_fallback,
                    healthy: false,
                    latency_ms: 0,
                    status_code: None,
                    discovered_models: vec![],
                    error: Some(err_msg),
                    checked_at: Utc::now().to_rfc3339(),
                }
            }
        }
    }

    async fn probe_endpoint(
        &self,
        base_url: &str,
        api_key: Option<&str>,
        upstream_model: &str,
        no_proxy: bool,
        timeout_ms: u64,
    ) -> Result<(u16, u64, Vec<String>)> {
        let client = self.client_for(no_proxy);
        let url = format!("{}/models", base_url.trim_end_matches('/'));
        let start = Instant::now();
        let mut req = client.get(&url).timeout(Duration::from_millis(timeout_ms));
        if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
            req = req.bearer_auth(key.trim());
        }

        let resp = req
            .send()
            .await
            .with_context(|| format!("连接 {url} 失败"))?;
        let status = resp.status();
        let latency_ms = start.elapsed().as_millis() as u64;
        if status.is_success() {
            let body: Value = resp.json().await.unwrap_or_else(|_| json!({}));
            let discovered = body
                .get("data")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|item| item.get("id").and_then(|id| id.as_str()).map(String::from))
                        .take(15)
                        .collect()
                })
                .unwrap_or_default();
            return Ok((status.as_u16(), latency_ms, discovered));
        }

        // Some OpenAI-compatible gateways don't implement GET /models; fallback to minimal completion check.
        if status.as_u16() == 404 || status.as_u16() == 405 {
            let chat_url = format!("{}/chat/completions", base_url.trim_end_matches('/'));
            let payload = json!({
                "model": upstream_model,
                "messages": [{"role": "user", "content": "ping"}],
                "max_tokens": 8,
            });
            let mut creq = client
                .post(&chat_url)
                .json(&payload)
                .timeout(Duration::from_millis(timeout_ms));
            if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
                creq = creq.bearer_auth(key.trim());
            }
            let cresp = creq.send().await?;
            let cstatus = cresp.status();
            let clatency = start.elapsed().as_millis() as u64;
            if cstatus.is_success() {
                return Ok((cstatus.as_u16(), clatency, vec![upstream_model.to_string()]));
            }
            let txt = cresp.text().await.unwrap_or_default();
            return Err(anyhow!(
                "HTTP {} {}",
                cstatus.as_u16(),
                txt.chars().take(200).collect::<String>()
            ));
        }

        let txt = resp.text().await.unwrap_or_default();
        Err(anyhow!(
            "HTTP {} {}",
            status.as_u16(),
            txt.chars().take(200).collect::<String>()
        ))
    }

    /// Executes a real chat completion (blocking JSON or SSE streaming) with:
    /// - per-model RPM rate limit & circuit breaker check
    /// - retries on transient errors
    /// - primary -> fallback_base_url (e.g. Qwen4 Atlas -> Ollama) failover
    /// - cross-model fallback along `req.fallback_models`
    pub async fn forward_chat_completion(
        &self,
        pool: &Pool,
        req: ChatProxyRequest,
    ) -> Result<Response> {
        let mut candidate_names = Vec::with_capacity(1 + req.fallback_models.len());
        candidate_names.push(req.model.clone());
        for fb in &req.fallback_models {
            if !candidate_names.contains(fb) {
                candidate_names.push(fb.clone());
            }
        }

        let mut last_err = String::from("没有可用的上游模型");

        for (idx, candidate_name) in candidate_names.iter().enumerate() {
            let model = match db::get_model(pool, candidate_name).await? {
                Some(m) if m.is_active && m.base_url.as_deref().map(|u| !u.trim().is_empty()).unwrap_or(false) => m,
                Some(_) => {
                    last_err = format!("模型 {candidate_name} 未启用或未配置上游地址");
                    continue;
                }
                None => {
                    last_err = format!("模型 {candidate_name} 不存在");
                    continue;
                }
            };

            if let Err(rate_err) = self.guard.check_rate_limit(&model.model_name, model.rpm_limit) {
                warn!("{rate_err}");
                last_err = rate_err;
                continue;
            }
            if let Err(cb_err) = self.guard.allow_request(&model.model_name) {
                warn!("{cb_err}");
                last_err = cb_err;
                continue;
            }

            let start = Instant::now();
            match self.call_model_with_endpoint_failover(&model, &req).await {
                Ok((upstream_resp, used_endpoint_fallback)) => {
                    let latency_ms = start.elapsed().as_millis() as i32;
                    let (cs, fails) = self.guard.record_success(&model.model_name);
                    let _ = db::record_call_outcome(
                        pool,
                        &model.model_name,
                        true,
                        Some(latency_ms),
                        cs.as_str(),
                        fails,
                        None,
                    )
                    .await;

                    let cross_model_fallback = idx > 0;
                    info!(
                        trace_id = ?req.trace_id,
                        model = %model.model_name,
                        provider = %model.provider_code,
                        latency_ms = latency_ms,
                        stream = req.stream,
                        cross_model_fallback = cross_model_fallback,
                        used_endpoint_fallback = used_endpoint_fallback,
                        "Rust LLM gateway upstream call succeeded"
                    );

                    return self
                        .build_downstream_response(
                            upstream_resp,
                            &model,
                            &req,
                            latency_ms,
                            cross_model_fallback || used_endpoint_fallback,
                            cs.as_str(),
                        )
                        .await;
                }
                Err(err) => {
                    let err_str = err.to_string();
                    warn!(model = %model.model_name, error = %err_str, "Rust LLM upstream call failed");
                    let (cs, fails) = self.guard.record_failure(&model.model_name);
                    let _ = db::record_call_outcome(
                        pool,
                        &model.model_name,
                        cs != crate::guard::CircuitState::Open,
                        None,
                        cs.as_str(),
                        fails,
                        Some(&err_str),
                    )
                    .await;
                    last_err = format!("{} 调用失败: {}", model.model_name, err_str);
                }
            }
        }

        Err(anyhow!(last_err))
    }

    async fn call_model_with_endpoint_failover(
        &self,
        model: &ManagedModelRecord,
        req: &ChatProxyRequest,
    ) -> Result<(reqwest::Response, bool)> {
        let primary_base = model
            .base_url
            .as_deref()
            .ok_or_else(|| anyhow!("模型 {} 缺少 base_url", model.model_name))?;

        let max_attempts = (model.max_retries.max(0) as usize) + 1;
        let mut last_primary_err: Option<anyhow::Error> = None;

        for attempt in 0..max_attempts {
            match self
                .send_upstream_request(
                    primary_base,
                    model.api_key.as_deref(),
                    &model.upstream_model,
                    model.no_proxy,
                    model.timeout_ms.max(5000) as u64,
                    req,
                )
                .await
            {
                Ok(resp) => return Ok((resp, false)),
                Err(err) => {
                    warn!(
                        model = %model.model_name,
                        attempt = attempt + 1,
                        max_attempts = max_attempts,
                        error = %err,
                        "Primary upstream attempt failed"
                    );
                    last_primary_err = Some(err);
                    if attempt + 1 < max_attempts {
                        tokio::time::sleep(Duration::from_millis(250 * (attempt as u64 + 1))).await;
                    }
                }
            }
        }

        // Endpoint-level failover (e.g., Qwen4 Atlas -> Ollama)
        if let Some(fb_base) = model
            .fallback_base_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let fb_model = model
                .fallback_upstream_model
                .as_deref()
                .unwrap_or(&model.upstream_model);
            let fb_key = model.fallback_api_key.as_deref().or(model.api_key.as_deref());
            warn!(
                model = %model.model_name,
                fallback_base = fb_base,
                fallback_model = fb_model,
                "Attempting secondary fallback endpoint"
            );
            let resp = self
                .send_upstream_request(
                    fb_base,
                    fb_key,
                    fb_model,
                    model.no_proxy,
                    model.timeout_ms.max(5000) as u64,
                    req,
                )
                .await?;
            return Ok((resp, true));
        }

        Err(last_primary_err.unwrap_or_else(|| anyhow!("上游请求失败")))
    }

    async fn send_upstream_request(
        &self,
        base_url: &str,
        api_key: Option<&str>,
        upstream_model: &str,
        no_proxy: bool,
        timeout_ms: u64,
        req: &ChatProxyRequest,
    ) -> Result<reqwest::Response> {
        let client = self.client_for(no_proxy);
        let url = format!("{}/chat/completions", base_url.trim_end_matches('/'));

        let mut payload = serde_json::Map::new();
        payload.insert("model".to_string(), json!(upstream_model));
        payload.insert("messages".to_string(), json!(req.messages));
        payload.insert("stream".to_string(), json!(req.stream));
        if let Some(temp) = req.temperature {
            payload.insert("temperature".to_string(), json!(temp));
        }
        if let Some(max_tokens) = req.max_tokens {
            payload.insert("max_tokens".to_string(), json!(max_tokens));
        }
        if let Some(tools) = &req.tools {
            payload.insert("tools".to_string(), tools.clone());
        }
        if let Some(rf) = &req.response_format {
            payload.insert("response_format".to_string(), rf.clone());
        }

        let mut builder = client
            .post(&url)
            .json(&Value::Object(payload))
            .timeout(Duration::from_millis(timeout_ms));

        if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
            builder = builder.bearer_auth(key.trim());
        }

        let resp = builder
            .send()
            .await
            .with_context(|| format!("POST {url} 网络请求失败"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!(
                "上游返回 HTTP {}: {}",
                status.as_u16(),
                text.chars().take(400).collect::<String>()
            ));
        }

        Ok(resp)
    }

    async fn build_downstream_response(
        &self,
        upstream_resp: reqwest::Response,
        model: &ManagedModelRecord,
        req: &ChatProxyRequest,
        latency_ms: i32,
        fallback_used: bool,
        circuit_state: &str,
    ) -> Result<Response> {
        if req.stream {
            let byte_stream = upstream_resp.bytes_stream().map(|item| {
                item.map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))
            });
            let mut response = Response::builder()
                .status(StatusCode::OK)
                .header("content-type", "text/event-stream; charset=utf-8")
                .header("cache-control", "no-cache, no-transform")
                .header("connection", "keep-alive")
                .body(Body::from_stream(byte_stream))?;

            attach_rust_headers(
                response.headers_mut(),
                model,
                latency_ms,
                fallback_used,
                circuit_state,
            );
            return Ok(response);
        }

        let mut body: Value = upstream_resp
            .json()
            .await
            .context("解析上游 JSON 响应失败")?;

        // Ensure `smart_route` metadata block is enriched with Rust execution metrics.
        if let Some(obj) = body.as_object_mut() {
            let mut sr = req
                .smart_route
                .clone()
                .and_then(|v| v.as_object().cloned())
                .unwrap_or_default();
            sr.insert("executed_by".to_string(), json!("rust-llm-gateway"));
            sr.insert("executed_model".to_string(), json!(model.model_name));
            sr.insert("executed_provider".to_string(), json!(model.provider_code));
            sr.insert("upstream_latency_ms".to_string(), json!(latency_ms));
            sr.insert("fallback_used".to_string(), json!(fallback_used));
            sr.insert("circuit_state".to_string(), json!(circuit_state));
            obj.insert("smart_route".to_string(), Value::Object(sr));
        }

        let bytes = serde_json::to_vec(&body)?;
        let mut response = Response::builder()
            .status(StatusCode::OK)
            .header("content-type", "application/json; charset=utf-8")
            .body(Body::from(bytes))?;
        attach_rust_headers(
            response.headers_mut(),
            model,
            latency_ms,
            fallback_used,
            circuit_state,
        );
        Ok(response)
    }

    /// Directly analyzes a local image file path or base64 payload using Qwen4 (or specified vision model).
    pub async fn analyze_vision(
        &self,
        pool: &Pool,
        req: VisionAnalyzeRequest,
    ) -> Result<Value> {
        let model_name = req
            .model
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "qwen4-35b-a3b-mtp".to_string());

        let data_url = if let Some(b64) = req.image_base64.as_deref().filter(|s| !s.trim().is_empty()) {
            if b64.starts_with("data:") {
                b64.to_string()
            } else {
                let mime = req.mime_type.as_deref().unwrap_or("image/png");
                format!("data:{mime};base64,{b64}")
            }
        } else if let Some(path_str) = req.image_path.as_deref().filter(|s| !s.trim().is_empty()) {
            let path = Path::new(path_str);
            let bytes = tokio::fs::read(path)
                .await
                .with_context(|| format!("读取本地图片失败: {path_str}"))?;
            let mime = req.mime_type.as_deref().unwrap_or_else(|| {
                match path.extension().and_then(|e| e.to_str()).map(|s| s.to_ascii_lowercase()).as_deref() {
                    Some("jpg") | Some("jpeg") => "image/jpeg",
                    Some("webp") => "image/webp",
                    Some("gif") => "image/gif",
                    _ => "image/png",
                }
            });
            let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
            format!("data:{mime};base64,{encoded}")
        } else {
            return Err(anyhow!("请提供 imagePath 或 imageBase64"));
        };

        let prompt = req
            .prompt
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "请详细识别并描述图片中的文字和主要内容。".to_string());

        let chat_req = ChatProxyRequest {
            model: model_name,
            messages: vec![json!({
                "role": "user",
                "content": [
                    { "type": "text", "text": prompt },
                    { "type": "image_url", "image_url": { "url": data_url } }
                ]
            })],
            stream: false,
            temperature: Some(0.2),
            max_tokens: req.max_tokens.or(Some(1024)),
            tools: None,
            response_format: None,
            fallback_models: vec![],
            trace_id: None,
            smart_route: Some(json!({
                "stage": "rust_direct_vision",
                "detected_capabilities": ["vision"]
            })),
        };

        let resp = self.forward_chat_completion(pool, chat_req).await?;
        let bytes = axum::body::to_bytes(resp.into_body(), 10 * 1024 * 1024).await?;
        let val: Value = serde_json::from_slice(&bytes)?;
        Ok(val)
    }
}

fn attach_rust_headers(
    headers: &mut axum::http::HeaderMap,
    model: &ManagedModelRecord,
    latency_ms: i32,
    fallback_used: bool,
    circuit_state: &str,
) {
    if let Ok(v) = HeaderValue::from_str(&model.model_name) {
        headers.insert("x-rust-executed-model", v);
    }
    if let Ok(v) = HeaderValue::from_str(&model.provider_code) {
        headers.insert("x-rust-executed-provider", v);
    }
    if let Ok(v) = HeaderValue::from_str(&latency_ms.to_string()) {
        headers.insert("x-rust-upstream-latency-ms", v);
    }
    headers.insert(
        "x-rust-fallback-used",
        HeaderValue::from_static(if fallback_used { "true" } else { "false" }),
    );
    if let Ok(v) = HeaderValue::from_str(circuit_state) {
        headers.insert("x-rust-circuit-state", v);
    }
}
