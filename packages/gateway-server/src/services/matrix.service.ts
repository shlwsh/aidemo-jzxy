import { and, eq } from 'drizzle-orm';
import {
  Errors,
  type CapabilityDimension,
  type MatrixOverview,
  type MatrixThresholdConfig,
} from '@aidemo/shared';
import type { GatewayDb } from '../db/client.js';
import {
  capabilityDimensions,
  modelCapabilities,
  routingModels,
  smartRouteConfig,
} from '../db/schema.js';
import type { SmartRouteCache } from '../engine/cache.js';

export class MatrixService {
  constructor(
    private readonly db: GatewayDb,
    private readonly cache: SmartRouteCache,
  ) {}

  public getOverview(): MatrixOverview {
    const snap = this.cache.getSnapshot();
    const rows = snap.models.map((model) => {
      const capMap = snap.capabilityScores.get(model.modelName);
      const scores: Record<string, number> = {};
      for (const dim of snap.dimensions) {
        scores[dim.code] = capMap?.get(dim.code) ?? 0;
      }
      return { model, scores };
    });

    return {
      dimensions: snap.dimensions,
      rows,
      threshold: snap.threshold,
      cacheVersion: snap.version,
      cacheUpdatedAt: snap.updatedAt,
    };
  }

  public async updateCell(
    modelName: string,
    capability: string,
    score: number,
  ): Promise<{ readonly modelName: string; readonly capability: string; readonly score: number }> {
    const snap = this.cache.getSnapshot();
    if (!snap.models.some((m) => m.modelName === modelName)) {
      throw Errors.NOT_FOUND(`模型 ${modelName}`);
    }
    if (!snap.dimensions.some((d) => d.code === capability)) {
      throw Errors.NOT_FOUND(`能力维度 ${capability}`);
    }

    await this.db
      .insert(modelCapabilities)
      .values({ modelName, capability, score, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [modelCapabilities.modelName, modelCapabilities.capability],
        set: { score, updatedAt: new Date() },
      });

    await this.cache.reload();
    return { modelName, capability, score };
  }

  public async createDimension(input: {
    readonly code: string;
    readonly label: string;
    readonly description?: string | null;
    readonly defaultScore: number;
  }): Promise<CapabilityDimension> {
    const existing = await this.db
      .select({ code: capabilityDimensions.code, isDel: capabilityDimensions.isDel })
      .from(capabilityDimensions)
      .where(eq(capabilityDimensions.code, input.code))
      .limit(1);

    if (existing[0] && existing[0].isDel === 0) {
      throw Errors.CONFLICT(`能力维度 ${input.code} 已存在`);
    }

    const sortOrder = this.cache.getSnapshot().dimensions.length + 1;

    await this.db.transaction(async (tx) => {
      await tx
        .insert(capabilityDimensions)
        .values({
          code: input.code,
          label: input.label,
          isBuiltin: false,
          description: input.description ?? null,
          sortOrder,
          isDel: 0,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: capabilityDimensions.code,
          set: {
            label: input.label,
            description: input.description ?? null,
            isDel: 0,
            updatedAt: new Date(),
          },
        });

      const models = await tx
        .select({ modelName: routingModels.modelName })
        .from(routingModels)
        .where(eq(routingModels.isDel, 0));

      for (const m of models) {
        await tx
          .insert(modelCapabilities)
          .values({
            modelName: m.modelName,
            capability: input.code,
            score: input.defaultScore,
            updatedAt: new Date(),
          })
          .onConflictDoNothing();
      }
    });

    const snap = await this.cache.reload();
    return snap.dimensions.find((d) => d.code === input.code)!;
  }

  public async deleteDimension(code: string): Promise<{ readonly code: string; readonly deleted: boolean }> {
    const rows = await this.db
      .select({ code: capabilityDimensions.code, isBuiltin: capabilityDimensions.isBuiltin })
      .from(capabilityDimensions)
      .where(and(eq(capabilityDimensions.code, code), eq(capabilityDimensions.isDel, 0)))
      .limit(1);

    const dim = rows[0];
    if (!dim) {
      throw Errors.NOT_FOUND(`能力维度 ${code}`);
    }
    if (dim.isBuiltin) {
      throw Errors.FORBIDDEN('内置能力维度不允许删除');
    }

    await this.db
      .update(capabilityDimensions)
      .set({ isDel: 1, updatedAt: new Date() })
      .where(eq(capabilityDimensions.code, code));

    await this.cache.reload();
    return { code, deleted: true };
  }

  public async batchImport(
    entries: readonly { readonly modelName: string; readonly capability: string; readonly score: number }[],
  ): Promise<{ readonly imported: number; readonly skipped: number }> {
    const snap = this.cache.getSnapshot();
    const validModels = new Set(snap.models.map((m) => m.modelName));
    const validDims = new Set(snap.dimensions.map((d) => d.code));
    let imported = 0;
    let skipped = 0;

    await this.db.transaction(async (tx) => {
      for (const entry of entries) {
        if (!validModels.has(entry.modelName) || !validDims.has(entry.capability)) {
          skipped += 1;
          continue;
        }
        await tx
          .insert(modelCapabilities)
          .values({
            modelName: entry.modelName,
            capability: entry.capability,
            score: entry.score,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [modelCapabilities.modelName, modelCapabilities.capability],
            set: { score: entry.score, updatedAt: new Date() },
          });
        imported += 1;
      }
    });

    await this.cache.reload();
    return { imported, skipped };
  }

  public exportData(): {
    readonly exportedAt: string;
    readonly threshold: MatrixThresholdConfig;
    readonly entries: readonly { readonly modelName: string; readonly capability: string; readonly score: number }[];
  } {
    const overview = this.getOverview();
    const entries: { readonly modelName: string; readonly capability: string; readonly score: number }[] = [];
    for (const row of overview.rows) {
      for (const [capability, score] of Object.entries(row.scores)) {
        entries.push({ modelName: row.model.modelName, capability, score });
      }
    }
    return {
      exportedAt: new Date().toISOString(),
      threshold: overview.threshold,
      entries,
    };
  }

  public getThreshold(): MatrixThresholdConfig {
    return this.cache.getSnapshot().threshold;
  }

  public async updateThreshold(config: MatrixThresholdConfig): Promise<MatrixThresholdConfig> {
    await this.db
      .insert(smartRouteConfig)
      .values({
        configKey: 'matrix_threshold',
        configValue: {
          globalCapabilityThreshold: config.globalCapabilityThreshold,
          contextWindowWarningPct: config.contextWindowWarningPct,
        },
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: smartRouteConfig.configKey,
        set: {
          configValue: {
            globalCapabilityThreshold: config.globalCapabilityThreshold,
            contextWindowWarningPct: config.contextWindowWarningPct,
          },
          updatedAt: new Date(),
        },
      });

    const snap = await this.cache.reload();
    return snap.threshold;
  }

  public async refreshCache(): Promise<{ readonly cacheVersion: number; readonly updatedAt: string }> {
    const snap = await this.cache.reload();
    return { cacheVersion: snap.version, updatedAt: snap.updatedAt };
  }
}
