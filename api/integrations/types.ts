import type { ChannelProvider } from "@contracts/channels";
import type { IncomingChannelAttachment } from "@contracts/integrations";
import type { TicketAttachment } from "@contracts/attachments";

export interface ChannelBotProfile {
  id: string;
  name: string;
  username: string | null;
}

export interface ChannelSubscription {
  registered: boolean;
  url: string | null;
}

export interface ChannelSendResult {
  providerMessageId: string | null;
  responseStatus: number;
}

export interface ChannelButton {
  id: string;
  label: string;
}

export interface SendChannelMessageInput {
  chatId: string;
  userId: string;
  text: string;
  buttons?: ChannelButton[];
}

export interface ChannelFileDownload {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  size: number;
}

export interface SendChannelAttachmentInput {
  chatId: string;
  userId: string;
  caption?: string;
  attachment: TicketAttachment;
  bytes: Uint8Array;
}

export interface ChannelProviderAdapter {
  readonly provider: ChannelProvider;
  getProfile(token: string): Promise<ChannelBotProfile>;
  registerWebhook(token: string, callbackUrl: string, secret: string): Promise<void>;
  unregisterWebhook(token: string, callbackUrl: string): Promise<void>;
  getSubscription(token: string, callbackUrl?: string): Promise<ChannelSubscription>;
  sendMessage(token: string, input: SendChannelMessageInput): Promise<ChannelSendResult>;
  downloadAttachment(token: string, input: IncomingChannelAttachment): Promise<ChannelFileDownload>;
  sendAttachment(token: string, input: SendChannelAttachmentInput): Promise<ChannelSendResult>;
}

export class ProviderRequestError extends Error {
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;

  constructor(message: string, status: number | null = null, retryAfterSeconds: number | null = null) {
    super(message.slice(0, 400));
    this.name = "ProviderRequestError";
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  get retryable() {
    return this.status === null || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}
