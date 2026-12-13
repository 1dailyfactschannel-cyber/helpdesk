export const CHANNEL_PROVIDERS = ['Telegram', 'MAX'] as const;
export type ChannelProvider = (typeof CHANNEL_PROVIDERS)[number];

export type ChannelRegistrationStatus = 'pending' | 'connected' | 'requires_https' | 'error' | 'disabled';
export type ChannelEventStatus = 'received' | 'processing' | 'processed' | 'ignored' | 'retrying' | 'dead_letter';
export type ChannelDeliveryStatus = 'pending' | 'sending' | 'retrying' | 'delivered' | 'dead_letter';

export interface ChannelAccount {
  id: number;
  provider: ChannelProvider;
  name: string;
  tokenPrefix: string;
  callbackUrl: string;
  externalId: string | null;
  externalName: string | null;
  externalUsername: string | null;
  enabled: boolean;
  registrationStatus: ChannelRegistrationStatus;
  lastError: string | null;
  lastCheckedAt: string | null;
  lastEventAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelEvent {
  id: string;
  accountId: number;
  accountName: string;
  provider: ChannelProvider;
  externalEventId: string;
  updateType: string;
  status: ChannelEventStatus;
  attemptCount: number;
  maxAttempts: number;
  ticketId: number | null;
  messageId: number | null;
  error: string | null;
  nextAttemptAt: string;
  receivedAt: string;
  processedAt: string | null;
}

export interface ChannelDelivery {
  id: number;
  accountId: number;
  accountName: string;
  provider: ChannelProvider;
  ticketId: number;
  messageId: number;
  text: string;
  status: ChannelDeliveryStatus;
  attemptCount: number;
  maxAttempts: number;
  responseStatus: number | null;
  providerMessageId: string | null;
  lastError: string | null;
  nextAttemptAt: string;
  lastAttemptAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

export interface ChannelOverview {
  encryptionConfigured: boolean;
  worker: 'database-backed';
  maxAttempts: number;
  accounts: number;
  activeAccounts: number;
  inboundToday: number;
  outboundToday: number;
  failedDeliveries: number;
}
