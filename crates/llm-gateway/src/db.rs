use std::env;
use anyhow::{Context, Result};
use chrono::{DateTime, Utc};
use deadpool_postgres::{Config, ManagerConfig, Pool, RecyclingMethod, Runtime};
use tokio_postgres::{NoTls, Row};

use crate::models::{CreateModelRequest, ManagedModelRecord, UpdateModelRequest};

const MODEL_SELECT_COLS: &str = r#"
  model_name,
  COALESCE(upstream_model, model_name) AS upstream_model,
  provider_code,
  provider_name,
  display_name,
  context_window,
  quality_score,
  avg_latency_ms,
  input_price_per_1k::DOUBLE PRECISION AS input_price_per_1k,
  output_price_per_1k::DOUBLE PRECISION AS output_price_per_1k,
  base_url,
  api_key,
  COALESCE(protocol, 'openai_compatible') AS protocol,
  fallback_base_url,
  fallback_upstream_model,
  fallback_api_key,
  COALESCE(no_proxy, FALSE) AS no_proxy,
  COALESCE(supports_vision, FALSE) AS supports_vision,
  COALESCE(supports_stream, TRUE) AS supports_stream,
  COALESCE(timeout_ms, 60000) AS timeout_ms,
  COALESCE(max_retries, 2::smallint) AS max_retries,
  COALESCE(rpm_limit, 120) AS rpm_limit,
  COALESCE(circuit_state, 'closed') AS circuit_state,
  COALESCE(consecutive_failures, 0) AS consecutive_failures,
  last_health_check_at,
  last_error,
  is_healthy,
  is_active
"#;

pub fn create_pg_pool(database_url: &str) -> Result<Pool> {
    let mut cfg = Config::new();
    cfg.url = Some(database_url.to_string());
    cfg.manager = Some(ManagerConfig {
        recycling_method: RecyclingMethod::Fast,
    });
    cfg.create_pool(Some(Runtime::Tokio1), NoTls)
        .context("failed to create PostgreSQL pool")
}

fn row_to_model(row: &Row) -> ManagedModelRecord {
    ManagedModelRecord {
        model_name: row.get("model_name"),
        upstream_model: row.get("upstream_model"),
        provider_code: row.get("provider_code"),
        provider_name: row.get("provider_name"),
        display_name: row.get("display_name"),
        context_window: row.get("context_window"),
        quality_score: row.get("quality_score"),
        avg_latency_ms: row.get("avg_latency_ms"),
        input_price_per_1k: row.get("input_price_per_1k"),
        output_price_per_1k: row.get("output_price_per_1k"),
        base_url: row.get("base_url"),
        api_key: row.get("api_key"),
        protocol: row.get("protocol"),
        fallback_base_url: row.get("fallback_base_url"),
        fallback_upstream_model: row.get("fallback_upstream_model"),
        fallback_api_key: row.get("fallback_api_key"),
        no_proxy: row.get("no_proxy"),
        supports_vision: row.get("supports_vision"),
        supports_stream: row.get("supports_stream"),
        timeout_ms: row.get("timeout_ms"),
        max_retries: row.get("max_retries"),
        rpm_limit: row.get("rpm_limit"),
        circuit_state: row.get("circuit_state"),
        consecutive_failures: row.get("consecutive_failures"),
        last_health_check_at: row.get::<_, Option<DateTime<Utc>>>("last_health_check_at"),
        last_error: row.get("last_error"),
        is_healthy: row.get("is_healthy"),
        is_active: row.get("is_active"),
    }
}

pub async fn list_models(pool: &Pool) -> Result<Vec<ManagedModelRecord>> {
    let client = pool.get().await?;
    let sql = format!(
        "SELECT {MODEL_SELECT_COLS} FROM public.routing_models WHERE is_del = 0 \
         ORDER BY (base_url IS NOT NULL AND base_url <> '') DESC, is_active DESC, model_name ASC"
    );
    let rows = client.query(&sql, &[]).await?;
    Ok(rows.iter().map(row_to_model).collect())
}

pub async fn get_model(pool: &Pool, model_name: &str) -> Result<Option<ManagedModelRecord>> {
    let client = pool.get().await?;
    let sql = format!(
        "SELECT {MODEL_SELECT_COLS} FROM public.routing_models WHERE model_name = $1 AND is_del = 0 LIMIT 1"
    );
    let row = client.query_opt(&sql, &[&model_name]).await?;
    Ok(row.as_ref().map(row_to_model))
}

pub async fn create_model(pool: &Pool, req: &CreateModelRequest) -> Result<ManagedModelRecord> {
    let client = pool.get().await?;
    let upstream = req
        .upstream_model
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&req.model_name);

    let sql = format!(
        "INSERT INTO public.routing_models (
            model_name, upstream_model, provider_code, provider_name, display_name,
            context_window, quality_score, avg_latency_ms, input_price_per_1k, output_price_per_1k,
            base_url, api_key, protocol, fallback_base_url, fallback_upstream_model, fallback_api_key,
            no_proxy, supports_vision, supports_stream, timeout_ms, max_retries, rpm_limit,
            is_healthy, is_active, is_del, updated_at
        ) VALUES (
            $1, $2, $3, $4, $5,
            $6, $7, $8, $9::float8::numeric, $10::float8::numeric,
            $11, $12, $13, $14, $15, $16,
            $17, $18, $19, $20, $21, $22,
            $23, $24, 0, NOW()
        )
        ON CONFLICT (model_name) DO UPDATE SET
            upstream_model = EXCLUDED.upstream_model,
            provider_code = EXCLUDED.provider_code,
            provider_name = EXCLUDED.provider_name,
            display_name = EXCLUDED.display_name,
            context_window = EXCLUDED.context_window,
            quality_score = EXCLUDED.quality_score,
            avg_latency_ms = EXCLUDED.avg_latency_ms,
            input_price_per_1k = EXCLUDED.input_price_per_1k,
            output_price_per_1k = EXCLUDED.output_price_per_1k,
            base_url = EXCLUDED.base_url,
            api_key = COALESCE(NULLIF(EXCLUDED.api_key, ''), public.routing_models.api_key),
            protocol = EXCLUDED.protocol,
            fallback_base_url = EXCLUDED.fallback_base_url,
            fallback_upstream_model = EXCLUDED.fallback_upstream_model,
            fallback_api_key = COALESCE(NULLIF(EXCLUDED.fallback_api_key, ''), public.routing_models.fallback_api_key),
            no_proxy = EXCLUDED.no_proxy,
            supports_vision = EXCLUDED.supports_vision,
            supports_stream = EXCLUDED.supports_stream,
            timeout_ms = EXCLUDED.timeout_ms,
            max_retries = EXCLUDED.max_retries,
            rpm_limit = EXCLUDED.rpm_limit,
            is_healthy = EXCLUDED.is_healthy,
            is_active = EXCLUDED.is_active,
            is_del = 0,
            updated_at = NOW()
        RETURNING {MODEL_SELECT_COLS}"
    );

    let row = client
        .query_one(
            &sql,
            &[
                &req.model_name,
                &upstream,
                &req.provider_code,
                &req.provider_name,
                &req.display_name,
                &req.context_window,
                &req.quality_score,
                &req.avg_latency_ms,
                &req.input_price_per_1k,
                &req.output_price_per_1k,
                &req.base_url,
                &req.api_key,
                &req.protocol,
                &req.fallback_base_url,
                &req.fallback_upstream_model,
                &req.fallback_api_key,
                &req.no_proxy,
                &req.supports_vision,
                &req.supports_stream,
                &req.timeout_ms,
                &req.max_retries,
                &req.rpm_limit,
                &req.is_healthy,
                &req.is_active,
            ],
        )
        .await?;

    // Initialize default capability matrix rows for newly registered model if missing.
    let vision_score: i16 = if req.supports_vision { 9 } else { 0 };
    client
        .execute(
            "INSERT INTO public.model_capabilities (model_name, capability, score)
             SELECT $1, code,
                    CASE WHEN code = 'vision' THEN $2::smallint
                         WHEN code = 'audio' THEN 0::smallint
                         ELSE 8::smallint END
             FROM public.capability_dimensions
             WHERE is_del = 0
             ON CONFLICT (model_name, capability) DO NOTHING",
            &[&req.model_name, &vision_score],
        )
        .await?;

    Ok(row_to_model(&row))
}

pub async fn update_model(
    pool: &Pool,
    model_name: &str,
    req: &UpdateModelRequest,
) -> Result<Option<ManagedModelRecord>> {
    let existing = match get_model(pool, model_name).await? {
        Some(m) => m,
        None => return Ok(None),
    };

    let upstream = req
        .upstream_model
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&existing.upstream_model);
    let provider_code = req
        .provider_code
        .as_deref()
        .unwrap_or(&existing.provider_code);
    let provider_name = req
        .provider_name
        .as_deref()
        .unwrap_or(&existing.provider_name);
    let display_name = req.display_name.as_deref().unwrap_or(&existing.display_name);
    let context_window = req.context_window.unwrap_or(existing.context_window);
    let quality_score = req.quality_score.unwrap_or(existing.quality_score);
    let avg_latency_ms = req.avg_latency_ms.unwrap_or(existing.avg_latency_ms);
    let input_price = req.input_price_per_1k.unwrap_or(existing.input_price_per_1k);
    let output_price = req
        .output_price_per_1k
        .unwrap_or(existing.output_price_per_1k);
    let base_url = match &req.base_url {
        Some(v) if v.trim().is_empty() => None,
        Some(v) => Some(v.clone()),
        None => existing.base_url.clone(),
    };
    // Only overwrite api_key when a non-empty key is explicitly supplied.
    let api_key = match &req.api_key {
        Some(v) if !v.trim().is_empty() => Some(v.clone()),
        _ => existing.api_key.clone(),
    };
    let protocol = req.protocol.as_deref().unwrap_or(&existing.protocol);
    let fallback_base_url = match &req.fallback_base_url {
        Some(v) if v.trim().is_empty() => None,
        Some(v) => Some(v.clone()),
        None => existing.fallback_base_url.clone(),
    };
    let fallback_upstream_model = match &req.fallback_upstream_model {
        Some(v) if v.trim().is_empty() => None,
        Some(v) => Some(v.clone()),
        None => existing.fallback_upstream_model.clone(),
    };
    let fallback_api_key = match &req.fallback_api_key {
        Some(v) if !v.trim().is_empty() => Some(v.clone()),
        _ => existing.fallback_api_key.clone(),
    };
    let no_proxy = req.no_proxy.unwrap_or(existing.no_proxy);
    let supports_vision = req.supports_vision.unwrap_or(existing.supports_vision);
    let supports_stream = req.supports_stream.unwrap_or(existing.supports_stream);
    let timeout_ms = req.timeout_ms.unwrap_or(existing.timeout_ms);
    let max_retries = req.max_retries.unwrap_or(existing.max_retries);
    let rpm_limit = req.rpm_limit.unwrap_or(existing.rpm_limit);
    let is_active = req.is_active.unwrap_or(existing.is_active);
    let is_healthy = req.is_healthy.unwrap_or(existing.is_healthy);

    let client = pool.get().await?;
    let sql = format!(
        "UPDATE public.routing_models SET
            upstream_model = $2,
            provider_code = $3,
            provider_name = $4,
            display_name = $5,
            context_window = $6,
            quality_score = $7,
            avg_latency_ms = $8,
            input_price_per_1k = $9::float8::numeric,
            output_price_per_1k = $10::float8::numeric,
            base_url = $11,
            api_key = $12,
            protocol = $13,
            fallback_base_url = $14,
            fallback_upstream_model = $15,
            fallback_api_key = $16,
            no_proxy = $17,
            supports_vision = $18,
            supports_stream = $19,
            timeout_ms = $20,
            max_retries = $21,
            rpm_limit = $22,
            is_active = $23,
            is_healthy = $24,
            updated_at = NOW()
        WHERE model_name = $1 AND is_del = 0
        RETURNING {MODEL_SELECT_COLS}"
    );
    let row = client
        .query_opt(
            &sql,
            &[
                &model_name,
                &upstream,
                &provider_code,
                &provider_name,
                &display_name,
                &context_window,
                &quality_score,
                &avg_latency_ms,
                &input_price,
                &output_price,
                &base_url,
                &api_key,
                &protocol,
                &fallback_base_url,
                &fallback_upstream_model,
                &fallback_api_key,
                &no_proxy,
                &supports_vision,
                &supports_stream,
                &timeout_ms,
                &max_retries,
                &rpm_limit,
                &is_active,
                &is_healthy,
            ],
        )
        .await?;

    Ok(row.as_ref().map(row_to_model))
}

pub async fn soft_delete_model(pool: &Pool, model_name: &str) -> Result<bool> {
    let client = pool.get().await?;
    let affected = client
        .execute(
            "UPDATE public.routing_models SET is_del = 1, is_active = FALSE, updated_at = NOW() WHERE model_name = $1 AND is_del = 0",
            &[&model_name],
        )
        .await?;
    Ok(affected > 0)
}

pub async fn set_model_active(
    pool: &Pool,
    model_name: &str,
    is_active: bool,
) -> Result<Option<ManagedModelRecord>> {
    let client = pool.get().await?;
    let sql = format!(
        "UPDATE public.routing_models SET is_active = $2, updated_at = NOW() WHERE model_name = $1 AND is_del = 0 RETURNING {MODEL_SELECT_COLS}"
    );
    let row = client.query_opt(&sql, &[&model_name, &is_active]).await?;
    Ok(row.as_ref().map(row_to_model))
}

pub async fn set_model_health(
    pool: &Pool,
    model_name: &str,
    is_healthy: bool,
) -> Result<Option<ManagedModelRecord>> {
    let client = pool.get().await?;
    let circuit_state = if is_healthy { "closed" } else { "open" };
    let failures: i32 = if is_healthy { 0 } else { 3 };
    let sql = format!(
        "UPDATE public.routing_models
         SET is_healthy = $2, circuit_state = $3, consecutive_failures = $4,
             last_error = CASE WHEN $2 THEN NULL ELSE last_error END,
             updated_at = NOW()
         WHERE model_name = $1 AND is_del = 0
         RETURNING {MODEL_SELECT_COLS}"
    );
    let row = client
        .query_opt(&sql, &[&model_name, &is_healthy, &circuit_state, &failures])
        .await?;
    Ok(row.as_ref().map(row_to_model))
}

pub async fn record_call_outcome(
    pool: &Pool,
    model_name: &str,
    healthy: bool,
    latency_ms: Option<i32>,
    circuit_state: &str,
    consecutive_failures: i32,
    last_error: Option<&str>,
) -> Result<()> {
    let client = pool.get().await?;
    client
        .execute(
            "UPDATE public.routing_models
             SET is_healthy = $2,
                 avg_latency_ms = CASE
                   WHEN $3::integer IS NOT NULL AND $3::integer > 0
                   THEN GREATEST(50, ROUND(avg_latency_ms * 0.7 + $3::integer * 0.3)::integer)
                   ELSE avg_latency_ms
                 END,
                 circuit_state = $4,
                 consecutive_failures = $5,
                 last_health_check_at = NOW(),
                 last_error = $6,
                 updated_at = NOW()
             WHERE model_name = $1 AND is_del = 0",
            &[
                &model_name,
                &healthy,
                &latency_ms,
                &circuit_state,
                &consecutive_failures,
                &last_error,
            ],
        )
        .await?;
    Ok(())
}

/// Syncs Qwen4 (from skill config / env) + DeepSeek Official + SiliconFlow models from `.env`
/// into PostgreSQL idempotently, keeping credentials out of SQL files and git.
pub async fn sync_env_models(pool: &Pool) -> Result<Vec<String>> {
    let client = pool.get().await?;
    let mut synced = Vec::new();

    // 1. Qwen4 (Atlas LAN primary + Ollama fallback)
    let qwen_model = env::var("QWEN4_VISION_MODEL")
        .unwrap_or_else(|_| "qwen4-35b-a3b-mtp".to_string());
    let qwen_base = env::var("QWEN4_VISION_ENDPOINT")
        .unwrap_or_else(|_| "http://172.19.50.70:11435/v1".to_string());
    let qwen_key = env::var("QWEN4_VISION_API_KEY").unwrap_or_else(|_| "atlas".to_string());
    let qwen_fb_base = env::var("QWEN4_VISION_FALLBACK_ENDPOINT")
        .unwrap_or_else(|_| "http://172.19.49.159:11435/v1".to_string());
    let qwen_fb_model = env::var("QWEN4_VISION_FALLBACK_MODEL")
        .unwrap_or_else(|_| "qwen4:35b-a3b-q4_K_M".to_string());
    let qwen_fb_key =
        env::var("QWEN4_VISION_FALLBACK_API_KEY").unwrap_or_else(|_| "ollama".to_string());

    client
        .execute(
            "INSERT INTO public.routing_models (
                model_name, upstream_model, provider_code, provider_name, display_name,
                context_window, quality_score, avg_latency_ms, input_price_per_1k, output_price_per_1k,
                base_url, api_key, protocol, fallback_base_url, fallback_upstream_model, fallback_api_key,
                no_proxy, supports_vision, supports_stream, timeout_ms, max_retries, rpm_limit,
                is_healthy, is_active, is_del
            ) VALUES (
                $1, $1, 'atlas_qwen4', 'Atlas Qwen4 (LAN)', 'Qwen4 35B Vision (本地多模态)',
                131072, 88, 650, 0.000500, 0.001000,
                $2, $3, 'openai_compatible', $4, $5, $6,
                TRUE, TRUE, TRUE, 90000, 2, 180,
                TRUE, TRUE, 0
            )
            ON CONFLICT (model_name) DO UPDATE SET
                upstream_model = EXCLUDED.upstream_model,
                base_url = EXCLUDED.base_url,
                api_key = EXCLUDED.api_key,
                fallback_base_url = EXCLUDED.fallback_base_url,
                fallback_upstream_model = EXCLUDED.fallback_upstream_model,
                fallback_api_key = EXCLUDED.fallback_api_key,
                no_proxy = TRUE,
                supports_vision = TRUE,
                is_del = 0,
                updated_at = NOW()",
            &[
                &qwen_model,
                &qwen_base,
                &qwen_key,
                &qwen_fb_base,
                &qwen_fb_model,
                &qwen_fb_key,
            ],
        )
        .await?;
    synced.push(qwen_model);

    // 2. DeepSeek Official from .env
    if let (Ok(ds_base), Ok(ds_key)) = (
        env::var("DEEPSEEK_OFFICIAL_BASE_URL"),
        env::var("DEEPSEEK_OFFICIAL_API_KEY"),
    ) {
        if !ds_base.trim().is_empty() && !ds_key.trim().is_empty() {
            let ds_model = env::var("DEEPSEEK_OFFICIAL_MODEL")
                .unwrap_or_else(|_| "deepseek-flash".to_string());
            client
                .execute(
                    "INSERT INTO public.routing_models (
                        model_name, upstream_model, provider_code, provider_name, display_name,
                        context_window, quality_score, avg_latency_ms, input_price_per_1k, output_price_per_1k,
                        base_url, api_key, protocol, no_proxy, supports_vision, supports_stream,
                        timeout_ms, max_retries, rpm_limit, is_healthy, is_active, is_del
                    ) VALUES (
                        $1, $1, 'deepseek_official', 'DeepSeek Official', 'DeepSeek Flash (代码与推理)',
                        128000, 90, 480, 0.000400, 0.000800,
                        $2, $3, 'openai_compatible', FALSE, FALSE, TRUE,
                        60000, 2, 120, TRUE, TRUE, 0
                    )
                    ON CONFLICT (model_name) DO UPDATE SET
                        upstream_model = EXCLUDED.upstream_model,
                        base_url = EXCLUDED.base_url,
                        api_key = EXCLUDED.api_key,
                        is_del = 0,
                        updated_at = NOW()",
                    &[&ds_model, &ds_base, &ds_key],
                )
                .await?;
            synced.push(ds_model);
        }
    }

    // 3. SiliconFlow Qwen3.8 from .env
    if let (Ok(sf_base), Ok(sf_key)) = (
        env::var("SILICONFLOW_BASE_URL"),
        env::var("SILICONFLOW_API_KEY"),
    ) {
        if !sf_base.trim().is_empty() && !sf_key.trim().is_empty() {
            let sf_model = env::var("SILICONFLOW_MODEL")
                .unwrap_or_else(|_| "Qwen/Qwen3.8-27B".to_string());
            client
                .execute(
                    "INSERT INTO public.routing_models (
                        model_name, upstream_model, provider_code, provider_name, display_name,
                        context_window, quality_score, avg_latency_ms, input_price_per_1k, output_price_per_1k,
                        base_url, api_key, protocol, no_proxy, supports_vision, supports_stream,
                        timeout_ms, max_retries, rpm_limit, is_healthy, is_active, is_del
                    ) VALUES (
                        $1, $1, 'siliconflow', 'SiliconFlow', 'Qwen3.8 27B (中文对话优选)',
                        131072, 93, 260, 0.000080, 0.000240,
                        $2, $3, 'openai_compatible', FALSE, FALSE, TRUE,
                        60000, 2, 120, TRUE, TRUE, 0
                    )
                    ON CONFLICT (model_name) DO UPDATE SET
                        upstream_model = EXCLUDED.upstream_model,
                        base_url = EXCLUDED.base_url,
                        api_key = EXCLUDED.api_key,
                        is_del = 0,
                        updated_at = NOW()",
                    &[&sf_model, &sf_base, &sf_key],
                )
                .await?;
            synced.push(sf_model);
        }
    }

    Ok(synced)
}
