import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ApplicationError } from "./applicationError";

const KEY_MIN_LENGTH = 32;

function encryptionKey() {
  const value = process.env.WEBHOOK_ENCRYPTION_KEY;
  if (!value || value.length < KEY_MIN_LENGTH) return null;
  return createHash("sha256").update(value).digest();
}

export function getWebhookEncryptionStatus() {
  return { encryptionConfigured: encryptionKey() !== null } as const;
}

function requireEncryptionKey() {
  const key = encryptionKey();
  if (!key) {
    throw new ApplicationError(
      "PRECONDITION_FAILED",
      "Хранение Webhook-секретов не настроено. Добавьте WEBHOOK_ENCRYPTION_KEY длиной не менее 32 символов в серверное окружение.",
    );
  }
  return key;
}

export function createWebhookSecret() {
  return `whsec_${randomBytes(32).toString("base64url")}`;
}

export function encryptWebhookSecret(secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", requireEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptWebhookSecret(value: string) {
  const [version, ivValue, tagValue, ciphertextValue] = value.split(".");
  if (version !== "v1" || !ivValue || !tagValue || !ciphertextValue) {
    throw new Error("Формат зашифрованного Webhook-секрета не поддерживается");
  }
  const decipher = createDecipheriv("aes-256-gcm", requireEncryptionKey(), Buffer.from(ivValue, "base64url"));
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function validateWebhookTarget(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ApplicationError("VALIDATION_ERROR", "Укажите корректный HTTPS URL");
  }
  if (url.username || url.password || url.hash) {
    throw new ApplicationError("VALIDATION_ERROR", "URL не должен содержать credentials или fragment");
  }
  if (url.protocol === "https:") return url.toString();
  const insecureLocalAllowed = process.env.WEBHOOK_ALLOW_INSECURE_HTTP === "1"
    && url.protocol === "http:"
    && ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
  if (!insecureLocalAllowed) {
    throw new ApplicationError("VALIDATION_ERROR", "Для Webhook требуется HTTPS URL");
  }
  return url.toString();
}

export function signWebhookPayload(secret: string, timestamp: string, rawBody: string) {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex")}`;
}

export function verifyWebhookSignature(secret: string, timestamp: string, rawBody: string, signature: string) {
  const expected = Buffer.from(signWebhookPayload(secret, timestamp, rawBody));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
