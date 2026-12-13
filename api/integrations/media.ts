import { ATTACHMENT_MAX_BYTES, type AttachmentKind } from "@contracts/attachments";
import { ApplicationError } from "../applicationError";

const BLOCKED_EXTENSIONS = /\.(?:exe|com|bat|cmd|msi|scr|sh|apk|jar|dll|html?|svg)$/i;
const BLOCKED_MIME_TYPES = new Set([
  "text/html",
  "image/svg+xml",
  "application/javascript",
  "application/x-msdownload",
  "application/x-sh",
]);

export function safeFileName(value: unknown, fallback = "attachment") {
  const raw = (typeof value === "string" ? value : fallback)
    .replace(/\\/g, "/").split("/").pop() ?? fallback;
  // eslint-disable-next-line no-control-regex -- намеренно вырезаем управляющие символы из имени файла
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255);
  return cleaned && cleaned !== "." && cleaned !== ".." ? cleaned : fallback;
}

export function attachmentKind(mimeType: string, fileName: string): AttachmentKind {
  if (mimeType.startsWith("image/")) return "photo";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/") || /\.(?:ogg|mp3|wav|m4a)$/i.test(fileName)) return "voice";
  return "document";
}

export function validateAttachmentPolicy(input: { name: string; mimeType: string; size: number }) {
  if (input.size <= 0 || input.size > ATTACHMENT_MAX_BYTES) {
    throw new ApplicationError("VALIDATION_ERROR", "Размер файла должен быть от 1 байта до 100 МБ");
  }
  if (BLOCKED_EXTENSIONS.test(input.name) || BLOCKED_MIME_TYPES.has(input.mimeType.toLowerCase())) {
    throw new ApplicationError("VALIDATION_ERROR", "Этот тип файла нельзя загрузить. Используйте документ, изображение, аудио, видео или архив");
  }
}
