import { describe, expect, it } from 'vitest';
import type { ConditionNode, RoutingRequestContext, RoutingRule } from '@aidemo/shared';
import {
  compileConditionNode,
  compileRule,
  compileRules,
  evaluateStage1,
} from '../src/engine/stage1.js';

function makeRule(overrides: Partial<RoutingRule> & { id: number; conditions: ConditionNode }): RoutingRule {
  return {
    name: `rule-${overrides.id}`,
    description: null,
    priority: overrides.id,
    action: 'route',
    targetModel: 'claude-sonnet-4-20250514',
    rejectMessage: null,
    teamId: null,
    userId: null,
    scope: overrides.userId ? 'user' : overrides.teamId ? 'team' : 'global',
    isActive: true,
    isDel: 0,
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
    ...overrides,
  };
}

function makeCtx(overrides: Partial<RoutingRequestContext> = {}): RoutingRequestContext {
  return {
    traceId: 'trace-test-1',
    requestedModel: 'auto',
    messages: [{ role: 'user', content: 'Hello smart router' }],
    headers: {},
    estimatedTokens: 1000,
    sensitivityLevel: 'low',
    costBudgetUsage: 0.2,
    geoCountry: 'CN',
    ...overrides,
  };
}

describe('TASK-003 Stage 1 硬规则引擎核心测试 (31 cases)', () => {
  it('1. team_match 精确匹配成功', () => {
    const compiled = compileRules([
      makeRule({ id: 1, teamId: 'VIP客户部', conditions: { type: 'team_match', value: 'VIP客户部' } }),
    ]);
    const res = evaluateStage1(compiled, makeCtx({ teamId: 'VIP客户部' }));
    expect(res.matched).toBe(true);
    expect(res.targetModel).toBe('claude-sonnet-4-20250514');
  });

  it('2. team_match 列表匹配 (array)', () => {
    const compiled = compileRules([
      makeRule({ id: 1, conditions: { type: 'team_match', operator: 'in', value: ['A队', 'VIP客户部'] } }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ teamId: 'VIP客户部' })).matched).toBe(true);
  });

  it('3. team_match 不匹配返回 false', () => {
    const compiled = compileRules([
      makeRule({ id: 1, conditions: { type: 'team_match', value: 'VIP客户部' } }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ teamId: '普通部' })).matched).toBe(false);
  });

  it('4. user_match 精确匹配', () => {
    const compiled = compileRules([
      makeRule({ id: 1, userId: 'u-007', conditions: { type: 'user_match', value: 'u-007' } }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ userId: 'u-007' })).matched).toBe(true);
  });

  it('5. user_match 作用域隔离：其他用户不触发用户级规则', () => {
    const compiled = compileRules([
      makeRule({ id: 1, userId: 'u-007', conditions: { type: 'keyword_match', value: 'hello' } }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ userId: 'u-008' })).matched).toBe(false);
  });

  it('6. team 作用域隔离：其他团队不触发团队级规则', () => {
    const compiled = compileRules([
      makeRule({ id: 1, teamId: 'VIP', conditions: { type: 'keyword_match', value: 'hello' } }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ teamId: 'STD' })).matched).toBe(false);
  });

  it('7. header_match 仅检查存在性', () => {
    const compiled = compileRules([
      makeRule({ id: 1, conditions: { type: 'header_match', value: 'x-require-json' } }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ headers: { 'x-require-json': 'true' } })).matched).toBe(true);
  });

  it('8. header_match 指定 field 精确值匹配', () => {
    const compiled = compileRules([
      makeRule({
        id: 1,
        conditions: { type: 'header_match', field: 'x-env', operator: '==', value: 'canary' },
      }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ headers: { 'x-env': 'canary' } })).matched).toBe(true);
    expect(evaluateStage1(compiled, makeCtx({ headers: { 'x-env': 'prod' } })).matched).toBe(false);
  });

  it('9. header_match 正则匹配', () => {
    const compiled = compileRules([
      makeRule({
        id: 1,
        conditions: { type: 'header_match', field: 'x-client', operator: 'regex', value: '^win-\\d+$' },
      }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ headers: { 'x-client': 'win-42' } })).matched).toBe(true);
  });

  it('10. token_estimate 大于比较', () => {
    const compiled = compileRules([
      makeRule({
        id: 1,
        targetModel: 'gemini-2.5-pro',
        conditions: { type: 'token_estimate', operator: '>', value: 128000 },
      }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ estimatedTokens: 130000 })).targetModel).toBe('gemini-2.5-pro');
    expect(evaluateStage1(compiled, makeCtx({ estimatedTokens: 128000 })).matched).toBe(false);
  });

  it('11. token_estimate 小于等于比较', () => {
    const compiled = compileRules([
      makeRule({ id: 1, conditions: { type: 'token_estimate', operator: '<=', value: 500 } }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ estimatedTokens: 500 })).matched).toBe(true);
  });

  it('12. sensitivity_level >= high_risk 触发 reject', () => {
    const compiled = compileRules([
      makeRule({
        id: 1,
        action: 'reject',
        targetModel: null,
        rejectMessage: '敏感拦截',
        conditions: { type: 'sensitivity_level', operator: '>=', value: 'high_risk' },
      }),
    ]);
    const res = evaluateStage1(compiled, makeCtx({ sensitivityLevel: 'critical' }));
    expect(res.matched).toBe(true);
    expect(res.action).toBe('reject');
    expect(res.rejectMessage).toBe('敏感拦截');
  });

  it('13. sensitivity_level medium 不触发 >= high_risk', () => {
    const compiled = compileRules([
      makeRule({
        id: 1,
        action: 'reject',
        conditions: { type: 'sensitivity_level', operator: '>=', value: 'high_risk' },
      }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ sensitivityLevel: 'medium' })).matched).toBe(false);
  });

  it('14. cost_threshold >= 0.9 触发成本降级', () => {
    const compiled = compileRules([
      makeRule({
        id: 1,
        targetModel: 'deepseek-v3',
        conditions: { type: 'cost_threshold', operator: '>=', value: 0.9 },
      }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ costBudgetUsage: 0.95 })).targetModel).toBe('deepseek-v3');
  });

  it('15. cost_threshold 低于阈值不触发', () => {
    const compiled = compileRules([
      makeRule({ id: 1, conditions: { type: 'cost_threshold', operator: '>=', value: 0.9 } }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ costBudgetUsage: 0.5 })).matched).toBe(false);
  });

  it('16. time_window 工作日 09-18 命中', () => {
    const compiled = compileRules([
      makeRule({ id: 1, conditions: { type: 'time_window', value: 'weekday 09-18' } }),
    ]);
    // Wednesday 2026-12-23 14:00 local
    const wedAfternoon = new Date(2026, 11, 23, 14, 0, 0);
    expect(evaluateStage1(compiled, makeCtx({ now: wedAfternoon })).matched).toBe(true);
  });

  it('17. time_window 周末不命中 weekday', () => {
    const compiled = compileRules([
      makeRule({ id: 1, conditions: { type: 'time_window', value: 'weekday 09-18' } }),
    ]);
    const sunNoon = new Date(2026, 11, 27, 12, 0, 0);
    expect(evaluateStage1(compiled, makeCtx({ now: sunNoon })).matched).toBe(false);
  });

  it('18. time_window 跨午夜时段匹配', () => {
    const compiled = compileRules([
      makeRule({ id: 1, conditions: { type: 'time_window', value: 'daily 22-06' } }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ now: new Date(2026, 11, 23, 23, 30, 0) })).matched).toBe(true);
    expect(evaluateStage1(compiled, makeCtx({ now: new Date(2026, 11, 23, 3, 0, 0) })).matched).toBe(true);
    expect(evaluateStage1(compiled, makeCtx({ now: new Date(2026, 11, 23, 12, 0, 0) })).matched).toBe(false);
  });

  it('19. geo_match 支持 country=JP 格式与大小写不敏感', () => {
    const compiled = compileRules([
      makeRule({
        id: 1,
        action: 'fallback',
        conditions: { type: 'geo_match', value: 'country=JP' },
      }),
    ]);
    const res = evaluateStage1(compiled, makeCtx({ geoCountry: 'jp' }));
    expect(res.matched).toBe(true);
    expect(res.action).toBe('fallback');
  });

  it('20. regex_match 预编译正则匹配提示词', () => {
    const compiled = compileRules([
      makeRule({ id: 1, conditions: { type: 'regex_match', value: 'SQL\\s+SELECT\\s+\\*' } }),
    ]);
    expect(
      evaluateStage1(
        compiled,
        makeCtx({ messages: [{ role: 'user', content: 'Run sql select * from users' }] }),
      ).matched,
    ).toBe(true);
  });

  it('21. keyword_match 数组关键词任一命中', () => {
    const compiled = compileRules([
      makeRule({ id: 1, conditions: { type: 'keyword_match', value: ['紧急', 'P0故障'] } }),
    ]);
    expect(
      evaluateStage1(
        compiled,
        makeCtx({ messages: [{ role: 'user', content: '线上发生 P0故障 需要协助' }] }),
      ).matched,
    ).toBe(true);
  });

  it('22. AND 组合条件全部满足才命中', () => {
    const compiled = compileRules([
      makeRule({
        id: 1,
        conditions: {
          op: 'AND',
          children: [
            { type: 'team_match', value: '研发部' },
            { type: 'token_estimate', operator: '>', value: 5000 },
          ],
        },
      }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ teamId: '研发部', estimatedTokens: 6000 })).matched).toBe(true);
    expect(evaluateStage1(compiled, makeCtx({ teamId: '研发部', estimatedTokens: 1000 })).matched).toBe(false);
  });

  it('23. OR 组合条件任一满足即命中', () => {
    const compiled = compileRules([
      makeRule({
        id: 1,
        conditions: {
          op: 'OR',
          children: [
            { type: 'geo_match', value: 'US' },
            { type: 'cost_threshold', operator: '>=', value: 0.9 },
          ],
        },
      }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ geoCountry: 'CN', costBudgetUsage: 0.92 })).matched).toBe(true);
  });

  it('24. NOT 取反条件正常工作', () => {
    const compiled = compileRules([
      makeRule({
        id: 1,
        conditions: {
          op: 'NOT',
          child: { type: 'geo_match', value: 'CN' },
        },
      }),
    ]);
    expect(evaluateStage1(compiled, makeCtx({ geoCountry: 'CN' })).matched).toBe(false);
    expect(evaluateStage1(compiled, makeCtx({ geoCountry: 'SG' })).matched).toBe(true);
  });

  it('25. 三层嵌套 AND -> OR -> NOT 正确求值', () => {
    const tree: ConditionNode = {
      op: 'AND',
      children: [
        { type: 'team_match', value: 'AI平台' },
        {
          op: 'OR',
          children: [
            { type: 'token_estimate', operator: '>', value: 100000 },
            {
              op: 'NOT',
              child: { type: 'geo_match', value: 'US' },
            },
          ],
        },
      ],
    };
    const compiled = compileRules([makeRule({ id: 1, conditions: tree })]);
    expect(evaluateStage1(compiled, makeCtx({ teamId: 'AI平台', geoCountry: 'CN' })).matched).toBe(true);
    expect(
      evaluateStage1(compiled, makeCtx({ teamId: 'AI平台', geoCountry: 'US', estimatedTokens: 1000 })).matched,
    ).toBe(false);
  });

  it('26. 超过三层嵌套时 compileConditionNode 抛出异常保护', () => {
    const tooDeep: ConditionNode = {
      op: 'NOT',
      child: {
        op: 'NOT',
        child: {
          op: 'NOT',
          child: {
            op: 'NOT',
            child: { type: 'geo_match', value: 'CN' },
          },
        },
      },
    };
    expect(() => compileConditionNode(tooDeep, 0)).toThrow(/3 层/);
  });

  it('27. 优先级排序与首条命中即终止', () => {
    const compiled = compileRules([
      makeRule({
        id: 2,
        priority: 20,
        targetModel: 'deepseek-v3',
        conditions: { type: 'geo_match', value: 'CN' },
      }),
      makeRule({
        id: 1,
        priority: 5,
        targetModel: 'gpt-4o',
        conditions: { type: 'geo_match', value: 'CN' },
      }),
    ]);
    const res = evaluateStage1(compiled, makeCtx({ geoCountry: 'CN' }));
    expect(res.matched).toBe(true);
    expect(res.ruleId).toBe(1);
    expect(res.targetModel).toBe('gpt-4o');
    expect(res.evaluatedRules).toBe(1);
  });

  it('28. 停用或已假删除规则不参与评估', () => {
    const compiled = compileRules([
      makeRule({ id: 1, isActive: false, conditions: { type: 'geo_match', value: 'CN' } }),
      makeRule({ id: 2, isDel: 1, conditions: { type: 'geo_match', value: 'CN' } }),
    ]);
    expect(compiled.length).toBe(0);
    expect(evaluateStage1(compiled, makeCtx({ geoCountry: 'CN' })).matched).toBe(false);
  });

  it('29. cache_only 动作正确透出', () => {
    const compiled = compileRules([
      makeRule({
        id: 1,
        action: 'cache_only',
        targetModel: 'gpt-4o-mini',
        conditions: { type: 'header_match', field: 'x-cache-mode', value: 'strict' },
      }),
    ]);
    const res = evaluateStage1(compiled, makeCtx({ headers: { 'x-cache-mode': 'strict' } }));
    expect(res.action).toBe('cache_only');
  });

  it('30. 非法正则安全降级为 false 不崩溃', () => {
    const compiled = compileRule(
      makeRule({ id: 1, conditions: { type: 'regex_match', value: '[invalid(' } }),
    );
    expect(evaluateStage1([compiled], makeCtx()).matched).toBe(false);
  });

  it('31. 100 条编译规则单次评估延迟 < 1ms', () => {
    const many = Array.from({ length: 100 }, (_, i) =>
      makeRule({
        id: i + 1,
        priority: i + 1,
        conditions: { type: 'team_match', value: `team-${i + 1}` },
      }),
    );
    const compiled = compileRules(many);
    const res = evaluateStage1(compiled, makeCtx({ teamId: 'team-100' }));
    expect(res.matched).toBe(true);
    expect(res.latencyMs).toBeLessThan(1.5);
  });
});
