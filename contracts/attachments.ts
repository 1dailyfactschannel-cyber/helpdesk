export const ATTACHMENT_MAX_BYTES = 100 * 1024 * 1024;
export const ATTACHMENT_KINDS = ["photo", "document", "voice", "video"] as const;
export const ATTACHMENT_STATUSES = ["pending", "ready", "failed"] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];
export type AttachmentStatus = (typeof ATTACHMENT_STATUSES)[number];

export type TicketAttachment = {
  id: number;
  ticketId: number;
  messageId: number | null;
  name: string;
  mimeType: string;
  size: number;
  kind: AttachmentKind;
  status: AttachmentStatus;
  error: string | null;
  createdAt: string;
};

export type UploadedAttachment = Pick<TicketAttachment,
  "id" | "ticketId" | "name" | "mimeType" | "size" | "kind" | "status">;
