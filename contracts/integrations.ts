import type { AttachmentKind } from "./attachments";

export type ChannelAttachmentSource = {
  kind: AttachmentKind;
  providerFileId?: string;
  sourceUrl?: string;
  mimeType?: string;
  fileName?: string;
  size?: number;
  token?: string;
};

export type IncomingChannelAttachment = ChannelAttachmentSource;

export const API_SCOPES = ['tickets:read', 'tickets:write'] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export interface ApiToken {
  id: number;
  name: string;
  prefix: string;
  scopes: ApiScope[];
  created: string;
  expires: string;
  lastUsed: string | null;
}

export interface CreatedApiToken {
  token: string;
  item: ApiToken;
}

export interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  version: number;
  updatedAt: string;
}

export interface SmtpStatus {
  configured: boolean;
  from: string | null;
}

export const WEBHOOK_EVENTS = ['ticket.created', 'ticket.updated', 'message.created'] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];
export type WebhookDeliveryStatus = 'pending' | 'sending' | 'retrying' | 'delivered' | 'dead_letter';

export interface WebhookSubscription {
  id: number;
  name: string;
  url: string;
  secretPrefix: string;
  events: WebhookEventType[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastDeliveryAt: string | null;
  lastDeliveryStatus: WebhookDeliveryStatus | null;
}

export interface CreatedWebhookSubscription {
  secret: string;
  item: WebhookSubscription;
}

export interface WebhookDelivery {
  id: number;
  eventId: string;
  subscriptionId: number;
  subscriptionName: string;
  eventType: WebhookEventType;
  ticketId: number;
  status: WebhookDeliveryStatus;
  attemptCount: number;
  maxAttempts: number;
  responseStatus: number | null;
  lastError: string | null;
  nextAttemptAt: string;
  lastAttemptAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

export interface WebhookDeliveryAttempt {
  id: number;
  attemptNumber: number;
  status: 'success' | 'failed';
  responseStatus: number | null;
  error: string | null;
  durationMs: number;
  attemptedAt: string;
}

export interface WebhookDeliveryDetails {
  item: WebhookDelivery;
  payload: unknown;
  attempts: WebhookDeliveryAttempt[];
}

export interface WebhookStatus {
  encryptionConfigured: boolean;
  worker: 'database-backed';
  signature: 'HMAC-SHA256';
  maxAttempts: number;
}
