import { and, eq, isNull } from 'drizzle-orm';
import type { RoutingWeightConfig, RuleScope, WeightMode } from '@aidemo/shared';
import type { GatewayDb } from '../db/client.js';
import { routingWeights } from '../db/schema.js';
import type { SmartRouteCache } from '../engine/cache.js';
import { DEFAULT_WEIGHT_CONFIG } from '../engine/stage3.js';

export interface UpsertWeightDto {
  readonly scope: RuleScope;
  readonly teamId?: string | null;
  readonly userId?: string | null;
  readonly speedWeight: number;
  readonly costWeight: number;
  readonly qualityWeight: number;
  readonly preferenceWeight: number;
  readonly windowPenalty: number;
  readonly mode: WeightMode;
  readonly preferredModels: readonly string[];
}

export class WeightsService {
  constructor(
    private readonly db: GatewayDb,
    private readonly cache: SmartRouteCache,
  ) {}

  public getWeights(scope: RuleScope = 'global', teamId?: string, userId?: string): {
    readonly active: RoutingWeightConfig;
    readonly all: readonly RoutingWeightConfig[];
  } {
    const all = this.cache.getSnapshot().weights;
    let found: RoutingWeightConfig | undefined;
    if (scope === 'user' && userId) {
      found = all.find((w) => w.scope === 'user' && w.userId === userId);
    } else if (scope === 'team' && teamId) {
      found = all.find((w) => w.scope === 'team' && w.teamId === teamId);
    } else {
      found = all.find((w) => w.scope === 'global');
    }

    const fallbackGlobal = all.find((w) => w.scope === 'global') ?? DEFAULT_WEIGHT_CONFIG;
    const active: RoutingWeightConfig = found ?? {
      ...fallbackGlobal,
      id: 0,
      scope,
      teamId: scope === 'team' ? (teamId ?? null) : null,
      userId: scope === 'user' ? (userId ?? null) : null,
    };

    return { active, all };
  }

  public async upsert(dto: UpsertWeightDto): Promise<RoutingWeightConfig> {
    const teamId = dto.scope === 'team' ? (dto.teamId ?? null) : null;
    const userId = dto.scope === 'user' ? (dto.userId ?? null) : null;

    const whereClause = and(
      eq(routingWeights.isDel, 0),
      teamId ? eq(routingWeights.teamId, teamId) : isNull(routingWeights.teamId),
      userId ? eq(routingWeights.userId, userId) : isNull(routingWeights.userId),
    );

    const existing = await this.db
      .select({ id: routingWeights.id })
      .from(routingWeights)
      .where(whereClause)
      .limit(1);

    if (existing[0]) {
      await this.db
        .update(routingWeights)
        .set({
          speedWeight: dto.speedWeight,
          costWeight: dto.costWeight,
          qualityWeight: dto.qualityWeight,
          preferenceWeight: dto.preferenceWeight,
          windowPenalty: dto.windowPenalty,
          mode: dto.mode,
          preferredModels: [...dto.preferredModels],
          updatedAt: new Date(),
        })
        .where(eq(routingWeights.id, existing[0].id));
    } else {
      await this.db.insert(routingWeights).values({
        teamId,
        userId,
        speedWeight: dto.speedWeight,
        costWeight: dto.costWeight,
        qualityWeight: dto.qualityWeight,
        preferenceWeight: dto.preferenceWeight,
        windowPenalty: dto.windowPenalty,
        mode: dto.mode,
        preferredModels: [...dto.preferredModels],
      });
    }

    await this.cache.reload();
    return this.getWeights(dto.scope, teamId ?? undefined, userId ?? undefined).active;
  }

  public async reset(scope: RuleScope = 'global', teamId?: string, userId?: string): Promise<RoutingWeightConfig> {
    if (scope === 'global') {
      return this.upsert({
        scope: 'global',
        speedWeight: 30,
        costWeight: 40,
        qualityWeight: 20,
        preferenceWeight: 8,
        windowPenalty: 2,
        mode: 'weighted_roulette',
        preferredModels: ['claude-sonnet-4-20250514', 'deepseek-v3'],
      });
    }

    const whereClause = and(
      eq(routingWeights.isDel, 0),
      scope === 'team' && teamId ? eq(routingWeights.teamId, teamId) : isNull(routingWeights.teamId),
      scope === 'user' && userId ? eq(routingWeights.userId, userId) : isNull(routingWeights.userId),
    );

    await this.db
      .update(routingWeights)
      .set({ isDel: 1, updatedAt: new Date() })
      .where(whereClause);

    await this.cache.reload();
    return this.getWeights(scope, teamId, userId).active;
  }
}
