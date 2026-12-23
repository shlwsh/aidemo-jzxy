import { performance } from 'node:perf_hooks';
import { createDbConnection } from '../packages/gateway-server/src/db/client.js';
import { SmartRouteCache } from '../packages/gateway-server/src/engine/cache.js';
import { runSmartRoutePipeline } from '../packages/gateway-server/src/engine/pipeline.js';

async function main(): Promise<void> {
  const { db, pool } = createDbConnection();
  try {
    const cache = new SmartRouteCache(db);
    const snapshot = await cache.reload();

    const iterations = 5000;
    const latencies: number[] = [];
    const startTotal = performance.now();

    for (let i = 0; i < iterations; i += 1) {
      const isStage1 = i % 2 === 0;
      const t0 = performance.now();
      runSmartRoutePipeline(snapshot, {
        traceId: `bench-${i}`,
        requestedModel: 'auto',
        messages: [
          {
            role: 'user',
            content: isStage1
              ? 'VIP 客户请求'
              : '请用 TypeScript 实现一个高性能 LRU 缓存并进行复杂度分析',
          },
        ],
        teamId: isStage1 ? 'VIP客户部' : undefined,
        headers: {},
        estimatedTokens: 1500,
        sensitivityLevel: 'low',
        costBudgetUsage: 0.25,
      });
      latencies.push(performance.now() - t0);
    }

    const elapsedMs = performance.now() - startTotal;
    latencies.sort((a, b) => a - b);
    const p50 = latencies[Math.floor(iterations * 0.5)] ?? 0;
    const p95 = latencies[Math.floor(iterations * 0.95)] ?? 0;
    const p99 = latencies[Math.floor(iterations * 0.99)] ?? 0;
    const rps = Math.round((iterations / elapsedMs) * 1000);

    console.log(
      JSON.stringify(
        {
          iterations,
          elapsedMs: Number(elapsedMs.toFixed(2)),
          throughputRps: rps,
          p50LatencyMs: Number(p50.toFixed(4)),
          p95LatencyMs: Number(p95.toFixed(4)),
          p99LatencyMs: Number(p99.toFixed(4)),
          targetUnder10ms: p99 < 10,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
