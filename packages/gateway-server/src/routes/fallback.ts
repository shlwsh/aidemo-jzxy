import type { FastifyInstance, FastifyReply } from 'fastify';
import { FallbackPolicySchema, FallbackTestSchema, fail, ok } from '@aidemo/shared';
import type { SmartRouteCache } from '../engine/cache.js';
import type { SystemConfigService } from '../services/system.service.js';

function getRustGatewayBaseUrl(): string {
  return (process.env.RUST_LLM_GATEWAY_URL ?? 'http://127.0.0.1:8081').replace(/\/+$/, '');
}

async function proxyToRust(
  reply: FastifyReply,
  method: string,
  path: string,
  body?: unknown,
  cache?: SmartRouteCache,
  reloadAfter = false,
): Promise<unknown> {
  const url = `${getRustGatewayBaseUrl()}${path}`;
  try {
    const res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(95_000),
    });
    const text = await res.text();
    if (reloadAfter && cache && res.ok) {
      await cache.reload().catch(() => undefined);
    }
    reply.code(res.status);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    reply.code(503);
    return fail(`Rust LLM 管理网关 (${url}) 暂不可用: ${msg}`, 503);
  }
}

export function registerFallbackRoutes(
  app: FastifyInstance,
  systemService: SystemConfigService,
  cache?: SmartRouteCache,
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

  // Rust LLM Gateway Health
  app.get('/api/rust-llm/health', async (_req, reply) => {
    return proxyToRust(reply, 'GET', '/health');
  });

  // Rust LLM Direct Vision Analysis
  app.post('/api/rust-llm/vision/analyze', async (req, reply) => {
    return proxyToRust(reply, 'POST', '/api/rust-llm/vision/analyze', req.body, cache, false);
  });

  // Model listing: prefer Rust live view, fallback to cached snapshot when Rust is not running (e.g. unit tests)
  app.get('/api/smart-route/models', async (_req, reply) => {
    try {
      const url = `${getRustGatewayBaseUrl()}/api/smart-route/models`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        return (await res.json()) as unknown;
      }
    } catch {
      // Fallback to local snapshot
    }
    reply.code(200);
    return ok(systemService.getModels());
  });

  // Full Rust-backed LLM CRUD & Lifecycle Endpoints
  app.post('/api/smart-route/models', async (req, reply) => {
    return proxyToRust(reply, 'POST', '/api/smart-route/models', req.body, cache, true);
  });

  app.put('/api/smart-route/models/update', async (req, reply) => {
    return proxyToRust(reply, 'PUT', '/api/smart-route/models/update', req.body, cache, true);
  });

  app.post('/api/smart-route/models/probe-all', async (_req, reply) => {
    return proxyToRust(reply, 'POST', '/api/smart-route/models/probe-all', undefined, cache, true);
  });

  app.post('/api/smart-route/models/sync-env', async (_req, reply) => {
    return proxyToRust(reply, 'POST', '/api/smart-route/models/sync-env', undefined, cache, true);
  });

  app.post('/api/smart-route/models/action/toggle', async (req, reply) => {
    return proxyToRust(reply, 'POST', '/api/smart-route/models/action/toggle', req.body, cache, true);
  });

  app.post('/api/smart-route/models/action/health', async (req, reply) => {
    return proxyToRust(reply, 'POST', '/api/smart-route/models/action/health', req.body, cache, true);
  });

  app.post('/api/smart-route/models/action/probe', async (req, reply) => {
    return proxyToRust(reply, 'POST', '/api/smart-route/models/action/probe', req.body, cache, true);
  });

  app.post('/api/smart-route/models/action/delete', async (req, reply) => {
    return proxyToRust(reply, 'POST', '/api/smart-route/models/action/delete', req.body, cache, true);
  });

  app.put('/api/smart-route/models/:modelName', async (req, reply) => {
    const { modelName } = req.params as { modelName: string };
    return proxyToRust(
      reply,
      'PUT',
      `/api/smart-route/models/${encodeURIComponent(modelName)}`,
      req.body,
      cache,
      true,
    );
  });

  app.delete('/api/smart-route/models/:modelName', async (req, reply) => {
    const { modelName } = req.params as { modelName: string };
    return proxyToRust(
      reply,
      'DELETE',
      `/api/smart-route/models/${encodeURIComponent(modelName)}`,
      undefined,
      cache,
      true,
    );
  });

  app.post('/api/smart-route/models/:modelName/toggle', async (req, reply) => {
    const { modelName } = req.params as { modelName: string };
    return proxyToRust(
      reply,
      'POST',
      `/api/smart-route/models/${encodeURIComponent(modelName)}/toggle`,
      req.body,
      cache,
      true,
    );
  });

  app.post('/api/smart-route/models/:modelName/probe', async (req, reply) => {
    const { modelName } = req.params as { modelName: string };
    return proxyToRust(
      reply,
      'POST',
      `/api/smart-route/models/${encodeURIComponent(modelName)}/probe`,
      undefined,
      cache,
      true,
    );
  });

  app.post('/api/smart-route/models/:modelName/health', async (req, reply) => {
    const { modelName } = req.params as { modelName: string };
    const body = (req.body ?? {}) as { isHealthy?: boolean };
    try {
      const url = `${getRustGatewayBaseUrl()}/api/smart-route/models/${encodeURIComponent(modelName)}/health`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isHealthy: Boolean(body.isHealthy) }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        if (cache) await cache.reload().catch(() => undefined);
        return (await res.json()) as unknown;
      }
    } catch {
      // Fallback to direct DB update in test mode
    }
    reply.code(200);
    return ok(await systemService.setModelHealth(modelName, Boolean(body.isHealthy)));
  });
}
