import type { FastifyInstance } from 'fastify';
import { Errors, FallbackPolicySchema, FallbackTestSchema, ok } from '@aidemo/shared';
import type {
  CreateModelInput,
  ModelsService,
  UpdateModelInput,
} from '../llm/models.service.js';
import type { UpstreamExecutor, VisionAnalyzeInput } from '../llm/upstream.js';
import type { SystemConfigService } from '../services/system.service.js';

export function registerFallbackRoutes(
  app: FastifyInstance,
  systemService: SystemConfigService,
  modelsService: ModelsService,
  upstreamExecutor: UpstreamExecutor,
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

  // TS LLM Engine Health Summary
  app.get('/api/llm/health', async () => modelsService.getHealthSummary());

  // Direct Local / Base64 Vision Analysis
  app.post('/api/llm/vision/analyze', async (req) => {
    const body = (req.body ?? {}) as VisionAnalyzeInput;
    return ok(await upstreamExecutor.analyzeVision(body));
  });

  // Full TS-backed LLM CRUD & Lifecycle Endpoints
  app.get('/api/smart-route/models', async () => ok(await modelsService.listModels()));

  app.post('/api/smart-route/models', async (req, reply) => {
    const body = (req.body ?? {}) as CreateModelInput;
    const created = await modelsService.createModel(body);
    reply.code(201);
    return ok(created, 201);
  });

  app.put('/api/smart-route/models/update', async (req) => {
    const body = (req.body ?? {}) as UpdateModelInput;
    if (!body.modelName || body.modelName.trim() === '') {
      throw Errors.VALIDATION_FAILED('请求体缺少 modelName');
    }
    return ok(await modelsService.updateModel(body.modelName.trim(), body));
  });

  app.post('/api/smart-route/models/probe-all', async () => {
    return ok(await upstreamExecutor.probeAllModels());
  });

  app.post('/api/smart-route/models/sync-env', async () => {
    return ok(await modelsService.syncEnvModels(true));
  });

  app.post('/api/smart-route/models/action/toggle', async (req) => {
    const body = (req.body ?? {}) as { modelName?: string; isActive?: boolean };
    if (!body.modelName) throw Errors.VALIDATION_FAILED('请求体缺少 modelName');
    return ok(await modelsService.toggleModel(body.modelName, Boolean(body.isActive)));
  });

  app.post('/api/smart-route/models/action/health', async (req) => {
    const body = (req.body ?? {}) as { modelName?: string; isHealthy?: boolean };
    if (!body.modelName) throw Errors.VALIDATION_FAILED('请求体缺少 modelName');
    return ok(await modelsService.setModelHealth(body.modelName, Boolean(body.isHealthy)));
  });

  app.post('/api/smart-route/models/action/probe', async (req) => {
    const body = (req.body ?? {}) as { modelName?: string };
    if (!body.modelName) throw Errors.VALIDATION_FAILED('请求体缺少 modelName');
    return ok(await upstreamExecutor.probeModel(body.modelName));
  });

  app.post('/api/smart-route/models/action/delete', async (req) => {
    const body = (req.body ?? {}) as { modelName?: string };
    if (!body.modelName) throw Errors.VALIDATION_FAILED('请求体缺少 modelName');
    return ok(await modelsService.softDeleteModel(body.modelName));
  });

  app.put('/api/smart-route/models/:modelName', async (req) => {
    const { modelName } = req.params as { modelName: string };
    const body = (req.body ?? {}) as UpdateModelInput;
    return ok(await modelsService.updateModel(modelName, body));
  });

  app.delete('/api/smart-route/models/:modelName', async (req) => {
    const { modelName } = req.params as { modelName: string };
    return ok(await modelsService.softDeleteModel(modelName));
  });

  app.post('/api/smart-route/models/:modelName/toggle', async (req) => {
    const { modelName } = req.params as { modelName: string };
    const body = (req.body ?? {}) as { isActive?: boolean };
    return ok(await modelsService.toggleModel(modelName, Boolean(body.isActive)));
  });

  app.post('/api/smart-route/models/:modelName/probe', async (req) => {
    const { modelName } = req.params as { modelName: string };
    return ok(await upstreamExecutor.probeModel(modelName));
  });

  app.post('/api/smart-route/models/:modelName/health', async (req) => {
    const { modelName } = req.params as { modelName: string };
    const body = (req.body ?? {}) as { isHealthy?: boolean };
    return ok(await modelsService.setModelHealth(modelName, Boolean(body.isHealthy)));
  });
}
