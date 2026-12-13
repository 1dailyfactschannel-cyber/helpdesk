import {
  bigint,
  boolean,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import type { BotExecutionStep, BotGraph, BotRuntimeState, EmulatorMessage } from "@contracts/bots";
import type { BotButton } from "@contracts/bots";
import type { CustomFieldValue } from "@contracts/ticketConfiguration";
import type { FormField } from "@contracts/forms";
import type { TicketFolderCriteria } from "@contracts/folders";

export const contacts = mysqlTable(
  "contacts",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    initials: varchar("initials", { length: 8 }).notNull(),
    email: varchar("email", { length: 320 }),
    phone: varchar("phone", { length: 64 }),
    messengerHandle: varchar("messenger_handle", { length: 160 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    nameIdx: index("contacts_name_idx").on(table.name),
    emailIdx: index("contacts_email_idx").on(table.email),
  }),
);

export const clientGroups = mysqlTable(
  "client_groups",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 120 }).notNull().unique(),
    description: varchar("description", { length: 300 }).notNull().default(""),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
);

export const clientAutomationRules = mysqlTable(
  "client_automation_rules",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    domainMask: varchar("domain_mask", { length: 260 }).notNull(),
    groupId: bigint("group_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => clientGroups.id),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    groupIdx: index("client_automation_group_idx").on(table.groupId),
    enabledIdx: index("client_automation_enabled_idx").on(table.enabled),
  }),
);

export const clientGroupMemberships = mysqlTable(
  "client_group_memberships",
  {
    contactId: bigint("contact_id", { mode: "number", unsigned: true })
      .primaryKey()
      .references(() => contacts.id, { onDelete: "cascade" }),
    groupId: bigint("group_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => clientGroups.id),
    source: mysqlEnum("source", ["manual", "automation"]).notNull(),
    ruleId: bigint("rule_id", { mode: "number", unsigned: true })
      .references(() => clientAutomationRules.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    groupIdx: index("client_membership_group_idx").on(table.groupId),
    ruleIdx: index("client_membership_rule_idx").on(table.ruleId),
  }),
);

export const orgDepartments = mysqlTable("org_departments", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 120 }).notNull().unique(),
  description: varchar("description", { length: 300 }).notNull().default(""),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export const orgTeams = mysqlTable(
  "org_teams",
  {
    id: serial("id").primaryKey(),
    departmentId: bigint("department_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => orgDepartments.id),
    name: varchar("name", { length: 120 }).notNull(),
    description: varchar("description", { length: 300 }).notNull().default(""),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    departmentNameUnique: uniqueIndex("org_teams_department_name_unique").on(table.departmentId, table.name),
    departmentIdx: index("org_teams_department_idx").on(table.departmentId),
  }),
);

export const orgAgents = mysqlTable(
  "org_agents",
  {
    id: serial("id").primaryKey(),
    teamId: bigint("team_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => orgTeams.id),
    name: varchar("name", { length: 160 }).notNull(),
    email: varchar("email", { length: 320 }),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    teamNameUnique: uniqueIndex("org_agents_team_name_unique").on(table.teamId, table.name),
    teamIdx: index("org_agents_team_idx").on(table.teamId),
  }),
);

export const tickets = mysqlTable(
  "tickets",
  {
    id: serial("id").primaryKey(),
    contactId: bigint("contact_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => contacts.id),
    subject: varchar("subject", { length: 240 }).notNull(),
    preview: text("preview").notNull(),
    channel: mysqlEnum("channel", ["MAX", "Telegram", "Телефония", "Email", "Форма"]).notNull(),
    workMode: mysqlEnum("work_mode", ["ticket", "chat"]).notNull().default("ticket"),
    priority: mysqlEnum("priority", ["Критический", "Высокий", "Средний", "Низкий"]).notNull(),
    status: mysqlEnum("status", ["Новая", "В работе", "Ожидает клиента", "Ожидает разработки", "Решена"]).notNull().default("Новая"),
    assignee: varchar("assignee", { length: 160 }).notNull().default("Алексей Морозов"),
    groupName: varchar("group_name", { length: 160 }).notNull().default("Поддержка продукта"),
    tags: json("tags").$type<string[]>().notNull(),
    unread: int("unread").notNull().default(0),
    firstResponseDueAt: timestamp("first_response_due_at").notNull(),
    resolutionDueAt: timestamp("resolution_due_at").notNull(),
    firstResponseAt: timestamp("first_response_at"),
    resolvedAt: timestamp("resolved_at"),
    archivedAt: timestamp("archived_at"),
    /** Форма, через которую создана заявка (null для остальных каналов). */
    formId: bigint("form_id", { mode: "number", unsigned: true }),
    lastActivityAt: timestamp("last_activity_at").notNull().defaultNow(),
    version: int("version").notNull().default(1),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    queueIdx: index("tickets_queue_idx").on(table.archivedAt, table.status, table.lastActivityAt),
    workModeIdx: index("tickets_work_mode_idx").on(table.workMode, table.archivedAt, table.lastActivityAt),
    contactIdx: index("tickets_contact_idx").on(table.contactId),
    formIdx: index("tickets_form_idx").on(table.formId),
  }),
);

export const ticketForms = mysqlTable(
  "ticket_forms",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    slug: varchar("slug", { length: 80 }).notNull().unique(),
    description: varchar("description", { length: 500 }).notNull().default(""),
    fields: json("fields").$type<FormField[]>().notNull(),
    priority: mysqlEnum("priority", ["Критический", "Высокий", "Средний", "Низкий"]).notNull().default("Средний"),
    enabled: boolean("enabled").notNull().default(false),
    version: int("version").notNull().default(1),
    publishedAt: timestamp("published_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    enabledIdx: index("ticket_forms_enabled_idx").on(table.enabled, table.slug),
  }),
);

export const ticketEvents = mysqlTable(
  "ticket_events",
  {
    id: serial("id").primaryKey(),
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 40 }).notNull(),
    actor: varchar("actor", { length: 160 }).notNull(),
    text: varchar("text", { length: 500 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    ticketIdx: index("ticket_events_ticket_idx").on(table.ticketId, table.createdAt, table.id),
  }),
);

export const ticketFolders = mysqlTable("ticket_folders", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  criteria: json("criteria").$type<TicketFolderCriteria>().notNull(),
  position: int("position").notNull().default(0),
  version: int("version").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export const ticketAssignments = mysqlTable(
  "ticket_assignments",
  {
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true })
      .primaryKey()
      .references(() => tickets.id, { onDelete: "cascade" }),
    departmentId: bigint("department_id", { mode: "number", unsigned: true })
      .references(() => orgDepartments.id),
    teamId: bigint("team_id", { mode: "number", unsigned: true })
      .references(() => orgTeams.id),
    agentId: bigint("agent_id", { mode: "number", unsigned: true })
      .references(() => orgAgents.id),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    departmentIdx: index("ticket_assignments_department_idx").on(table.departmentId),
    teamIdx: index("ticket_assignments_team_idx").on(table.teamId),
    agentIdx: index("ticket_assignments_agent_idx").on(table.agentId),
  }),
);

export const ticketLabels = mysqlTable("ticket_labels", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 80 }).notNull().unique(),
  color: varchar("color", { length: 7 }).notNull(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export const ticketLabelLinks = mysqlTable(
  "ticket_label_links",
  {
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    labelId: bigint("label_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => ticketLabels.id),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    ticketLabelUnique: uniqueIndex("ticket_label_links_ticket_label_unique").on(table.ticketId, table.labelId),
    labelIdx: index("ticket_label_links_label_idx").on(table.labelId),
  }),
);

export const customFieldDefinitions = mysqlTable(
  "custom_field_definitions",
  {
    id: serial("id").primaryKey(),
    key: varchar("field_key", { length: 80 }).notNull().unique(),
    name: varchar("name", { length: 120 }).notNull(),
    description: varchar("description", { length: 300 }).notNull().default(""),
    type: mysqlEnum("field_type", ["text", "textarea", "number", "date", "single_select", "multi_select", "boolean"]).notNull(),
    scope: mysqlEnum("scope", ["global", "department"]).notNull().default("global"),
    departmentId: bigint("department_id", { mode: "number", unsigned: true })
      .references(() => orgDepartments.id),
    required: boolean("required").notNull().default(false),
    enabled: boolean("enabled").notNull().default(true),
    options: json("options_json").$type<string[]>().notNull(),
    position: int("position").notNull().default(0),
    version: int("version").notNull().default(1),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    departmentIdx: index("custom_field_definitions_department_idx").on(table.departmentId),
    scopeIdx: index("custom_field_definitions_scope_idx").on(table.enabled, table.scope, table.departmentId, table.position),
  }),
);

export const ticketCustomFieldValues = mysqlTable(
  "ticket_custom_field_values",
  {
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    fieldId: bigint("field_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => customFieldDefinitions.id),
    value: json("value_json").$type<CustomFieldValue>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    fieldIdx: index("ticket_custom_field_values_field_idx").on(table.fieldId),
  }),
);

export const messages = mysqlTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    kind: mysqlEnum("kind", ["client", "operator", "bot", "note", "system"]).notNull(),
    author: varchar("author", { length: 160 }).notNull(),
    text: text("text").notNull(),
    attachmentName: varchar("attachment_name", { length: 255 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    timelineIdx: index("messages_timeline_idx").on(table.ticketId, table.createdAt),
  }),
);

export const apiTokens = mysqlTable(
  "api_tokens",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    prefix: varchar("prefix", { length: 40 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    scopes: json("scopes").$type<Array<"tickets:read" | "tickets:write">>().notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    lastUsedAt: timestamp("last_used_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    revokedAt: timestamp("revoked_at"),
  },
  (table) => ({
    tokenLookupIdx: index("api_tokens_lookup_idx").on(table.tokenHash, table.revokedAt, table.expiresAt),
  }),
);

export const apiIdempotencyKeys = mysqlTable(
  "api_idempotency_keys",
  {
    id: serial("id").primaryKey(),
    tokenId: bigint("token_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => apiTokens.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 128 }).notNull(),
    requestHash: varchar("request_hash", { length: 64 }).notNull(),
    responseStatus: int("response_status"),
    responseBody: json("response_body").$type<unknown>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    tokenKeyUnique: uniqueIndex("api_idempotency_token_key_unique").on(table.tokenId, table.key),
  }),
);

export const emailTemplates = mysqlTable("email_templates", {
  id: varchar("id", { length: 64 }).primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  subject: varchar("subject", { length: 240 }).notNull(),
  body: text("body").notNull(),
  version: int("version").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export const emailDeliveries = mysqlTable(
  "email_deliveries",
  {
    id: serial("id").primaryKey(),
    templateId: varchar("template_id", { length: 64 }).references(() => emailTemplates.id, { onDelete: "set null" }),
    recipient: varchar("recipient", { length: 320 }).notNull(),
    subject: varchar("subject", { length: 240 }).notNull(),
    body: text("body").notNull(),
    status: mysqlEnum("status", ["sent", "failed"]).notNull(),
    providerMessageId: varchar("provider_message_id", { length: 255 }),
    error: text("error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    sentAt: timestamp("sent_at"),
  },
  (table) => ({
    deliveryIdx: index("email_deliveries_idx").on(table.status, table.createdAt),
  }),
);

export const webhookSubscriptions = mysqlTable(
  "webhook_subscriptions",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    url: varchar("url", { length: 2048 }).notNull(),
    secretCiphertext: text("secret_ciphertext").notNull(),
    secretPrefix: varchar("secret_prefix", { length: 40 }).notNull(),
    events: json("events").$type<Array<"ticket.created" | "ticket.updated" | "message.created">>().notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
    revokedAt: timestamp("revoked_at"),
  },
  (table) => ({
    activeIdx: index("webhook_subscriptions_active_idx").on(table.enabled, table.revokedAt),
  }),
);

export const webhookEvents = mysqlTable(
  "webhook_events",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    type: mysqlEnum("type", ["ticket.created", "ticket.updated", "message.created"]).notNull(),
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    payload: json("payload").$type<unknown>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    processedAt: timestamp("processed_at"),
  },
  (table) => ({
    outboxIdx: index("webhook_events_outbox_idx").on(table.processedAt, table.createdAt),
    ticketIdx: index("webhook_events_ticket_idx").on(table.ticketId, table.createdAt),
  }),
);

export const webhookDeliveries = mysqlTable(
  "webhook_deliveries",
  {
    id: serial("id").primaryKey(),
    eventId: varchar("event_id", { length: 64 })
      .notNull()
      .references(() => webhookEvents.id, { onDelete: "cascade" }),
    subscriptionId: bigint("subscription_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => webhookSubscriptions.id, { onDelete: "cascade" }),
    status: mysqlEnum("status", ["pending", "sending", "retrying", "delivered", "dead_letter"])
      .notNull()
      .default("pending"),
    attemptCount: int("attempt_count").notNull().default(0),
    maxAttempts: int("max_attempts").notNull().default(5),
    responseStatus: int("response_status"),
    lastError: text("last_error"),
    nextAttemptAt: timestamp("next_attempt_at").notNull().defaultNow(),
    lastAttemptAt: timestamp("last_attempt_at"),
    deliveredAt: timestamp("delivered_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    eventSubscriptionUnique: uniqueIndex("webhook_delivery_event_subscription_unique").on(table.eventId, table.subscriptionId),
    dispatchIdx: index("webhook_deliveries_dispatch_idx").on(table.status, table.nextAttemptAt),
    subscriptionIdx: index("webhook_deliveries_subscription_idx").on(table.subscriptionId, table.createdAt),
  }),
);

export const webhookDeliveryAttempts = mysqlTable(
  "webhook_delivery_attempts",
  {
    id: serial("id").primaryKey(),
    deliveryId: bigint("delivery_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => webhookDeliveries.id, { onDelete: "cascade" }),
    attemptNumber: int("attempt_number").notNull(),
    status: mysqlEnum("status", ["success", "failed"]).notNull(),
    responseStatus: int("response_status"),
    error: text("error"),
    durationMs: int("duration_ms").notNull(),
    attemptedAt: timestamp("attempted_at").notNull().defaultNow(),
  },
  (table) => ({
    deliveryAttemptUnique: uniqueIndex("webhook_delivery_attempt_unique").on(table.deliveryId, table.attemptNumber),
    attemptedAtIdx: index("webhook_delivery_attempted_at_idx").on(table.attemptedAt),
  }),
);

export const channelAccounts = mysqlTable(
  "channel_accounts",
  {
    id: serial("id").primaryKey(),
    provider: mysqlEnum("provider", ["Telegram", "MAX"]).notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    tokenCiphertext: text("token_ciphertext").notNull(),
    tokenPrefix: varchar("token_prefix", { length: 40 }).notNull(),
    webhookSecretHash: varchar("webhook_secret_hash", { length: 64 }).notNull(),
    callbackUrl: varchar("callback_url", { length: 2048 }).notNull(),
    externalId: varchar("external_id", { length: 128 }),
    externalName: varchar("external_name", { length: 160 }),
    externalUsername: varchar("external_username", { length: 160 }),
    enabled: boolean("enabled").notNull().default(false),
    registrationStatus: mysqlEnum("registration_status", ["pending", "connected", "requires_https", "error", "disabled"])
      .notNull()
      .default("pending"),
    lastError: text("last_error"),
    lastCheckedAt: timestamp("last_checked_at"),
    lastEventAt: timestamp("last_event_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    activeIdx: index("channel_accounts_active_idx").on(table.enabled, table.registrationStatus),
  }),
);

export const channelIdentities = mysqlTable(
  "channel_identities",
  {
    id: serial("id").primaryKey(),
    provider: mysqlEnum("provider", ["Telegram", "MAX"]).notNull(),
    externalUserId: varchar("external_user_id", { length: 128 }).notNull(),
    contactId: bigint("contact_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => contacts.id),
    displayName: varchar("display_name", { length: 160 }).notNull(),
    handle: varchar("handle", { length: 160 }),
    metadata: json("metadata").$type<Record<string, unknown>>().notNull(),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    providerUserUnique: uniqueIndex("channel_identity_provider_user_unique").on(table.provider, table.externalUserId),
    contactIdx: index("channel_identities_contact_idx").on(table.contactId),
  }),
);

export const channelConversations = mysqlTable(
  "channel_conversations",
  {
    id: serial("id").primaryKey(),
    accountId: bigint("account_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => channelAccounts.id, { onDelete: "cascade" }),
    identityId: bigint("identity_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => channelIdentities.id),
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    externalChatId: varchar("external_chat_id", { length: 128 }).notNull(),
    metadata: json("metadata").$type<Record<string, unknown>>().notNull(),
    lastMessageAt: timestamp("last_message_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    accountChatUnique: uniqueIndex("channel_conversation_account_chat_unique").on(table.accountId, table.externalChatId),
    ticketUnique: uniqueIndex("channel_conversation_ticket_unique").on(table.ticketId),
    identityIdx: index("channel_conversations_identity_idx").on(table.identityId),
  }),
);

export const channelEvents = mysqlTable(
  "channel_events",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    accountId: bigint("account_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => channelAccounts.id, { onDelete: "cascade" }),
    externalEventId: varchar("external_event_id", { length: 255 }).notNull(),
    updateType: varchar("update_type", { length: 64 }).notNull(),
    payload: json("payload").$type<unknown>().notNull(),
    status: mysqlEnum("status", ["received", "processing", "processed", "ignored", "retrying", "dead_letter"])
      .notNull()
      .default("received"),
    attemptCount: int("attempt_count").notNull().default(0),
    maxAttempts: int("max_attempts").notNull().default(5),
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true })
      .references(() => tickets.id, { onDelete: "set null" }),
    messageId: bigint("message_id", { mode: "number", unsigned: true })
      .references(() => messages.id, { onDelete: "set null" }),
    error: text("error"),
    nextAttemptAt: timestamp("next_attempt_at").notNull().defaultNow(),
    receivedAt: timestamp("received_at").notNull().defaultNow(),
    processedAt: timestamp("processed_at"),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    accountEventUnique: uniqueIndex("channel_event_account_external_unique").on(table.accountId, table.externalEventId),
    dispatchIdx: index("channel_events_dispatch_idx").on(table.status, table.nextAttemptAt),
    ticketIdx: index("channel_events_ticket_idx").on(table.ticketId, table.receivedAt),
  }),
);

export const channelDeliveries = mysqlTable(
  "channel_deliveries",
  {
    id: serial("id").primaryKey(),
    accountId: bigint("account_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => channelAccounts.id, { onDelete: "cascade" }),
    conversationId: bigint("conversation_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => channelConversations.id, { onDelete: "cascade" }),
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    messageId: bigint("message_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    buttons: json("buttons").$type<BotButton[]>(),
    attachmentIds: json("attachment_ids").$type<number[]>(),
    status: mysqlEnum("status", ["pending", "sending", "retrying", "delivered", "dead_letter"])
      .notNull()
      .default("pending"),
    attemptCount: int("attempt_count").notNull().default(0),
    maxAttempts: int("max_attempts").notNull().default(5),
    responseStatus: int("response_status"),
    providerMessageId: varchar("provider_message_id", { length: 255 }),
    lastError: text("last_error"),
    nextAttemptAt: timestamp("next_attempt_at").notNull().defaultNow(),
    lastAttemptAt: timestamp("last_attempt_at"),
    deliveredAt: timestamp("delivered_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    messageUnique: uniqueIndex("channel_delivery_message_unique").on(table.messageId),
    dispatchIdx: index("channel_deliveries_dispatch_idx").on(table.status, table.nextAttemptAt),
    accountIdx: index("channel_deliveries_account_idx").on(table.accountId, table.createdAt),
    ticketIdx: index("channel_deliveries_ticket_idx").on(table.ticketId, table.createdAt),
  }),
);

export const ticketAttachments = mysqlTable(
  "ticket_attachments",
  {
    id: serial("id").primaryKey(),
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true }).notNull().references(() => tickets.id, { onDelete: "cascade" }),
    messageId: bigint("message_id", { mode: "number", unsigned: true }).references(() => messages.id, { onDelete: "set null" }),
    channelEventId: varchar("channel_event_id", { length: 80 }).references(() => channelEvents.id, { onDelete: "set null" }),
    attachmentOrdinal: int("attachment_ordinal"),
    storageKey: varchar("storage_key", { length: 512 }),
    name: varchar("name", { length: 255 }).notNull(),
    mimeType: varchar("mime_type", { length: 160 }).notNull(),
    size: bigint("size", { mode: "number", unsigned: true }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull(),
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    providerFileId: text("provider_file_id"),
    error: varchar("error", { length: 300 }),
    attemptCount: int("attempt_count").notNull().default(0),
    maxAttempts: int("max_attempts").notNull().default(5),
    nextAttemptAt: timestamp("next_attempt_at").defaultNow(),
    claimedAt: timestamp("claimed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => [
    index("ticket_attachments_ticket_idx").on(table.ticketId),
    index("ticket_attachments_message_idx").on(table.messageId),
    index("ticket_attachments_recovery_idx").on(table.status, table.id),
    uniqueIndex("ticket_attachments_event_ordinal_unique").on(table.channelEventId, table.attachmentOrdinal),
  ],
);

export const telephonySettings = mysqlTable("telephony_settings", {
  id: serial("id").primaryKey(),
  version: int("version").notNull().default(1),
  sipServer: varchar("sip_server", { length: 255 }).notNull(),
  sipPort: int("sip_port").notNull().default(5060),
  sipTransport: mysqlEnum("sip_transport", ["UDP", "TCP", "TLS"]).notNull().default("UDP"),
  sipExtension: varchar("sip_extension", { length: 20 }).notNull(),
  sipDisplayName: varchar("sip_display_name", { length: 160 }).notNull(),
  sipSecretCiphertext: text("sip_secret_ciphertext").notNull(),
  amiHost: varchar("ami_host", { length: 255 }).notNull(),
  amiPort: int("ami_port").notNull().default(5038),
  amiUseTls: boolean("ami_use_tls").notNull().default(false),
  amiUsername: varchar("ami_username", { length: 160 }).notNull(),
  amiSecretCiphertext: text("ami_secret_ciphertext").notNull(),
  dialContext: varchar("dial_context", { length: 160 }).notNull().default("from-internal"),
  callerId: varchar("caller_id", { length: 20 }).notNull().default(""),
  callTimeoutSeconds: int("call_timeout_seconds").notNull().default(30),
  enabled: boolean("enabled").notNull().default(false),
  status: mysqlEnum("status", ["pending", "connected", "error", "disabled"]).notNull().default("pending"),
  lastError: text("last_error"),
  lastCheckedAt: timestamp("last_checked_at"),
  lastCallAt: timestamp("last_call_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export const telephonyCalls = mysqlTable(
  "telephony_calls",
  {
    id: serial("id").primaryKey(),
    actionId: varchar("action_id", { length: 80 }).notNull(),
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    customerName: varchar("customer_name", { length: 160 }).notNull(),
    destination: varchar("destination", { length: 24 }).notNull(),
    operatorExtension: varchar("operator_extension", { length: 20 }).notNull(),
    status: mysqlEnum("status", ["pending", "initiated", "failed"]).notNull().default("pending"),
    providerResponse: text("provider_response"),
    error: text("error"),
    initiatedAt: timestamp("initiated_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    actionUnique: uniqueIndex("telephony_calls_action_unique").on(table.actionId),
    ticketIdx: index("telephony_calls_ticket_idx").on(table.ticketId, table.createdAt),
    recentIdx: index("telephony_calls_recent_idx").on(table.createdAt, table.id),
  }),
);

export type TelephonySettingsRecord = typeof telephonySettings.$inferSelect;
export type TelephonyCallRecord = typeof telephonyCalls.$inferSelect;
export type TicketAttachmentRecord = typeof ticketAttachments.$inferSelect;

export const bots = mysqlTable(
  "bots",
  {
    id: serial("id").primaryKey(),
    provider: mysqlEnum("provider", ["Telegram", "MAX"]).notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    draftGraph: json("draft_graph").$type<BotGraph>().notNull(),
    draftRevision: int("draft_revision").notNull().default(1),
    publishedVersion: int("published_version"),
    publishedGraphRevision: int("published_graph_revision"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    providerIdx: index("bots_provider_updated_idx").on(table.provider, table.updatedAt),
  }),
);

export const botVersions = mysqlTable(
  "bot_versions",
  {
    id: serial("id").primaryKey(),
    botId: bigint("bot_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    version: int("version").notNull(),
    graphRevision: int("graph_revision").notNull(),
    graph: json("graph").$type<BotGraph>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    botVersionUnique: uniqueIndex("bot_versions_bot_version_unique").on(table.botId, table.version),
    botCreatedIdx: index("bot_versions_bot_created_idx").on(table.botId, table.createdAt),
  }),
);

export const botSessions = mysqlTable(
  "bot_sessions",
  {
    id: serial("id").primaryKey(),
    botId: bigint("bot_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    versionId: bigint("version_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => botVersions.id),
    conversationId: bigint("conversation_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => channelConversations.id, { onDelete: "cascade" }),
    ticketId: bigint("ticket_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    currentNodeId: varchar("current_node_id", { length: 64 }),
    variables: json("variables").$type<Record<string, string>>().notNull(),
    status: mysqlEnum("status", ["active", "waiting", "handoff", "completed"]).notNull().default("active"),
    revision: int("revision").notNull().default(1),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (table) => ({
    conversationUnique: uniqueIndex("bot_sessions_conversation_unique").on(table.conversationId),
    botStatusIdx: index("bot_sessions_bot_status_idx").on(table.botId, table.status),
    ticketIdx: index("bot_sessions_ticket_idx").on(table.ticketId),
  }),
);

export const botEmulatorSessions = mysqlTable("bot_emulator_sessions", {
  id: varchar("id", { length: 64 }).primaryKey(),
  botId: bigint("bot_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => bots.id, { onDelete: "cascade" }),
  graph: json("graph").$type<BotGraph>().notNull(),
  state: json("state").$type<BotRuntimeState>().notNull(),
  messages: json("messages").$type<EmulatorMessage[]>().notNull(),
  revision: int("revision").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export const botExecutionLogs = mysqlTable(
  "bot_execution_logs",
  {
    id: serial("id").primaryKey(),
    botId: bigint("bot_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    versionId: bigint("version_id", { mode: "number", unsigned: true })
      .references(() => botVersions.id, { onDelete: "set null" }),
    sessionKey: varchar("session_key", { length: 80 }).notNull(),
    source: mysqlEnum("source", ["channel", "emulator"]).notNull(),
    channelEventId: varchar("channel_event_id", { length: 64 })
      .references(() => channelEvents.id, { onDelete: "set null" }),
    input: text("input").notNull(),
    status: mysqlEnum("status", ["active", "waiting", "handoff", "completed", "error"]).notNull(),
    steps: json("steps").$type<BotExecutionStep[]>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    botCreatedIdx: index("bot_execution_logs_bot_created_idx").on(table.botId, table.createdAt),
    sessionIdx: index("bot_execution_logs_session_idx").on(table.sessionKey, table.createdAt),
    channelEventUnique: uniqueIndex("bot_execution_logs_channel_event_unique").on(table.channelEventId),
  }),
);

export type ContactRecord = typeof contacts.$inferSelect;
export type ClientGroupRecord = typeof clientGroups.$inferSelect;
export type ClientAutomationRuleRecord = typeof clientAutomationRules.$inferSelect;
export type ClientGroupMembershipRecord = typeof clientGroupMemberships.$inferSelect;
export type TicketRecord = typeof tickets.$inferSelect;
export type TicketFolderRecord = typeof ticketFolders.$inferSelect;
export type TicketEventRecord = typeof ticketEvents.$inferSelect;
export type TicketFormRecord = typeof ticketForms.$inferSelect;
export type OrgDepartmentRecord = typeof orgDepartments.$inferSelect;
export type OrgTeamRecord = typeof orgTeams.$inferSelect;
export type OrgAgentRecord = typeof orgAgents.$inferSelect;
export type TicketAssignmentRecord = typeof ticketAssignments.$inferSelect;
export type TicketLabelRecord = typeof ticketLabels.$inferSelect;
export type CustomFieldDefinitionRecord = typeof customFieldDefinitions.$inferSelect;
export type TicketCustomFieldValueRecord = typeof ticketCustomFieldValues.$inferSelect;
export type MessageRecord = typeof messages.$inferSelect;
export type ApiTokenRecord = typeof apiTokens.$inferSelect;
export type EmailTemplateRecord = typeof emailTemplates.$inferSelect;
export type WebhookSubscriptionRecord = typeof webhookSubscriptions.$inferSelect;
export type WebhookEventRecord = typeof webhookEvents.$inferSelect;
export type WebhookDeliveryRecord = typeof webhookDeliveries.$inferSelect;
export type WebhookDeliveryAttemptRecord = typeof webhookDeliveryAttempts.$inferSelect;
export type ChannelAccountRecord = typeof channelAccounts.$inferSelect;
export type ChannelIdentityRecord = typeof channelIdentities.$inferSelect;
export type ChannelConversationRecord = typeof channelConversations.$inferSelect;
export type ChannelEventRecord = typeof channelEvents.$inferSelect;
export type ChannelDeliveryRecord = typeof channelDeliveries.$inferSelect;
export type BotRecord = typeof bots.$inferSelect;
export type BotVersionRecord = typeof botVersions.$inferSelect;
export type BotSessionRecord = typeof botSessions.$inferSelect;
export type BotEmulatorSessionRecord = typeof botEmulatorSessions.$inferSelect;
export type BotExecutionLogRecord = typeof botExecutionLogs.$inferSelect;
