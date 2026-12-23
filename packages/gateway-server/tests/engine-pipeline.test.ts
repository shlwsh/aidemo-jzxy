import { describe, expect, it } from 'vitest';
import type { RoutingModel, RoutingRequestContext, RoutingWeightConfig } from '@aidemo/shared';
import { classifyTaskCapabilities, DEFAULT_CLASSIFIER_CONFIG } from '../src/engine/classifier.js';
import { DEFAULT_FALLBACK_POLICY, executeThreeTierFallback } from '../src/engine/fallback.js';
import { runSmartRoutePipeline } from '../src/engine/pipeline.js';
import { compileRules } from '../src/engine/stage1.js';
import { evaluateStage2 } from '../src/engine/stage2.js';
import { evaluateStage3 } from '../src/engine/stage3.js';
import type { SmartRouteSnapshot } from '../src/engine/cache.js';

const MODELS: readonly RoutingModel[] = [
  {
    modelName: 'claude-sonnet-4-20250514',
    providerCode: 'anthropic',
    providerName: 'Anthropic',
    displayName: 'Claude Sonnet 4',
    contextWindow: 200000,
    qualityScore: 92,
    avgLatencyMs: 650,
    inputPricePer1k: 0.003,
    outputPricePer1k: 0.015,
    isHealthy: true,
    isActive: true,
  },
  {
    modelName: 'gpt-4o',
    providerCode: 'openai',
    providerName: 'OpenAI',
    displayName: 'GPT-4o',
    contextWindow: 128000,
    qualityScore: 90,
    avgLatencyMs: 520,
    inputPricePer1k: 0.0025,
    outputPricePer1k: 0.01,
    isHealthy: true,
    isActive: true,
  },
  {
    modelName: 'gpt-4o-mini',
    providerCode: 'openai',
    providerName: 'OpenAI',
    displayName: 'GPT-4o Mini',
    contextWindow: 128000,
    qualityScore: 72,
    avgLatencyMs: 240,
    inputPricePer1k: 0.00015,
    outputPricePer1k: 0.0006,
    isHealthy: true,
    isActive: true,
  },
  {
    modelName: 'gemini-2.5-pro',
    providerCode: 'google',
    providerName: 'Google',
    displayName: 'Gemini 2.5 Pro',
    contextWindow: 1000000,
    qualityScore: 91,
    avgLatencyMs: 610,
    inputPricePer1k: 0.00125,
    outputPricePer1k: 0.005,
    isHealthy: true,
    isActive: true,
  },
  {
    modelName: 'deepseek-v3',
    providerCode: 'deepseek',
    providerName: 'DeepSeek',
    displayName: 'DeepSeek V3',
    contextWindow: 128000,
    qualityScore: 85,
    avgLatencyMs: 430,
    inputPricePer1k: 0.00027,
    outputPricePer1k: 0.0011,
    isHealthy: true,
    isActive: true,
  },
  {
    modelName: 'grok-3-mini',
    providerCode: 'xai',
    providerName: 'xAI',
    displayName: 'Grok 3 Mini',
    contextWindow: 128000,
    qualityScore: 70,
    avgLatencyMs: 320,
    inputPricePer1k: 0.0003,
    outputPricePer1k: 0.0005,
    isHealthy: true,
    isActive: true,
  },
];

const CAPS = new Map<string, Map<string, number>>([
  ['claude-sonnet-4-20250514', new Map([['vision', 10], ['audio', 0], ['coding', 10], ['reasoning', 9], ['long_doc', 9], ['chat', 9], ['chinese_optimization', 7], ['function_calling', 9], ['structured_output', 9]])],
  ['gpt-4o', new Map([['vision', 10], ['audio', 8], ['coding', 9], ['reasoning', 8], ['long_doc', 7], ['chat', 9], ['chinese_optimization', 6], ['function_calling', 10], ['structured_output', 10]])],
  ['gpt-4o-mini', new Map([['vision', 8], ['audio', 6], ['coding', 7], ['reasoning', 6], ['long_doc', 7], ['chat', 8], ['chinese_optimization', 5], ['function_calling', 8], ['structured_output', 8]])],
  ['gemini-2.5-pro', new Map([['vision', 9], ['audio', 9], ['coding', 9], ['reasoning', 9], ['long_doc', 10], ['chat', 9], ['chinese_optimization', 5], ['function_calling', 9], ['structured_output', 9]])],
  ['deepseek-v3', new Map([['vision', 0], ['audio', 0], ['coding', 9], ['reasoning', 8], ['long_doc', 8], ['chat', 9], ['chinese_optimization', 9], ['function_calling', 8], ['structured_output', 8]])],
  ['grok-3-mini', new Map([['vision', 0], ['audio', 0], ['coding', 7], ['reasoning', 8], ['long_doc', 7], ['chat', 8], ['chinese_optimization', 3], ['function_calling', 7], ['structured_output', 7]])],
]);

const WEIGHTS: readonly RoutingWeightConfig[] = [
  {
    id: 1,
    scope: 'global',
    teamId: null,
    userId: null,
    speedWeight: 30,
    costWeight: 40,
    qualityWeight: 20,
    preferenceWeight: 8,
    windowPenalty: 2,
    mode: 'deterministic',
    preferredModels: ['deepseek-v3'],
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
  {
    id: 2,
    scope: 'team',
    teamId: 'quality-first',
    userId: null,
    speedWeight: 5,
    costWeight: 5,
    qualityWeight: 80,
    preferenceWeight: 8,
    windowPenalty: 2,
    mode: 'deterministic',
    preferredModels: ['claude-sonnet-4-20250514'],
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
];

function makeSnapshot(): SmartRouteSnapshot {
  const rules = [
    {
      id: 1,
      name: 'VIP 客户专属路由',
      description: null,
      priority: 1,
      action: 'route' as const,
      targetModel: 'claude-sonnet-4-20250514',
      rejectMessage: null,
      conditions: { type: 'team_match' as const, value: 'VIP客户部' },
      teamId: 'VIP客户部',
      userId: null,
      scope: 'team' as const,
      isActive: true,
      isDel: 0,
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedAt: '2026-12-23T00:00:00.000Z',
    },
  ];
  return {
    version: 1,
    updatedAt: '2026-12-23T00:00:00.000Z',
    models: MODELS,
    dimensions: [],
    capabilityScores: CAPS,
    rules,
    compiledRules: compileRules(rules),
    weights: WEIGHTS,
    threshold: { globalCapabilityThreshold: 7, contextWindowWarningPct: 85 },
    fallbackPolicy: DEFAULT_FALLBACK_POLICY,
    featureFlags: {
      enabled: true,
      rolloutPercentage: 100,
      allowExplicitModelBypass: true,
      shadowMode: false,
      whitelistTeams: [],
      whitelistUsers: [],
    },
    classifierConfig: DEFAULT_CLASSIFIER_CONFIG,
  };
}

function makeCtx(overrides: Partial<RoutingRequestContext> = {}): RoutingRequestContext {
  return {
    traceId: 'trace-pipe-1',
    requestedModel: 'auto',
    messages: [{ role: 'user', content: 'hi' }],
    headers: {},
    estimatedTokens: 1000,
    sensitivityLevel: 'low',
    costBudgetUsage: 0.2,
    ...overrides,
  };
}

describe('Stage 2/3、三层 Fallback 与全链路管线测试', () => {
  it('TASK-005 分类器识别多模态、工具、JSON、代码与中文标签', () => {
    const tags = classifyTaskCapabilities(
      makeCtx({
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image_url' },
              { type: 'text', text: '请帮我分析这张架构图并用 TypeScript 重构代码' },
            ],
          },
        ],
        hasTools: true,
        requireJson: true,
        estimatedTokens: 40000,
      }),
    );
    expect(tags).toContain('vision');
    expect(tags).toContain('function_calling');
    expect(tags).toContain('structured_output');
    expect(tags).toContain('coding');
    expect(tags).toContain('long_doc');
    expect(tags).toContain('chinese_optimization');
  });

  it('TASK-006 能力过滤排除不支持视觉的模型并将候选数限制 ≤ 5', () => {
    const res = evaluateStage2({
      ctx: makeCtx({
        messages: [{ role: 'user', content: [{ type: 'image_url' }, { type: 'text', text: 'describe' }] }],
      }),
      models: MODELS,
      capabilityScores: CAPS,
      threshold: { globalCapabilityThreshold: 7, contextWindowWarningPct: 85 },
      classifierConfig: DEFAULT_CLASSIFIER_CONFIG,
      fallbackPolicy: DEFAULT_FALLBACK_POLICY,
    });
    expect(res.candidates.length).toBeLessThanOrEqual(5);
    expect(res.candidates.some((c) => c.model.modelName === 'deepseek-v3')).toBe(false);
    expect(res.candidates.some((c) => c.model.modelName === 'claude-sonnet-4-20250514')).toBe(true);
  });

  it('TASK-007 Stage 3 按团队级权重覆盖全局权重并支持 deterministic 与 weighted_roulette', () => {
    const s2 = evaluateStage2({
      ctx: makeCtx({ messages: [{ role: 'user', content: '请用 TypeScript 写一段代码' }] }),
      models: MODELS,
      capabilityScores: CAPS,
      threshold: { globalCapabilityThreshold: 7, contextWindowWarningPct: 85 },
      classifierConfig: DEFAULT_CLASSIFIER_CONFIG,
      fallbackPolicy: DEFAULT_FALLBACK_POLICY,
    });

    const globalRes = evaluateStage3({
      ctx: makeCtx(),
      candidates: s2.candidates,
      weights: WEIGHTS,
      threshold: { globalCapabilityThreshold: 7, contextWindowWarningPct: 85 },
    });
    expect(globalRes?.appliedScope).toBe('global');
    expect(globalRes?.selectedModel).toBe('deepseek-v3');

    const teamRes = evaluateStage3({
      ctx: makeCtx({ teamId: 'quality-first' }),
      candidates: s2.candidates,
      weights: WEIGHTS,
      threshold: { globalCapabilityThreshold: 7, contextWindowWarningPct: 85 },
    });
    expect(teamRes?.appliedScope).toBe('team');
    expect(teamRes?.selectedModel).toBe('claude-sonnet-4-20250514');
  });

  it('TASK-008 三层 Fallback 逐层降级：Tier 1 模型级 → Tier 2 供应商级 → Tier 3 全局保底', () => {
    // Tier 1: claude fails -> gpt-4o
    const t1 = executeThreeTierFallback({
      primaryModel: 'claude-sonnet-4-20250514',
      reason: 'primary failed',
      models: MODELS,
      policy: DEFAULT_FALLBACK_POLICY,
      simulatedFailedModels: ['claude-sonnet-4-20250514'],
    });
    expect(t1.tier).toBe(1);
    expect(t1.selectedModel).toBe('gpt-4o');

    // Tier 2: all claude's Tier 1 fallbacks fail -> xai provider takes over
    const t2 = executeThreeTierFallback({
      primaryModel: 'claude-sonnet-4-20250514',
      reason: 'tier1 exhausted',
      models: MODELS,
      policy: DEFAULT_FALLBACK_POLICY,
      simulatedFailedModels: ['claude-sonnet-4-20250514', 'gpt-4o', 'gemini-2.5-pro', 'deepseek-v3'],
      simulatedFailedProviders: ['openai', 'google', 'deepseek'],
    });
    expect(t2.tier).toBe(2);
    expect(t2.selectedProvider).toBe('xai');

    // Tier 3: all providers marked failed -> global default rescues
    const t3 = executeThreeTierFallback({
      primaryModel: 'claude-sonnet-4-20250514',
      reason: 'all down',
      models: MODELS,
      policy: DEFAULT_FALLBACK_POLICY,
      simulatedFailedProviders: ['anthropic', 'openai', 'google', 'deepseek', 'xai'],
    });
    expect(t3.tier).toBe(3);
    expect(t3.selectedModel).toBe('gpt-4o-mini');
  });

  it('TASK-009 全链路管线在 10ms 内返回完整决策与 X-Smart-Route-* 审计响应头', () => {
    const snap = makeSnapshot();
    const vipDecision = runSmartRoutePipeline(snap, makeCtx({ teamId: 'VIP客户部' }));
    expect(vipDecision.stage).toBe('stage1_hard_rule');
    expect(vipDecision.selectedModel).toBe('claude-sonnet-4-20250514');
    expect(vipDecision.totalLatencyMs).toBeLessThan(10);
    expect(vipDecision.headers['x-smart-route-stage']).toBe('stage1_hard_rule');
    expect(vipDecision.headers['x-smart-route-model']).toBe('claude-sonnet-4-20250514');

    const autoDecision = runSmartRoutePipeline(
      snap,
      makeCtx({ messages: [{ role: 'user', content: '请用 TypeScript 写一个归并排序算法' }] }),
    );
    expect(autoDecision.stage).toBe('stage3_scoring');
    expect(autoDecision.totalLatencyMs).toBeLessThan(10);
    expect(autoDecision.headers['x-smart-route-score']).toBeDefined();
  });
});
