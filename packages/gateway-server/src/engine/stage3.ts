import { performance } from 'node:perf_hooks';
import type {
  MatrixThresholdConfig,
  RoutingRequestContext,
  RoutingWeightConfig,
  RuleScope,
  Stage2Candidate,
  Stage3Result,
  Stage3ScoredModel,
} from '@aidemo/shared';

export const DEFAULT_WEIGHT_CONFIG: RoutingWeightConfig = {
  id: 0,
  scope: 'global',
  teamId: null,
  userId: null,
  speedWeight: 30,
  costWeight: 40,
  qualityWeight: 20,
  preferenceWeight: 8,
  windowPenalty: 2,
  mode: 'weighted_roulette',
  preferredModels: [],
  updatedAt: new Date(0).toISOString(),
};

export function resolveEffectiveWeight(
  weights: readonly RoutingWeightConfig[],
  ctx: RoutingRequestContext,
): { readonly config: RoutingWeightConfig; readonly scope: RuleScope } {
  if (ctx.userId) {
    const userWeight = weights.find((w) => w.scope === 'user' && w.userId === ctx.userId);
    if (userWeight) {
      return { config: userWeight, scope: 'user' };
    }
  }
  if (ctx.teamId) {
    const teamWeight = weights.find((w) => w.scope === 'team' && w.teamId === ctx.teamId);
    if (teamWeight) {
      return { config: teamWeight, scope: 'team' };
    }
  }
  const globalWeight = weights.find((w) => w.scope === 'global');
  return { config: globalWeight ?? DEFAULT_WEIGHT_CONFIG, scope: 'global' };
}

function normalizeInverse(value: number, min: number, max: number): number {
  if (max <= min) return 100;
  const ratio = (max - value) / (max - min);
  return Number((20 + ratio * 80).toFixed(2));
}

function computeSoftmaxProbabilities(scores: readonly number[], temperature = 8): readonly number[] {
  if (scores.length === 0) return [];
  const maxScore = Math.max(...scores);
  const exps = scores.map((s) => Math.exp((s - maxScore) / temperature));
  const sumExp = exps.reduce((acc, v) => acc + v, 0);
  return exps.map((e) => (sumExp > 0 ? e / sumExp : 1 / scores.length));
}

export function evaluateStage3(params: {
  readonly ctx: RoutingRequestContext;
  readonly candidates: readonly Stage2Candidate[];
  readonly weights: readonly RoutingWeightConfig[];
  readonly threshold: MatrixThresholdConfig;
  readonly randomFn?: () => number;
}): Stage3Result | null {
  if (params.candidates.length === 0) {
    return null;
  }

  const start = performance.now();
  const { config: weight, scope } = resolveEffectiveWeight(params.weights, params.ctx);

  const latencies = params.candidates.map((c) => c.model.avgLatencyMs);
  const minLatency = Math.min(...latencies);
  const maxLatency = Math.max(...latencies);

  const unitCosts = params.candidates.map(
    (c) => c.model.inputPricePer1k * 0.7 + c.model.outputPricePer1k * 0.3,
  );
  const minCost = Math.min(...unitCosts);
  const maxCost = Math.max(...unitCosts);

  const rawScored = params.candidates.map((candidate, idx) => {
    const speed = normalizeInverse(candidate.model.avgLatencyMs, minLatency, maxLatency);
    const cost = normalizeInverse(unitCosts[idx] ?? 0, minCost, maxCost);
    const quality = candidate.model.qualityScore;
    const preference = weight.preferredModels.includes(candidate.model.modelName) ? 100 : 50;

    let windowPenaltyScore = 100;
    if (candidate.windowOccupancyPct >= params.threshold.contextWindowWarningPct) {
      const excess =
        (candidate.windowOccupancyPct - params.threshold.contextWindowWarningPct) /
        Math.max(1, 100 - params.threshold.contextWindowWarningPct);
      windowPenaltyScore = Number(Math.max(0, 100 - excess * 100).toFixed(2));
    }

    const totalScore = Number(
      (
        (speed * weight.speedWeight +
          cost * weight.costWeight +
          quality * weight.qualityWeight +
          preference * weight.preferenceWeight +
          windowPenaltyScore * weight.windowPenalty) /
        100
      ).toFixed(2),
    );

    return {
      modelName: candidate.model.modelName,
      providerCode: candidate.model.providerCode,
      totalScore,
      breakdown: {
        speed,
        cost,
        quality,
        preference,
        windowPenalty: windowPenaltyScore,
      },
    };
  });

  rawScored.sort(
    (a, b) => b.totalScore - a.totalScore || a.modelName.localeCompare(b.modelName),
  );

  const probs = computeSoftmaxProbabilities(rawScored.map((r) => r.totalScore));
  const rankings: Stage3ScoredModel[] = rawScored.map((item, idx) => ({
    ...item,
    probability: Number(((probs[idx] ?? 0) * 100).toFixed(2)),
  }));

  let chosen = rankings[0]!;
  if (weight.mode === 'weighted_roulette' && rankings.length > 1) {
    const rand = (params.randomFn ?? Math.random)();
    let cumulative = 0;
    for (let i = 0; i < rankings.length; i += 1) {
      cumulative += probs[i] ?? 0;
      if (rand <= cumulative) {
        chosen = rankings[i]!;
        break;
      }
    }
  }

  return {
    appliedScope: scope,
    mode: weight.mode,
    selectedModel: chosen.modelName,
    selectedProvider: chosen.providerCode,
    selectedScore: chosen.totalScore,
    rankings,
    latencyMs: Number((performance.now() - start).toFixed(3)),
  };
}
