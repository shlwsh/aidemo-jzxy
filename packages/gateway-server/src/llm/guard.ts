export type CircuitState = 'closed' | 'open' | 'half_open';

interface CircuitEntry {
  state: CircuitState;
  consecutiveFailures: number;
  openedAtMs: number | null;
}

/**
 * Per-model 60-second sliding-window RPM rate limiter and three-state circuit breaker.
 */
export class ModelGuard {
  private readonly rpmWindows = new Map<string, number[]>();
  private readonly circuits = new Map<string, CircuitEntry>();
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;

  constructor(failureThreshold = 3, cooldownSecs = 30) {
    this.failureThreshold = Math.max(1, failureThreshold);
    this.cooldownMs = Math.max(5, cooldownSecs) * 1000;
  }

  public checkRateLimit(modelName: string, rpmLimit: number, nowMs = Date.now()): void {
    if (rpmLimit <= 0) return;
    const cutoff = nowMs - 60_000;
    let timestamps = this.rpmWindows.get(modelName);
    if (!timestamps) {
      timestamps = [];
      this.rpmWindows.set(modelName, timestamps);
    }
    while (timestamps.length > 0 && (timestamps[0] ?? 0) < cutoff) {
      timestamps.shift();
    }
    if (timestamps.length >= rpmLimit) {
      throw new Error(`模型 ${modelName} 触发 RPM 限流 (${rpmLimit}/min)`);
    }
    timestamps.push(nowMs);
  }

  public allowRequest(modelName: string, nowMs = Date.now()): CircuitState {
    let entry = this.circuits.get(modelName);
    if (!entry) {
      entry = { state: 'closed', consecutiveFailures: 0, openedAtMs: null };
      this.circuits.set(modelName, entry);
    }

    if (entry.state === 'closed' || entry.state === 'half_open') {
      return entry.state;
    }

    if (entry.openedAtMs !== null) {
      const elapsed = nowMs - entry.openedAtMs;
      if (elapsed >= this.cooldownMs) {
        entry.state = 'half_open';
        return 'half_open';
      }
      const remainSecs = Math.ceil((this.cooldownMs - elapsed) / 1000);
      throw new Error(`模型 ${modelName} 熔断器处于 OPEN 状态（剩余冷却 ${remainSecs}s）`);
    }

    entry.state = 'half_open';
    return 'half_open';
  }

  public recordSuccess(modelName: string): { state: CircuitState; consecutiveFailures: number } {
    const entry: CircuitEntry = {
      state: 'closed',
      consecutiveFailures: 0,
      openedAtMs: null,
    };
    this.circuits.set(modelName, entry);
    return { state: entry.state, consecutiveFailures: entry.consecutiveFailures };
  }

  public recordFailure(
    modelName: string,
    nowMs = Date.now(),
  ): { state: CircuitState; consecutiveFailures: number } {
    const entry = this.circuits.get(modelName) ?? {
      state: 'closed' as CircuitState,
      consecutiveFailures: 0,
      openedAtMs: null,
    };
    entry.consecutiveFailures += 1;
    if (entry.consecutiveFailures >= this.failureThreshold) {
      entry.state = 'open';
      entry.openedAtMs = nowMs;
    }
    this.circuits.set(modelName, entry);
    return { state: entry.state, consecutiveFailures: entry.consecutiveFailures };
  }

  public reset(modelName: string): void {
    this.circuits.delete(modelName);
  }
}
