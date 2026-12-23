import {
  pgEnum,
  pgTable,
  bigserial,
  text,
  integer,
  smallint,
  boolean,
  jsonb,
  timestamp,
  varchar,
  numeric,
  doublePrecision,
  primaryKey,
} from 'drizzle-orm/pg-core';
import type {
  ClassifierConfig,
  ConditionNode,
  FeatureFlagConfig,
} from '@aidemo/shared';

export const ruleActionEnum = pgEnum('rule_action', [
  'route',
  'reject',
  'fallback',
  'cache_only',
]);

export const routingModels = pgTable('routing_models', {
  modelName: varchar('model_name', { length: 255 }).primaryKey(),
  upstreamModel: varchar('upstream_model', { length: 255 }),
  providerCode: varchar('provider_code', { length: 64 }).notNull(),
  providerName: varchar('provider_name', { length: 128 }).notNull(),
  displayName: varchar('display_name', { length: 255 }).notNull(),
  contextWindow: integer('context_window').notNull(),
  qualityScore: smallint('quality_score').notNull().default(80),
  avgLatencyMs: integer('avg_latency_ms').notNull().default(800),
  inputPricePer1k: numeric('input_price_per_1k', { precision: 12, scale: 6 }).notNull().default('0.001'),
  outputPricePer1k: numeric('output_price_per_1k', { precision: 12, scale: 6 }).notNull().default('0.003'),
  baseUrl: text('base_url'),
  apiKey: text('api_key'),
  protocol: varchar('protocol', { length: 32 }).notNull().default('openai_compatible'),
  fallbackBaseUrl: text('fallback_base_url'),
  fallbackUpstreamModel: varchar('fallback_upstream_model', { length: 255 }),
  fallbackApiKey: text('fallback_api_key'),
  noProxy: boolean('no_proxy').notNull().default(false),
  supportsVision: boolean('supports_vision').notNull().default(false),
  supportsStream: boolean('supports_stream').notNull().default(true),
  timeoutMs: integer('timeout_ms').notNull().default(60000),
  maxRetries: smallint('max_retries').notNull().default(2),
  rpmLimit: integer('rpm_limit').notNull().default(120),
  circuitState: varchar('circuit_state', { length: 16 }).notNull().default('closed'),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  lastHealthCheckAt: timestamp('last_health_check_at', { withTimezone: true }),
  lastError: text('last_error'),
  isHealthy: boolean('is_healthy').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  isDel: smallint('is_del').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const routingRules = pgTable('routing_rules', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  priority: integer('priority').notNull().default(999),
  action: ruleActionEnum('action').notNull().default('route'),
  targetModel: text('target_model'),
  rejectMessage: text('reject_message'),
  conditions: jsonb('conditions').$type<ConditionNode>().notNull(),
  teamId: text('team_id'),
  userId: text('user_id'),
  isActive: boolean('is_active').notNull().default(true),
  isDel: smallint('is_del').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const capabilityDimensions = pgTable('capability_dimensions', {
  code: varchar('code', { length: 64 }).primaryKey(),
  label: varchar('label', { length: 64 }).notNull(),
  isBuiltin: boolean('is_builtin').notNull().default(false),
  description: text('description'),
  sortOrder: integer('sort_order').notNull().default(100),
  isDel: smallint('is_del').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const modelCapabilities = pgTable(
  'model_capabilities',
  {
    modelName: varchar('model_name', { length: 255 })
      .notNull()
      .references(() => routingModels.modelName),
    capability: varchar('capability', { length: 64 })
      .notNull()
      .references(() => capabilityDimensions.code),
    score: smallint('score').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.modelName, table.capability] })],
);

export const routingWeights = pgTable('routing_weights', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  teamId: text('team_id'),
  userId: text('user_id'),
  costWeight: smallint('cost_weight').notNull().default(40),
  speedWeight: smallint('speed_weight').notNull().default(30),
  qualityWeight: smallint('quality_weight').notNull().default(20),
  preferenceWeight: smallint('preference_weight').notNull().default(8),
  windowPenalty: smallint('window_penalty').notNull().default(2),
  mode: text('mode').notNull().default('weighted_roulette'),
  preferredModels: jsonb('preferred_models').$type<string[]>().notNull().default([]),
  isDel: smallint('is_del').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const smartRouteConfig = pgTable('smart_route_config', {
  configKey: text('config_key').primaryKey(),
  configValue: jsonb('config_value').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const routingFeatureFlags = pgTable('routing_feature_flags', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  config: jsonb('config').$type<FeatureFlagConfig>().notNull(),
  isDel: smallint('is_del').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const routingClassifierConfig = pgTable('routing_classifier_config', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  config: jsonb('config').$type<ClassifierConfig>().notNull(),
  isDel: smallint('is_del').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const routingAuditLogs = pgTable('routing_audit_logs', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  traceId: varchar('trace_id', { length: 64 }).notNull(),
  requestedModel: varchar('requested_model', { length: 255 }),
  selectedModel: varchar('selected_model', { length: 255 }),
  selectedProvider: varchar('selected_provider', { length: 64 }),
  decisionStage: varchar('decision_stage', { length: 32 }).notNull(),
  matchedRuleName: text('matched_rule_name'),
  fallbackTier: smallint('fallback_tier'),
  latencyMs: doublePrecision('latency_ms').notNull(),
  teamId: text('team_id'),
  userId: text('user_id'),
  detectedCapabilities: jsonb('detected_capabilities').$type<string[]>().notNull().default([]),
  rejected: boolean('rejected').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
