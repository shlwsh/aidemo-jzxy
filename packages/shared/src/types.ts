export const RULE_ACTIONS = ['route', 'reject', 'fallback', 'cache_only'] as const;
export type RuleAction = (typeof RULE_ACTIONS)[number];

export const WEIGHT_MODES = ['deterministic', 'weighted_roulette'] as const;
export type WeightMode = (typeof WEIGHT_MODES)[number];

export const RULE_SCOPES = ['global', 'team', 'user'] as const;
export type RuleScope = (typeof RULE_SCOPES)[number];

export const SENSITIVITY_LEVELS = ['low', 'medium', 'high_risk', 'critical'] as const;
export type SensitivityLevel = (typeof SENSITIVITY_LEVELS)[number];

export const AUDIT_HEADERS = {
  TRACE_ID: 'x-trace-id',
  STAGE: 'x-smart-route-stage',
  MODEL: 'x-smart-route-model',
  PROVIDER: 'x-smart-route-provider',
  RULE: 'x-smart-route-rule',
  LATENCY_MS: 'x-smart-route-latency-ms',
  FALLBACK_TIER: 'x-smart-route-fallback-tier',
  SCORE: 'x-smart-route-score',
  CACHE_ONLY: 'x-smart-route-cache-only',
} as const;

export type CompareOperator = '==' | '!=' | '>' | '>=' | '<' | '<=' | 'in' | 'contains' | 'regex';

export interface LeafCondition {
  readonly type:
    | 'team_match'
    | 'user_match'
    | 'header_match'
    | 'token_estimate'
    | 'sensitivity_level'
    | 'cost_threshold'
    | 'time_window'
    | 'geo_match'
    | 'regex_match'
    | 'keyword_match';
  readonly operator?: CompareOperator;
  readonly field?: string;
  readonly value: string | number | readonly string[];
  readonly flags?: string;
}

export interface GroupCondition {
  readonly op: 'AND' | 'OR';
  readonly children: readonly ConditionNode[];
}

export interface NotCondition {
  readonly op: 'NOT';
  readonly child: ConditionNode;
}

export type ConditionNode = LeafCondition | GroupCondition | NotCondition;

export interface RoutingRule {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  readonly priority: number;
  readonly action: RuleAction;
  readonly targetModel: string | null;
  readonly rejectMessage: string | null;
  readonly conditions: ConditionNode | Record<string, unknown>;
  readonly teamId: string | null;
  readonly userId: string | null;
  readonly scope: RuleScope;
  readonly isActive: boolean;
  readonly isDel: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RoutingModel {
  readonly modelName: string;
  readonly upstreamModel?: string;
  readonly providerCode: string;
  readonly providerName: string;
  readonly displayName: string;
  readonly contextWindow: number;
  readonly qualityScore: number;
  readonly avgLatencyMs: number;
  readonly inputPricePer1k: number;
  readonly outputPricePer1k: number;
  readonly baseUrl?: string | null;
  readonly apiKeyMasked?: string | null;
  readonly hasApiKey?: boolean;
  readonly protocol?: string;
  readonly fallbackBaseUrl?: string | null;
  readonly fallbackUpstreamModel?: string | null;
  readonly noProxy?: boolean;
  readonly supportsVision?: boolean;
  readonly supportsStream?: boolean;
  readonly timeoutMs?: number;
  readonly maxRetries?: number;
  readonly rpmLimit?: number;
  readonly circuitState?: string;
  readonly consecutiveFailures?: number;
  readonly lastHealthCheckAt?: string | null;
  readonly lastError?: string | null;
  readonly isHealthy: boolean;
  readonly isActive: boolean;
  readonly isLiveConfigured?: boolean;
}

export interface CapabilityDimension {
  readonly code: string;
  readonly label: string;
  readonly isBuiltin: boolean;
  readonly description: string | null;
  readonly sortOrder: number;
}

export interface MatrixThresholdConfig {
  readonly globalCapabilityThreshold: number;
  readonly contextWindowWarningPct: number;
}

export interface MatrixModelRow {
  readonly model: RoutingModel;
  readonly scores: Record<string, number>;
}

export interface MatrixOverview {
  readonly dimensions: readonly CapabilityDimension[];
  readonly rows: readonly MatrixModelRow[];
  readonly threshold: MatrixThresholdConfig;
  readonly cacheVersion: number;
  readonly cacheUpdatedAt: string;
}

export interface RoutingWeightConfig {
  readonly id: number;
  readonly scope: RuleScope;
  readonly teamId: string | null;
  readonly userId: string | null;
  readonly speedWeight: number;
  readonly costWeight: number;
  readonly qualityWeight: number;
  readonly preferenceWeight: number;
  readonly windowPenalty: number;
  readonly mode: WeightMode;
  readonly preferredModels: readonly string[];
  readonly updatedAt: string;
}

export interface FallbackPolicyConfig {
  readonly enabled: boolean;
  readonly maxRetries: number;
  readonly modelFallbacks: Record<string, readonly string[]>;
  readonly providerPriority: readonly string[];
  readonly globalDefaultModel: string;
  readonly unhealthyModels: readonly string[];
  readonly unhealthyProviders: readonly string[];
}

export interface FallbackTestInput {
  readonly primaryModel: string;
  readonly simulatedFailedModels?: readonly string[];
  readonly simulatedFailedProviders?: readonly string[];
}

export interface FallbackStepTrace {
  readonly tier: 1 | 2 | 3;
  readonly tierName: 'model_level' | 'provider_level' | 'global_default';
  readonly attempted: readonly string[];
  readonly selectedModel: string | null;
  readonly reason: string;
}

export interface FallbackResult {
  readonly triggered: boolean;
  readonly tier: 1 | 2 | 3 | null;
  readonly selectedModel: string;
  readonly selectedProvider: string;
  readonly reason: string;
  readonly steps: readonly FallbackStepTrace[];
}

export interface FeatureFlagConfig {
  readonly enabled: boolean;
  readonly rolloutPercentage: number;
  readonly allowExplicitModelBypass: boolean;
  readonly shadowMode: boolean;
  readonly whitelistTeams: readonly string[];
  readonly whitelistUsers: readonly string[];
}

export interface ClassifierConfig {
  readonly longDocTokenThreshold: number;
  readonly chineseRatioThreshold: number;
  readonly codingKeywords: readonly string[];
  readonly reasoningKeywords: readonly string[];
  readonly mathKeywords: readonly string[];
}

export interface ChatContentBlock {
  readonly type: string;
  readonly text?: string;
  readonly image_url?: string | { readonly url: string; readonly detail?: string };
}

export interface ChatMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string | readonly ChatContentBlock[];
}

export interface RoutingRequestContext {
  readonly traceId: string;
  readonly requestedModel?: string;
  readonly messages: readonly ChatMessage[];
  readonly teamId?: string;
  readonly userId?: string;
  readonly headers: Record<string, string>;
  readonly estimatedTokens: number;
  readonly sensitivityLevel: SensitivityLevel;
  readonly costBudgetUsage: number;
  readonly geoCountry?: string;
  readonly hasTools?: boolean;
  readonly requireJson?: boolean;
  readonly now?: Date;
  readonly simulatedFailedModels?: readonly string[];
  readonly simulatedFailedProviders?: readonly string[];
}

export interface Stage1Result {
  readonly matched: boolean;
  readonly ruleId: number | null;
  readonly ruleName: string | null;
  readonly action: RuleAction | null;
  readonly targetModel: string | null;
  readonly rejectMessage: string | null;
  readonly evaluatedRules: number;
  readonly latencyMs: number;
}

export interface Stage2Candidate {
  readonly model: RoutingModel;
  readonly capabilityMatchScore: number;
  readonly windowOccupancyPct: number;
  readonly windowWarning: boolean;
  readonly matchedScores: Record<string, number>;
}

export interface Stage2Result {
  readonly detectedCapabilities: readonly string[];
  readonly candidates: readonly Stage2Candidate[];
  readonly filteredOut: readonly { readonly modelName: string; readonly reason: string }[];
  readonly latencyMs: number;
}

export interface Stage3ScoredModel {
  readonly modelName: string;
  readonly providerCode: string;
  readonly totalScore: number;
  readonly probability: number;
  readonly breakdown: {
    readonly speed: number;
    readonly cost: number;
    readonly quality: number;
    readonly preference: number;
    readonly windowPenalty: number;
  };
}

export interface Stage3Result {
  readonly appliedScope: RuleScope;
  readonly mode: WeightMode;
  readonly selectedModel: string;
  readonly selectedProvider: string;
  readonly selectedScore: number;
  readonly rankings: readonly Stage3ScoredModel[];
  readonly latencyMs: number;
}

export interface RoutingDecision {
  readonly traceId: string;
  readonly stage: 'explicit_bypass' | 'stage1_hard_rule' | 'stage3_scoring' | 'fallback';
  readonly rejected: boolean;
  readonly rejectMessage: string | null;
  readonly cacheOnly: boolean;
  readonly selectedModel: string | null;
  readonly selectedProvider: string | null;
  readonly matchedRuleName: string | null;
  readonly fallbackTier: 1 | 2 | 3 | null;
  readonly score: number | null;
  readonly totalLatencyMs: number;
  readonly stage1: Stage1Result;
  readonly stage2: Stage2Result | null;
  readonly stage3: Stage3Result | null;
  readonly fallback: FallbackResult | null;
  readonly headers: Record<string, string>;
}

export interface AuditLogRecord {
  readonly id: number;
  readonly traceId: string;
  readonly requestedModel: string | null;
  readonly selectedModel: string | null;
  readonly selectedProvider: string | null;
  readonly decisionStage: string;
  readonly matchedRuleName: string | null;
  readonly fallbackTier: number | null;
  readonly latencyMs: number;
  readonly teamId: string | null;
  readonly userId: string | null;
  readonly detectedCapabilities: readonly string[];
  readonly rejected: boolean;
  readonly createdAt: string;
}

export interface ApiResponse<T> {
  readonly code: number;
  readonly success: boolean;
  readonly errorDetail: string | null;
  readonly data: T | null;
  readonly timestamp: string;
}

export interface PaginatedData<T> {
  readonly list: readonly T[];
  readonly total: number;
  readonly pageNo: number;
  readonly pageSize: number;
}
