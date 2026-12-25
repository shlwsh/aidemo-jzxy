import { and, asc, eq, sql } from 'drizzle-orm';
import { Errors, type RoutingModel } from '@aidemo/shared';
import type { GatewayDb } from '../db/client.js';
import { capabilityDimensions, modelCapabilities, routingModels } from '../db/schema.js';
import type { SmartRouteCache } from '../engine/cache.js';
import { loadRootEnv } from '../env.js';
import type { ModelGuard } from './guard.js';

export interface RawModelRecord {
  readonly modelName: string;
  readonly upstreamModel: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly displayName: string;
  readonly contextWindow: number;
  readonly qualityScore: number;
  readonly avgLatencyMs: number;
  readonly inputPricePer1k: number;
  readonly outputPricePer1k: number;
  readonly baseUrl: string | null;
  readonly apiKey: string | null;
  readonly protocol: string;
  readonly fallbackBaseUrl: string | null;
  readonly fallbackUpstreamModel: string | null;
  readonly fallbackApiKey: string | null;
  readonly noProxy: boolean;
  readonly supportsVision: boolean;
  readonly supportsStream: boolean;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly rpmLimit: number;
  readonly circuitState: string;
  readonly consecutiveFailures: number;
  readonly lastHealthCheckAt: string | null;
  readonly lastError: string | null;
  readonly isHealthy: boolean;
  readonly isActive: boolean;
}

export interface CreateModelInput {
  readonly modelName: string;
  readonly upstreamModel?: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly displayName: string;
  readonly contextWindow?: number;
  readonly qualityScore?: number;
  readonly avgLatencyMs?: number;
  readonly inputPricePer1k?: number;
  readonly outputPricePer1k?: number;
  readonly baseUrl?: string;
  readonly apiKey?: string;
  readonly protocol?: string;
  readonly fallbackBaseUrl?: string;
  readonly fallbackUpstreamModel?: string;
  readonly fallbackApiKey?: string;
  readonly noProxy?: boolean;
  readonly supportsVision?: boolean;
  readonly supportsStream?: boolean;
  readonly timeoutMs?: number;
  readonly maxRetries?: number;
  readonly rpmLimit?: number;
  readonly isActive?: boolean;
  readonly isHealthy?: boolean;
}

export interface UpdateModelInput extends Partial<CreateModelInput> {
  readonly modelName?: string;
}

export interface LlmHealthSummary {
  readonly status: 'ok';
  readonly service: 'ts-llm-gateway';
  readonly modelsTotal: number;
  readonly liveModelsCount: number;
  readonly healthyLiveModelsCount: number;
  readonly timestamp: string;
}

export function maskSecret(raw: string | null | undefined): string | null {
  if (!raw || raw.trim() === '') return null;
  const trimmed = raw.trim();
  if (trimmed.length <= 6) {
    return `${trimmed.slice(0, 2)}***`;
  }
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}

function toView(r: RawModelRecord): RoutingModel {
  return {
    modelName: r.modelName,
    upstreamModel: r.upstreamModel,
    providerCode: r.providerCode,
    providerName: r.providerName,
    displayName: r.displayName,
    contextWindow: r.contextWindow,
    qualityScore: r.qualityScore,
    avgLatencyMs: r.avgLatencyMs,
    inputPricePer1k: r.inputPricePer1k,
    outputPricePer1k: r.outputPricePer1k,
    baseUrl: r.baseUrl,
    apiKeyMasked: maskSecret(r.apiKey),
    hasApiKey: Boolean(r.apiKey && r.apiKey.trim() !== ''),
    protocol: r.protocol,
    fallbackBaseUrl: r.fallbackBaseUrl,
    fallbackUpstreamModel: r.fallbackUpstreamModel,
    noProxy: r.noProxy,
    supportsVision: r.supportsVision,
    supportsStream: r.supportsStream,
    timeoutMs: r.timeoutMs,
    maxRetries: r.maxRetries,
    rpmLimit: r.rpmLimit,
    circuitState: r.circuitState,
    consecutiveFailures: r.consecutiveFailures,
    lastHealthCheckAt: r.lastHealthCheckAt,
    lastError: r.lastError,
    isHealthy: r.isHealthy,
    isActive: r.isActive,
    isLiveConfigured: Boolean(r.baseUrl && r.baseUrl.trim() !== ''),
  };
}

function mapRow(row: typeof routingModels.$inferSelect): RawModelRecord {
  return {
    modelName: row.modelName,
    upstreamModel: row.upstreamModel ?? row.modelName,
    providerCode: row.providerCode,
    providerName: row.providerName,
    displayName: row.displayName,
    contextWindow: row.contextWindow,
    qualityScore: row.qualityScore,
    avgLatencyMs: row.avgLatencyMs,
    inputPricePer1k: Number(row.inputPricePer1k),
    outputPricePer1k: Number(row.outputPricePer1k),
    baseUrl: row.baseUrl ?? null,
    apiKey: row.apiKey ?? null,
    protocol: row.protocol ?? 'openai_compatible',
    fallbackBaseUrl: row.fallbackBaseUrl ?? null,
    fallbackUpstreamModel: row.fallbackUpstreamModel ?? null,
    fallbackApiKey: row.fallbackApiKey ?? null,
    noProxy: Boolean(row.noProxy),
    supportsVision: Boolean(row.supportsVision),
    supportsStream: row.supportsStream !== false,
    timeoutMs: row.timeoutMs ?? 60000,
    maxRetries: row.maxRetries ?? 2,
    rpmLimit: row.rpmLimit ?? 120,
    circuitState: row.circuitState ?? 'closed',
    consecutiveFailures: row.consecutiveFailures ?? 0,
    lastHealthCheckAt: row.lastHealthCheckAt ? row.lastHealthCheckAt.toISOString() : null,
    lastError: row.lastError ?? null,
    isHealthy: row.isHealthy,
    isActive: row.isActive,
  };
}

export class ModelsService {
  constructor(
    private readonly db: GatewayDb,
    private readonly cache: SmartRouteCache,
    private readonly guard: ModelGuard,
  ) {}

  public async listModelsRaw(): Promise<RawModelRecord[]> {
    const rows = await this.db
      .select()
      .from(routingModels)
      .where(eq(routingModels.isDel, 0))
      .orderBy(asc(routingModels.modelName));

    const mapped = rows.map(mapRow);
    // Live configured models first, then active, then alphabetical
    mapped.sort((a, b) => {
      const aLive = a.baseUrl && a.baseUrl.trim() !== '' ? 1 : 0;
      const bLive = b.baseUrl && b.baseUrl.trim() !== '' ? 1 : 0;
      if (bLive !== aLive) return bLive - aLive;
      if (Number(b.isActive) !== Number(a.isActive)) return Number(b.isActive) - Number(a.isActive);
      return a.modelName.localeCompare(b.modelName);
    });
    return mapped;
  }

  public async listModels(): Promise<RoutingModel[]> {
    const rows = await this.listModelsRaw();
    return rows.map(toView);
  }

  public async getModelRaw(modelName: string): Promise<RawModelRecord | null> {
    const rows = await this.db
      .select()
      .from(routingModels)
      .where(and(eq(routingModels.modelName, modelName), eq(routingModels.isDel, 0)))
      .limit(1);
    return rows[0] ? mapRow(rows[0]) : null;
  }

  public async getHealthSummary(): Promise<LlmHealthSummary> {
    const rows = await this.listModelsRaw();
    const live = rows.filter((m) => Boolean(m.baseUrl && m.baseUrl.trim() !== ''));
    const healthyLive = live.filter((m) => m.isActive && m.isHealthy);
    return {
      status: 'ok',
      service: 'ts-llm-gateway',
      modelsTotal: rows.length,
      liveModelsCount: live.length,
      healthyLiveModelsCount: healthyLive.length,
      timestamp: new Date().toISOString(),
    };
  }

  public async createModel(input: CreateModelInput): Promise<RoutingModel> {
    const modelName = input.modelName?.trim();
    const providerCode = input.providerCode?.trim();
    if (!modelName || !providerCode) {
      throw Errors.VALIDATION_FAILED('modelName 与 providerCode 不能为空');
    }

    const upstreamModel = input.upstreamModel?.trim() || modelName;
    const now = new Date();
    const supportsVision = Boolean(input.supportsVision);

    const existing = await this.db
      .select({ apiKey: routingModels.apiKey, fallbackApiKey: routingModels.fallbackApiKey })
      .from(routingModels)
      .where(eq(routingModels.modelName, modelName))
      .limit(1);

    const resolvedApiKey =
      input.apiKey && input.apiKey.trim() !== ''
        ? input.apiKey.trim()
        : (existing[0]?.apiKey ?? null);
    const resolvedFbApiKey =
      input.fallbackApiKey && input.fallbackApiKey.trim() !== ''
        ? input.fallbackApiKey.trim()
        : (existing[0]?.fallbackApiKey ?? null);

    await this.db
      .insert(routingModels)
      .values({
        modelName,
        upstreamModel,
        providerCode,
        providerName: input.providerName?.trim() || providerCode,
        displayName: input.displayName?.trim() || modelName,
        contextWindow: input.contextWindow ?? 128000,
        qualityScore: input.qualityScore ?? 85,
        avgLatencyMs: input.avgLatencyMs ?? 500,
        inputPricePer1k: String(input.inputPricePer1k ?? 0.001),
        outputPricePer1k: String(input.outputPricePer1k ?? 0.003),
        baseUrl: input.baseUrl?.trim() || null,
        apiKey: resolvedApiKey,
        protocol: input.protocol?.trim() || 'openai_compatible',
        fallbackBaseUrl: input.fallbackBaseUrl?.trim() || null,
        fallbackUpstreamModel: input.fallbackUpstreamModel?.trim() || null,
        fallbackApiKey: resolvedFbApiKey,
        noProxy: Boolean(input.noProxy),
        supportsVision,
        supportsStream: input.supportsStream !== false,
        timeoutMs: input.timeoutMs ?? 60000,
        maxRetries: input.maxRetries ?? 2,
        rpmLimit: input.rpmLimit ?? 120,
        isActive: input.isActive !== false,
        isHealthy: input.isHealthy !== false,
        isDel: 0,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: routingModels.modelName,
        set: {
          upstreamModel,
          providerCode,
          providerName: input.providerName?.trim() || providerCode,
          displayName: input.displayName?.trim() || modelName,
          contextWindow: input.contextWindow ?? 128000,
          qualityScore: input.qualityScore ?? 85,
          avgLatencyMs: input.avgLatencyMs ?? 500,
          inputPricePer1k: String(input.inputPricePer1k ?? 0.001),
          outputPricePer1k: String(input.outputPricePer1k ?? 0.003),
          baseUrl: input.baseUrl?.trim() || null,
          apiKey: resolvedApiKey,
          protocol: input.protocol?.trim() || 'openai_compatible',
          fallbackBaseUrl: input.fallbackBaseUrl?.trim() || null,
          fallbackUpstreamModel: input.fallbackUpstreamModel?.trim() || null,
          fallbackApiKey: resolvedFbApiKey,
          noProxy: Boolean(input.noProxy),
          supportsVision,
          supportsStream: input.supportsStream !== false,
          timeoutMs: input.timeoutMs ?? 60000,
          maxRetries: input.maxRetries ?? 2,
          rpmLimit: input.rpmLimit ?? 120,
          isActive: input.isActive !== false,
          isHealthy: input.isHealthy !== false,
          isDel: 0,
          updatedAt: now,
        },
      });

    // Initialize default capability matrix rows if missing
    const dims = await this.db
      .select({ code: capabilityDimensions.code })
      .from(capabilityDimensions)
      .where(eq(capabilityDimensions.isDel, 0));

    for (const d of dims) {
      const score = d.code === 'vision' ? (supportsVision ? 9 : 0) : d.code === 'audio' ? 0 : 8;
      await this.db
        .insert(modelCapabilities)
        .values({ modelName, capability: d.code, score })
        .onConflictDoNothing();
    }

    this.guard.reset(modelName);
    await this.cache.reload();
    const created = await this.getModelRaw(modelName);
    if (!created) throw Errors.NOT_FOUND(`模型 ${modelName} 创建后未找到`);
    return toView(created);
  }

  public async updateModel(modelName: string, input: UpdateModelInput): Promise<RoutingModel> {
    const existing = await this.getModelRaw(modelName);
    if (!existing) {
      throw Errors.NOT_FOUND(`模型 ${modelName} 不存在`);
    }

    const baseUrl =
      input.baseUrl !== undefined
        ? input.baseUrl.trim() === ''
          ? null
          : input.baseUrl.trim()
        : existing.baseUrl;
    const apiKey =
      input.apiKey !== undefined && input.apiKey.trim() !== ''
        ? input.apiKey.trim()
        : existing.apiKey;
    const fallbackBaseUrl =
      input.fallbackBaseUrl !== undefined
        ? input.fallbackBaseUrl.trim() === ''
          ? null
          : input.fallbackBaseUrl.trim()
        : existing.fallbackBaseUrl;
    const fallbackUpstreamModel =
      input.fallbackUpstreamModel !== undefined
        ? input.fallbackUpstreamModel.trim() === ''
          ? null
          : input.fallbackUpstreamModel.trim()
        : existing.fallbackUpstreamModel;
    const fallbackApiKey =
      input.fallbackApiKey !== undefined && input.fallbackApiKey.trim() !== ''
        ? input.fallbackApiKey.trim()
        : existing.fallbackApiKey;

    const isHealthy = input.isHealthy ?? existing.isHealthy;

    await this.db
      .update(routingModels)
      .set({
        upstreamModel: input.upstreamModel?.trim() || existing.upstreamModel,
        providerCode: input.providerCode?.trim() || existing.providerCode,
        providerName: input.providerName?.trim() || existing.providerName,
        displayName: input.displayName?.trim() || existing.displayName,
        contextWindow: input.contextWindow ?? existing.contextWindow,
        qualityScore: input.qualityScore ?? existing.qualityScore,
        avgLatencyMs: input.avgLatencyMs ?? existing.avgLatencyMs,
        inputPricePer1k:
          input.inputPricePer1k !== undefined
            ? String(input.inputPricePer1k)
            : String(existing.inputPricePer1k),
        outputPricePer1k:
          input.outputPricePer1k !== undefined
            ? String(input.outputPricePer1k)
            : String(existing.outputPricePer1k),
        baseUrl,
        apiKey,
        protocol: input.protocol?.trim() || existing.protocol,
        fallbackBaseUrl,
        fallbackUpstreamModel,
        fallbackApiKey,
        noProxy: input.noProxy ?? existing.noProxy,
        supportsVision: input.supportsVision ?? existing.supportsVision,
        supportsStream: input.supportsStream ?? existing.supportsStream,
        timeoutMs: input.timeoutMs ?? existing.timeoutMs,
        maxRetries: input.maxRetries ?? existing.maxRetries,
        rpmLimit: input.rpmLimit ?? existing.rpmLimit,
        isActive: input.isActive ?? existing.isActive,
        isHealthy,
        updatedAt: new Date(),
      })
      .where(and(eq(routingModels.modelName, modelName), eq(routingModels.isDel, 0)));

    if (isHealthy) {
      this.guard.reset(modelName);
    }
    await this.cache.reload();
    const updated = await this.getModelRaw(modelName);
    if (!updated) throw Errors.NOT_FOUND(`模型 ${modelName} 不存在`);
    return toView(updated);
  }

  public async softDeleteModel(modelName: string): Promise<{ deleted: true; modelName: string }> {
    const existing = await this.getModelRaw(modelName);
    if (!existing) {
      throw Errors.NOT_FOUND(`模型 ${modelName} 不存在`);
    }
    await this.db
      .update(routingModels)
      .set({ isDel: 1, isActive: false, updatedAt: new Date() })
      .where(and(eq(routingModels.modelName, modelName), eq(routingModels.isDel, 0)));
    this.guard.reset(modelName);
    await this.cache.reload();
    return { deleted: true, modelName };
  }

  public async toggleModel(modelName: string, isActive: boolean): Promise<RoutingModel> {
    const existing = await this.getModelRaw(modelName);
    if (!existing) {
      throw Errors.NOT_FOUND(`模型 ${modelName} 不存在`);
    }
    await this.db
      .update(routingModels)
      .set({ isActive, updatedAt: new Date() })
      .where(and(eq(routingModels.modelName, modelName), eq(routingModels.isDel, 0)));
    await this.cache.reload();
    const updated = await this.getModelRaw(modelName);
    if (!updated) throw Errors.NOT_FOUND(`模型 ${modelName} 不存在`);
    return toView(updated);
  }

  public async setModelHealth(modelName: string, isHealthy: boolean): Promise<RoutingModel[]> {
    const existing = await this.getModelRaw(modelName);
    if (!existing) {
      throw Errors.NOT_FOUND(`模型 ${modelName} 不存在`);
    }
    if (isHealthy) {
      this.guard.reset(modelName);
    }
    await this.db
      .update(routingModels)
      .set({
        isHealthy,
        circuitState: isHealthy ? 'closed' : 'open',
        consecutiveFailures: isHealthy ? 0 : 3,
        lastError: isHealthy ? null : existing.lastError,
        updatedAt: new Date(),
      })
      .where(and(eq(routingModels.modelName, modelName), eq(routingModels.isDel, 0)));
    await this.cache.reload();
    return this.listModels();
  }

  public async recordCallOutcome(params: {
    readonly modelName: string;
    readonly healthy: boolean;
    readonly latencyMs: number | null;
    readonly circuitState: string;
    readonly consecutiveFailures: number;
    readonly lastError: string | null;
  }): Promise<void> {
    const now = new Date();
    const latencyExpr =
      params.latencyMs !== null && params.latencyMs > 0
        ? sql<number>`GREATEST(50, ROUND(${routingModels.avgLatencyMs} * 0.7 + ${Math.round(params.latencyMs)} * 0.3)::integer)`
        : routingModels.avgLatencyMs;

    await this.db
      .update(routingModels)
      .set({
        isHealthy: params.healthy,
        avgLatencyMs: latencyExpr,
        circuitState: params.circuitState,
        consecutiveFailures: params.consecutiveFailures,
        lastHealthCheckAt: now,
        lastError: params.lastError,
        updatedAt: now,
      })
      .where(and(eq(routingModels.modelName, params.modelName), eq(routingModels.isDel, 0)));
  }

  /**
   * Syncs Qwen4 (Atlas LAN + Ollama fallback), DeepSeek Official, and SiliconFlow models
   * from root `.env` into PostgreSQL idempotently.
   */
  public async syncEnvModels(overrideEnv = false): Promise<{
    readonly syncedModels: string[];
    readonly models: RoutingModel[];
  }> {
    if (overrideEnv) {
      loadRootEnv(true);
    }
    const synced: string[] = [];
    const now = new Date();

    // 1. Qwen4 (Atlas LAN + Ollama fallback)
    const qwenModel = process.env.QWEN4_VISION_MODEL || 'qwen4-35b-a3b-mtp';
    const qwenBase = process.env.QWEN4_VISION_ENDPOINT || 'http://172.19.50.70:11435/v1';
    const qwenKey = process.env.QWEN4_VISION_API_KEY || 'atlas';
    const qwenFbBase =
      process.env.QWEN4_VISION_FALLBACK_ENDPOINT || 'http://172.19.49.159:11435/v1';
    const qwenFbModel = process.env.QWEN4_VISION_FALLBACK_MODEL || 'qwen4:35b-a3b-q4_K_M';
    const qwenFbKey = process.env.QWEN4_VISION_FALLBACK_API_KEY || 'ollama';

    await this.db
      .insert(routingModels)
      .values({
        modelName: qwenModel,
        upstreamModel: qwenModel,
        providerCode: 'atlas_qwen4',
        providerName: 'Atlas Qwen4 (LAN)',
        displayName: 'Qwen4 35B Vision (本地多模态)',
        contextWindow: 131072,
        qualityScore: 88,
        avgLatencyMs: 650,
        inputPricePer1k: '0.000500',
        outputPricePer1k: '0.001000',
        baseUrl: qwenBase,
        apiKey: qwenKey,
        protocol: 'openai_compatible',
        fallbackBaseUrl: qwenFbBase,
        fallbackUpstreamModel: qwenFbModel,
        fallbackApiKey: qwenFbKey,
        noProxy: true,
        supportsVision: true,
        supportsStream: true,
        timeoutMs: 90000,
        maxRetries: 2,
        rpmLimit: 180,
        isHealthy: true,
        isActive: true,
        isDel: 0,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: routingModels.modelName,
        set: {
          upstreamModel: qwenModel,
          baseUrl: qwenBase,
          apiKey: qwenKey,
          fallbackBaseUrl: qwenFbBase,
          fallbackUpstreamModel: qwenFbModel,
          fallbackApiKey: qwenFbKey,
          noProxy: true,
          supportsVision: true,
          isDel: 0,
          updatedAt: now,
        },
      });
    synced.push(qwenModel);

    // 2. DeepSeek Official from .env
    const dsBase = process.env.DEEPSEEK_OFFICIAL_BASE_URL?.trim();
    const dsKey = process.env.DEEPSEEK_OFFICIAL_API_KEY?.trim();
    if (dsBase && dsKey) {
      const dsModel = process.env.DEEPSEEK_OFFICIAL_MODEL?.trim() || 'deepseek-flash';
      await this.db
        .insert(routingModels)
        .values({
          modelName: dsModel,
          upstreamModel: dsModel,
          providerCode: 'deepseek_official',
          providerName: 'DeepSeek Official',
          displayName: 'DeepSeek Flash (代码与推理)',
          contextWindow: 128000,
          qualityScore: 90,
          avgLatencyMs: 480,
          inputPricePer1k: '0.000400',
          outputPricePer1k: '0.000800',
          baseUrl: dsBase,
          apiKey: dsKey,
          protocol: 'openai_compatible',
          noProxy: false,
          supportsVision: false,
          supportsStream: true,
          timeoutMs: 60000,
          maxRetries: 2,
          rpmLimit: 120,
          isHealthy: true,
          isActive: true,
          isDel: 0,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: routingModels.modelName,
          set: {
            upstreamModel: dsModel,
            baseUrl: dsBase,
            apiKey: dsKey,
            isDel: 0,
            updatedAt: now,
          },
        });
      synced.push(dsModel);
    }

    // 3. SiliconFlow Qwen3.8 from .env
    const sfBase = process.env.SILICONFLOW_BASE_URL?.trim();
    const sfKey = process.env.SILICONFLOW_API_KEY?.trim();
    if (sfBase && sfKey) {
      const sfModel = process.env.SILICONFLOW_MODEL?.trim() || 'Qwen/Qwen3.8-27B';
      await this.db
        .insert(routingModels)
        .values({
          modelName: sfModel,
          upstreamModel: sfModel,
          providerCode: 'siliconflow',
          providerName: 'SiliconFlow',
          displayName: 'Qwen3.8 27B (中文对话优选)',
          contextWindow: 131072,
          qualityScore: 93,
          avgLatencyMs: 260,
          inputPricePer1k: '0.000080',
          outputPricePer1k: '0.000240',
          baseUrl: sfBase,
          apiKey: sfKey,
          protocol: 'openai_compatible',
          noProxy: false,
          supportsVision: false,
          supportsStream: true,
          timeoutMs: 60000,
          maxRetries: 2,
          rpmLimit: 120,
          isHealthy: true,
          isActive: true,
          isDel: 0,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: routingModels.modelName,
          set: {
            upstreamModel: sfModel,
            baseUrl: sfBase,
            apiKey: sfKey,
            isDel: 0,
            updatedAt: now,
          },
        });
      synced.push(sfModel);
    }

    await this.cache.reload();
    return { syncedModels: synced, models: await this.listModels() };
  }
}
