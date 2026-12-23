import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { SmartRouteCache } from '../engine/cache.js';
import type { MetricsRegistry } from '../middleware/metrics.js';

export function registerHealthRoutes(
  app: FastifyInstance,
  deps: {
    readonly pool: Pool;
    readonly cache: SmartRouteCache;
    readonly metrics: MetricsRegistry;
  },
): void {
  app.get('/health', async () => {
    const snap = deps.cache.getSnapshot();
    return {
      status: 'ok',
      service: 'ai-gateway-ts',
      cacheVersion: snap.version,
      cacheUpdatedAt: snap.updatedAt,
      modelsCount: snap.models.length,
      rulesCount: snap.rules.length,
      timestamp: new Date().toISOString(),
    };
  });

  app.get('/live', async () => ({ status: 'alive', timestamp: new Date().toISOString() }));

  app.get('/ready', async (_req, reply) => {
    try {
      await deps.pool.query('SELECT 1');
      const snap = deps.cache.getSnapshot();
      if (snap.version === 0) {
        reply.code(503);
        return { status: 'not_ready', reason: 'cache_not_loaded' };
      }
      return { status: 'ready', cacheVersion: snap.version };
    } catch {
      reply.code(503);
      return { status: 'not_ready', reason: 'database_unavailable' };
    }
  });

  app.get('/metrics', async (_req, reply) => {
    reply.header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    return deps.metrics.renderPrometheus(deps.cache.getSnapshot().version);
  });
}
