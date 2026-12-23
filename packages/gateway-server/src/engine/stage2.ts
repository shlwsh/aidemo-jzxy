import { performance } from 'node:perf_hooks';
import type {
  ClassifierConfig,
  FallbackPolicyConfig,
  MatrixThresholdConfig,
  RoutingModel,
  RoutingRequestContext,
  Stage2Candidate,
  Stage2Result,
} from '@aidemo/shared';
import { classifyTaskCapabilities } from './classifier.js';

const MAX_STAGE2_CANDIDATES = 5;

export function isModelAvailable(
  model: RoutingModel,
  fallbackPolicy: FallbackPolicyConfig,
  simulatedFailedModels?: readonly string[],
  simulatedFailedProviders?: readonly string[],
): { readonly available: boolean; readonly reason?: string } {
  if (!model.isActive) {
    return { available: false, reason: '模型已停用' };
  }
  if (!model.isHealthy) {
    return { available: false, reason: '模型标记为不健康' };
  }
  if (
    fallbackPolicy.unhealthyModels.includes(model.modelName) ||
    simulatedFailedModels?.includes(model.modelName)
  ) {
    return { available: false, reason: '模型熔断或模拟故障' };
  }
  if (
    fallbackPolicy.unhealthyProviders.includes(model.providerCode) ||
    simulatedFailedProviders?.includes(model.providerCode)
  ) {
    return { available: false, reason: `供应商 ${model.providerCode} 不可用` };
  }
  return { available: true };
}

export function evaluateStage2(params: {
  readonly ctx: RoutingRequestContext;
  readonly models: readonly RoutingModel[];
  readonly capabilityScores: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly threshold: MatrixThresholdConfig;
  readonly classifierConfig: ClassifierConfig;
  readonly fallbackPolicy: FallbackPolicyConfig;
}): Stage2Result {
  const start = performance.now();
  const detectedCapabilities = classifyTaskCapabilities(params.ctx, params.classifierConfig);
  const candidates: Stage2Candidate[] = [];
  const filteredOut: { readonly modelName: string; readonly reason: string }[] = [];

  for (const model of params.models) {
    const avail = isModelAvailable(
      model,
      params.fallbackPolicy,
      params.ctx.simulatedFailedModels,
      params.ctx.simulatedFailedProviders,
    );
    if (!avail.available) {
      filteredOut.push({ modelName: model.modelName, reason: avail.reason ?? '不可用' });
      continue;
    }

    if (params.ctx.estimatedTokens > model.contextWindow) {
      filteredOut.push({
        modelName: model.modelName,
        reason: `Token(${params.ctx.estimatedTokens}) 超出上下文窗口(${model.contextWindow})`,
      });
      continue;
    }

    const modelCaps = params.capabilityScores.get(model.modelName);
    const matchedScores: Record<string, number> = {};
    let failedCap: { readonly cap: string; readonly score: number } | null = null;
    let scoreSum = 0;

    for (const cap of detectedCapabilities) {
      const score = modelCaps?.get(cap) ?? 0;
      matchedScores[cap] = score;
      scoreSum += score;
      if (score < params.threshold.globalCapabilityThreshold) {
        failedCap = { cap, score };
        break;
      }
    }

    if (failedCap) {
      filteredOut.push({
        modelName: model.modelName,
        reason: `能力 ${failedCap.cap} 评分 ${failedCap.score} 低于阈值 ${params.threshold.globalCapabilityThreshold}`,
      });
      continue;
    }

    const avgCapScore = scoreSum / detectedCapabilities.length;
    const capabilityMatchScore = Number((avgCapScore * 7 + model.qualityScore * 0.3).toFixed(2));
    const windowOccupancyPct = Number(
      ((params.ctx.estimatedTokens / model.contextWindow) * 100).toFixed(2),
    );
    const windowWarning = windowOccupancyPct >= params.threshold.contextWindowWarningPct;

    candidates.push({
      model,
      capabilityMatchScore,
      windowOccupancyPct,
      windowWarning,
      matchedScores,
    });
  }

  candidates.sort(
    (a, b) =>
      b.capabilityMatchScore - a.capabilityMatchScore ||
      b.model.qualityScore - a.model.qualityScore ||
      a.model.modelName.localeCompare(b.model.modelName),
  );

  const narrowed = candidates.slice(0, MAX_STAGE2_CANDIDATES);
  for (const dropped of candidates.slice(MAX_STAGE2_CANDIDATES)) {
    filteredOut.push({
      modelName: dropped.model.modelName,
      reason: `超出 Stage 2 候选上限 (${MAX_STAGE2_CANDIDATES})`,
    });
  }

  return {
    detectedCapabilities,
    candidates: narrowed,
    filteredOut,
    latencyMs: Number((performance.now() - start).toFixed(3)),
  };
}
