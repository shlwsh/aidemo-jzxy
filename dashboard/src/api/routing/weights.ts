import { httpClient, unwrapApi } from '@/api/http';
import type { RoutingWeightConfig, RuleScope, WeightMode } from '@/types/routing';

export interface SaveWeightPayload {
  scope: RuleScope;
  teamId?: string | null;
  userId?: string | null;
  speedWeight: number;
  costWeight: number;
  qualityWeight: number;
  preferenceWeight: number;
  windowPenalty: number;
  mode: WeightMode;
  preferredModels?: string[];
}

export const weightsApi = {
  get(scope: RuleScope, teamId?: string, userId?: string): Promise<{
    active: RoutingWeightConfig;
    all: RoutingWeightConfig[];
  }> {
    return unwrapApi(
      httpClient.get('/api/smart-route/weights', { params: { scope, teamId, userId } }),
    );
  },
  save(payload: SaveWeightPayload): Promise<RoutingWeightConfig> {
    return unwrapApi(httpClient.put('/api/smart-route/weights', payload));
  },
  reset(scope: RuleScope, teamId?: string, userId?: string): Promise<RoutingWeightConfig> {
    return unwrapApi(httpClient.post('/api/smart-route/weights/reset', { scope, teamId, userId }));
  },
};
