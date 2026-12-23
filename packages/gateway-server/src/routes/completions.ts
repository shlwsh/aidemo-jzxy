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
import type { SmartRouteCache, SmartRouteSnapshot } from '../engine/cache.js';
import {
  estimateTokensFromMessages,
  recordAuditLog,
  runSmartRoutePipeline,
} from '../engine/pipeline.js';
import type { MetricsRegistry } from '../middleware/metrics.js';

function getRustGatewayBaseUrl(): string {
  return (process.env.RUST_LLM_GATEWAY_URL ?? 'http://127.0.0.1:8081').replace(/\/+$/, '');
}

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

/**
 * When `liveOnly` is enabled (e.g. from the Smart Chat UI or `x-live-models-only: true`),
 * restrict the candidate pool to real upstream-connected models (`isLiveConfigured === true`).
 */
function buildEffectiveSnapshot(snapshot: SmartRouteSnapshot, liveOnly: boolean): SmartRouteSnapshot {
  if (!liveOnly) return snapshot;

  const liveModels = snapshot.models.filter((m) => m.isLiveConfigured);
  if (liveModels.length === 0) return snapshot;

  const liveNames = new Set(liveModels.map((m) => m.modelName));
  const filteredCompiledRules = snapshot.compiledRules.filter((compiled) => {
    const act = compiled.rule.action;
    if (act === 'reject' || act === 'fallback') return true;
    return Boolean(compiled.rule.targetModel && liveNames.has(compiled.rule.targetModel));
  });

  const liveDefault = liveNames.has(snapshot.fallbackPolicy.globalDefaultModel)
    ? snapshot.fallbackPolicy.globalDefaultModel
    : (liveModels.find((m) => m.isActive && m.isHealthy)?.modelName ?? liveModels[0]!.modelName);

  return {
    ...snapshot,
    models: liveModels,
    compiledRules: filteredCompiledRules,
    fallbackPolicy: {
      ...snapshot.fallbackPolicy,
      globalDefaultModel: liveDefault,
    },
  };
}

function buildLiveFallbackChain(snapshot: SmartRouteSnapshot, chosenModel: string): string[] {
  const liveActiveNames = new Set(
    snapshot.models
      .filter((m) => m.isLiveConfigured && m.isActive && m.isHealthy)
      .map((m) => m.modelName),
  );
  const configured = snapshot.fallbackPolicy.modelFallbacks[chosenModel] ?? [];
  const chain: string[] = [];
  for (const cand of configured) {
    if (cand !== chosenModel && liveActiveNames.has(cand) && !chain.includes(cand)) {
      chain.push(cand);
    }
  }
  for (const m of snapshot.models) {
    if (
      m.modelName !== chosenModel &&
      m.isLiveConfigured &&
      m.isActive &&
      m.isHealthy &&
      !chain.includes(m.modelName)
    ) {
      chain.push(m.modelName);
    }
  }
  return chain;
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

    const snapshot = buildEffectiveSnapshot(deps.cache.getSnapshot(), Boolean(parsed.liveOnly));
    const decision = runSmartRoutePipeline(snapshot, ctx);
    deps.metrics.recordRouteDecision(decision.stage, decision.totalLatencyMs, decision.fallbackTier);
    for (const [hk, hv] of Object.entries(decision.headers)) {
      reply.header(hk, hv);
    }

    await recordAuditLog(deps.db, ctx, decision).catch((err: unknown) => {
      req.log.warn({ err }, 'Failed to record simulate audit log');
    });

    return ok(decision);
  });

  // POST /v1/chat/completions (OpenAI-compatible gateway entry with smart routing + Rust real LLM proxy + SSE)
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
    const liveOnly = Boolean(parsed.live_only || headers['x-live-models-only'] === 'true');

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

    const fullSnapshot = deps.cache.getSnapshot();
    const effectiveSnapshot = buildEffectiveSnapshot(fullSnapshot, liveOnly);
    const decision = runSmartRoutePipeline(effectiveSnapshot, ctx);
    deps.metrics.recordRouteDecision(decision.stage, decision.totalLatencyMs, decision.fallbackTier);

    const detectedCaps = decision.stage2?.detectedCapabilities ?? [];
    const extraHeaders: Record<string, string> = {
      ...decision.headers,
      'x-smart-route-capabilities': detectedCaps.join(','),
    };
    for (const [hk, hv] of Object.entries(extraHeaders)) {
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
    const chosenModelObj = fullSnapshot.models.find((m) => m.modelName === chosenModel);

    const smartRouteMeta = {
      trace_id: decision.traceId,
      stage: decision.stage,
      model: chosenModel,
      provider: decision.selectedProvider,
      rule: decision.matchedRuleName,
      fallback_tier: decision.fallbackTier,
      score: decision.score,
      latency_ms: decision.totalLatencyMs,
      detected_capabilities: detectedCaps,
      stage3_rankings: decision.stage3?.rankings ?? null,
    };

    // If the selected model is a live upstream-configured LLM, execute via Rust LLM Gateway!
    if (chosenModelObj?.isLiveConfigured) {
      const rustUrl = `${getRustGatewayBaseUrl()}/api/rust-llm/chat/completions`;
      const fallbackModels = buildLiveFallbackChain(fullSnapshot, chosenModel);

      try {
        const upstreamRes = await fetch(rustUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: chosenModel,
            messages: parsed.messages,
            stream: parsed.stream,
            temperature: parsed.temperature,
            max_tokens: parsed.max_tokens,
            tools: parsed.tools,
            response_format: parsed.response_format,
            fallback_models: fallbackModels,
            trace_id: traceId,
            smart_route: smartRouteMeta,
          }),
          signal: AbortSignal.timeout(120_000),
        });

        const rustHeaders: Record<string, string> = {};
        for (const key of [
          'x-rust-executed-model',
          'x-rust-executed-provider',
          'x-rust-upstream-latency-ms',
          'x-rust-fallback-used',
          'x-rust-circuit-state',
        ]) {
          const val = upstreamRes.headers.get(key);
          if (val) {
            rustHeaders[key] = val;
            reply.header(key, val);
          }
        }

        if (!upstreamRes.ok) {
          const errText = await upstreamRes.text();
          reply.code(upstreamRes.status);
          try {
            return JSON.parse(errText) as unknown;
          } catch {
            return fail(`Rust 上游代理错误: ${errText}`, upstreamRes.status);
          }
        }

        if (parsed.stream) {
          reply.raw.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            ...extraHeaders,
            ...rustHeaders,
          });

          const reader = upstreamRes.body?.getReader();
          if (reader) {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                reply.raw.write(Buffer.from(value));
              }
            }
          }
          reply.raw.end();
          return reply;
        }

        return (await upstreamRes.json()) as unknown;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        req.log.error({ err, rustUrl, chosenModel }, 'Rust LLM gateway forwarding failed');
        reply.code(502);
        return fail(`Rust LLM 网关转发失败 (${chosenModel}): ${msg}`, 502);
      }
    }

    // Mock fallback for non-live demo models (preserves backward compatibility with demo tests)
    const responseText = `[AI Gateway Smart Route] 已由 ${decision.stage} 路由至 ${chosenModel}（供应商: ${decision.selectedProvider ?? 'unknown'}，路由耗时: ${decision.totalLatencyMs}ms${decision.matchedRuleName ? `，命中规则: ${decision.matchedRuleName}` : ''}${decision.fallbackTier ? `，Fallback Tier-${decision.fallbackTier}` : ''}）。`;

    if (parsed.stream) {
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        ...extraHeaders,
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
      smart_route: smartRouteMeta,
    };
  });
}
