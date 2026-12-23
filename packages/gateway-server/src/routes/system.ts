import type { FastifyInstance } from 'fastify';
import { ClassifierConfigSchema, FeatureFlagSchema, ok } from '@aidemo/shared';
import type { SystemConfigService } from '../services/system.service.js';

export function registerSystemRoutes(
  app: FastifyInstance,
  systemService: SystemConfigService,
): void {
  app.get('/api/smart-route/feature-flag', async () => ok(systemService.getFeatureFlags()));

  const flagHandler = async (req: { body: unknown }) => {
    const parsed = FeatureFlagSchema.parse(req.body);
    return ok(await systemService.updateFeatureFlags(parsed));
  };
  app.put('/api/smart-route/feature-flag', flagHandler);
  app.post('/api/smart-route/feature-flag', flagHandler);

  app.get('/api/smart-route/classifier-config', async () =>
    ok(systemService.getClassifierConfig()),
  );

  const classifierHandler = async (req: { body: unknown }) => {
    const parsed = ClassifierConfigSchema.parse(req.body);
    return ok(await systemService.updateClassifierConfig(parsed));
  };
  app.put('/api/smart-route/classifier-config', classifierHandler);
  app.post('/api/smart-route/classifier-config', classifierHandler);

  app.get('/api/smart-route/audit-logs', async (req) => {
    const q = req.query as { limit?: string };
    const limit = q.limit ? Number(q.limit) : 50;
    return ok(await systemService.listAuditLogs(limit));
  });
}
