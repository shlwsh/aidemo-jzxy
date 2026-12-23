import { performance } from 'node:perf_hooks';
import type {
  CompareOperator,
  ConditionNode,
  LeafCondition,
  RoutingRequestContext,
  RoutingRule,
  SensitivityLevel,
  Stage1Result,
} from '@aidemo/shared';

const SENSITIVITY_RANK: Record<SensitivityLevel, number> = {
  low: 0,
  medium: 1,
  high_risk: 2,
  critical: 3,
};

export type CompiledPredicate = (ctx: RoutingRequestContext, promptText: string) => boolean;

export interface CompiledRule {
  readonly rule: RoutingRule;
  readonly predicate: CompiledPredicate;
}

export function extractPromptText(ctx: RoutingRequestContext): string {
  const parts: string[] = [];
  for (const msg of ctx.messages) {
    if (typeof msg.content === 'string') {
      parts.push(msg.content);
    } else {
      for (const block of msg.content) {
        if (block.text) {
          parts.push(block.text);
        }
      }
    }
  }
  return parts.join('\n');
}

function compareNumbers(actual: number, expected: number, op: CompareOperator): boolean {
  switch (op) {
    case '==':
      return actual === expected;
    case '!=':
      return actual !== expected;
    case '>':
      return actual > expected;
    case '>=':
      return actual >= expected;
    case '<':
      return actual < expected;
    case '<=':
      return actual <= expected;
    default:
      return false;
  }
}

function matchStringOrList(
  actual: string | undefined,
  expected: string | number | readonly string[],
  op: CompareOperator,
  compiledRegex: RegExp | null,
): boolean {
  if (actual === undefined) {
    return op === '!=';
  }
  if (op === 'regex' && compiledRegex) {
    return compiledRegex.test(actual);
  }
  if (Array.isArray(expected)) {
    const matched = expected.includes(actual);
    return op === '!=' ? !matched : matched;
  }
  const expectedStr = String(expected);
  switch (op) {
    case '==':
    case 'in':
      return actual === expectedStr;
    case '!=':
      return actual !== expectedStr;
    case 'contains':
      return actual.toLowerCase().includes(expectedStr.toLowerCase());
    default:
      return actual === expectedStr;
  }
}

function parseTimeWindow(windowExpr: string): {
  readonly mode: 'weekday' | 'weekend' | 'daily';
  readonly startHour: number;
  readonly endHour: number;
} | null {
  const m = /^(weekday|weekend|daily)\s+(\d{1,2})-(\d{1,2})$/i.exec(windowExpr.trim());
  if (!m || !m[1] || !m[2] || !m[3]) {
    return null;
  }
  const mode = m[1].toLowerCase() as 'weekday' | 'weekend' | 'daily';
  const startHour = Number(m[2]);
  const endHour = Number(m[3]);
  if (Number.isNaN(startHour) || Number.isNaN(endHour)) {
    return null;
  }
  return { mode, startHour, endHour };
}

function compileLeaf(leaf: LeafCondition): CompiledPredicate {
  const op: CompareOperator = leaf.operator ?? '==';
  let compiledRegex: RegExp | null = null;

  if (leaf.type === 'regex_match' || op === 'regex') {
    try {
      compiledRegex = new RegExp(String(leaf.value), leaf.flags ?? 'i');
    } catch {
      return () => false;
    }
  }

  switch (leaf.type) {
    case 'team_match':
      return (ctx) => matchStringOrList(ctx.teamId, leaf.value, op, compiledRegex);

    case 'user_match':
      return (ctx) => matchStringOrList(ctx.userId, leaf.value, op, compiledRegex);

    case 'header_match': {
      const headerKey = (leaf.field ?? String(leaf.value)).toLowerCase();
      const hasExplicitField = Boolean(leaf.field);
      return (ctx) => {
        const headerVal = ctx.headers[headerKey];
        if (!hasExplicitField) {
          return headerVal !== undefined && headerVal !== '' && headerVal.toLowerCase() !== 'false';
        }
        return matchStringOrList(headerVal, leaf.value, op, compiledRegex);
      };
    }

    case 'token_estimate': {
      const target = Number(leaf.value);
      const cmpOp: CompareOperator = leaf.operator ?? '>';
      return (ctx) => compareNumbers(ctx.estimatedTokens, target, cmpOp);
    }

    case 'sensitivity_level': {
      const targetRank =
        SENSITIVITY_RANK[String(leaf.value) as SensitivityLevel] ?? SENSITIVITY_RANK.high_risk;
      const cmpOp: CompareOperator = leaf.operator ?? '>=';
      return (ctx) => {
        const actualRank = SENSITIVITY_RANK[ctx.sensitivityLevel] ?? 0;
        return compareNumbers(actualRank, targetRank, cmpOp);
      };
    }

    case 'cost_threshold': {
      const target = Number(leaf.value);
      const cmpOp: CompareOperator = leaf.operator ?? '>=';
      return (ctx) => compareNumbers(ctx.costBudgetUsage, target, cmpOp);
    }

    case 'time_window': {
      const parsed = parseTimeWindow(String(leaf.value));
      if (!parsed) {
        return () => false;
      }
      return (ctx) => {
        const now = ctx.now ?? new Date();
        const day = now.getDay();
        const isWeekend = day === 0 || day === 6;
        if (parsed.mode === 'weekday' && isWeekend) return false;
        if (parsed.mode === 'weekend' && !isWeekend) return false;
        const hour = now.getHours();
        if (parsed.startHour <= parsed.endHour) {
          return hour >= parsed.startHour && hour < parsed.endHour;
        }
        return hour >= parsed.startHour || hour < parsed.endHour;
      };
    }

    case 'geo_match': {
      const expected = String(leaf.value).replace(/^country=/i, '').toUpperCase();
      return (ctx) => {
        const actual = ctx.geoCountry?.toUpperCase();
        return matchStringOrList(actual, expected, op, compiledRegex);
      };
    }

    case 'regex_match':
      return (_ctx, promptText) => (compiledRegex ? compiledRegex.test(promptText) : false);

    case 'keyword_match': {
      const keywords = Array.isArray(leaf.value)
        ? leaf.value.map((k) => k.toLowerCase())
        : [String(leaf.value).toLowerCase()];
      return (_ctx, promptText) => {
        const lower = promptText.toLowerCase();
        return keywords.some((kw) => kw.length > 0 && lower.includes(kw));
      };
    }
  }
}

export function compileConditionNode(node: ConditionNode, depth = 0): CompiledPredicate {
  if (depth > 3) {
    throw new Error('条件树嵌套深度不能超过 3 层');
  }
  if ('op' in node) {
    if (node.op === 'NOT') {
      const childPred = compileConditionNode(node.child, depth + 1);
      return (ctx, promptText) => !childPred(ctx, promptText);
    }
    const childrenPreds = node.children.map((child) => compileConditionNode(child, depth + 1));
    if (node.op === 'AND') {
      return (ctx, promptText) => childrenPreds.every((pred) => pred(ctx, promptText));
    }
    return (ctx, promptText) => childrenPreds.some((pred) => pred(ctx, promptText));
  }
  return compileLeaf(node);
}

export function compileRule(rule: RoutingRule): CompiledRule {
  const cond = rule.conditions as ConditionNode;
  if (!cond || (typeof cond === 'object' && Object.keys(cond).length === 0)) {
    return { rule, predicate: () => false };
  }
  const predicate = compileConditionNode(cond, 0);
  return { rule, predicate };
}

export function compileRules(rules: readonly RoutingRule[]): readonly CompiledRule[] {
  return [...rules]
    .filter((r) => r.isActive && r.isDel === 0)
    .sort((a, b) => a.priority - b.priority || a.id - b.id)
    .map((r) => {
      try {
        return compileRule(r);
      } catch {
        return { rule: r, predicate: () => false };
      }
    });
}

function matchesScope(rule: RoutingRule, ctx: RoutingRequestContext): boolean {
  if (rule.userId && rule.userId !== ctx.userId) {
    return false;
  }
  if (rule.teamId && rule.teamId !== ctx.teamId) {
    return false;
  }
  return true;
}

export function evaluateStage1(
  compiledRules: readonly CompiledRule[],
  ctx: RoutingRequestContext,
): Stage1Result {
  const start = performance.now();
  const promptText = extractPromptText(ctx);
  let evaluatedRules = 0;

  for (const item of compiledRules) {
    if (!matchesScope(item.rule, ctx)) {
      continue;
    }
    evaluatedRules += 1;
    if (item.predicate(ctx, promptText)) {
      return {
        matched: true,
        ruleId: item.rule.id,
        ruleName: item.rule.name,
        action: item.rule.action,
        targetModel: item.rule.targetModel,
        rejectMessage: item.rule.rejectMessage,
        evaluatedRules,
        latencyMs: Number((performance.now() - start).toFixed(3)),
      };
    }
  }

  return {
    matched: false,
    ruleId: null,
    ruleName: null,
    action: null,
    targetModel: null,
    rejectMessage: null,
    evaluatedRules,
    latencyMs: Number((performance.now() - start).toFixed(3)),
  };
}
