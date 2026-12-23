use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiResponse<T: Serialize> {
    pub code: u16,
    pub success: bool,
    pub error_detail: Option<String>,
    pub data: Option<T>,
    pub timestamp: String,
}

impl<T: Serialize> ApiResponse<T> {
    pub fn ok(data: T) -> Self {
        Self {
            code: 200,
            success: true,
            error_detail: None,
            data: Some(data),
            timestamp: Utc::now().to_rfc3339(),
        }
    }

    pub fn created(data: T) -> Self {
        Self {
            code: 201,
            success: true,
            error_detail: None,
            data: Some(data),
            timestamp: Utc::now().to_rfc3339(),
        }
    }
}

impl ApiResponse<Value> {
    pub fn err(code: u16, message: impl Into<String>) -> Self {
        Self {
            code,
            success: false,
            error_detail: Some(message.into()),
            data: None,
            timestamp: Utc::now().to_rfc3339(),
        }
    }
}

/// Public-safe view of a managed LLM model (API keys are masked).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedModelView {
    pub model_name: String,
    pub upstream_model: String,
    pub provider_code: String,
    pub provider_name: String,
    pub display_name: String,
    pub context_window: i32,
    pub quality_score: i16,
    pub avg_latency_ms: i32,
    pub input_price_per_1k: f64,
    pub output_price_per_1k: f64,
    pub base_url: Option<String>,
    pub api_key_masked: Option<String>,
    pub has_api_key: bool,
    pub protocol: String,
    pub fallback_base_url: Option<String>,
    pub fallback_upstream_model: Option<String>,
    pub no_proxy: bool,
    pub supports_vision: bool,
    pub supports_stream: bool,
    pub timeout_ms: i32,
    pub max_retries: i16,
    pub rpm_limit: i32,
    pub circuit_state: String,
    pub consecutive_failures: i32,
    pub last_health_check_at: Option<String>,
    pub last_error: Option<String>,
    pub is_healthy: bool,
    pub is_active: bool,
    pub is_live_configured: bool,
}

/// Internal DB record including raw credentials (never serialized directly to HTTP responses).
#[derive(Debug, Clone)]
pub struct ManagedModelRecord {
    pub model_name: String,
    pub upstream_model: String,
    pub provider_code: String,
    pub provider_name: String,
    pub display_name: String,
    pub context_window: i32,
    pub quality_score: i16,
    pub avg_latency_ms: i32,
    pub input_price_per_1k: f64,
    pub output_price_per_1k: f64,
    pub base_url: Option<String>,
    pub api_key: Option<String>,
    pub protocol: String,
    pub fallback_base_url: Option<String>,
    pub fallback_upstream_model: Option<String>,
    pub fallback_api_key: Option<String>,
    pub no_proxy: bool,
    pub supports_vision: bool,
    pub supports_stream: bool,
    pub timeout_ms: i32,
    pub max_retries: i16,
    pub rpm_limit: i32,
    pub circuit_state: String,
    pub consecutive_failures: i32,
    pub last_health_check_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
    pub is_healthy: bool,
    pub is_active: bool,
}

impl ManagedModelRecord {
    pub fn to_view(&self) -> ManagedModelView {
        let has_api_key = self
            .api_key
            .as_ref()
            .map(|k| !k.trim().is_empty())
            .unwrap_or(false);
        let is_live_configured = self
            .base_url
            .as_ref()
            .map(|u| !u.trim().is_empty())
            .unwrap_or(false);
        ManagedModelView {
            model_name: self.model_name.clone(),
            upstream_model: self.upstream_model.clone(),
            provider_code: self.provider_code.clone(),
            provider_name: self.provider_name.clone(),
            display_name: self.display_name.clone(),
            context_window: self.context_window,
            quality_score: self.quality_score,
            avg_latency_ms: self.avg_latency_ms,
            input_price_per_1k: self.input_price_per_1k,
            output_price_per_1k: self.output_price_per_1k,
            base_url: self.base_url.clone(),
            api_key_masked: self.api_key.as_deref().map(mask_secret),
            has_api_key,
            protocol: self.protocol.clone(),
            fallback_base_url: self.fallback_base_url.clone(),
            fallback_upstream_model: self.fallback_upstream_model.clone(),
            no_proxy: self.no_proxy,
            supports_vision: self.supports_vision,
            supports_stream: self.supports_stream,
            timeout_ms: self.timeout_ms,
            max_retries: self.max_retries,
            rpm_limit: self.rpm_limit,
            circuit_state: self.circuit_state.clone(),
            consecutive_failures: self.consecutive_failures,
            last_health_check_at: self.last_health_check_at.map(|t| t.to_rfc3339()),
            last_error: self.last_error.clone(),
            is_healthy: self.is_healthy,
            is_active: self.is_active,
            is_live_configured,
        }
    }
}

pub fn mask_secret(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= 6 {
        return format!("{}***", chars.iter().take(2).collect::<String>());
    }
    let prefix: String = chars.iter().take(4).collect();
    let suffix: String = chars[chars.len() - 4..].iter().collect();
    format!("{prefix}****{suffix}")
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateModelRequest {
    pub model_name: String,
    pub upstream_model: Option<String>,
    pub provider_code: String,
    pub provider_name: String,
    pub display_name: String,
    #[serde(default = "default_context_window")]
    pub context_window: i32,
    #[serde(default = "default_quality_score")]
    pub quality_score: i16,
    #[serde(default = "default_latency_ms")]
    pub avg_latency_ms: i32,
    #[serde(default = "default_input_price")]
    pub input_price_per_1k: f64,
    #[serde(default = "default_output_price")]
    pub output_price_per_1k: f64,
    pub base_url: Option<String>,
    pub api_key: Option<String>,
    #[serde(default = "default_protocol")]
    pub protocol: String,
    pub fallback_base_url: Option<String>,
    pub fallback_upstream_model: Option<String>,
    pub fallback_api_key: Option<String>,
    #[serde(default)]
    pub no_proxy: bool,
    #[serde(default)]
    pub supports_vision: bool,
    #[serde(default = "default_true")]
    pub supports_stream: bool,
    #[serde(default = "default_timeout_ms")]
    pub timeout_ms: i32,
    #[serde(default = "default_max_retries")]
    pub max_retries: i16,
    #[serde(default = "default_rpm_limit")]
    pub rpm_limit: i32,
    #[serde(default = "default_true")]
    pub is_active: bool,
    #[serde(default = "default_true")]
    pub is_healthy: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateModelRequest {
    pub model_name: Option<String>,
    pub upstream_model: Option<String>,
    pub provider_code: Option<String>,
    pub provider_name: Option<String>,
    pub display_name: Option<String>,
    pub context_window: Option<i32>,
    pub quality_score: Option<i16>,
    pub avg_latency_ms: Option<i32>,
    pub input_price_per_1k: Option<f64>,
    pub output_price_per_1k: Option<f64>,
    pub base_url: Option<String>,
    pub api_key: Option<String>,
    pub protocol: Option<String>,
    pub fallback_base_url: Option<String>,
    pub fallback_upstream_model: Option<String>,
    pub fallback_api_key: Option<String>,
    pub no_proxy: Option<bool>,
    pub supports_vision: Option<bool>,
    pub supports_stream: Option<bool>,
    pub timeout_ms: Option<i32>,
    pub max_retries: Option<i16>,
    pub rpm_limit: Option<i32>,
    pub is_active: Option<bool>,
    pub is_healthy: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelActionRequest {
    pub model_name: String,
    pub is_active: Option<bool>,
    pub is_healthy: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToggleBody {
    pub is_active: Option<bool>,
    pub is_healthy: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub model_name: String,
    pub endpoint_tested: String,
    pub used_fallback_endpoint: bool,
    pub healthy: bool,
    pub latency_ms: u64,
    pub status_code: Option<u16>,
    pub discovered_models: Vec<String>,
    pub error: Option<String>,
    pub checked_at: String,
}

#[derive(Debug, Deserialize)]
pub struct ChatProxyRequest {
    pub model: String,
    pub messages: Vec<Value>,
    #[serde(default)]
    pub stream: bool,
    pub temperature: Option<f64>,
    pub max_tokens: Option<u32>,
    pub tools: Option<Value>,
    pub response_format: Option<Value>,
    #[serde(default)]
    pub fallback_models: Vec<String>,
    pub trace_id: Option<String>,
    /// Optional metadata passed through from Smart Route Gateway
    pub smart_route: Option<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisionAnalyzeRequest {
    pub model: Option<String>,
    pub image_path: Option<String>,
    pub image_base64: Option<String>,
    pub mime_type: Option<String>,
    pub prompt: Option<String>,
    pub max_tokens: Option<u32>,
}

fn default_context_window() -> i32 {
    128000
}
fn default_quality_score() -> i16 {
    85
}
fn default_latency_ms() -> i32 {
    500
}
fn default_input_price() -> f64 {
    0.001
}
fn default_output_price() -> f64 {
    0.003
}
fn default_protocol() -> String {
    "openai_compatible".to_string()
}
fn default_true() -> bool {
    true
}
fn default_timeout_ms() -> i32 {
    60000
}
fn default_max_retries() -> i16 {
    2
}
fn default_rpm_limit() -> i32 {
    120
}

#[cfg(test)]
mod tests {
    use super::mask_secret;

    #[test]
    fn masks_api_keys_safely() {
        assert_eq!(mask_secret("sk-1234567890abcdef"), "sk-1****cdef");
        assert_eq!(mask_secret("atlas"), "at***");
        assert_eq!(mask_secret(""), "");
    }
}
