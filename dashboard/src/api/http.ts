import axios from 'axios';
import type { ApiResponse } from '@/types/routing';

const baseURL = import.meta.env.VITE_API_BASE_URL || '/gatewayApi';

export const httpClient = axios.create({
  baseURL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

httpClient.interceptors.request.use((config) => {
  const resourceKey = import.meta.env.VITE_RESOURCE_KEY || localStorage.getItem('gateway_resource_key');
  if (resourceKey) {
    config.headers['X-Resource-Key'] = resourceKey;
  }
  return config;
});

httpClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error)) {
      const payload = error.response?.data as ApiResponse<null> | undefined;
      const msg = payload?.errorDetail || error.message || '网关请求失败';
      return Promise.reject(new Error(msg));
    }
    return Promise.reject(error);
  },
);

export async function unwrapApi<T>(promise: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  const res = await promise;
  if (!res.data.success || res.data.data === null) {
    throw new Error(res.data.errorDetail || '接口返回异常');
  }
  return res.data.data;
}
