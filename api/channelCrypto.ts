import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { ApplicationError } from "./applicationError";

function encryptionKey() {
  const value = process.env.CHANNEL_ENCRYPTION_KEY;
  if (!value || value.length < 32) {
    throw new ApplicationError(
      "PRECONDITION_FAILED",
      "Для подключения мессенджеров задайте серверный CHANNEL_ENCRYPTION_KEY длиной не менее 32 символов",
    );
  }
  return createHash("sha256").update(value).digest();
}

export function getChannelEncryptionStatus() {
  return { encryptionConfigured: Boolean(process.env.CHANNEL_ENCRYPTION_KEY && process.env.CHANNEL_ENCRYPTION_KEY.length >= 32) };
}

export function encryptChannelToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptChannelToken(ciphertext: string) {
  const [version, iv, tag, encrypted] = ciphertext.split(".");
  if (version !== "v1" || !iv || !tag || !encrypted) {
    throw new ApplicationError("PRECONDITION_FAILED", "Формат сохранённого токена канала не поддерживается");
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new ApplicationError("PRECONDITION_FAILED", "Токен канала нельзя расшифровать текущим CHANNEL_ENCRYPTION_KEY");
  }
}

export function createChannelWebhookSecret() {
  return `chs_${randomBytes(32).toString("base64url")}`;
}

export function hashChannelWebhookSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

export function verifyChannelWebhookSecret(secretHash: string, presented: string | undefined) {
  if (!presented) return false;
  const expected = Buffer.from(secretHash, "hex");
  const actual = createHash("sha256").update(presented).digest();
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function channelTokenPrefix(token: string) {
  return `${token.slice(0, Math.min(8, token.length))}…`;
}

function isPrivateHostname(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    const [a, b] = host.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (ipVersion === 6) {
    return host === "::" || host === "::1" || /^(fc|fd|fe8|fe9|fea|feb)/i.test(host);
  }
  return false;
}

export function isPublicHttpsCallback(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.port === "" || url.port === "443") && !isPrivateHostname(url.hostname);
  } catch {
    return false;
  }
}

export function validateCallbackBase(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ApplicationError("VALIDATION_ERROR", "Укажите корректный публичный адрес приложения");
  }
  const loopback = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  const insecureAllowed = process.env.CHANNEL_ALLOW_INSECURE_HTTP === "1" && loopback;
  if (url.protocol !== "https:" && !insecureAllowed) {
    throw new ApplicationError("VALIDATION_ERROR", "Публичный адрес приложения должен использовать HTTPS");
  }
  if (url.protocol === "https:" && url.port && url.port !== "443") {
    throw new ApplicationError("VALIDATION_ERROR", "Webhook мессенджеров должен быть доступен по HTTPS на порту 443");
  }
  return url.origin;
}
