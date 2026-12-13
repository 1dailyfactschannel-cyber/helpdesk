import type { UploadedAttachment } from "@contracts/attachments";

export async function uploadTicketFile(ticketId: number, file: File): Promise<UploadedAttachment> {
  const body = new FormData();
  body.set("ticketId", String(ticketId));
  body.set("file", file);
  const response = await fetch("/api/attachments/upload", { method: "POST", body });
  const payload = await response.json().catch(() => null) as { attachment?: UploadedAttachment; error?: string } | null;
  if (!response.ok || !payload?.attachment) {
    throw new Error(payload?.error ?? `Загрузка завершилась с HTTP ${response.status}`);
  }
  return payload.attachment;
}
