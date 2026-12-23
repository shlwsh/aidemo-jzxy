export type {
  ApiResponse,
  AuditLogRecord,
  CapabilityDimension,
  ChatMessage,
  ClassifierConfig,
  CompareOperator,
  ConditionNode,
  FallbackPolicyConfig,
  FallbackResult,
  FallbackTestInput,
  FeatureFlagConfig,
  LeafCondition,
  MatrixModelRow,
  MatrixOverview,
  MatrixThresholdConfig,
  PaginatedData,
  RoutingDecision,
  RoutingModel,
  RoutingRule,
  RoutingWeightConfig,
  RuleAction,
  RuleScope,
  SensitivityLevel,
  WeightMode,
} from '@aidemo/shared';

export interface RuleFormPayload {
  name: string;
  description: string | null;
  priority?: number;
  action: 'route' | 'reject' | 'fallback' | 'cache_only';
  targetModel: string | null;
  rejectMessage: string | null;
  conditions: import('@aidemo/shared').ConditionNode;
  teamId: string | null;
  userId: string | null;
  isActive: boolean;
}
