import type { FastifyInstance } from 'fastify';
import {
  CreateRuleSchema,
  Errors,
  ReorderRulesSchema,
  UpdateRuleSchema,
  ok,
  type RuleScope,
} from '@aidemo/shared';
import type { RulesService } from '../services/rules.service.js';

export function registerRulesRoutes(app: FastifyInstance, rulesService: RulesService): void {
  // GET /api/v1/routing/rules
  app.get('/api/v1/routing/rules', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const isActive =
      q.isActive === 'true' ? true : q.isActive === 'false' ? false : undefined;
    const scope =
      q.scope === 'global' || q.scope === 'team' || q.scope === 'user'
        ? (q.scope as RuleScope)
        : undefined;
    const data = await rulesService.list({
      search: q.search,
      isActive,
      scope,
      pageNo: q.pageNo ? Number(q.pageNo) : 1,
      pageSize: q.pageSize ? Number(q.pageSize) : 20,
    });
    return ok(data);
  });

  // GET /api/v1/routing/rules/:id
  app.get('/api/v1/routing/rules/:id', async (req) => {
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      throw Errors.VALIDATION_FAILED('无效的规则 ID');
    }
    return ok(await rulesService.getById(id));
  });

  // POST /api/v1/routing/rules
  app.post('/api/v1/routing/rules', async (req, reply) => {
    const parsed = CreateRuleSchema.parse(req.body);
    const created = await rulesService.create(parsed);
    reply.code(201);
    return ok(created, 201);
  });

  // PUT /api/v1/routing/rules/:id
  app.put('/api/v1/routing/rules/:id', async (req) => {
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      throw Errors.VALIDATION_FAILED('无效的规则 ID');
    }
    const parsed = UpdateRuleSchema.parse(req.body);
    return ok(await rulesService.update(id, parsed));
  });

  // DELETE /api/v1/routing/rules/:id (soft delete is_del=1)
  app.delete('/api/v1/routing/rules/:id', async (req) => {
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      throw Errors.VALIDATION_FAILED('无效的规则 ID');
    }
    return ok(await rulesService.softDelete(id));
  });

  // POST/PUT /api/v1/routing/rules/reorder
  const reorderHandler = async (req: { body: unknown }) => {
    const parsed = ReorderRulesSchema.parse(req.body);
    return ok(await rulesService.reorder(parsed.ruleIds));
  };
  app.post('/api/v1/routing/rules/reorder', reorderHandler);
  app.put('/api/v1/routing/rules/reorder', reorderHandler);

  // POST/PATCH /api/v1/routing/rules/:id/toggle
  const toggleHandler = async (req: { params: unknown; body: unknown }) => {
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      throw Errors.VALIDATION_FAILED('无效的规则 ID');
    }
    const body = (req.body ?? {}) as { isActive?: boolean };
    return ok(await rulesService.toggle(id, body.isActive));
  };
  app.post('/api/v1/routing/rules/:id/toggle', toggleHandler);
  app.patch('/api/v1/routing/rules/:id/toggle', toggleHandler);
}
