export class MetricsRegistry {
  private readonly httpRequests = new Map<string, number>();
  private readonly stageDecisions = new Map<string, number>();
  private readonly fallbackTiers = new Map<string, number>();
  private routeLatencySumMs = 0;
  private routeLatencyCount = 0;
  private routeLatencyMaxMs = 0;

  public recordHttpRequest(method: string, route: string, statusCode: number): void {
    const key = `${method}|${route}|${statusCode}`;
    this.httpRequests.set(key, (this.httpRequests.get(key) ?? 0) + 1);
  }

  public recordRouteDecision(stage: string, latencyMs: number, fallbackTier: number | null): void {
    this.stageDecisions.set(stage, (this.stageDecisions.get(stage) ?? 0) + 1);
    this.routeLatencySumMs += latencyMs;
    this.routeLatencyCount += 1;
    if (latencyMs > this.routeLatencyMaxMs) {
      this.routeLatencyMaxMs = latencyMs;
    }
    if (fallbackTier !== null) {
      const k = String(fallbackTier);
      this.fallbackTiers.set(k, (this.fallbackTiers.get(k) ?? 0) + 1);
    }
  }

  public renderPrometheus(cacheVersion: number): string {
    const lines: string[] = [
      '# HELP ai_gateway_http_requests_total Total HTTP requests handled by AI Gateway',
      '# TYPE ai_gateway_http_requests_total counter',
    ];
    for (const [key, count] of this.httpRequests.entries()) {
      const [method, route, status] = key.split('|');
      lines.push(
        `ai_gateway_http_requests_total{method="${method}",route="${route}",status="${status}"} ${count}`,
      );
    }

    lines.push(
      '# HELP ai_gateway_smart_route_decisions_total Total smart route decisions by stage',
      '# TYPE ai_gateway_smart_route_decisions_total counter',
    );
    for (const [stage, count] of this.stageDecisions.entries()) {
      lines.push(`ai_gateway_smart_route_decisions_total{stage="${stage}"} ${count}`);
    }

    lines.push(
      '# HELP ai_gateway_smart_route_fallback_total Total fallback activations by tier',
      '# TYPE ai_gateway_smart_route_fallback_total counter',
    );
    for (const [tier, count] of this.fallbackTiers.entries()) {
      lines.push(`ai_gateway_smart_route_fallback_total{tier="${tier}"} ${count}`);
    }

    const avgLatency =
      this.routeLatencyCount > 0 ? this.routeLatencySumMs / this.routeLatencyCount : 0;
    lines.push(
      '# HELP ai_gateway_smart_route_latency_ms_avg Average smart route decision latency in ms',
      '# TYPE ai_gateway_smart_route_latency_ms_avg gauge',
      `ai_gateway_smart_route_latency_ms_avg ${avgLatency.toFixed(4)}`,
      '# HELP ai_gateway_smart_route_latency_ms_max Max smart route decision latency in ms',
      '# TYPE ai_gateway_smart_route_latency_ms_max gauge',
      `ai_gateway_smart_route_latency_ms_max ${this.routeLatencyMaxMs.toFixed(4)}`,
      '# HELP ai_gateway_smart_route_cache_version Current compiled smart route cache version',
      '# TYPE ai_gateway_smart_route_cache_version gauge',
      `ai_gateway_smart_route_cache_version ${cacheVersion}`,
    );

    return `${lines.join('\n')}\n`;
  }
}
