import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app.js';
import { runMigrations } from '../src/db/migrate.js';

describe('智能路由后端全量 API 与真实 PostgreSQL 集成测试', () => {
  let built: BuiltApp;

  beforeAll(async () => {
    await runMigrations();
    built = await buildApp({ cacheRefreshIntervalMs: 0, logger: false });
  });

  afterAll(async () => {
    await built.close();
  });

  it('健康探针、Prometheus 指标与 OpenAPI JSON 均正常返回 200', async () => {
    const health = await built.app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe('ok');

    const ready = await built.app.inject({ method: 'GET', url: '/ready' });
    expect(ready.statusCode).toBe(200);

    const live = await built.app.inject({ method: 'GET', url: '/live' });
    expect(live.statusCode).toBe(200);

    const metrics = await built.app.inject({ method: 'GET', url: '/metrics' });
    expect(metrics.statusCode).toBe(200);
    expect(metrics.body).toContain('ai_gateway_smart_route_cache_version');

    const openapi = await built.app.inject({ method: 'GET', url: '/api-docs/openapi.json' });
    expect(openapi.statusCode).toBe(200);
    expect(openapi.json().openapi).toMatch(/^3\./);
  });

  it('TASK-010 路由规则 CRUD、启停切换、排序与假删除闭环', async () => {
    const listBefore = await built.app.inject({ method: 'GET', url: '/api/v1/routing/rules' });
    expect(listBefore.statusCode).toBe(200);
    expect(listBefore.json().data.total).toBeGreaterThanOrEqual(6);

    const created = await built.app.inject({
      method: 'POST',
      url: '/api/v1/routing/rules',
      payload: {
        name: 'Vitest 临时规则',
        description: '验证热更新',
        action: 'route',
        targetModel: 'deepseek-v3',
        conditions: { type: 'keyword_match', operator: 'contains', value: 'VITEST_MAGIC_KEY' },
        isActive: true,
      },
    });
    expect(created.statusCode).toBe(201);
    const ruleId = created.json().data.id as number;

    // Verify hot reload immediately routes matching request
    const sim = await built.app.inject({
      method: 'POST',
      url: '/api/smart-route/simulate',
      payload: {
        model: 'auto',
        messages: [{ role: 'user', content: '触发 VITEST_MAGIC_KEY 测试' }],
      },
    });
    expect(sim.statusCode).toBe(200);
    expect(sim.json().data.selectedModel).toBe('deepseek-v3');
    expect(sim.json().data.matchedRuleName).toBe('Vitest 临时规则');

    // Toggle off
    const toggled = await built.app.inject({
      method: 'POST',
      url: `/api/v1/routing/rules/${ruleId}/toggle`,
      payload: { isActive: false },
    });
    expect(toggled.statusCode).toBe(200);
    expect(toggled.json().data.isActive).toBe(false);

    // Soft delete
    const del = await built.app.inject({
      method: 'DELETE',
      url: `/api/v1/routing/rules/${ruleId}`,
    });
    expect(del.statusCode).toBe(200);
    expect(del.json().data.deleted).toBe(true);
  });

  it('TASK-011 能力矩阵读取、单元格更新、阈值更新、导出与缓存刷新', async () => {
    const matrixRes = await built.app.inject({ method: 'GET', url: '/api/smart-route/matrix' });
    expect(matrixRes.statusCode).toBe(200);
    expect(matrixRes.json().data.rows.length).toBeGreaterThanOrEqual(6);

    const cellRes = await built.app.inject({
      method: 'PUT',
      url: '/api/smart-route/matrix/cell',
      payload: { modelName: 'deepseek-v3', capability: 'coding', score: 9 },
    });
    expect(cellRes.statusCode).toBe(200);

    const badCell = await built.app.inject({
      method: 'PUT',
      url: '/api/smart-route/matrix/cell',
      payload: { modelName: 'deepseek-v3', capability: 'coding', score: 15 },
    });
    expect(badCell.statusCode).toBe(400);

    const exportRes = await built.app.inject({ method: 'GET', url: '/api/smart-route/matrix/export' });
    expect(exportRes.statusCode).toBe(200);
    expect(exportRes.json().data.entries.length).toBeGreaterThan(20);

    const refreshRes = await built.app.inject({ method: 'POST', url: '/api/smart-route/matrix/refresh' });
    expect(refreshRes.statusCode).toBe(200);
  });

  it('TASK-012 评分权重总和校验、保存重置、Fallback 演练与特性开关', async () => {
    // Sum != 100 rejected
    const badWeight = await built.app.inject({
      method: 'PUT',
      url: '/api/smart-route/weights',
      payload: {
        scope: 'global',
        speedWeight: 50,
        costWeight: 50,
        qualityWeight: 20,
        preferenceWeight: 0,
        windowPenalty: 0,
        mode: 'deterministic',
      },
    });
    expect(badWeight.statusCode).toBe(400);

    // Valid team weight save & reset
    const teamSave = await built.app.inject({
      method: 'PUT',
      url: '/api/smart-route/weights',
      payload: {
        scope: 'team',
        teamId: 'vitest-team',
        speedWeight: 20,
        costWeight: 20,
        qualityWeight: 50,
        preferenceWeight: 8,
        windowPenalty: 2,
        mode: 'deterministic',
      },
    });
    expect(teamSave.statusCode).toBe(200);

    const resetTeam = await built.app.inject({
      method: 'POST',
      url: '/api/smart-route/weights/reset',
      payload: { scope: 'team', teamId: 'vitest-team' },
    });
    expect(resetTeam.statusCode).toBe(200);

    // Fallback test
    const fbTest = await built.app.inject({
      method: 'POST',
      url: '/api/smart-route/fallback/test',
      payload: {
        primaryModel: 'claude-sonnet-4-20250514',
        simulatedFailedProviders: ['anthropic'],
      },
    });
    expect(fbTest.statusCode).toBe(200);
    expect(fbTest.json().data.triggered).toBe(true);
    expect(fbTest.json().data.selectedModel).toBeTruthy();

    // Feature flag & classifier
    const ff = await built.app.inject({ method: 'GET', url: '/api/smart-route/feature-flag' });
    expect(ff.statusCode).toBe(200);
    const clf = await built.app.inject({ method: 'GET', url: '/api/smart-route/classifier-config' });
    expect(clf.statusCode).toBe(200);
  });

  it('TASK-017 /v1/chat/completions 阻塞与 SSE 流式均返回审计响应头，敏感请求拦截 403', async () => {
    const chat = await built.app.inject({
      method: 'POST',
      url: '/v1/chat/completions',
      headers: { 'x-team-id': 'VIP客户部' },
      payload: {
        model: 'auto',
        messages: [{ role: 'user', content: '请生成周报摘要' }],
      },
    });
    expect(chat.statusCode).toBe(200);
    expect(chat.headers['x-smart-route-stage']).toBe('stage1_hard_rule');
    expect(chat.headers['x-smart-route-model']).toBe('claude-sonnet-4-20250514');
    expect(Number(chat.headers['x-smart-route-latency-ms'])).toBeLessThan(10);

    const blocked = await built.app.inject({
      method: 'POST',
      url: '/v1/chat/completions',
      headers: { 'x-sensitivity-level': 'high_risk' },
      payload: {
        model: 'auto',
        messages: [{ role: 'user', content: '高敏测试' }],
      },
    });
    expect(blocked.statusCode).toBe(403);

    const stream = await built.app.inject({
      method: 'POST',
      url: '/v1/chat/completions',
      payload: {
        model: 'auto',
        stream: true,
        messages: [{ role: 'user', content: '用 TypeScript 写个防抖函数' }],
      },
    });
    expect(stream.statusCode).toBe(200);
    expect(stream.headers['content-type']).toContain('text/event-stream');
    expect(stream.body).toContain('data: [DONE]');
  });
});
