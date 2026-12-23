import type { ApiResponse } from './types.js';

export class BusinessException extends Error {
  constructor(
    public readonly errorCode: string,
    public readonly message: string,
    public readonly statusCode: number = 400,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'BusinessException';
  }
}

export const Errors = {
  VALIDATION_FAILED: (msg: string, details?: unknown): BusinessException =>
    new BusinessException('VALIDATION_FAILED', msg, 400, details),
  NOT_FOUND: (resource: string): BusinessException =>
    new BusinessException('NOT_FOUND', `${resource}不存在`, 404),
  CONFLICT: (msg: string): BusinessException =>
    new BusinessException('CONFLICT', msg, 409),
  RULE_LIMIT_EXCEEDED: (limit: number): BusinessException =>
    new BusinessException('RULE_LIMIT_EXCEEDED', `路由规则数量已达上限 (${limit})`, 422),
  FORBIDDEN: (msg: string): BusinessException =>
    new BusinessException('FORBIDDEN', msg, 403),
  UNAUTHORIZED: (msg = '缺少有效的 X-Resource-Key'): BusinessException =>
    new BusinessException('UNAUTHORIZED', msg, 401),
} as const;

export function ok<T>(data: T, code = 200): ApiResponse<T> {
  return {
    code,
    success: true,
    errorDetail: null,
    data,
    timestamp: new Date().toISOString(),
  };
}

export function fail(errorDetail: string, code = 400): ApiResponse<null> {
  return {
    code,
    success: false,
    errorDetail,
    data: null,
    timestamp: new Date().toISOString(),
  };
}
