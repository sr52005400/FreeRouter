import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const providers = pgTable(
  'providers',
  {
    id: text('id').primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    baseUrl: text('base_url').notNull(),
    providerType: text('provider_type').notNull().default('openai'),
    encryptedApiKey: text('encrypted_api_key').notNull(),
    iv: text('iv').notNull(),
    authTag: text('auth_tag').notNull(),
    encryptedCode: text('encrypted_code'),
    codeIv: text('code_iv'),
    codeAuthTag: text('code_auth_tag'),
    codePackagesJson: text('code_packages_json'),
    modelsJson: text('models_json').notNull(),
    allowWildcard: boolean('allow_wildcard').notNull().default(false),
    status: text('status').notNull().default('healthy'),
    healthScore: doublePrecision('health_score').notNull().default(100),
    avgLatencyMs: integer('avg_latency_ms').notNull().default(250),
    totalRequests: integer('total_requests').notNull().default(0),
    failedRequests: integer('failed_requests').notNull().default(0),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    lastError: text('last_error'),
    lastCheckedAt: bigint('last_checked_at', { mode: 'number' }),
    lastUsedAt: bigint('last_used_at', { mode: 'number' }),
    cooldownUntil: bigint('cooldown_until', { mode: 'number' }),
    rateLimitCount: integer('rate_limit_count'),
    rateLimitUnit: text('rate_limit_unit'),
    tosAcceptedVersion: text('tos_accepted_version').notNull().default(''),
    tosAcceptedAt: bigint('tos_accepted_at', { mode: 'number' }),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('idx_providers_owner').on(table.ownerUid),
    index('idx_providers_status').on(table.status),
  ]
);

export const requestLogs = pgTable(
  'request_logs',
  {
    id: text('id').primaryKey(),
    requestedModel: text('requested_model').notNull(),
    resolvedModel: text('resolved_model').notNull(),
    providerId: text('provider_id'),
    statusCode: integer('status_code').notNull(),
    latencyMs: integer('latency_ms').notNull(),
    streaming: boolean('streaming').notNull().default(false),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  },
  (table) => [index('idx_logs_created').on(table.createdAt)]
);

export const usersRelations = relations(users, ({ many }) => ({
  providers: many(providers),
}));

export const providersRelations = relations(providers, ({ one }) => ({
  owner: one(users, {
    fields: [providers.ownerUid],
    references: [users.uid],
  }),
}));

export type UserRecord = typeof users.$inferSelect;
export type ProviderRecord = typeof providers.$inferSelect;
export type RequestLogRecord = typeof requestLogs.$inferSelect;
