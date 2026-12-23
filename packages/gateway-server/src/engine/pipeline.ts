import { performance } from 'node:perf_hooks';
import {
  AUDIT_HEADERS,
  type ChatMessage,
  type RoutingDecision,
  type RoutingRequestContext,
} from '@aidemo/shared';
import type { GatewayDb } from '../db/client.js';
import { routingAuditLogs } from '../db/schema.js';
import type { SmartRouteSnapshot } from './cache.js';
import { executeThreeTierFallback } from './fallback.js';
import { evaluateStage1 } from './stage1.js';
import { evaluateStage2, isModelAvailable } from './stage2.js';
import { evaluateStage3 } from './stage3.js';

export function estimateTokensFromMessages(messages: readonly ChatMessage[]): number {
  let chars = 0;
  for (const m of messages) {
    if (typeof m.content === 'string') {
      chars += m.content.length;
    } else {
      for (const b of m.content) {
        chars += (b.text?.length ?? 0) + (b.type.includes('image') ? 1000 : 0);
      }
    }
  }
  return Math.max(16, Math.ceil(chars / 2.2));
}

function buildAuditHeaders(decision: Omit<RoutingDecision, 'headers'>): Record<string, string> {
  const headers: Record<string, string> = {
    [AUDIT_HEADERS.TRACE_ID]: decision.traceId,
    [AUDIT_HEADERS.STAGE]: decision.stage,
    [AUDIT_HEADERS.LATENCY_MS]: decision.totalLatencyMs.toFixed(3),
  };
  if (decision.selectedModel) {
    headers[AUDIT_HEADERS.MODEL] = decision.selectedModel;
  }
  if (decision.selectedProvider) {
    headers[AUDIT_HEADERS.PROVIDER] = decision.selectedProvider;
  }
  if (decision.matchedRuleName) {
    headers[AUDIT_HEADERS.RULE] = encodeURIComponent(decision.matchedRuleName);
  }
  if (decision.fallbackTier !== null) {
    headers[AUDIT_HEADERS.FALLBACK_TIER] = String(decision.fallbackTier);
  }
  if (decision.score !== null) {
    headers[AUDIT_HEADERS.SCORE] = String(decision.score);
  }
  if (decision.cacheOnly) {
    headers[AUDIT_HEADERS.CACHE_ONLY] = 'true';
  }
  return headers;
}

export function runSmartRoutePipeline(
  snapshot: SmartRouteSnapshot,
  ctx: RoutingRequestContext,
  randomFn?: () => number,
): RoutingDecision {
  const start = performance.now();
  const modelMap = new Map(snapshot.models.map((m) => [m.modelName, m]));

  // Feature flag / explicit model bypass check
  const explicitModel =
    ctx.requestedModel && ctx.requestedModel.trim() !== '' && ctx.requestedModel !== 'auto'
      ? ctx.requestedModel.trim()
      : null;

  if (
    explicitModel &&
    (!snapshot.featureFlags.enabled || snapshot.featureFlags.allowExplicitModelBypass)
  ) {
    const modelObj = modelMap.get(explicitModel);
    if (
      modelObj &&
      isModelAvailable(
        modelObj,
        snapshot.fallbackPolicy,
        ctx.simulatedFailedModels,
        ctx.simulatedFailedProviders,
      ).available
    ) {
      const base: Omit<RoutingDecision, 'headers'> = {
        traceId: ctx.traceId,
        stage: 'explicit_bypass',
        rejected: false,
        rejectMessage: null,
        cacheOnly: false,
        selectedModel: modelObj.modelName,
        selectedProvider: modelObj.providerCode,
        matchedRuleName: null,
        fallbackTier: null,
        score: null,
        totalLatencyMs: Number((performance.now() - start).toFixed(3)),
        stage1: {
          matched: false,
          ruleId: null,
          ruleName: null,
          action: null,
          targetModel: null,
          rejectMessage: null,
          evaluatedRules: 0,
          latencyMs: 0,
        },
        stage2: null,
        stage3: null,
        fallback: null,
      };
      return { ...base, headers: buildAuditHeaders(base) };
    }
    if (modelObj && snapshot.fallbackPolicy.enabled) {
      const fb = executeThreeTierFallback({
        primaryModel: explicitModel,
        reason: `显式指定模型 ${explicitModel} 不可用`,
        models: snapshot.models,
        policy: snapshot.fallbackPolicy,
        simulatedFailedModels: ctx.simulatedFailedModels,
        simulatedFailedProviders: ctx.simulatedFailedProviders,
      });
      const base: Omit<RoutingDecision, 'headers'> = {
        traceId: ctx.traceId,
        stage: 'fallback',
        rejected: false,
        rejectMessage: null,
        cacheOnly: false,
        selectedModel: fb.selectedModel,
        selectedProvider: fb.selectedProvider,
        matchedRuleName: null,
        fallbackTier: fb.tier,
        score: null,
        totalLatencyMs: Number((performance.now() - start).toFixed(3)),
        stage1: {
          matched: false,
          ruleId: null,
          ruleName: null,
          action: null,
          targetModel: null,
          rejectMessage: null,
          evaluatedRules: 0,
          latencyMs: 0,
        },
        stage2: null,
        stage3: null,
        fallback: fb,
      };
      return { ...base, headers: buildAuditHeaders(base) };
    }
  }

  // Stage 1: Hard Rule Fast Path (< 1ms)
  const stage1 = evaluateStage1(snapshot.compiledRules, ctx);
  if (stage1.matched) {
    if (stage1.action === 'reject') {
      const base: Omit<RoutingDecision, 'headers'> = {
        traceId: ctx.traceId,
        stage: 'stage1_hard_rule',
        rejected: true,
        rejectMessage: stage1.rejectMessage ?? '请求被硬规则策略拦截',
        cacheOnly: false,
        selectedModel: null,
        selectedProvider: null,
        matchedRuleName: stage1.ruleName,
        fallbackTier: null,
        score: null,
        totalLatencyMs: Number((performance.now() - start).toFixed(3)),
        stage1,
        stage2: null,
        stage3: null,
        fallback: null,
      };
      return { ...base, headers: buildAuditHeaders(base) };
    }

    if (stage1.action === 'fallback') {
      const fb = executeThreeTierFallback({
        primaryModel: stage1.targetModel,
        reason: `硬规则「${stage1.ruleName ?? ''}」触发容灾路由`,
        models: snapshot.models,
        policy: snapshot.fallbackPolicy,
        simulatedFailedModels: ctx.simulatedFailedModels,
        simulatedFailedProviders: ctx.simulatedFailedProviders,
      });
      const base: Omit<RoutingDecision, 'headers'> = {
        traceId: ctx.traceId,
        stage: 'fallback',
        rejected: false,
        rejectMessage: null,
        cacheOnly: false,
        selectedModel: fb.selectedModel,
        selectedProvider: fb.selectedProvider,
        matchedRuleName: stage1.ruleName,
        fallbackTier: fb.tier,
        score: null,
        totalLatencyMs: Number((performance.now() - start).toFixed(3)),
        stage1,
        stage2: null,
        stage3: null,
        fallback: fb,
      };
      return { ...base, headers: buildAuditHeaders(base) };
    }

    if (stage1.action === 'route' || stage1.action === 'cache_only') {
      const targetName = stage1.targetModel ?? snapshot.fallbackPolicy.globalDefaultModel;
      const targetModel = modelMap.get(targetName);
      if (
        targetModel &&
        isModelAvailable(
          targetModel,
          snapshot.fallbackPolicy,
          ctx.simulatedFailedModels,
          ctx.simulatedFailedProviders,
        ).available
      ) {
        const base: Omit<RoutingDecision, 'headers'> = {
          traceId: ctx.traceId,
          stage: 'stage1_hard_rule',
          rejected: false,
          rejectMessage: null,
          cacheOnly: stage1.action === 'cache_only',
          selectedModel: targetModel.modelName,
          selectedProvider: targetModel.providerCode,
          matchedRuleName: stage1.ruleName,
          fallbackTier: null,
          score: null,
          totalLatencyMs: Number((performance.now() - start).toFixed(3)),
          stage1,
          stage2: null,
          stage3: null,
          fallback: null,
        };
        return { ...base, headers: buildAuditHeaders(base) };
      }

      const fb = executeThreeTierFallback({
        primaryModel: targetName,
        reason: `硬规则目标模型 ${targetName} 不可用`,
        models: snapshot.models,
        policy: snapshot.fallbackPolicy,
        simulatedFailedModels: ctx.simulatedFailedModels,
        simulatedFailedProviders: ctx.simulatedFailedProviders,
      });
      const base: Omit<RoutingDecision, 'headers'> = {
        traceId: ctx.traceId,
        stage: 'fallback',
        rejected: false,
        rejectMessage: null,
        cacheOnly: stage1.action === 'cache_only',
        selectedModel: fb.selectedModel,
        selectedProvider: fb.selectedProvider,
        matchedRuleName: stage1.ruleName,
        fallbackTier: fb.tier,
        score: null,
        totalLatencyMs: Number((performance.now() - start).toFixed(3)),
        stage1,
        stage2: null,
        stage3: null,
        fallback: fb,
      };
      return { ...base, headers: buildAuditHeaders(base) };
    }
  }

  // Stage 2: Task Classification + Capability Matrix Filtering (< 5ms)
  const stage2 = evaluateStage2({
    ctx,
    models: snapshot.models,
    capabilityScores: snapshot.capabilityScores,
    threshold: snapshot.threshold,
    classifierConfig: snapshot.classifierConfig,
    fallbackPolicy: snapshot.fallbackPolicy,
  });

  if (stage2.candidates.length === 0) {
    const fb = executeThreeTierFallback({
      primaryModel: null,
      reason: `Stage 2 能力过滤后无候选模型 (${stage2.detectedCapabilities.join(', ')})`,
      models: snapshot.models,
      policy: snapshot.fallbackPolicy,
      simulatedFailedModels: ctx.simulatedFailedModels,
      simulatedFailedProviders: ctx.simulatedFailedProviders,
    });
    const base: Omit<RoutingDecision, 'headers'> = {
      traceId: ctx.traceId,
      stage: 'fallback',
      rejected: false,
      rejectMessage: null,
      cacheOnly: false,
      selectedModel: fb.selectedModel,
      selectedProvider: fb.selectedProvider,
      matchedRuleName: null,
      fallbackTier: fb.tier,
      score: null,
      totalLatencyMs: Number((performance.now() - start).toFixed(3)),
      stage1,
      stage2,
      stage3: null,
      fallback: fb,
    };
    return { ...base, headers: buildAuditHeaders(base) };
  }

  // Stage 3: Dynamic Multi-Dimensional Scoring (< 3ms)
  const stage3 = evaluateStage3({
    ctx,
    candidates: stage2.candidates,
    weights: snapshot.weights,
    threshold: snapshot.threshold,
    randomFn,
  })!;

  const base: Omit<RoutingDecision, 'headers'> = {
    traceId: ctx.traceId,
    stage: 'stage3_scoring',
    rejected: false,
    rejectMessage: null,
    cacheOnly: false,
    selectedModel: stage3.selectedModel,
    selectedProvider: stage3.selectedProvider,
    matchedRuleName: null,
    fallbackTier: null,
    score: stage3.selectedScore,
    totalLatencyMs: Number((performance.now() - start).toFixed(3)),
    stage1,
    stage2,
    stage3,
    fallback: null,
  };
  return { ...base, headers: buildAuditHeaders(base) };
}

export async function recordAuditLog(
  db: GatewayDb,
  ctx: RoutingRequestContext,
  decision: RoutingDecision,
): Promise<void> {
  await db.insert(routingAuditLogs).values({
    traceId: decision.traceId,
    requestedModel: ctx.requestedModel ?? 'auto',
    selectedModel: decision.selectedModel,
    selectedProvider: decision.selectedProvider,
    decisionStage: decision.stage,
    matchedRuleName: decision.matchedRuleName,
    fallbackTier: decision.fallbackTier,
    latencyMs: decision.totalLatencyMs,
    teamId: ctx.teamId ?? null,
    userId: ctx.userId ?? null,
    detectedCapabilities: [...(decision.stage2?.detectedCapabilities ?? [])],
    rejected: decision.rejected,
  });
}
