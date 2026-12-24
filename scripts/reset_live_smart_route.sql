-- reset_live_smart_route.sql
-- 清理历史演示/测试数据，并基于当前实际接入的 3 个真实模型重新配置智能路由：
--   1. qwen4-35b-a3b-mtp  (Atlas Qwen4 LAN + Ollama 备端点，多模态视觉 / 长文档 / 内网隐私)
--   2. deepseek-flash     (DeepSeek Official，代码生成 / 逻辑推理 / JSON 结构化)
--   3. Qwen/Qwen3.8-27B   (SiliconFlow，高性价比中文通用对话 / 预算降级)

BEGIN;

-- 1. 清除非真实接入的演示模型及临时测试模型（先删子表能力评分，再删模型表）
DELETE FROM public.model_capabilities
WHERE model_name NOT IN ('qwen4-35b-a3b-mtp', 'deepseek-flash', 'Qwen/Qwen3.8-27B');

DELETE FROM public.routing_models
WHERE model_name NOT IN ('qwen4-35b-a3b-mtp', 'deepseek-flash', 'Qwen/Qwen3.8-27B');

-- 确保 3 个真实模型状态与元数据合理
UPDATE public.routing_models
SET is_active = TRUE, is_healthy = TRUE, is_del = 0,
    circuit_state = 'closed', consecutive_failures = 0, last_error = NULL,
    updated_at = NOW()
WHERE model_name IN ('qwen4-35b-a3b-mtp', 'deepseek-flash', 'Qwen/Qwen3.8-27B');

-- 2. 重新配置 3 个真实模型的能力矩阵评分（阈值默认 7）
INSERT INTO public.model_capabilities (model_name, capability, score) VALUES
  -- qwen4-35b-a3b-mtp：唯一多模态视觉 + 长上下文 + 中文
  ('qwen4-35b-a3b-mtp', 'vision', 10),
  ('qwen4-35b-a3b-mtp', 'audio', 0),
  ('qwen4-35b-a3b-mtp', 'function_calling', 8),
  ('qwen4-35b-a3b-mtp', 'structured_output', 9),
  ('qwen4-35b-a3b-mtp', 'coding', 6),
  ('qwen4-35b-a3b-mtp', 'reasoning', 6),
  ('qwen4-35b-a3b-mtp', 'long_doc', 10),
  ('qwen4-35b-a3b-mtp', 'chat', 9),
  ('qwen4-35b-a3b-mtp', 'chinese_optimization', 9),

  -- deepseek-flash：代码开发 + 逻辑推理 + 工具/结构化输出
  ('deepseek-flash', 'vision', 0),
  ('deepseek-flash', 'audio', 0),
  ('deepseek-flash', 'function_calling', 9),
  ('deepseek-flash', 'structured_output', 9),
  ('deepseek-flash', 'coding', 10),
  ('deepseek-flash', 'reasoning', 10),
  ('deepseek-flash', 'long_doc', 8),
  ('deepseek-flash', 'chat', 8),
  ('deepseek-flash', 'chinese_optimization', 8),

  -- Qwen/Qwen3.8-27B：中文优化 + 通用对话 + 高性价比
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

-- 3. 清除全部旧演示/测试规则，重建贴合 3 个真实模型的 Stage 1 硬规则
TRUNCATE TABLE public.routing_rules RESTART IDENTITY;

INSERT INTO public.routing_rules (
  name, description, priority, action, target_model, reject_message, conditions, team_id, user_id, is_active
) VALUES
  (
    '高敏内容安全拦截',
    '高风险与致命敏感级别请求直接拒绝，防止违规内容流向外部模型',
    1,
    'reject'::public.rule_action,
    NULL,
    '请求触发高敏内容安全策略，已被智能网关拦截',
    '{"type":"sensitivity_level","operator":">=","value":"high_risk"}'::jsonb,
    NULL,
    NULL,
    TRUE
  ),
  (
    '内网隐私数据本地路由',
    '携带 x-data-privacy=local 请求头时强制路由至局域网 Atlas Qwen4，数据不出内网',
    2,
    'route'::public.rule_action,
    'qwen4-35b-a3b-mtp',
    NULL,
    '{"type":"header_match","field":"x-data-privacy","operator":"==","value":"local"}'::jsonb,
    NULL,
    NULL,
    TRUE
  ),
  (
    '超长上下文局域网优先',
    '超过 64K Token 的超长文本优先路由至 131K 窗口的本地 Qwen4 模型',
    3,
    'route'::public.rule_action,
    'qwen4-35b-a3b-mtp',
    NULL,
    '{"type":"token_estimate","operator":">","value":64000}'::jsonb,
    NULL,
    NULL,
    TRUE
  ),
  (
    '预算超限高性价比降级',
    '预算使用率达到 90% 时自动降级至低成本的 SiliconFlow Qwen3.8-27B',
    4,
    'route'::public.rule_action,
    'Qwen/Qwen3.8-27B',
    NULL,
    '{"type":"cost_threshold","operator":">=","value":0.9}'::jsonb,
    NULL,
    NULL,
    TRUE
  ),
  (
    '结构化 JSON 强制路由',
    '携带 x-require-json=true 请求头时优先路由至高稳定性 DeepSeek Flash',
    5,
    'route'::public.rule_action,
    'deepseek-flash',
    NULL,
    '{"type":"header_match","field":"x-require-json","operator":"==","value":"true"}'::jsonb,
    NULL,
    NULL,
    TRUE
  );

-- 4. 清理测试权重，重置全局五维评分权重（确定性优选模式，偏好 Qwen/Qwen3.8-27B）
TRUNCATE TABLE public.routing_weights RESTART IDENTITY;

INSERT INTO public.routing_weights (
  team_id, user_id, speed_weight, cost_weight, quality_weight, preference_weight, window_penalty, mode, preferred_models
) VALUES (
  NULL, NULL, 30, 35, 25, 8, 2, 'deterministic', '["Qwen/Qwen3.8-27B"]'::jsonb
);

-- 5. 重置全局过滤阈值与三层 Fallback 容灾策略（仅包含 3 个真实接入模型与供应商）
INSERT INTO public.smart_route_config (config_key, config_value, updated_at) VALUES
  (
    'matrix_threshold',
    '{"globalCapabilityThreshold":7,"contextWindowWarningPct":85}'::jsonb,
    NOW()
  ),
  (
    'fallback_policy',
    '{
      "enabled": true,
      "maxRetries": 3,
      "modelFallbacks": {
        "qwen4-35b-a3b-mtp": ["Qwen/Qwen3.8-27B", "deepseek-flash"],
        "deepseek-flash": ["Qwen/Qwen3.8-27B", "qwen4-35b-a3b-mtp"],
        "Qwen/Qwen3.8-27B": ["deepseek-flash", "qwen4-35b-a3b-mtp"]
      },
      "providerPriority": ["atlas_qwen4", "deepseek_official", "siliconflow"],
      "globalDefaultModel": "Qwen/Qwen3.8-27B",
      "unhealthyModels": [],
      "unhealthyProviders": []
    }'::jsonb,
    NOW()
  )
ON CONFLICT (config_key) DO UPDATE SET
  config_value = EXCLUDED.config_value,
  updated_at = NOW();

-- 6. 清理特性开关中的演示团队白名单
UPDATE public.routing_feature_flags
SET config = '{
  "enabled": true,
  "rolloutPercentage": 100,
  "allowExplicitModelBypass": true,
  "shadowMode": false,
  "whitelistTeams": [],
  "whitelistUsers": []
}'::jsonb,
    updated_at = NOW()
WHERE is_del = 0;

-- 7. 清空历史测试审计日志
TRUNCATE TABLE public.routing_audit_logs RESTART IDENTITY;

COMMIT;
