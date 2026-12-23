import type {
  FallbackPolicyConfig,
  FallbackResult,
  FallbackStepTrace,
  RoutingModel,
} from '@aidemo/shared';
import { isModelAvailable } from './stage2.js';

export const DEFAULT_FALLBACK_POLICY: FallbackPolicyConfig = {
  enabled: true,
  maxRetries: 3,
  modelFallbacks: {
    'claude-sonnet-4-20250514': ['gpt-4o', 'gemini-2.5-pro', 'deepseek-v3'],
    'gpt-4o': ['claude-sonnet-4-20250514', 'gemini-2.5-pro', 'gpt-4o-mini'],
    'gemini-2.5-pro': ['claude-sonnet-4-20250514', 'gpt-4o', 'deepseek-v3'],
    'deepseek-v3': ['gpt-4o-mini', 'grok-3-mini', 'gpt-4o'],
    'gpt-4o-mini': ['deepseek-v3', 'grok-3-mini'],
    'grok-3-mini': ['gpt-4o-mini', 'deepseek-v3'],
  },
  providerPriority: ['anthropic', 'openai', 'google', 'deepseek', 'xai'],
  globalDefaultModel: 'gpt-4o-mini',
  unhealthyModels: [],
  unhealthyProviders: [],
};

export function executeThreeTierFallback(params: {
  readonly primaryModel: string | null;
  readonly reason: string;
  readonly models: readonly RoutingModel[];
  readonly policy: FallbackPolicyConfig;
  readonly simulatedFailedModels?: readonly string[];
  readonly simulatedFailedProviders?: readonly string[];
}): FallbackResult {
  const modelMap = new Map(params.models.map((m) => [m.modelName, m]));
  const primaryModelObj = params.primaryModel ? modelMap.get(params.primaryModel) : undefined;
  const steps: FallbackStepTrace[] = [];

  const checkHealthy = (m: RoutingModel): boolean =>
    isModelAvailable(
      m,
      params.policy,
      params.simulatedFailedModels,
      params.simulatedFailedProviders,
    ).available;

  // Tier 1: Model-level fallback
  const tier1Attempted: string[] = [];
  if (params.primaryModel) {
    const candidates = params.policy.modelFallbacks[params.primaryModel] ?? [];
    for (const candidateName of candidates) {
      tier1Attempted.push(candidateName);
      const candidate = modelMap.get(candidateName);
      if (candidate && checkHealthy(candidate)) {
        steps.push({
          tier: 1,
          tierName: 'model_level',
          attempted: tier1Attempted,
          selectedModel: candidate.modelName,
          reason: `Tier 1 模型级降级命中 ${candidate.modelName}`,
        });
        return {
          triggered: true,
          tier: 1,
          selectedModel: candidate.modelName,
          selectedProvider: candidate.providerCode,
          reason: `${params.reason} → Tier 1 模型级降级至 ${candidate.modelName}`,
          steps,
        };
      }
    }
  }
  steps.push({
    tier: 1,
    tierName: 'model_level',
    attempted: tier1Attempted,
    selectedModel: null,
    reason: 'Tier 1 模型级备选均不可用或未配置',
  });

  // Tier 2: Provider-level fallback (switch to another healthy provider)
  const tier2Attempted: string[] = [];
  const failedProvider = primaryModelObj?.providerCode;
  for (const providerCode of params.policy.providerPriority) {
    if (providerCode === failedProvider) {
      continue;
    }
    tier2Attempted.push(providerCode);
    const providerModels = params.models
      .filter((m) => m.providerCode === providerCode && checkHealthy(m))
      .sort((a, b) => b.qualityScore - a.qualityScore);

    const best = providerModels[0];
    if (best) {
      steps.push({
        tier: 2,
        tierName: 'provider_level',
        attempted: tier2Attempted,
        selectedModel: best.modelName,
        reason: `Tier 2 供应商级切换至 ${providerCode}/${best.modelName}`,
      });
      return {
        triggered: true,
        tier: 2,
        selectedModel: best.modelName,
        selectedProvider: best.providerCode,
        reason: `${params.reason} → Tier 2 供应商级降级至 ${best.providerCode}/${best.modelName}`,
        steps,
      };
    }
  }
  steps.push({
    tier: 2,
    tierName: 'provider_level',
    attempted: tier2Attempted,
    selectedModel: null,
    reason: 'Tier 2 备选供应商均不可用',
  });

  // Tier 3: Global guaranteed default model
  const globalModel =
    modelMap.get(params.policy.globalDefaultModel) ??
    params.models[0] ?? {
      modelName: params.policy.globalDefaultModel,
      providerCode: 'openai',
    };

  steps.push({
    tier: 3,
    tierName: 'global_default',
    attempted: [globalModel.modelName],
    selectedModel: globalModel.modelName,
    reason: `Tier 3 全局保底模型 ${globalModel.modelName} 接管流量`,
  });

  return {
    triggered: true,
    tier: 3,
    selectedModel: globalModel.modelName,
    selectedProvider: globalModel.providerCode,
    reason: `${params.reason} → Tier 3 全局保底至 ${globalModel.modelName}`,
    steps,
  };
}
