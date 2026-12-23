import type { FastifyInstance } from 'fastify';
import { FallbackPolicySchema, FallbackTestSchema, ok } from '@aidemo/shared';
import type { SystemConfigService } from '../services/system.service.js';

export function registerFallbackRoutes(
  app: FastifyInstance,
  systemService: SystemConfigService,
): void {
  app.get('/api/smart-route/fallback', async () => ok(systemService.getFallbackPolicy()));

  const updateHandler = async (req: { body: unknown }) => {
    const parsed = FallbackPolicySchema.parse(req.body);
    return ok(await systemService.updateFallbackPolicy(parsed));
  };
  app.put('/api/smart-route/fallback', updateHandler);
  app.post('/api/smart-route/fallback', updateHandler);

  app.post('/api/smart-route/fallback/test', async (req) => {
    const parsed = FallbackTestSchema.parse(req.body);
    return ok(systemService.testFallback(parsed));
  });

  app.get('/api/smart-route/models', async () => ok(systemService.getModels()));

  app.post('/api/smart-route/models/:modelName/health', async (req) => {
    const { modelName } = req.params as { modelName: string };
    const body = (req.body ?? {}) as { isHealthy?: boolean };
    return ok(await systemService.setModelHealth(modelName, Boolean(body.isHealthy)));
  });
}
