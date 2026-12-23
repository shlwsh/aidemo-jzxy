import { asc, eq } from 'drizzle-orm';
import type {
  CapabilityDimension,
  ClassifierConfig,
  FallbackPolicyConfig,
  FeatureFlagConfig,
  MatrixThresholdConfig,
  RoutingModel,
  RoutingRule,
  RoutingWeightConfig,
  RuleScope,
  WeightMode,
} from '@aidemo/shared';
import type { GatewayDb } from '../db/client.js';
import {
  capabilityDimensions,
  modelCapabilities,
  routingClassifierConfig,
  routingFeatureFlags,
  routingModels,
  routingRules,
  routingWeights,
  smartRouteConfig,
} from '../db/schema.js';
import { DEFAULT_CLASSIFIER_CONFIG } from './classifier.js';
import { DEFAULT_FALLBACK_POLICY } from './fallback.js';
import { compileRules, type CompiledRule } from './stage1.js';

export const DEFAULT_THRESHOLD: MatrixThresholdConfig = {
  globalCapabilityThreshold: 7,
  contextWindowWarningPct: 85,
};

export const DEFAULT_FEATURE_FLAGS: FeatureFlagConfig = {
  enabled: true,
  rolloutPercentage: 100,
  allowExplicitModelBypass: true,
  shadowMode: false,
  whitelistTeams: [],
  whitelistUsers: [],
};

export interface SmartRouteSnapshot {
  readonly version: number;
  readonly updatedAt: string;
  readonly models: readonly RoutingModel[];
  readonly dimensions: readonly CapabilityDimension[];
  readonly capabilityScores: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly rules: readonly RoutingRule[];
  readonly compiledRules: readonly CompiledRule[];
  readonly weights: readonly RoutingWeightConfig[];
  readonly threshold: MatrixThresholdConfig;
  readonly fallbackPolicy: FallbackPolicyConfig;
  readonly featureFlags: FeatureFlagConfig;
  readonly classifierConfig: ClassifierConfig;
}

function maskSecret(raw: string | null): string | null {
  if (!raw || raw.trim() === '') return null;
  const trimmed = raw.trim();
  if (trimmed.length <= 6) {
    return `${trimmed.slice(0, 2)}***`;
  }
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}

export function inferScope(teamId: string | null, userId: string | null): RuleScope {
  if (userId) return 'user';
  if (teamId) return 'team';
  return 'global';
}

export class SmartRouteCache {
  private snapshot: SmartRouteSnapshot;
  private timer: NodeJS.Timeout | null = null;
  private reloading: Promise<SmartRouteSnapshot> | null = null;

  constructor(private readonly db: GatewayDb) {
    this.snapshot = {
      version: 0,
      updatedAt: new Date(0).toISOString(),
      models: [],
      dimensions: [],
      capabilityScores: new Map(),
      rules: [],
      compiledRules: [],
      weights: [],
      threshold: DEFAULT_THRESHOLD,
      fallbackPolicy: DEFAULT_FALLBACK_POLICY,
      featureFlags: DEFAULT_FEATURE_FLAGS,
      classifierConfig: DEFAULT_CLASSIFIER_CONFIG,
    };
  }

  public getSnapshot(): SmartRouteSnapshot {
    return this.snapshot;
  }

  public async reload(): Promise<SmartRouteSnapshot> {
    if (this.reloading) {
      return this.reloading;
    }
    this.reloading = this.loadFromDb().finally(() => {
      this.reloading = null;
    });
    return this.reloading;
  }

  public startAutoRefresh(intervalMs = 30000): void {
    this.stopAutoRefresh();
    this.timer = setInterval(() => {
      this.reload().catch((err: unknown) => {
        console.error('[SmartRouteCache] Background refresh failed:', err);
      });
    }, intervalMs);
    this.timer.unref();
  }

  public stopAutoRefresh(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async loadFromDb(): Promise<SmartRouteSnapshot> {
    const [
      modelRows,
      dimRows,
      capRows,
      ruleRows,
      weightRows,
      configRows,
      flagRows,
      classifierRows,
    ] = await Promise.all([
      this.db
        .select({
          modelName: routingModels.modelName,
          upstreamModel: routingModels.upstreamModel,
          providerCode: routingModels.providerCode,
          providerName: routingModels.providerName,
          displayName: routingModels.displayName,
          contextWindow: routingModels.contextWindow,
          qualityScore: routingModels.qualityScore,
          avgLatencyMs: routingModels.avgLatencyMs,
          inputPricePer1k: routingModels.inputPricePer1k,
          outputPricePer1k: routingModels.outputPricePer1k,
          baseUrl: routingModels.baseUrl,
          apiKey: routingModels.apiKey,
          protocol: routingModels.protocol,
          fallbackBaseUrl: routingModels.fallbackBaseUrl,
          fallbackUpstreamModel: routingModels.fallbackUpstreamModel,
          noProxy: routingModels.noProxy,
          supportsVision: routingModels.supportsVision,
          supportsStream: routingModels.supportsStream,
          timeoutMs: routingModels.timeoutMs,
          maxRetries: routingModels.maxRetries,
          rpmLimit: routingModels.rpmLimit,
          circuitState: routingModels.circuitState,
          consecutiveFailures: routingModels.consecutiveFailures,
          lastHealthCheckAt: routingModels.lastHealthCheckAt,
          lastError: routingModels.lastError,
          isHealthy: routingModels.isHealthy,
          isActive: routingModels.isActive,
        })
        .from(routingModels)
        .where(eq(routingModels.isDel, 0))
        .orderBy(asc(routingModels.modelName)),

      this.db
        .select({
          code: capabilityDimensions.code,
          label: capabilityDimensions.label,
          isBuiltin: capabilityDimensions.isBuiltin,
          description: capabilityDimensions.description,
          sortOrder: capabilityDimensions.sortOrder,
        })
        .from(capabilityDimensions)
        .where(eq(capabilityDimensions.isDel, 0))
        .orderBy(asc(capabilityDimensions.sortOrder), asc(capabilityDimensions.code)),

      this.db
        .select({
          modelName: modelCapabilities.modelName,
          capability: modelCapabilities.capability,
          score: modelCapabilities.score,
        })
        .from(modelCapabilities),

      this.db
        .select({
          id: routingRules.id,
          name: routingRules.name,
          description: routingRules.description,
          priority: routingRules.priority,
          action: routingRules.action,
          targetModel: routingRules.targetModel,
          rejectMessage: routingRules.rejectMessage,
          conditions: routingRules.conditions,
          teamId: routingRules.teamId,
          userId: routingRules.userId,
          isActive: routingRules.isActive,
          isDel: routingRules.isDel,
          createdAt: routingRules.createdAt,
          updatedAt: routingRules.updatedAt,
        })
        .from(routingRules)
        .where(eq(routingRules.isDel, 0))
        .orderBy(asc(routingRules.priority), asc(routingRules.id)),

      this.db
        .select({
          id: routingWeights.id,
          teamId: routingWeights.teamId,
          userId: routingWeights.userId,
          costWeight: routingWeights.costWeight,
          speedWeight: routingWeights.speedWeight,
          qualityWeight: routingWeights.qualityWeight,
          preferenceWeight: routingWeights.preferenceWeight,
          windowPenalty: routingWeights.windowPenalty,
          mode: routingWeights.mode,
          preferredModels: routingWeights.preferredModels,
          updatedAt: routingWeights.updatedAt,
        })
        .from(routingWeights)
        .where(eq(routingWeights.isDel, 0)),

      this.db
        .select({
          configKey: smartRouteConfig.configKey,
          configValue: smartRouteConfig.configValue,
        })
        .from(smartRouteConfig),

      this.db
        .select({ config: routingFeatureFlags.config })
        .from(routingFeatureFlags)
        .where(eq(routingFeatureFlags.isDel, 0))
        .limit(1),

      this.db
        .select({ config: routingClassifierConfig.config })
        .from(routingClassifierConfig)
        .where(eq(routingClassifierConfig.isDel, 0))
        .limit(1),
    ]);

    const models: RoutingModel[] = modelRows.map((m) => ({
      modelName: m.modelName,
      upstreamModel: m.upstreamModel ?? m.modelName,
      providerCode: m.providerCode,
      providerName: m.providerName,
      displayName: m.displayName,
      contextWindow: m.contextWindow,
      qualityScore: m.qualityScore,
      avgLatencyMs: m.avgLatencyMs,
      inputPricePer1k: Number(m.inputPricePer1k),
      outputPricePer1k: Number(m.outputPricePer1k),
      baseUrl: m.baseUrl,
      apiKeyMasked: maskSecret(m.apiKey),
      hasApiKey: Boolean(m.apiKey && m.apiKey.trim() !== ''),
      protocol: m.protocol,
      fallbackBaseUrl: m.fallbackBaseUrl,
      fallbackUpstreamModel: m.fallbackUpstreamModel,
      noProxy: m.noProxy,
      supportsVision: m.supportsVision,
      supportsStream: m.supportsStream,
      timeoutMs: m.timeoutMs,
      maxRetries: m.maxRetries,
      rpmLimit: m.rpmLimit,
      circuitState: m.circuitState,
      consecutiveFailures: m.consecutiveFailures,
      lastHealthCheckAt: m.lastHealthCheckAt ? m.lastHealthCheckAt.toISOString() : null,
      lastError: m.lastError,
      isHealthy: m.isHealthy,
      isActive: m.isActive,
      isLiveConfigured: Boolean(m.baseUrl && m.baseUrl.trim() !== ''),
    }));

    const capabilityScores = new Map<string, Map<string, number>>();
    for (const row of capRows) {
      let inner = capabilityScores.get(row.modelName);
      if (!inner) {
        inner = new Map<string, number>();
        capabilityScores.set(row.modelName, inner);
      }
      inner.set(row.capability, row.score);
    }

    const rules: RoutingRule[] = ruleRows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      description: r.description,
      priority: r.priority,
      action: r.action,
      targetModel: r.targetModel,
      rejectMessage: r.rejectMessage,
      conditions: r.conditions,
      teamId: r.teamId,
      userId: r.userId,
      scope: inferScope(r.teamId, r.userId),
      isActive: r.isActive,
      isDel: r.isDel,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    const weights: RoutingWeightConfig[] = weightRows.map((w) => ({
      id: Number(w.id),
      scope: inferScope(w.teamId, w.userId),
      teamId: w.teamId,
      userId: w.userId,
      speedWeight: w.speedWeight,
      costWeight: w.costWeight,
      qualityWeight: w.qualityWeight,
      preferenceWeight: w.preferenceWeight,
      windowPenalty: w.windowPenalty,
      mode: (w.mode === 'deterministic' ? 'deterministic' : 'weighted_roulette') as WeightMode,
      preferredModels: Array.isArray(w.preferredModels) ? w.preferredModels : [],
      updatedAt: w.updatedAt.toISOString(),
    }));

    const configMap = new Map(configRows.map((c) => [c.configKey, c.configValue]));
    const thresholdRaw = configMap.get('matrix_threshold');
    const threshold: MatrixThresholdConfig = thresholdRaw
      ? {
          globalCapabilityThreshold: Number(
            thresholdRaw.globalCapabilityThreshold ?? DEFAULT_THRESHOLD.globalCapabilityThreshold,
          ),
          contextWindowWarningPct: Number(
            thresholdRaw.contextWindowWarningPct ?? DEFAULT_THRESHOLD.contextWindowWarningPct,
          ),
        }
      : DEFAULT_THRESHOLD;

    const fallbackRaw = configMap.get('fallback_policy');
    const fallbackPolicy: FallbackPolicyConfig = fallbackRaw
      ? ({
          ...DEFAULT_FALLBACK_POLICY,
          ...fallbackRaw,
        } as FallbackPolicyConfig)
      : DEFAULT_FALLBACK_POLICY;

    const featureFlags: FeatureFlagConfig = flagRows[0]?.config
      ? { ...DEFAULT_FEATURE_FLAGS, ...flagRows[0].config }
      : DEFAULT_FEATURE_FLAGS;

    const classifierConfig: ClassifierConfig = classifierRows[0]?.config
      ? { ...DEFAULT_CLASSIFIER_CONFIG, ...classifierRows[0].config }
      : DEFAULT_CLASSIFIER_CONFIG;

    const nextSnapshot: SmartRouteSnapshot = {
      version: this.snapshot.version + 1,
      updatedAt: new Date().toISOString(),
      models,
      dimensions: dimRows,
      capabilityScores,
      rules,
      compiledRules: compileRules(rules),
      weights,
      threshold,
      fallbackPolicy,
      featureFlags,
      classifierConfig,
    };

    this.snapshot = nextSnapshot;
    return nextSnapshot;
  }
}
