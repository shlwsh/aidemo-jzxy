-- 002_llm_management.sql
-- 扩展 routing_models 支持真实大模型上游连接、限流、熔断、主备端点与健康探活
-- 并初始化 Qwen4 (Atlas LAN)、DeepSeek Official、SiliconFlow Qwen3.8 三个真实模型的能力矩阵与容灾链
-- 注意：云端真实 API Key 由 Rust 网关启动时从 .env 动态同步注入，不硬编码于 SQL 文件

ALTER TABLE public.routing_models
  ADD COLUMN IF NOT EXISTS upstream_model VARCHAR(255),
  ADD COLUMN IF NOT EXISTS base_url TEXT,
  ADD COLUMN IF NOT EXISTS api_key TEXT,
  ADD COLUMN IF NOT EXISTS protocol VARCHAR(32) NOT NULL DEFAULT 'openai_compatible',
  ADD COLUMN IF NOT EXISTS fallback_base_url TEXT,
  ADD COLUMN IF NOT EXISTS fallback_upstream_model VARCHAR(255),
  ADD COLUMN IF NOT EXISTS fallback_api_key TEXT,
  ADD COLUMN IF NOT EXISTS no_proxy BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS supports_vision BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS supports_stream BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS timeout_ms INTEGER NOT NULL DEFAULT 60000,
  ADD COLUMN IF NOT EXISTS max_retries SMALLINT NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS rpm_limit INTEGER NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS circuit_state VARCHAR(16) NOT NULL DEFAULT 'closed',
  ADD COLUMN IF NOT EXISTS consecutive_failures INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_health_check_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error TEXT;

-- 回填既有记录的 upstream_model 与 supports_vision
UPDATE public.routing_models
SET upstream_model = model_name
WHERE upstream_model IS NULL;

UPDATE public.routing_models
SET supports_vision = TRUE
WHERE model_name IN ('claude-sonnet-4-20250514', 'gpt-4o', 'gpt-4o-mini', 'gemini-2.5-pro');

-- 写入/更新三个真实可访问模型的基础元数据（API Key 由 Rust 网关启动时从 .env 自动同步）
INSERT INTO public.routing_models (
  model_name, upstream_model, provider_code, provider_name, display_name,
  context_window, quality_score, avg_latency_ms, input_price_per_1k, output_price_per_1k,
  base_url, protocol, fallback_base_url, fallback_upstream_model,
  no_proxy, supports_vision, supports_stream, timeout_ms, max_retries, rpm_limit,
  is_healthy, is_active, is_del
) VALUES
  (
    'qwen4-35b-a3b-mtp',
    'qwen4-35b-a3b-mtp',
    'atlas_qwen4',
    'Atlas Qwen4 (LAN)',
    'Qwen4 35B Vision (本地多模态)',
    131072,
    88,
    650,
    0.000500,
    0.001000,
    'http://172.19.50.70:11435/v1',
    'openai_compatible',
    'http://172.19.49.159:11435/v1',
    'qwen4:35b-a3b-q4_K_M',
    TRUE,
    TRUE,
    TRUE,
    90000,
    2,
    180,
    TRUE,
    TRUE,
    0
  ),
  (
    'deepseek-flash',
    'deepseek-flash',
    'deepseek_official',
    'DeepSeek Official',
    'DeepSeek Flash (代码与推理)',
    128000,
    90,
    480,
    0.000400,
    0.000800,
    'https://api.deepseek.com/v1',
    'openai_compatible',
    NULL,
    NULL,
    FALSE,
    FALSE,
    TRUE,
    60000,
    2,
    120,
    TRUE,
    TRUE,
    0
  ),
  (
    'Qwen/Qwen3.8-27B',
    'Qwen/Qwen3.8-27B',
    'siliconflow',
    'SiliconFlow',
    'Qwen3.8 27B (中文对话优选)',
    131072,
    93,
    260,
    0.000080,
    0.000240,
    'https://api.siliconflow.cn/v1',
    'openai_compatible',
    NULL,
    NULL,
    FALSE,
    FALSE,
    TRUE,
    60000,
    2,
    120,
    TRUE,
    TRUE,
    0
  )
ON CONFLICT (model_name) DO UPDATE SET
  upstream_model = EXCLUDED.upstream_model,
  provider_code = EXCLUDED.provider_code,
  provider_name = EXCLUDED.provider_name,
  display_name = EXCLUDED.display_name,
  context_window = EXCLUDED.context_window,
  quality_score = EXCLUDED.quality_score,
  base_url = COALESCE(public.routing_models.base_url, EXCLUDED.base_url),
  fallback_base_url = COALESCE(public.routing_models.fallback_base_url, EXCLUDED.fallback_base_url),
  fallback_upstream_model = COALESCE(public.routing_models.fallback_upstream_model, EXCLUDED.fallback_upstream_model),
  no_proxy = EXCLUDED.no_proxy,
  supports_vision = EXCLUDED.supports_vision,
  supports_stream = EXCLUDED.supports_stream,
  is_del = 0,
  updated_at = NOW();

-- 为三个真实模型配置差异化能力矩阵评分，实现三阶段智能路由自动切换：
-- 1) 图片/多模态 (vision) -> qwen4-35b-a3b-mtp (vision=10, 唯一支持视觉的实时模型)
-- 2) 代码/推理 (coding / reasoning) -> deepseek-flash (coding=10, reasoning=10)
-- 3) 通用中文对话/文案 (chinese_optimization / chat) -> Qwen/Qwen3.8-27B (chinese_optimization=10, chat=10 + Stage 3 综合最优)
INSERT INTO public.model_capabilities (model_name, capability, score) VALUES
  ('qwen4-35b-a3b-mtp', 'vision', 10),
  ('qwen4-35b-a3b-mtp', 'audio', 0),
  ('qwen4-35b-a3b-mtp', 'function_calling', 8),
  ('qwen4-35b-a3b-mtp', 'structured_output', 9),
  ('qwen4-35b-a3b-mtp', 'coding', 6),
  ('qwen4-35b-a3b-mtp', 'reasoning', 6),
  ('qwen4-35b-a3b-mtp', 'long_doc', 10),
  ('qwen4-35b-a3b-mtp', 'chat', 9),
  ('qwen4-35b-a3b-mtp', 'chinese_optimization', 9),

  ('deepseek-flash', 'vision', 0),
  ('deepseek-flash', 'audio', 0),
  ('deepseek-flash', 'function_calling', 9),
  ('deepseek-flash', 'structured_output', 9),
  ('deepseek-flash', 'coding', 10),
  ('deepseek-flash', 'reasoning', 10),
  ('deepseek-flash', 'long_doc', 8),
  ('deepseek-flash', 'chat', 8),
  ('deepseek-flash', 'chinese_optimization', 8),

  ('Qwen/Qwen3.8-27B', 'vision', 0),
  ('Qwen/Qwen3.8-27B', 'audio', 0),
  ('Qwen/Qwen3.8-27B', 'function_calling', 8),
  ('Qwen/Qwen3.8-27B', 'structured_output', 8),
  ('Qwen/Qwen3.8-27B', 'coding', 6),
  ('Qwen/Qwen3.8-27B', 'reasoning', 6),
  ('Qwen/Qwen3.8-27B', 'long_doc', 8),
  ('Qwen/Qwen3.8-27B', 'chat', 10),
  ('Qwen/Qwen3.8-27B', 'chinese_optimization', 10)
ON CONFLICT (model_name, capability) DO UPDATE SET
  score = EXCLUDED.score,
  updated_at = NOW();

-- 更新全局权重偏好模型（将 Qwen/Qwen3.8-27B 纳入默认偏好，保证中文常规对话稳定优选）
UPDATE public.routing_weights
SET preferred_models = '["Qwen/Qwen3.8-27B","claude-sonnet-4-20250514","deepseek-v3"]'::jsonb,
    updated_at = NOW()
WHERE is_del = 0 AND team_id IS NULL AND user_id IS NULL;

-- 更新 Fallback 容灾策略，将三个真实模型纳入三层容灾链与供应商优先级
UPDATE public.smart_route_config
SET config_value = jsonb_set(
      jsonb_set(
        config_value,
        '{modelFallbacks}',
        COALESCE(config_value->'modelFallbacks', '{}'::jsonb) || '{
          "qwen4-35b-a3b-mtp": ["Qwen/Qwen3.8-27B", "deepseek-flash"],
          "deepseek-flash": ["Qwen/Qwen3.8-27B", "qwen4-35b-a3b-mtp"],
          "Qwen/Qwen3.8-27B": ["deepseek-flash", "qwen4-35b-a3b-mtp"]
        }'::jsonb
      ),
      '{providerPriority}',
      '["atlas_qwen4","deepseek_official","siliconflow","anthropic","openai","google","deepseek","xai"]'::jsonb
    ),
    updated_at = NOW()
WHERE config_key = 'fallback_policy';
