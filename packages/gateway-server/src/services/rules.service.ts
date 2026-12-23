import { and, asc, count, eq, ilike, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  Errors,
  type ConditionNode,
  type PaginatedData,
  type RoutingRule,
  type RuleAction,
  type RuleScope,
} from '@aidemo/shared';
import type { GatewayDb } from '../db/client.js';
import { routingRules } from '../db/schema.js';
import { inferScope, type SmartRouteCache } from '../engine/cache.js';
import { compileConditionNode } from '../engine/stage1.js';

const MAX_RULES = 100;

export interface ListRulesFilter {
  readonly search?: string;
  readonly isActive?: boolean;
  readonly scope?: RuleScope;
  readonly pageNo?: number;
  readonly pageSize?: number;
}

export interface CreateRuleDto {
  readonly name: string;
  readonly description?: string | null;
  readonly priority?: number;
  readonly action: RuleAction;
  readonly targetModel?: string | null;
  readonly rejectMessage?: string | null;
  readonly conditions: ConditionNode;
  readonly teamId?: string | null;
  readonly userId?: string | null;
  readonly isActive: boolean;
}

export type UpdateRuleDto = Partial<CreateRuleDto>;

function mapRuleRow(row: typeof routingRules.$inferSelect): RoutingRule {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description,
    priority: row.priority,
    action: row.action,
    targetModel: row.targetModel,
    rejectMessage: row.rejectMessage,
    conditions: row.conditions,
    teamId: row.teamId,
    userId: row.userId,
    scope: inferScope(row.teamId, row.userId),
    isActive: row.isActive,
    isDel: row.isDel,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class RulesService {
  constructor(
    private readonly db: GatewayDb,
    private readonly cache: SmartRouteCache,
  ) {}

  public async list(filter: ListRulesFilter): Promise<PaginatedData<RoutingRule>> {
    const pageNo = Math.max(1, filter.pageNo ?? 1);
    const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));
    const conditions = [eq(routingRules.isDel, 0)];

    if (filter.search && filter.search.trim() !== '') {
      conditions.push(ilike(routingRules.name, `%${filter.search.trim()}%`));
    }
    if (filter.isActive !== undefined) {
      conditions.push(eq(routingRules.isActive, filter.isActive));
    }
    if (filter.scope === 'global') {
      conditions.push(isNull(routingRules.teamId));
      conditions.push(isNull(routingRules.userId));
    } else if (filter.scope === 'team') {
      conditions.push(isNotNull(routingRules.teamId));
      conditions.push(isNull(routingRules.userId));
    } else if (filter.scope === 'user') {
      conditions.push(isNotNull(routingRules.userId));
    }

    const whereClause = and(...conditions);

    const [totalRes, rows] = await Promise.all([
      this.db.select({ total: count() }).from(routingRules).where(whereClause),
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
        .where(whereClause)
        .orderBy(asc(routingRules.priority), asc(routingRules.id))
        .limit(pageSize)
        .offset((pageNo - 1) * pageSize),
    ]);

    return {
      list: rows.map(mapRuleRow),
      total: Number(totalRes[0]?.total ?? 0),
      pageNo,
      pageSize,
    };
  }

  public async getById(id: number): Promise<RoutingRule> {
    const rows = await this.db
      .select()
      .from(routingRules)
      .where(and(eq(routingRules.id, id), eq(routingRules.isDel, 0)))
      .limit(1);
    const row = rows[0];
    if (!row) {
      throw Errors.NOT_FOUND(`路由规则 #${id}`);
    }
    return mapRuleRow(row);
  }

  public async create(dto: CreateRuleDto): Promise<RoutingRule> {
    // Validate AST depth & regex compilation upfront
    compileConditionNode(dto.conditions, 0);

    const countRows = await this.db
      .select({ total: count() })
      .from(routingRules)
      .where(eq(routingRules.isDel, 0));
    const currentTotal = Number(countRows[0]?.total ?? 0);
    if (currentTotal >= MAX_RULES) {
      throw Errors.RULE_LIMIT_EXCEEDED(MAX_RULES);
    }

    let priority = dto.priority;
    if (priority === undefined) {
      const maxRes = await this.db
        .select({ maxPrio: sql<number>`COALESCE(MAX(${routingRules.priority}), 0)` })
        .from(routingRules)
        .where(eq(routingRules.isDel, 0));
      priority = Number(maxRes[0]?.maxPrio ?? 0) + 1;
    }

    const inserted = await this.db
      .insert(routingRules)
      .values({
        name: dto.name,
        description: dto.description ?? null,
        priority,
        action: dto.action,
        targetModel: dto.action === 'route' ? (dto.targetModel ?? null) : null,
        rejectMessage: dto.action === 'reject' ? (dto.rejectMessage ?? null) : null,
        conditions: dto.conditions,
        teamId: dto.teamId || null,
        userId: dto.userId || null,
        isActive: dto.isActive,
      })
      .returning();

    await this.cache.reload();
    return mapRuleRow(inserted[0]!);
  }

  public async update(id: number, dto: UpdateRuleDto): Promise<RoutingRule> {
    const existing = await this.getById(id);
    if (dto.conditions) {
      compileConditionNode(dto.conditions, 0);
    }

    const nextAction = dto.action ?? existing.action;
    const nextTargetModel =
      nextAction === 'route'
        ? (dto.targetModel !== undefined ? dto.targetModel : existing.targetModel)
        : null;

    if (nextAction === 'route' && (!nextTargetModel || nextTargetModel.trim() === '')) {
      throw Errors.VALIDATION_FAILED('action 为 route 时必须指定目标模型');
    }

    const updated = await this.db
      .update(routingRules)
      .set({
        name: dto.name ?? existing.name,
        description: dto.description !== undefined ? dto.description : existing.description,
        priority: dto.priority ?? existing.priority,
        action: nextAction,
        targetModel: nextTargetModel,
        rejectMessage:
          dto.rejectMessage !== undefined ? dto.rejectMessage : existing.rejectMessage,
        conditions: (dto.conditions ?? existing.conditions) as ConditionNode,
        teamId: dto.teamId !== undefined ? dto.teamId || null : existing.teamId,
        userId: dto.userId !== undefined ? dto.userId || null : existing.userId,
        isActive: dto.isActive !== undefined ? dto.isActive : existing.isActive,
        updatedAt: new Date(),
      })
      .where(and(eq(routingRules.id, id), eq(routingRules.isDel, 0)))
      .returning();

    await this.cache.reload();
    return mapRuleRow(updated[0]!);
  }

  public async softDelete(id: number): Promise<{ readonly id: number; readonly deleted: boolean }> {
    await this.getById(id);
    await this.db
      .update(routingRules)
      .set({ isDel: 1, isActive: false, updatedAt: new Date() })
      .where(eq(routingRules.id, id));
    await this.cache.reload();
    return { id, deleted: true };
  }

  public async toggle(id: number, isActive?: boolean): Promise<RoutingRule> {
    const existing = await this.getById(id);
    const nextActive = isActive !== undefined ? isActive : !existing.isActive;
    const updated = await this.db
      .update(routingRules)
      .set({ isActive: nextActive, updatedAt: new Date() })
      .where(eq(routingRules.id, id))
      .returning();
    await this.cache.reload();
    return mapRuleRow(updated[0]!);
  }

  public async reorder(ruleIds: readonly number[]): Promise<readonly RoutingRule[]> {
    await this.db.transaction(async (tx) => {
      for (let idx = 0; idx < ruleIds.length; idx += 1) {
        const ruleId = ruleIds[idx]!;
        await tx
          .update(routingRules)
          .set({ priority: idx + 1, updatedAt: new Date() })
          .where(and(eq(routingRules.id, ruleId), eq(routingRules.isDel, 0)));
      }
    });
    const snapshot = await this.cache.reload();
    return snapshot.rules;
  }
}
