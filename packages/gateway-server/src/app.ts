import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { ZodError } from 'zod';
import { BusinessException, Errors, fail } from '@aidemo/shared';
import { createDbConnection, type DbConnection } from './db/client.js';
import { SmartRouteCache } from './engine/cache.js';
import { ModelGuard } from './llm/guard.js';
import { ModelsService } from './llm/models.service.js';
import { UpstreamExecutor } from './llm/upstream.js';
import { MetricsRegistry } from './middleware/metrics.js';
import { MatrixService } from './services/matrix.service.js';
import { RulesService } from './services/rules.service.js';
import { SystemConfigService } from './services/system.service.js';
import { WeightsService } from './services/weights.service.js';
import { registerCompletionsRoutes } from './routes/completions.js';
import { registerFallbackRoutes } from './routes/fallback.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerMatrixRoutes } from './routes/matrix.js';
import { registerRulesRoutes } from './routes/rules.js';
import { registerSystemRoutes } from './routes/system.js';
import { registerWeightsRoutes } from './routes/weights.js';

export interface BuildAppOptions {
  readonly databaseUrl?: string;
  readonly cacheRefreshIntervalMs?: number;
  readonly requireResourceKey?: boolean;
  readonly logger?: boolean;
  readonly syncEnvOnBoot?: boolean;
  readonly probeIntervalSecs?: number;
}

export interface BuiltApp {
  readonly app: FastifyInstance;
  readonly dbConn: DbConnection;
  readonly cache: SmartRouteCache;
  readonly close: () => Promise<void>;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<BuiltApp> {
  const dbConn = createDbConnection(options.databaseUrl);
  const cache = new SmartRouteCache(dbConn.db);

  const cbFailureThreshold = Number(process.env.LLM_CB_FAILURE_THRESHOLD ?? 3);
  const cbCooldownSecs = Number(process.env.LLM_CB_COOLDOWN_SECS ?? 30);
  const guard = new ModelGuard(cbFailureThreshold, cbCooldownSecs);
  const modelsService = new ModelsService(dbConn.db, cache, guard);
  const upstreamExecutor = new UpstreamExecutor(modelsService, guard, cache);

  const refreshMs =
    options.cacheRefreshIntervalMs ?? Number(process.env.CACHE_REFRESH_INTERVAL_MS ?? 30000);

  // Sync Qwen4 + .env models into PostgreSQL on normal server boot (skip in isolated unit tests when refreshMs === 0)
  const shouldSyncEnv = options.syncEnvOnBoot ?? refreshMs > 0;
  if (shouldSyncEnv) {
    try {
      const synced = await modelsService.syncEnvModels(false);
      console.log(`[ts-llm-gateway] Synced Qwen4 & .env models: ${synced.syncedModels.join(', ')}`);
    } catch (err) {
      console.warn('[ts-llm-gateway] Startup env model sync warning:', err);
    }
  } else {
    await cache.reload();
  }

  if (refreshMs > 0) {
    cache.startAutoRefresh(refreshMs);
  }

  const probeSecs =
    options.probeIntervalSecs ??
    (refreshMs > 0 ? Number(process.env.LLM_PROBE_INTERVAL_SECS ?? 120) : 0);
  if (probeSecs > 0) {
    upstreamExecutor.startBackgroundProbe(probeSecs);
  }

  const metrics = new MetricsRegistry();
  const rulesService = new RulesService(dbConn.db, cache);
  const matrixService = new MatrixService(dbConn.db, cache);
  const weightsService = new WeightsService(dbConn.db, cache);
  const systemService = new SystemConfigService(dbConn.db, cache);

  const app = Fastify({
    logger: options.logger ? { level: process.env.LOG_LEVEL ?? 'info' } : false,
  });

  await app.register(cors, {
    origin: true,
    exposedHeaders: [
      'x-trace-id',
      'x-smart-route-stage',
      'x-smart-route-model',
      'x-smart-route-provider',
      'x-smart-route-rule',
      'x-smart-route-latency-ms',
      'x-smart-route-fallback-tier',
      'x-smart-route-score',
      'x-smart-route-capabilities',
      'x-llm-executed-model',
      'x-llm-executed-provider',
      'x-llm-upstream-latency-ms',
      'x-llm-fallback-used',
      'x-llm-circuit-state',
    ],
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'AI Gateway 智能路由与大模型管理 API (TypeScript)',
        description:
          '纯 TypeScript 实现的三阶段智能路由决策引擎、大模型全生命周期管理、限流熔断、健康探活、三层 Fallback 容灾与 OpenAI 兼容网关接口',
        version: '1.0.0',
      },
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/swagger-ui',
  });

  app.get('/api-docs/openapi.json', async () => app.swagger());

  const requireResourceKey =
    options.requireResourceKey ?? process.env.REQUIRE_RESOURCE_KEY === 'true';

  app.addHook('onRequest', async (req) => {
    if (
      requireResourceKey &&
      req.url.startsWith('/v1/') &&
      !req.headers['x-resource-key']
    ) {
      throw Errors.UNAUTHORIZED();
    }
  });

  app.addHook('onResponse', async (req, reply) => {
    metrics.recordHttpRequest(req.method, req.routeOptions.url ?? req.url, reply.statusCode);
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof BusinessException) {
      reply.code(err.statusCode).send(fail(err.message, err.statusCode));
      return;
    }
    if (err instanceof ZodError) {
      const msg = err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
      reply.code(400).send(fail(`参数校验失败: ${msg}`, 400));
      return;
    }
    req.log.error({ err }, 'Unhandled gateway error');
    const message = err instanceof Error ? err.message : '服务器内部异常';
    reply.code(500).send(fail(message, 500));
  });

  registerHealthRoutes(app, { pool: dbConn.pool, cache, metrics });
  registerRulesRoutes(app, rulesService);
  registerMatrixRoutes(app, matrixService);
  registerWeightsRoutes(app, weightsService);
  registerFallbackRoutes(app, systemService, modelsService, upstreamExecutor);
  registerSystemRoutes(app, systemService);
  registerCompletionsRoutes(app, { db: dbConn.db, cache, metrics, upstreamExecutor });

  return {
    app,
    dbConn,
    cache,
    close: async () => {
      upstreamExecutor.stopBackgroundProbe();
      cache.stopAutoRefresh();
      await app.close();
      await dbConn.pool.end();
    },
  };
}
