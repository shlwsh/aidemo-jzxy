import { desc, eq } from 'drizzle-orm';
import type {
  AuditLogRecord,
  ClassifierConfig,
  FallbackPolicyConfig,
  FallbackResult,
  FallbackTestInput,
  FeatureFlagConfig,
  RoutingModel,
} from '@aidemo/shared';
import type { GatewayDb } from '../db/client.js';
import {
  routingAuditLogs,
  routingClassifierConfig,
  routingFeatureFlags,
  routingModels,
  smartRouteConfig,
} from '../db/schema.js';
import type { SmartRouteCache } from '../engine/cache.js';
import { executeThreeTierFallback } from '../engine/fallback.js';

export class SystemConfigService {
  constructor(
    private readonly db: GatewayDb,
    private readonly cache: SmartRouteCache,
  ) {}

  public getModels(): readonly RoutingModel[] {
    return this.cache.getSnapshot().models;
  }

  public async setModelHealth(modelName: string, isHealthy: boolean): Promise<readonly RoutingModel[]> {
    await this.db
      .update(routingModels)
      .set({ isHealthy, updatedAt: new Date() })
      .where(eq(routingModels.modelName, modelName));
    const snap = await this.cache.reload();
    return snap.models;
  }

  public getFallbackPolicy(): FallbackPolicyConfig {
    return this.cache.getSnapshot().fallbackPolicy;
  }

  public async updateFallbackPolicy(policy: FallbackPolicyConfig): Promise<FallbackPolicyConfig> {
    await this.db
      .insert(smartRouteConfig)
      .values({
        configKey: 'fallback_policy',
        configValue: policy as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: smartRouteConfig.configKey,
        set: {
          configValue: policy as unknown as Record<string, unknown>,
          updatedAt: new Date(),
        },
      });
    const snap = await this.cache.reload();
    return snap.fallbackPolicy;
  }

  public testFallback(input: FallbackTestInput): FallbackResult {
    const snap = this.cache.getSnapshot();
    return executeThreeTierFallback({
      primaryModel: input.primaryModel,
      reason: `演练主模型 ${input.primaryModel} 故障`,
      models: snap.models,
      policy: snap.fallbackPolicy,
      simulatedFailedModels: [input.primaryModel, ...(input.simulatedFailedModels ?? [])],
      simulatedFailedProviders: input.simulatedFailedProviders,
    });
  }

  public getFeatureFlags(): FeatureFlagConfig {
    return this.cache.getSnapshot().featureFlags;
  }

  public async updateFeatureFlags(config: FeatureFlagConfig): Promise<FeatureFlagConfig> {
    const existing = await this.db
      .select({ id: routingFeatureFlags.id })
      .from(routingFeatureFlags)
      .where(eq(routingFeatureFlags.isDel, 0))
      .limit(1);

    if (existing[0]) {
      await this.db
        .update(routingFeatureFlags)
        .set({ config, updatedAt: new Date() })
        .where(eq(routingFeatureFlags.id, existing[0].id));
    } else {
      await this.db.insert(routingFeatureFlags).values({ config });
    }
    const snap = await this.cache.reload();
    return snap.featureFlags;
  }

  public getClassifierConfig(): ClassifierConfig {
    return this.cache.getSnapshot().classifierConfig;
  }

  public async updateClassifierConfig(config: ClassifierConfig): Promise<ClassifierConfig> {
    const existing = await this.db
      .select({ id: routingClassifierConfig.id })
      .from(routingClassifierConfig)
      .where(eq(routingClassifierConfig.isDel, 0))
      .limit(1);

    if (existing[0]) {
      await this.db
        .update(routingClassifierConfig)
        .set({ config, updatedAt: new Date() })
        .where(eq(routingClassifierConfig.id, existing[0].id));
    } else {
      await this.db.insert(routingClassifierConfig).values({ config });
    }
    const snap = await this.cache.reload();
    return snap.classifierConfig;
  }

  public async listAuditLogs(limit = 50): Promise<readonly AuditLogRecord[]> {
    const safeLimit = Math.min(200, Math.max(1, limit));
    const rows = await this.db
      .select({
        id: routingAuditLogs.id,
        traceId: routingAuditLogs.traceId,
        requestedModel: routingAuditLogs.requestedModel,
        selectedModel: routingAuditLogs.selectedModel,
        selectedProvider: routingAuditLogs.selectedProvider,
        decisionStage: routingAuditLogs.decisionStage,
        matchedRuleName: routingAuditLogs.matchedRuleName,
        fallbackTier: routingAuditLogs.fallbackTier,
        latencyMs: routingAuditLogs.latencyMs,
        teamId: routingAuditLogs.teamId,
        userId: routingAuditLogs.userId,
        detectedCapabilities: routingAuditLogs.detectedCapabilities,
        rejected: routingAuditLogs.rejected,
        createdAt: routingAuditLogs.createdAt,
      })
      .from(routingAuditLogs)
      .orderBy(desc(routingAuditLogs.createdAt))
      .limit(safeLimit);

    return rows.map((r) => ({
      id: Number(r.id),
      traceId: r.traceId,
      requestedModel: r.requestedModel,
      selectedModel: r.selectedModel,
      selectedProvider: r.selectedProvider,
      decisionStage: r.decisionStage,
      matchedRuleName: r.matchedRuleName,
      fallbackTier: r.fallbackTier,
      latencyMs: r.latencyMs,
      teamId: r.teamId,
      userId: r.userId,
      detectedCapabilities: Array.isArray(r.detectedCapabilities) ? r.detectedCapabilities : [],
      rejected: r.rejected,
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
