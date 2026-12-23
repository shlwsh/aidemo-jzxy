import { httpClient, unwrapApi } from '@/api/http';
import type {
  PaginatedData,
  RoutingRule,
  RuleFormPayload,
  RuleScope,
} from '@/types/routing';

export interface RulesQueryParams {
  search?: string;
  isActive?: boolean;
  scope?: RuleScope;
  pageNo?: number;
  pageSize?: number;
}

export const rulesApi = {
  list(params: RulesQueryParams = {}): Promise<PaginatedData<RoutingRule>> {
    return unwrapApi(httpClient.get('/api/v1/routing/rules', { params }));
  },
  create(payload: RuleFormPayload): Promise<RoutingRule> {
    return unwrapApi(httpClient.post('/api/v1/routing/rules', payload));
  },
  update(id: number, payload: Partial<RuleFormPayload>): Promise<RoutingRule> {
    return unwrapApi(httpClient.put(`/api/v1/routing/rules/${id}`, payload));
  },
  remove(id: number): Promise<{ id: number; deleted: boolean }> {
    return unwrapApi(httpClient.delete(`/api/v1/routing/rules/${id}`));
  },
  toggle(id: number, isActive?: boolean): Promise<RoutingRule> {
    return unwrapApi(httpClient.post(`/api/v1/routing/rules/${id}/toggle`, { isActive }));
  },
  reorder(ruleIds: number[]): Promise<RoutingRule[]> {
    return unwrapApi(httpClient.post('/api/v1/routing/rules/reorder', { ruleIds }));
  },
};
