import { describe, expect, it } from "vitest";
import { ATTACHMENT_MAX_BYTES } from "@contracts/attachments";
import { attachmentKind, safeFileName, validateAttachmentPolicy } from "./media";

describe("attachment policy", () => {
  it("normalizes unsafe paths and infers the display kind", () => {
    expect(safeFileName("../../secret\u0000.txt")).toBe("secret.txt");
    expect(safeFileName("..", "fallback.txt")).toBe("fallback.txt");
    expect(attachmentKind("image/png", "screen.png")).toBe("photo");
    expect(attachmentKind("audio/ogg", "voice.ogg")).toBe("voice");
    expect(attachmentKind("application/pdf", "offer.pdf")).toBe("document");
  });

  it("accepts ordinary documents and rejects empty, oversized and active content", () => {
    expect(() => validateAttachmentPolicy({ name: "notes.txt", mimeType: "text/plain", size: 20 })).not.toThrow();
    expect(() => validateAttachmentPolicy({ name: "empty.txt", mimeType: "text/plain", size: 0 })).toThrow("100 МБ");
    expect(() => validateAttachmentPolicy({ name: "large.zip", mimeType: "application/zip", size: ATTACHMENT_MAX_BYTES + 1 })).toThrow("100 МБ");
    expect(() => validateAttachmentPolicy({ name: "page.html", mimeType: "text/html", size: 20 })).toThrow("тип файла");
    expect(() => validateAttachmentPolicy({ name: "vector.svg", mimeType: "image/svg+xml", size: 20 })).toThrow("тип файла");
  });
});
