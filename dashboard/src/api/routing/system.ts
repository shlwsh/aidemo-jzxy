import { httpClient, unwrapApi } from '@/api/http';
import type {
  AuditLogRecord,
  ChatMessage,
  ClassifierConfig,
  FallbackPolicyConfig,
  FallbackResult,
  FallbackTestInput,
  FeatureFlagConfig,
  RoutingDecision,
  RoutingModel,
  SensitivityLevel,
} from '@/types/routing';

export const systemApi = {
  getModels(): Promise<RoutingModel[]> {
    return unwrapApi(httpClient.get('/api/smart-route/models'));
  },
  setModelHealth(modelName: string, isHealthy: boolean): Promise<RoutingModel[]> {
    return unwrapApi(httpClient.post(`/api/smart-route/models/${encodeURIComponent(modelName)}/health`, { isHealthy }));
  },
  getFallback(): Promise<FallbackPolicyConfig> {
    return unwrapApi(httpClient.get('/api/smart-route/fallback'));
  },
  saveFallback(policy: FallbackPolicyConfig): Promise<FallbackPolicyConfig> {
    return unwrapApi(httpClient.put('/api/smart-route/fallback', policy));
  },
  testFallback(input: FallbackTestInput): Promise<FallbackResult> {
    return unwrapApi(httpClient.post('/api/smart-route/fallback/test', input));
  },
  getFeatureFlag(): Promise<FeatureFlagConfig> {
    return unwrapApi(httpClient.get('/api/smart-route/feature-flag'));
  },
  saveFeatureFlag(config: FeatureFlagConfig): Promise<FeatureFlagConfig> {
    return unwrapApi(httpClient.put('/api/smart-route/feature-flag', config));
  },
  getClassifierConfig(): Promise<ClassifierConfig> {
    return unwrapApi(httpClient.get('/api/smart-route/classifier-config'));
  },
  saveClassifierConfig(config: ClassifierConfig): Promise<ClassifierConfig> {
    return unwrapApi(httpClient.put('/api/smart-route/classifier-config', config));
  },
  simulate(payload: {
    model?: string;
    messages: ChatMessage[];
    teamId?: string;
    userId?: string;
    headers?: Record<string, string>;
    estimatedTokens?: number;
    sensitivityLevel?: SensitivityLevel;
    costBudgetUsage?: number;
    geoCountry?: string;
    hasTools?: boolean;
    requireJson?: boolean;
    simulatedFailedModels?: string[];
    simulatedFailedProviders?: string[];
  }): Promise<RoutingDecision> {
    return unwrapApi(httpClient.post('/api/smart-route/simulate', payload));
  },
  listAuditLogs(limit = 30): Promise<AuditLogRecord[]> {
    return unwrapApi(httpClient.get('/api/smart-route/audit-logs', { params: { limit } }));
  },
};
