import { httpClient, unwrapApi } from '@/api/http';
import type { RoutingModel } from '@/types/routing';

export interface CreateModelPayload {
  modelName: string;
  upstreamModel?: string;
  providerCode: string;
  providerName: string;
  displayName: string;
  contextWindow: number;
  qualityScore: number;
  avgLatencyMs: number;
  inputPricePer1k: number;
  outputPricePer1k: number;
  baseUrl?: string;
  apiKey?: string;
  protocol?: string;
  fallbackBaseUrl?: string;
  fallbackUpstreamModel?: string;
  fallbackApiKey?: string;
  noProxy?: boolean;
  supportsVision?: boolean;
  supportsStream?: boolean;
  timeoutMs?: number;
  maxRetries?: number;
  rpmLimit?: number;
  isActive?: boolean;
  isHealthy?: boolean;
}

export interface UpdateModelPayload extends Partial<CreateModelPayload> {
  modelName: string;
}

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

export interface RustHealthInfo {
  readonly status: string;
  readonly service: string;
  readonly modelsTotal: number;
  readonly liveModelsCount: number;
  readonly healthyLiveModelsCount: number;
  readonly timestamp: string;
}

export const modelsApi = {
  list(): Promise<RoutingModel[]> {
    return unwrapApi(httpClient.get('/api/smart-route/models'));
  },
  create(payload: CreateModelPayload): Promise<RoutingModel> {
    return unwrapApi(httpClient.post('/api/smart-route/models', payload));
  },
  update(payload: UpdateModelPayload): Promise<RoutingModel> {
    return unwrapApi(httpClient.put('/api/smart-route/models/update', payload));
  },
  remove(modelName: string): Promise<{ deleted: boolean; modelName: string }> {
    return unwrapApi(httpClient.post('/api/smart-route/models/action/delete', { modelName }));
  },
  toggle(modelName: string, isActive: boolean): Promise<RoutingModel> {
    return unwrapApi(httpClient.post('/api/smart-route/models/action/toggle', { modelName, isActive }));
  },
  setHealth(modelName: string, isHealthy: boolean): Promise<RoutingModel[]> {
    return unwrapApi(httpClient.post('/api/smart-route/models/action/health', { modelName, isHealthy }));
  },
  probe(modelName: string): Promise<ProbeResult> {
    return unwrapApi(httpClient.post('/api/smart-route/models/action/probe', { modelName }));
  },
  probeAll(): Promise<ProbeResult[]> {
    return unwrapApi(httpClient.post('/api/smart-route/models/probe-all'));
  },
  syncEnv(): Promise<{ syncedModels: string[]; models: RoutingModel[] }> {
    return unwrapApi(httpClient.post('/api/smart-route/models/sync-env'));
  },
  async rustHealth(): Promise<RustHealthInfo | null> {
    try {
      const res = await httpClient.get<RustHealthInfo>('/api/rust-llm/health');
      return res.data;
    } catch {
      return null;
    }
  },
};
