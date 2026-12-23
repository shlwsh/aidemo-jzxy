import { z } from 'zod';
import { RULE_ACTIONS, SENSITIVITY_LEVELS, WEIGHT_MODES, type ConditionNode } from './types.js';

const LeafConditionSchema = z.object({
  type: z.enum([
    'team_match',
    'user_match',
    'header_match',
    'token_estimate',
    'sensitivity_level',
    'cost_threshold',
    'time_window',
    'geo_match',
    'regex_match',
    'keyword_match',
  ]),
  operator: z.enum(['==', '!=', '>', '>=', '<', '<=', 'in', 'contains', 'regex']).optional(),
  field: z.string().min(1).optional(),
  value: z.union([z.string(), z.number(), z.array(z.string())]),
  flags: z.string().max(8).optional(),
});

function buildConditionSchema(depth: number): z.ZodType<ConditionNode> {
  if (depth >= 3) {
    return LeafConditionSchema as z.ZodType<ConditionNode>;
  }
  const next = z.lazy(() => buildConditionSchema(depth + 1));
  return z.union([
    LeafConditionSchema,
    z.object({
      op: z.enum(['AND', 'OR']),
      children: z.array(next).min(1).max(20),
    }),
    z.object({
      op: z.literal('NOT'),
      child: next,
    }),
  ]) as z.ZodType<ConditionNode>;
}

export const ConditionNodeSchema = buildConditionSchema(0);

export const CreateRuleSchema = z
  .object({
    name: z.string().trim().min(1, '规则名称不能为空').max(120, '规则名称最多 120 字符'),
    description: z.string().max(500).nullable().optional(),
    priority: z.number().int().min(1).max(9999).optional(),
    action: z.enum(RULE_ACTIONS).default('route'),
    targetModel: z.string().trim().max(255).nullable().optional(),
    rejectMessage: z.string().max(500).nullable().optional(),
    conditions: ConditionNodeSchema,
    teamId: z.string().trim().max(64).nullable().optional(),
    userId: z.string().trim().max(64).nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (val.action === 'route' && (!val.targetModel || val.targetModel.trim() === '')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetModel'],
        message: 'action 为 route 时必须指定目标模型',
      });
    }
  });

export const UpdateRuleSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(500).nullable().optional(),
    priority: z.number().int().min(1).max(9999).optional(),
    action: z.enum(RULE_ACTIONS).optional(),
    targetModel: z.string().trim().max(255).nullable().optional(),
    rejectMessage: z.string().max(500).nullable().optional(),
    conditions: ConditionNodeSchema.optional(),
    teamId: z.string().trim().max(64).nullable().optional(),
    userId: z.string().trim().max(64).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.action === 'route' && val.targetModel !== undefined && (!val.targetModel || val.targetModel.trim() === '')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetModel'],
        message: 'action 为 route 时必须指定目标模型',
      });
    }
  });

export const ReorderRulesSchema = z.object({
  ruleIds: z.array(z.number().int().positive()).min(1, '至少提供一个规则 ID'),
});

export const UpdateMatrixCellSchema = z.object({
  modelName: z.string().trim().min(1),
  capability: z.string().trim().min(1).max(64),
  score: z.number().int().min(0).max(10),
});

export const CreateDimensionSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, '维度编码不能为空')
    .max(64)
    .regex(/^[a-z0-9_]+$/, '维度编码仅允许小写字母、数字与下划线'),
  label: z.string().trim().min(1, '维度名称不能为空').max(64),
  description: z.string().max(255).nullable().optional(),
  defaultScore: z.number().int().min(0).max(10).default(5),
});

export const ImportMatrixSchema = z.object({
  entries: z
    .array(
      z.object({
        modelName: z.string().trim().min(1),
        capability: z.string().trim().min(1),
        score: z.number().int().min(0).max(10),
      }),
    )
    .min(1, '导入列表不能为空'),
});

export const UpdateThresholdSchema = z.object({
  globalCapabilityThreshold: z.number().int().min(0).max(10),
  contextWindowWarningPct: z.number().int().min(50).max(100),
});

export const UpsertWeightSchema = z
  .object({
    scope: z.enum(['global', 'team', 'user']).default('global'),
    teamId: z.string().trim().max(64).nullable().optional(),
    userId: z.string().trim().max(64).nullable().optional(),
    speedWeight: z.number().int().min(0).max(100),
    costWeight: z.number().int().min(0).max(100),
    qualityWeight: z.number().int().min(0).max(100),
    preferenceWeight: z.number().int().min(0).max(100),
    windowPenalty: z.number().int().min(0).max(100),
    mode: z.enum(WEIGHT_MODES),
    preferredModels: z.array(z.string().trim().min(1)).optional().default([]),
  })
  .superRefine((val, ctx) => {
    const sum =
      val.speedWeight +
      val.costWeight +
      val.qualityWeight +
      val.preferenceWeight +
      val.windowPenalty;
    if (sum !== 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['speedWeight'],
        message: `五维权重总和必须等于 100，当前为 ${sum}`,
      });
    }
    if (val.scope === 'team' && (!val.teamId || val.teamId.trim() === '')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['teamId'],
        message: '团队级配置必须提供 teamId',
      });
    }
    if (val.scope === 'user' && (!val.userId || val.userId.trim() === '')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['userId'],
        message: '用户级配置必须提供 userId',
      });
    }
  });

export const FallbackPolicySchema = z.object({
  enabled: z.boolean(),
  maxRetries: z.number().int().min(0).max(5),
  modelFallbacks: z.record(z.string(), z.array(z.string().min(1))),
  providerPriority: z.array(z.string().min(1)).min(1),
  globalDefaultModel: z.string().trim().min(1),
  unhealthyModels: z.array(z.string()).default([]),
  unhealthyProviders: z.array(z.string()).default([]),
});

export const FallbackTestSchema = z.object({
  primaryModel: z.string().trim().min(1),
  simulatedFailedModels: z.array(z.string()).optional().default([]),
  simulatedFailedProviders: z.array(z.string()).optional().default([]),
});

export const FeatureFlagSchema = z.object({
  enabled: z.boolean(),
  rolloutPercentage: z.number().int().min(0).max(100),
  allowExplicitModelBypass: z.boolean(),
  shadowMode: z.boolean(),
  whitelistTeams: z.array(z.string()).default([]),
  whitelistUsers: z.array(z.string()).default([]),
});

export const ClassifierConfigSchema = z.object({
  longDocTokenThreshold: z.number().int().min(1000).max(2000000),
  chineseRatioThreshold: z.number().min(0.05).max(1),
  codingKeywords: z.array(z.string().min(1)).min(1),
  reasoningKeywords: z.array(z.string().min(1)).min(1),
  mathKeywords: z.array(z.string().min(1)).min(1),
});

export const ChatMessageSchema = z.object({
  role: z.enum(['system', 'user', 'assistant', 'tool']),
  content: z.union([
    z.string(),
    z.array(
      z
        .object({
          type: z.string(),
          text: z.string().optional(),
          image_url: z
            .union([
              z.string(),
              z.object({
                url: z.string(),
                detail: z.string().optional(),
              }),
            ])
            .optional(),
        })
        .passthrough(),
    ),
  ]),
});

export const ChatCompletionRequestSchema = z.object({
  model: z.string().optional(),
  messages: z.array(ChatMessageSchema).min(1, 'messages 不能为空'),
  stream: z.boolean().optional().default(false),
  tools: z.array(z.unknown()).optional(),
  response_format: z.object({ type: z.string() }).optional(),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().positive().optional(),
  live_only: z.boolean().optional(),
});

export const SimulateRouteSchema = z.object({
  model: z.string().optional(),
  messages: z.array(ChatMessageSchema).min(1),
  teamId: z.string().optional(),
  userId: z.string().optional(),
  headers: z.record(z.string(), z.string()).optional().default({}),
  estimatedTokens: z.number().int().min(1).optional(),
  sensitivityLevel: z.enum(SENSITIVITY_LEVELS).optional().default('low'),
  costBudgetUsage: z.number().min(0).max(2).optional().default(0.2),
  geoCountry: z.string().optional(),
  hasTools: z.boolean().optional().default(false),
  requireJson: z.boolean().optional().default(false),
  simulatedFailedModels: z.array(z.string()).optional().default([]),
  simulatedFailedProviders: z.array(z.string()).optional().default([]),
  liveOnly: z.boolean().optional().default(false),
});
