import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  ChatCompletionRequestSchema,
  SimulateRouteSchema,
  fail,
  ok,
  type RoutingRequestContext,
  type SensitivityLevel,
} from '@aidemo/shared';
import type { GatewayDb } from '../db/client.js';
import type { SmartRouteCache } from '../engine/cache.js';
import {
  estimateTokensFromMessages,
  recordAuditLog,
  runSmartRoutePipeline,
} from '../engine/pipeline.js';
import type { MetricsRegistry } from '../middleware/metrics.js';

function normalizeHeaders(raw: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') {
      out[k.toLowerCase()] = v;
    } else if (Array.isArray(v) && v[0]) {
      out[k.toLowerCase()] = v[0];
    }
  }
  return out;
}

export function registerCompletionsRoutes(
  app: FastifyInstance,
  deps: {
    readonly db: GatewayDb;
    readonly cache: SmartRouteCache;
    readonly metrics: MetricsRegistry;
  },
): void {
  // POST /api/smart-route/simulate (Interactive Decision Trace)
  app.post('/api/smart-route/simulate', async (req, reply) => {
    const parsed = SimulateRouteSchema.parse(req.body);
    const traceId = `trace_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const lowerHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed.headers)) {
      lowerHeaders[k.toLowerCase()] = v;
    }

    const ctx: RoutingRequestContext = {
      traceId,
      requestedModel: parsed.model ?? 'auto',
      messages: parsed.messages,
      teamId: parsed.teamId,
      userId: parsed.userId,
      headers: lowerHeaders,
      estimatedTokens: parsed.estimatedTokens ?? estimateTokensFromMessages(parsed.messages),
      sensitivityLevel: parsed.sensitivityLevel,
      costBudgetUsage: parsed.costBudgetUsage,
      geoCountry: parsed.geoCountry,
      hasTools: parsed.hasTools,
      requireJson: parsed.requireJson,
      simulatedFailedModels: parsed.simulatedFailedModels,
      simulatedFailedProviders: parsed.simulatedFailedProviders,
    };

    const decision = runSmartRoutePipeline(deps.cache.getSnapshot(), ctx);
    deps.metrics.recordRouteDecision(decision.stage, decision.totalLatencyMs, decision.fallbackTier);
    for (const [hk, hv] of Object.entries(decision.headers)) {
      reply.header(hk, hv);
    }

    await recordAuditLog(deps.db, ctx, decision).catch((err: unknown) => {
      req.log.warn({ err }, 'Failed to record simulate audit log');
    });

    return ok(decision);
  });

  // POST /v1/chat/completions (OpenAI-compatible gateway entry with smart routing + SSE)
  app.post('/v1/chat/completions', async (req, reply) => {
    const parsed = ChatCompletionRequestSchema.parse(req.body);
    const headers = normalizeHeaders(req.headers);
    const traceId = headers['x-trace-id'] ?? `trace_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

    const sensitivityHeader = headers['x-sensitivity-level'];
    const sensitivityLevel: SensitivityLevel =
      sensitivityHeader === 'medium' ||
      sensitivityHeader === 'high_risk' ||
      sensitivityHeader === 'critical'
        ? sensitivityHeader
        : 'low';

    const budgetUsage = headers['x-cost-budget-usage']
      ? Number(headers['x-cost-budget-usage'])
      : 0.2;
    const tokenHeader = headers['x-token-estimate'] ? Number(headers['x-token-estimate']) : undefined;

    const ctx: RoutingRequestContext = {
      traceId,
      requestedModel: parsed.model ?? 'auto',
      messages: parsed.messages,
      teamId: headers['x-team-id'],
      userId: headers['x-user-id'],
      headers,
      estimatedTokens:
        tokenHeader && Number.isFinite(tokenHeader)
          ? tokenHeader
          : estimateTokensFromMessages(parsed.messages),
      sensitivityLevel,
      costBudgetUsage: Number.isFinite(budgetUsage) ? budgetUsage : 0.2,
      geoCountry: headers['x-geo-country'],
      hasTools: Boolean(parsed.tools && parsed.tools.length > 0),
      requireJson:
        parsed.response_format?.type === 'json_object' ||
        parsed.response_format?.type === 'json_schema' ||
        headers['x-require-json'] === 'true',
    };

    const decision = runSmartRoutePipeline(deps.cache.getSnapshot(), ctx);
    deps.metrics.recordRouteDecision(decision.stage, decision.totalLatencyMs, decision.fallbackTier);

    for (const [hk, hv] of Object.entries(decision.headers)) {
      reply.header(hk, hv);
    }

    await recordAuditLog(deps.db, ctx, decision).catch((err: unknown) => {
      req.log.warn({ err }, 'Failed to record chat completion audit log');
    });

    if (decision.rejected) {
      reply.code(403);
      return fail(decision.rejectMessage ?? '请求被路由安全策略拦截', 403);
    }

    const chosenModel = decision.selectedModel ?? 'gpt-4o-mini';
    const responseText = `[AI Gateway Smart Route] 已由 ${decision.stage} 路由至 ${chosenModel}（供应商: ${decision.selectedProvider ?? 'unknown'}，路由耗时: ${decision.totalLatencyMs}ms${decision.matchedRuleName ? `，命中规则: ${decision.matchedRuleName}` : ''}${decision.fallbackTier ? `，Fallback Tier-${decision.fallbackTier}` : ''}）。`;

    if (parsed.stream) {
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        ...decision.headers,
      });

      const chunks = [responseText.slice(0, 28), responseText.slice(28)];
      for (const chunk of chunks) {
        const payload = {
          id: `chatcmpl-${traceId}`,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: chosenModel,
          choices: [{ index: 0, delta: { role: 'assistant', content: chunk }, finish_reason: null }],
        };
        reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
      const donePayload = {
        id: `chatcmpl-${traceId}`,
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model: chosenModel,
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      };
      reply.raw.write(`data: ${JSON.stringify(donePayload)}\n\n`);
      reply.raw.write('data: [DONE]\n\n');
      reply.raw.end();
      return reply;
    }

    return {
      id: `chatcmpl-${traceId}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: chosenModel,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: responseText },
          finish_reason: 'stop',
        },
      ],
      usage: {
        prompt_tokens: ctx.estimatedTokens,
        completion_tokens: 48,
        total_tokens: ctx.estimatedTokens + 48,
      },
      smart_route: {
        trace_id: decision.traceId,
        stage: decision.stage,
        provider: decision.selectedProvider,
        rule: decision.matchedRuleName,
        fallback_tier: decision.fallbackTier,
        score: decision.score,
        latency_ms: decision.totalLatencyMs,
      },
    };
  });
}
