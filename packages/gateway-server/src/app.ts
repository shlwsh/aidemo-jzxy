import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { ZodError } from 'zod';
import { BusinessException, Errors, fail } from '@aidemo/shared';
import { createDbConnection, type DbConnection } from './db/client.js';
import { SmartRouteCache } from './engine/cache.js';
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
  await cache.reload();

  const refreshMs =
    options.cacheRefreshIntervalMs ?? Number(process.env.CACHE_REFRESH_INTERVAL_MS ?? 30000);
  if (refreshMs > 0) {
    cache.startAutoRefresh(refreshMs);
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
      'x-rust-executed-model',
      'x-rust-executed-provider',
      'x-rust-upstream-latency-ms',
      'x-rust-fallback-used',
      'x-rust-circuit-state',
    ],
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'AI Gateway 智能路由 API (TypeScript)',
        description:
          '三阶段智能路由决策引擎、三层 Fallback 容灾、路由规则/能力矩阵/评分权重管理与 OpenAI 兼容网关接口',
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
  registerFallbackRoutes(app, systemService, cache);
  registerSystemRoutes(app, systemService);
  registerCompletionsRoutes(app, { db: dbConn.db, cache, metrics });

  return {
    app,
    dbConn,
    cache,
    close: async () => {
      cache.stopAutoRefresh();
      await app.close();
      await dbConn.pool.end();
    },
  };
}
