import { describe, expect, it } from 'vitest';
import { ModelGuard } from '../src/llm/guard.js';
import { maskSecret } from '../src/llm/models.service.js';

describe('TS LLM Guard 与密钥脱敏单元测试', () => {
  it('正确脱敏 API Key，不泄露明文', () => {
    expect(maskSecret('sk-1234567890abcdef')).toBe('sk-1****cdef');
    expect(maskSecret('atlas')).toBe('at***');
    expect(maskSecret('')).toBeNull();
    expect(maskSecret(null)).toBeNull();
  });

  it('滑动窗口 RPM 限流超限拦截并在 60s 窗口滑出后放行', () => {
    const guard = new ModelGuard(3, 30);
    const t0 = 1_000_000;
    expect(() => guard.checkRateLimit('m1', 2, t0)).not.toThrow();
    expect(() => guard.checkRateLimit('m1', 2, t0 + 1000)).not.toThrow();
    expect(() => guard.checkRateLimit('m1', 2, t0 + 2000)).toThrow(/RPM 限流/);
    // After 60s window expires, request is allowed again
    expect(() => guard.checkRateLimit('m1', 2, t0 + 61_000)).not.toThrow();
  });

  it('熔断器在连续失败达阈值后打开，冷却后进入半开并成功闭合恢复', () => {
    const guard = new ModelGuard(2, 10);
    const t0 = 2_000_000;
    expect(guard.allowRequest('m1', t0)).toBe('closed');
    expect(guard.recordFailure('m1', t0)).toEqual({ state: 'closed', consecutiveFailures: 1 });
    expect(guard.recordFailure('m1', t0 + 100)).toEqual({ state: 'open', consecutiveFailures: 2 });
    expect(() => guard.allowRequest('m1', t0 + 5000)).toThrow(/OPEN/);
    // After 10s cooldown -> half_open
    expect(guard.allowRequest('m1', t0 + 10_200)).toBe('half_open');
    expect(guard.recordSuccess('m1')).toEqual({ state: 'closed', consecutiveFailures: 0 });
    expect(guard.allowRequest('m1', t0 + 11_000)).toBe('closed');
  });
});
