import { relations } from "drizzle-orm";
import {
  clientAutomationRules,
  clientGroupMemberships,
  clientGroups,
  contacts,
  customFieldDefinitions,
  messages,
  orgAgents,
  orgDepartments,
  orgTeams,
  ticketAssignments,
  ticketCustomFieldValues,
  ticketLabelLinks,
  ticketLabels,
  tickets,
  telephonyCalls,
  webhookDeliveries,
  webhookDeliveryAttempts,
  webhookEvents,
  webhookSubscriptions,
} from "./schema";

export const contactsRelations = relations(contacts, ({ many, one }) => ({
  tickets: many(tickets),
  groupMembership: one(clientGroupMemberships),
}));

export const clientGroupsRelations = relations(clientGroups, ({ many }) => ({
  memberships: many(clientGroupMemberships),
  automationRules: many(clientAutomationRules),
}));

export const clientAutomationRulesRelations = relations(clientAutomationRules, ({ one, many }) => ({
  group: one(clientGroups, {
    fields: [clientAutomationRules.groupId],
    references: [clientGroups.id],
  }),
  memberships: many(clientGroupMemberships),
}));

export const clientGroupMembershipsRelations = relations(clientGroupMemberships, ({ one }) => ({
  contact: one(contacts, {
    fields: [clientGroupMemberships.contactId],
    references: [contacts.id],
  }),
  group: one(clientGroups, {
    fields: [clientGroupMemberships.groupId],
    references: [clientGroups.id],
  }),
  rule: one(clientAutomationRules, {
    fields: [clientGroupMemberships.ruleId],
    references: [clientAutomationRules.id],
  }),
}));

export const orgDepartmentsRelations = relations(orgDepartments, ({ many }) => ({
  teams: many(orgTeams),
  fields: many(customFieldDefinitions),
}));

export const orgTeamsRelations = relations(orgTeams, ({ one, many }) => ({
  department: one(orgDepartments, {
    fields: [orgTeams.departmentId],
    references: [orgDepartments.id],
  }),
  agents: many(orgAgents),
}));

export const orgAgentsRelations = relations(orgAgents, ({ one }) => ({
  team: one(orgTeams, {
    fields: [orgAgents.teamId],
    references: [orgTeams.id],
  }),
}));

export const ticketsRelations = relations(tickets, ({ one, many }) => ({
  contact: one(contacts, {
    fields: [tickets.contactId],
    references: [contacts.id],
  }),
  messages: many(messages),
  assignment: one(ticketAssignments),
  labelLinks: many(ticketLabelLinks),
  customValues: many(ticketCustomFieldValues),
}));

export const ticketLabelsRelations = relations(ticketLabels, ({ many }) => ({
  ticketLinks: many(ticketLabelLinks),
}));

export const customFieldDefinitionsRelations = relations(customFieldDefinitions, ({ one, many }) => ({
  department: one(orgDepartments, {
    fields: [customFieldDefinitions.departmentId],
    references: [orgDepartments.id],
  }),
  values: many(ticketCustomFieldValues),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  ticket: one(tickets, {
    fields: [messages.ticketId],
    references: [tickets.id],
  }),
}));

export const telephonyCallsRelations = relations(telephonyCalls, ({ one }) => ({
  ticket: one(tickets, {
    fields: [telephonyCalls.ticketId],
    references: [tickets.id],
  }),
}));

export const webhookSubscriptionsRelations = relations(webhookSubscriptions, ({ many }) => ({
  deliveries: many(webhookDeliveries),
}));

export const webhookEventsRelations = relations(webhookEvents, ({ one, many }) => ({
  ticket: one(tickets, {
    fields: [webhookEvents.ticketId],
    references: [tickets.id],
  }),
  deliveries: many(webhookDeliveries),
}));

export const webhookDeliveriesRelations = relations(webhookDeliveries, ({ one, many }) => ({
  event: one(webhookEvents, {
    fields: [webhookDeliveries.eventId],
    references: [webhookEvents.id],
  }),
  subscription: one(webhookSubscriptions, {
    fields: [webhookDeliveries.subscriptionId],
    references: [webhookSubscriptions.id],
  }),
  attempts: many(webhookDeliveryAttempts),
}));

export const webhookDeliveryAttemptsRelations = relations(webhookDeliveryAttempts, ({ one }) => ({
  delivery: one(webhookDeliveries, {
    fields: [webhookDeliveryAttempts.deliveryId],
    references: [webhookDeliveries.id],
  }),
}));
