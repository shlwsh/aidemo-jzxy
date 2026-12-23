-- 智能路由系统初始化迁移脚本 (PostgreSQL 15+)
-- 对齐原始 ai_skills_test_20261223.dump 表结构，并补齐模型元数据、能力维度与审计日志表

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'rule_action') THEN
    CREATE TYPE public.rule_action AS ENUM ('route', 'reject', 'fallback', 'cache_only');
  END IF;
END
$$;

-- 1. 已接入模型元数据表
CREATE TABLE IF NOT EXISTS public.routing_models (
  model_name VARCHAR(255) PRIMARY KEY,
  provider_code VARCHAR(64) NOT NULL,
  provider_name VARCHAR(128) NOT NULL,
  display_name VARCHAR(255) NOT NULL,
  context_window INTEGER NOT NULL CHECK (context_window > 0),
  quality_score SMALLINT NOT NULL DEFAULT 80 CHECK (quality_score BETWEEN 0 AND 100),
  avg_latency_ms INTEGER NOT NULL DEFAULT 800 CHECK (avg_latency_ms > 0),
  input_price_per_1k NUMERIC(12, 6) NOT NULL DEFAULT 0.001 CHECK (input_price_per_1k >= 0),
  output_price_per_1k NUMERIC(12, 6) NOT NULL DEFAULT 0.003 CHECK (output_price_per_1k >= 0),
  is_healthy BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_del SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Stage 1 硬规则表
CREATE TABLE IF NOT EXISTS public.routing_rules (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  priority INTEGER NOT NULL DEFAULT 999,
  action public.rule_action NOT NULL DEFAULT 'route'::public.rule_action,
  target_model TEXT,
  reject_message TEXT,
  conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
  team_id TEXT,
  user_id TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_del SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_routing_rules_active_prio ON public.routing_rules (is_del, is_active, priority);

-- 3. 能力维度定义表
CREATE TABLE IF NOT EXISTS public.capability_dimensions (
  code VARCHAR(64) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  is_builtin BOOLEAN NOT NULL DEFAULT FALSE,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 100,
  is_del SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Stage 2 模型能力矩阵评分表
CREATE TABLE IF NOT EXISTS public.model_capabilities (
  model_name VARCHAR(255) NOT NULL REFERENCES public.routing_models(model_name),
  capability VARCHAR(64) NOT NULL REFERENCES public.capability_dimensions(code),
  score SMALLINT NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 10),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (model_name, capability)
);
CREATE INDEX IF NOT EXISTS idx_model_capabilities_cap ON public.model_capabilities (capability, score DESC);

-- 5. Stage 3 动态多维评分权重表
CREATE TABLE IF NOT EXISTS public.routing_weights (
  id BIGSERIAL PRIMARY KEY,
  team_id TEXT,
  user_id TEXT,
  cost_weight SMALLINT NOT NULL DEFAULT 40 CHECK (cost_weight BETWEEN 0 AND 100),
  speed_weight SMALLINT NOT NULL DEFAULT 30 CHECK (speed_weight BETWEEN 0 AND 100),
  quality_weight SMALLINT NOT NULL DEFAULT 20 CHECK (quality_weight BETWEEN 0 AND 100),
  preference_weight SMALLINT NOT NULL DEFAULT 8 CHECK (preference_weight BETWEEN 0 AND 100),
  window_penalty SMALLINT NOT NULL DEFAULT 2 CHECK (window_penalty BETWEEN 0 AND 100),
  mode TEXT NOT NULL DEFAULT 'weighted_roulette' CHECK (mode IN ('deterministic', 'weighted_roulette')),
  preferred_models JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_del SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_rw_sum_100 CHECK ((cost_weight + speed_weight + quality_weight + preference_weight + window_penalty) = 100)
);
CREATE INDEX IF NOT EXISTS idx_routing_weights_scope ON public.routing_weights (is_del, team_id, user_id);

-- 6. 智能路由全局键值配置表（过滤阈值、三层 Fallback 策略）
CREATE TABLE IF NOT EXISTS public.smart_route_config (
  config_key TEXT PRIMARY KEY,
  config_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. 特性开关表
CREATE TABLE IF NOT EXISTS public.routing_feature_flags (
  id BIGSERIAL PRIMARY KEY,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_del SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. 任务分类器配置表
CREATE TABLE IF NOT EXISTS public.routing_classifier_config (
  id BIGSERIAL PRIMARY KEY,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_del SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. 路由审计日志表
CREATE TABLE IF NOT EXISTS public.routing_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  trace_id VARCHAR(64) NOT NULL,
  requested_model VARCHAR(255),
  selected_model VARCHAR(255),
  selected_provider VARCHAR(64),
  decision_stage VARCHAR(32) NOT NULL,
  matched_rule_name TEXT,
  fallback_tier SMALLINT,
  latency_ms DOUBLE PRECISION NOT NULL,
  team_id TEXT,
  user_id TEXT,
  detected_capabilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  rejected BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_routing_audit_created ON public.routing_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_routing_audit_trace ON public.routing_audit_logs (trace_id);

-- ================== 初始种子数据（幂等） ==================

INSERT INTO public.routing_models (
  model_name, provider_code, provider_name, display_name, context_window,
  quality_score, avg_latency_ms, input_price_per_1k, output_price_per_1k, is_healthy, is_active
) VALUES
  ('claude-sonnet-4-20250514', 'anthropic', 'Anthropic', 'Claude Sonnet 4', 200000, 92, 650, 0.0030, 0.0150, TRUE, TRUE),
  ('gpt-4o', 'openai', 'OpenAI', 'GPT-4o', 128000, 90, 520, 0.0025, 0.0100, TRUE, TRUE),
  ('gpt-4o-mini', 'openai', 'OpenAI', 'GPT-4o Mini', 128000, 72, 240, 0.00015, 0.0006, TRUE, TRUE),
  ('gemini-2.5-pro', 'google', 'Google', 'Gemini 2.5 Pro', 1000000, 91, 610, 0.00125, 0.0050, TRUE, TRUE),
  ('deepseek-v3', 'deepseek', 'DeepSeek', 'DeepSeek V3', 128000, 85, 430, 0.00027, 0.0011, TRUE, TRUE),
  ('grok-3-mini', 'xai', 'xAI', 'Grok 3 Mini', 128000, 70, 320, 0.0003, 0.0005, TRUE, TRUE)
ON CONFLICT (model_name) DO NOTHING;

INSERT INTO public.capability_dimensions (code, label, is_builtin, description, sort_order) VALUES
  ('vision', 'vision', TRUE, '图像与多模态视觉理解', 1),
  ('audio', 'audio', TRUE, '音频与语音理解', 2),
  ('function_calling', 'function_calling', TRUE, '工具调用与函数编排', 3),
  ('structured_output', 'structured_output', TRUE, 'JSON Schema 结构化输出', 4),
  ('coding', 'coding', TRUE, '代码生成、调试与重构', 5),
  ('reasoning', 'reasoning', TRUE, '复杂逻辑与多步推理', 6),
  ('long_doc', 'long_doc', TRUE, '超长文档阅读与摘要', 7),
  ('chat', 'chat', TRUE, '通用对话与问答', 8),
  ('chinese_optimization', '中文优化', FALSE, '中文语义、术语与公文表达优化', 9)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.model_capabilities (model_name, capability, score) VALUES
  ('claude-sonnet-4-20250514', 'vision', 10),
  ('claude-sonnet-4-20250514', 'audio', 0),
  ('claude-sonnet-4-20250514', 'function_calling', 9),
  ('claude-sonnet-4-20250514', 'structured_output', 9),
  ('claude-sonnet-4-20250514', 'coding', 10),
  ('claude-sonnet-4-20250514', 'reasoning', 9),
  ('claude-sonnet-4-20250514', 'long_doc', 9),
  ('claude-sonnet-4-20250514', 'chat', 9),
  ('claude-sonnet-4-20250514', 'chinese_optimization', 7),

  ('gpt-4o', 'vision', 10),
  ('gpt-4o', 'audio', 8),
  ('gpt-4o', 'function_calling', 10),
  ('gpt-4o', 'structured_output', 10),
  ('gpt-4o', 'coding', 9),
  ('gpt-4o', 'reasoning', 8),
  ('gpt-4o', 'long_doc', 7),
  ('gpt-4o', 'chat', 9),
  ('gpt-4o', 'chinese_optimization', 6),

  ('gpt-4o-mini', 'vision', 8),
  ('gpt-4o-mini', 'audio', 6),
  ('gpt-4o-mini', 'function_calling', 8),
  ('gpt-4o-mini', 'structured_output', 8),
  ('gpt-4o-mini', 'coding', 7),
  ('gpt-4o-mini', 'reasoning', 6),
  ('gpt-4o-mini', 'long_doc', 7),
  ('gpt-4o-mini', 'chat', 8),
  ('gpt-4o-mini', 'chinese_optimization', 5),

  ('gemini-2.5-pro', 'vision', 9),
  ('gemini-2.5-pro', 'audio', 9),
  ('gemini-2.5-pro', 'function_calling', 9),
  ('gemini-2.5-pro', 'structured_output', 9),
  ('gemini-2.5-pro', 'coding', 9),
  ('gemini-2.5-pro', 'reasoning', 9),
  ('gemini-2.5-pro', 'long_doc', 10),
  ('gemini-2.5-pro', 'chat', 9),
  ('gemini-2.5-pro', 'chinese_optimization', 5),

  ('deepseek-v3', 'vision', 0),
  ('deepseek-v3', 'audio', 0),
  ('deepseek-v3', 'function_calling', 8),
  ('deepseek-v3', 'structured_output', 8),
  ('deepseek-v3', 'coding', 9),
  ('deepseek-v3', 'reasoning', 8),
  ('deepseek-v3', 'long_doc', 8),
  ('deepseek-v3', 'chat', 9),
  ('deepseek-v3', 'chinese_optimization', 9),

  ('grok-3-mini', 'vision', 0),
  ('grok-3-mini', 'audio', 0),
  ('grok-3-mini', 'function_calling', 7),
  ('grok-3-mini', 'structured_output', 7),
  ('grok-3-mini', 'coding', 7),
  ('grok-3-mini', 'reasoning', 8),
  ('grok-3-mini', 'long_doc', 7),
  ('grok-3-mini', 'chat', 8),
  ('grok-3-mini', 'chinese_optimization', 3)
ON CONFLICT (model_name, capability) DO NOTHING;

-- 仅当 routing_rules 为空时写入 6 条经典演示规则
INSERT INTO public.routing_rules (name, description, priority, action, target_model, reject_message, conditions, team_id, user_id, is_active)
SELECT * FROM (VALUES
  (
    'VIP 客户专属路由',
    'VIP 客户部优先路由至旗舰 Claude Sonnet 4',
    1,
    'route'::public.rule_action,
    'claude-sonnet-4-20250514',
    NULL,
    '{"type":"team_match","operator":"==","value":"VIP客户部"}'::jsonb,
    'VIP客户部',
    NULL,
    TRUE
  ),
  (
    '敏感内容拒答',
    '高风险与致命敏感级别请求直接拒绝',
    2,
    'reject'::public.rule_action,
    NULL,
    '请求触发敏感内容安全策略，已被网关拦截',
    '{"type":"sensitivity_level","operator":">=","value":"high_risk"}'::jsonb,
    NULL,
    NULL,
    TRUE
  ),
  (
    '超大 Token 降级',
    '超 128K Token 长上下文请求自动切换百万窗口模型',
    3,
    'route'::public.rule_action,
    'gemini-2.5-pro',
    NULL,
    '{"type":"token_estimate","operator":">","value":128000}'::jsonb,
    NULL,
    NULL,
    TRUE
  ),
  (
    '费用超限降级',
    '预算使用率达到 90% 时自动降级至高性价比模型',
    4,
    'route'::public.rule_action,
    'deepseek-v3',
    NULL,
    '{"type":"cost_threshold","operator":">=","value":0.9}'::jsonb,
    NULL,
    NULL,
    TRUE
  ),
  (
    '工作时间 JSON 输出',
    '工作日 09-18 且携带 require-json 请求头时路由至 GPT-4o',
    5,
    'route'::public.rule_action,
    'gpt-4o',
    NULL,
    '{"op":"AND","children":[{"type":"time_window","value":"weekday 09-18"},{"type":"header_match","field":"x-require-json","operator":"==","value":"true"}]}'::jsonb,
    NULL,
    'user-1001',
    FALSE
  ),
  (
    '日本地区本地化',
    '日本区域请求走容灾兜底路由策略',
    6,
    'fallback'::public.rule_action,
    NULL,
    NULL,
    '{"type":"geo_match","operator":"==","value":"JP"}'::jsonb,
    NULL,
    NULL,
    TRUE
  )
) AS seed(name, description, priority, action, target_model, reject_message, conditions, team_id, user_id, is_active)
WHERE NOT EXISTS (SELECT 1 FROM public.routing_rules WHERE is_del = 0);

-- 全局默认评分权重（速度30 成本40 质量20 偏好8 窗口惩罚2）
INSERT INTO public.routing_weights (team_id, user_id, speed_weight, cost_weight, quality_weight, preference_weight, window_penalty, mode, preferred_models)
SELECT NULL, NULL, 30, 40, 20, 8, 2, 'weighted_roulette', '["claude-sonnet-4-20250514","deepseek-v3"]'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.routing_weights WHERE is_del = 0 AND team_id IS NULL AND user_id IS NULL);

-- 全局过滤阈值与三层 Fallback 策略
INSERT INTO public.smart_route_config (config_key, config_value) VALUES
  (
    'matrix_threshold',
    '{"globalCapabilityThreshold":7,"contextWindowWarningPct":85}'::jsonb
  ),
  (
    'fallback_policy',
    '{
      "enabled": true,
      "maxRetries": 3,
      "modelFallbacks": {
        "claude-sonnet-4-20250514": ["gpt-4o", "gemini-2.5-pro", "deepseek-v3"],
        "gpt-4o": ["claude-sonnet-4-20250514", "gemini-2.5-pro", "gpt-4o-mini"],
        "gemini-2.5-pro": ["claude-sonnet-4-20250514", "gpt-4o", "deepseek-v3"],
        "deepseek-v3": ["gpt-4o-mini", "grok-3-mini", "gpt-4o"],
        "gpt-4o-mini": ["deepseek-v3", "grok-3-mini"],
        "grok-3-mini": ["gpt-4o-mini", "deepseek-v3"]
      },
      "providerPriority": ["anthropic", "openai", "google", "deepseek", "xai"],
      "globalDefaultModel": "gpt-4o-mini",
      "unhealthyModels": [],
      "unhealthyProviders": []
    }'::jsonb
  )
ON CONFLICT (config_key) DO NOTHING;

-- 特性开关默认配置
INSERT INTO public.routing_feature_flags (config)
SELECT '{
  "enabled": true,
  "rolloutPercentage": 100,
  "allowExplicitModelBypass": true,
  "shadowMode": false,
  "whitelistTeams": ["VIP客户部"],
  "whitelistUsers": []
}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.routing_feature_flags WHERE is_del = 0);

-- 分类器默认配置
INSERT INTO public.routing_classifier_config (config)
SELECT '{
  "longDocTokenThreshold": 32000,
  "chineseRatioThreshold": 0.3,
  "codingKeywords": ["code", "typescript", "javascript", "python", "sql", "bug", "refactor", "function", "算法", "代码", "重构", "报错", "编译"],
  "reasoningKeywords": ["prove", "analyze", "architecture", "step by step", "推理", "论证", "方案设计", "权衡", "根因分析"],
  "mathKeywords": ["equation", "integral", "matrix", "probability", "微积分", "矩阵", "概率", "方程"]
}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.routing_classifier_config WHERE is_del = 0);
