import { httpClient, unwrapApi } from '@/api/http';
import type {
  CapabilityDimension,
  MatrixOverview,
  MatrixThresholdConfig,
} from '@/types/routing';

export const matrixApi = {
  getOverview(): Promise<MatrixOverview> {
    return unwrapApi(httpClient.get('/api/smart-route/matrix'));
  },
  updateCell(modelName: string, capability: string, score: number): Promise<{
    modelName: string;
    capability: string;
    score: number;
  }> {
    return unwrapApi(httpClient.put('/api/smart-route/matrix/cell', { modelName, capability, score }));
  },
  createDimension(payload: {
    code: string;
    label: string;
    description?: string;
    defaultScore: number;
  }): Promise<CapabilityDimension> {
    return unwrapApi(httpClient.post('/api/smart-route/matrix/dimensions', payload));
  },
  deleteDimension(code: string): Promise<{ code: string; deleted: boolean }> {
    return unwrapApi(httpClient.delete(`/api/smart-route/matrix/dimensions/${code}`));
  },
  batchImport(
    entries: { modelName: string; capability: string; score: number }[],
  ): Promise<{ imported: number; skipped: number }> {
    return unwrapApi(httpClient.post('/api/smart-route/matrix/import', { entries }));
  },
  exportData(): Promise<{
    exportedAt: string;
    threshold: MatrixThresholdConfig;
    entries: { modelName: string; capability: string; score: number }[];
  }> {
    return unwrapApi(httpClient.get('/api/smart-route/matrix/export'));
  },
  updateThreshold(payload: MatrixThresholdConfig): Promise<MatrixThresholdConfig> {
    return unwrapApi(httpClient.put('/api/smart-route/matrix/threshold', payload));
  },
  refreshCache(): Promise<{ cacheVersion: number; updatedAt: string }> {
    return unwrapApi(httpClient.post('/api/smart-route/matrix/refresh'));
  },
};
