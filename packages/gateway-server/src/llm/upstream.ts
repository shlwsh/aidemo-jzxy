import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyReply } from 'fastify';
import { fail, type ChatMessage } from '@aidemo/shared';
import type { SmartRouteCache } from '../engine/cache.js';
import type { ModelGuard } from './guard.js';
import type { ModelsService, RawModelRecord } from './models.service.js';

export interface ProbeResult {
  readonly modelName: string;
  readonly endpointTested: string;
  readonly usedFallbackEndpoint: boolean;
  readonly healthy: boolean;
  readonly latencyMs: number;
  readonly statusCode: number | null;
  readonly discoveredModels: readonly string[];
  readonly error: string | null;
  readonly checkedAt: string;
}

export interface ForwardChatParams {
  readonly model: string;
  readonly messages: readonly ChatMessage[];
  readonly stream: boolean;
  readonly temperature?: number;
  readonly max_tokens?: number;
  readonly tools?: readonly unknown[];
  readonly response_format?: { readonly type: string };
  readonly fallbackModels: readonly string[];
  readonly traceId: string;
  readonly smartRouteMeta: Record<string, unknown>;
}

export interface VisionAnalyzeInput {
  readonly model?: string;
  readonly imagePath?: string;
  readonly imageBase64?: string;
  readonly mimeType?: string;
  readonly prompt?: string;
  readonly maxTokens?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function guessMimeFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/png';
}

export class UpstreamExecutor {
  private bgTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly modelsService: ModelsService,
    private readonly guard: ModelGuard,
    private readonly cache: SmartRouteCache,
  ) {}

  public startBackgroundProbe(intervalSecs: number): void {
    this.stopBackgroundProbe();
    if (intervalSecs <= 0) return;

    const runCycle = async () => {
      try {
        const results = await this.probeAllModels();
        for (const r of results) {
          console.log(
            `[ts-llm-gateway] Background probe model=${r.modelName} healthy=${r.healthy} latency_ms=${r.latencyMs} used_fallback=${r.usedFallbackEndpoint}`,
          );
        }
      } catch (err) {
        console.error('[ts-llm-gateway] Background probe error:', err);
      }
    };

    const initial = setTimeout(() => {
      void runCycle();
    }, 2000);
    initial.unref();

    this.bgTimer = setInterval(() => {
      void runCycle();
    }, intervalSecs * 1000);
    this.bgTimer.unref();
  }

  public stopBackgroundProbe(): void {
    if (this.bgTimer) {
      clearInterval(this.bgTimer);
      this.bgTimer = null;
    }
  }

  public async probeModel(modelName: string): Promise<ProbeResult> {
    const model = await this.modelsService.getModelRaw(modelName);
    if (!model) {
      throw new Error(`模型 ${modelName} 不存在`);
    }
    const result = await this.probeModelRecord(model);
    await this.cache.reload().catch(() => undefined);
    return result;
  }

  public async probeAllModels(): Promise<ProbeResult[]> {
    const all = await this.modelsService.listModelsRaw();
    const live = all.filter((m) => m.isActive && Boolean(m.baseUrl && m.baseUrl.trim() !== ''));
    const results = await Promise.all(live.map((m) => this.probeModelRecord(m)));
    await this.cache.reload().catch(() => undefined);
    return results;
  }

  private async probeModelRecord(model: RawModelRecord): Promise<ProbeResult> {
    const primaryBase = model.baseUrl?.trim();
    if (!primaryBase) {
      return {
        modelName: model.modelName,
        endpointTested: '',
        usedFallbackEndpoint: false,
        healthy: false,
        latencyMs: 0,
        statusCode: null,
        discoveredModels: [],
        error: '未配置上游 base_url（仅元数据演示模型）',
        checkedAt: new Date().toISOString(),
      };
    }

    let endpointTested = primaryBase;
    let usedFallback = false;
    let outcome:
      | { ok: true; status: number; latencyMs: number; discovered: string[] }
      | { ok: false; error: string };

    try {
      const res = await this.probeEndpoint(primaryBase, model.apiKey, model.upstreamModel, 15_000);
      outcome = { ok: true, ...res };
    } catch (primaryErr) {
      const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      const fbBase = model.fallbackBaseUrl?.trim();
      if (fbBase) {
        const fbModel = model.fallbackUpstreamModel?.trim() || model.upstreamModel;
        const fbKey = model.fallbackApiKey ?? model.apiKey;
        try {
          const fbRes = await this.probeEndpoint(fbBase, fbKey, fbModel, 15_000);
          endpointTested = fbBase;
          usedFallback = true;
          outcome = { ok: true, ...fbRes };
        } catch (fbErr) {
          const fbMsg = fbErr instanceof Error ? fbErr.message : String(fbErr);
          outcome = { ok: false, error: `主端点失败: ${primaryMsg}; 备端点失败: ${fbMsg}` };
        }
      } else {
        outcome = { ok: false, error: primaryMsg };
      }
    }

    if (outcome.ok) {
      const { state, consecutiveFailures } = this.guard.recordSuccess(model.modelName);
      await this.modelsService.recordCallOutcome({
        modelName: model.modelName,
        healthy: true,
        latencyMs: outcome.latencyMs,
        circuitState: state,
        consecutiveFailures,
        lastError: null,
      });
      return {
        modelName: model.modelName,
        endpointTested,
        usedFallbackEndpoint: usedFallback,
        healthy: true,
        latencyMs: outcome.latencyMs,
        statusCode: outcome.status,
        discoveredModels: outcome.discovered,
        error: null,
        checkedAt: new Date().toISOString(),
      };
    }

    const { state, consecutiveFailures } = this.guard.recordFailure(model.modelName);
    await this.modelsService.recordCallOutcome({
      modelName: model.modelName,
      healthy: false,
      latencyMs: null,
      circuitState: state,
      consecutiveFailures,
      lastError: outcome.error,
    });
    return {
      modelName: model.modelName,
      endpointTested,
      usedFallbackEndpoint: usedFallback,
      healthy: false,
      latencyMs: 0,
      statusCode: null,
      discoveredModels: [],
      error: outcome.error,
      checkedAt: new Date().toISOString(),
    };
  }

  private async probeEndpoint(
    baseUrl: string,
    apiKey: string | null,
    upstreamModel: string,
    timeoutMs: number,
  ): Promise<{ status: number; latencyMs: number; discovered: string[] }> {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const headers: Record<string, string> = {};
    if (apiKey && apiKey.trim() !== '') {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }

    const start = Date.now();
    const res = await fetch(`${cleanBase}/models`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - start;

    if (res.ok) {
      let discovered: string[] = [];
      try {
        const body = (await res.json()) as { data?: Array<{ id?: string }> };
        if (Array.isArray(body.data)) {
          discovered = body.data
            .map((d) => d.id)
            .filter((id): id is string => typeof id === 'string')
            .slice(0, 15);
        }
      } catch {
        // ignore parse error
      }
      return { status: res.status, latencyMs, discovered };
    }

    // Fallback to minimal chat check if /models is unsupported (404/405)
    if (res.status === 404 || res.status === 405) {
      const cres = await fetch(`${cleanBase}/chat/completions`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: upstreamModel,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 8,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const clatency = Date.now() - start;
      if (cres.ok) {
        return { status: cres.status, latencyMs: clatency, discovered: [upstreamModel] };
      }
      const txt = await cres.text().catch(() => '');
      throw new Error(`HTTP ${cres.status} ${txt.slice(0, 200)}`);
    }

    const txt = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} ${txt.slice(0, 200)}`);
  }

  public async forwardChatCompletion(
    params: ForwardChatParams,
    reply: FastifyReply,
    extraHeaders: Record<string, string>,
  ): Promise<unknown> {
    const candidates: string[] = [params.model];
    for (const fb of params.fallbackModels) {
      if (!candidates.includes(fb)) candidates.push(fb);
    }

    let lastErr = '没有可用的上游模型';

    for (let idx = 0; idx < candidates.length; idx += 1) {
      const candidateName = candidates[idx]!;
      const model = await this.modelsService.getModelRaw(candidateName);
      if (!model || !model.isActive || !model.baseUrl?.trim()) {
        lastErr = `模型 ${candidateName} 未启用或未配置上游地址`;
        continue;
      }

      try {
        this.guard.checkRateLimit(model.modelName, model.rpmLimit);
        this.guard.allowRequest(model.modelName);
      } catch (guardErr) {
        lastErr = guardErr instanceof Error ? guardErr.message : String(guardErr);
        continue;
      }

      const start = Date.now();
      try {
        const { response: upstreamRes, usedEndpointFallback } =
          await this.callModelWithEndpointFailover(model, params);

        const latencyMs = Date.now() - start;
        const { state, consecutiveFailures } = this.guard.recordSuccess(model.modelName);
        await this.modelsService
          .recordCallOutcome({
            modelName: model.modelName,
            healthy: true,
            latencyMs,
            circuitState: state,
            consecutiveFailures,
            lastError: null,
          })
          .catch(() => undefined);

        const fallbackUsed = idx > 0 || usedEndpointFallback;
        const execHeaders: Record<string, string> = {
          'x-llm-executed-model': model.modelName,
          'x-llm-executed-provider': model.providerCode,
          'x-llm-upstream-latency-ms': String(latencyMs),
          'x-llm-fallback-used': fallbackUsed ? 'true' : 'false',
          'x-llm-circuit-state': state,
        };
        for (const [hk, hv] of Object.entries(execHeaders)) {
          reply.header(hk, hv);
        }

        if (params.stream) {
          reply.raw.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            ...extraHeaders,
            ...execHeaders,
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

        const jsonBody = (await upstreamRes.json()) as Record<string, unknown>;
        jsonBody.smart_route = {
          ...params.smartRouteMeta,
          executed_by: 'ts-llm-gateway',
          executed_model: model.modelName,
          executed_provider: model.providerCode,
          upstream_latency_ms: latencyMs,
          fallback_used: fallbackUsed,
          circuit_state: state,
        };
        return jsonBody;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const { state, consecutiveFailures } = this.guard.recordFailure(model.modelName);
        await this.modelsService
          .recordCallOutcome({
            modelName: model.modelName,
            healthy: state !== 'open',
            latencyMs: null,
            circuitState: state,
            consecutiveFailures,
            lastError: errMsg,
          })
          .catch(() => undefined);
        lastErr = `${model.modelName} 调用失败: ${errMsg}`;
      }
    }

    reply.code(502);
    return fail(`上游大模型调用失败: ${lastErr}`, 502);
  }

  private async callModelWithEndpointFailover(
    model: RawModelRecord,
    params: ForwardChatParams,
  ): Promise<{ response: Response; usedEndpointFallback: boolean }> {
    const primaryBase = model.baseUrl?.trim();
    if (!primaryBase) {
      throw new Error(`模型 ${model.modelName} 缺少 base_url`);
    }

    const maxAttempts = Math.max(0, model.maxRetries) + 1;
    let lastPrimaryErr: unknown;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const response = await this.sendUpstreamRequest(
          primaryBase,
          model.apiKey,
          model.upstreamModel,
          Math.max(5000, model.timeoutMs),
          params,
        );
        return { response, usedEndpointFallback: false };
      } catch (err) {
        lastPrimaryErr = err;
        if (attempt + 1 < maxAttempts) {
          await sleep(250 * (attempt + 1));
        }
      }
    }

    // Endpoint-level failover (e.g. Qwen4 Atlas LAN -> Ollama fallback)
    const fbBase = model.fallbackBaseUrl?.trim();
    if (fbBase) {
      const fbModel = model.fallbackUpstreamModel?.trim() || model.upstreamModel;
      const fbKey = model.fallbackApiKey ?? model.apiKey;
      const response = await this.sendUpstreamRequest(
        fbBase,
        fbKey,
        fbModel,
        Math.max(5000, model.timeoutMs),
        params,
      );
      return { response, usedEndpointFallback: true };
    }

    throw lastPrimaryErr instanceof Error ? lastPrimaryErr : new Error('上游请求失败');
  }

  private async sendUpstreamRequest(
    baseUrl: string,
    apiKey: string | null,
    upstreamModel: string,
    timeoutMs: number,
    params: ForwardChatParams,
  ): Promise<Response> {
    const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const payload: Record<string, unknown> = {
      model: upstreamModel,
      messages: params.messages,
      stream: params.stream,
    };
    if (params.temperature !== undefined) payload.temperature = params.temperature;
    if (params.max_tokens !== undefined) payload.max_tokens = params.max_tokens;
    if (params.tools !== undefined) payload.tools = params.tools;
    if (params.response_format !== undefined) payload.response_format = params.response_format;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey && apiKey.trim() !== '') {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`上游返回 HTTP ${res.status}: ${text.slice(0, 400)}`);
    }
    return res;
  }

  public async analyzeVision(input: VisionAnalyzeInput): Promise<Record<string, unknown>> {
    const modelName = input.model?.trim() || 'qwen4-35b-a3b-mtp';
    const model = await this.modelsService.getModelRaw(modelName);
    if (!model || !model.baseUrl?.trim()) {
      throw new Error(`视觉模型 ${modelName} 未配置上游地址`);
    }

    let dataUrl: string;
    if (input.imageBase64 && input.imageBase64.trim() !== '') {
      const raw = input.imageBase64.trim();
      dataUrl = raw.startsWith('data:')
        ? raw
        : `data:${input.mimeType || 'image/png'};base64,${raw}`;
    } else if (input.imagePath && input.imagePath.trim() !== '') {
      const buf = await readFile(input.imagePath.trim());
      const mime = input.mimeType || guessMimeFromPath(input.imagePath.trim());
      dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
    } else {
      throw new Error('请提供 imagePath 或 imageBase64');
    }

    const prompt = input.prompt?.trim() || '请详细识别并描述图片中的文字和主要内容。';
    const messages: ChatMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ];

    const start = Date.now();
    const { response, usedEndpointFallback } = await this.callModelWithEndpointFailover(model, {
      model: modelName,
      messages,
      stream: false,
      temperature: 0.2,
      max_tokens: input.maxTokens ?? 1024,
      fallbackModels: [],
      traceId: `vision_${Date.now()}`,
      smartRouteMeta: {
        stage: 'ts_direct_vision',
        detected_capabilities: ['vision'],
      },
    });
    const latencyMs = Date.now() - start;
    const { state, consecutiveFailures } = this.guard.recordSuccess(model.modelName);
    await this.modelsService
      .recordCallOutcome({
        modelName: model.modelName,
        healthy: true,
        latencyMs,
        circuitState: state,
        consecutiveFailures,
        lastError: null,
      })
      .catch(() => undefined);

    const body = (await response.json()) as Record<string, unknown>;
    body.smart_route = {
      stage: 'ts_direct_vision',
      detected_capabilities: ['vision'],
      executed_by: 'ts-llm-gateway',
      executed_model: model.modelName,
      executed_provider: model.providerCode,
      upstream_latency_ms: latencyMs,
      fallback_used: usedEndpointFallback,
      circuit_state: state,
    };
    return body;
  }
}
