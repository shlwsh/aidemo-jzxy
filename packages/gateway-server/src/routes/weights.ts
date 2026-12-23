import type { FastifyInstance } from 'fastify';
import { UpsertWeightSchema, ok, type RuleScope } from '@aidemo/shared';
import type { WeightsService } from '../services/weights.service.js';

export function registerWeightsRoutes(
  app: FastifyInstance,
  weightsService: WeightsService,
): void {
  app.get('/api/smart-route/weights', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const scope: RuleScope =
      q.scope === 'team' || q.scope === 'user' ? q.scope : 'global';
    return ok(weightsService.getWeights(scope, q.teamId, q.userId));
  });

  const setHandler = async (req: { body: unknown }) => {
    const parsed = UpsertWeightSchema.parse(req.body);
    return ok(await weightsService.upsert(parsed));
  };
  app.put('/api/smart-route/weights', setHandler);
  app.post('/api/smart-route/weights', setHandler);

  app.post('/api/smart-route/weights/reset', async (req) => {
    const body = (req.body ?? {}) as { scope?: RuleScope; teamId?: string; userId?: string };
    const scope: RuleScope =
      body.scope === 'team' || body.scope === 'user' ? body.scope : 'global';
    return ok(await weightsService.reset(scope, body.teamId, body.userId));
  });
}
