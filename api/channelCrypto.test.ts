import { afterEach, describe, expect, it } from "vitest";
import {
  createChannelWebhookSecret,
  decryptChannelToken,
  encryptChannelToken,
  hashChannelWebhookSecret,
  isPublicHttpsCallback,
  verifyChannelWebhookSecret,
} from "./channelCrypto";

const originalKey = process.env.CHANNEL_ENCRYPTION_KEY;

afterEach(() => {
  if (originalKey === undefined) delete process.env.CHANNEL_ENCRYPTION_KEY;
  else process.env.CHANNEL_ENCRYPTION_KEY = originalKey;
});

describe("channel credential boundary", () => {
  it("round-trips encrypted tokens and authenticates only the exact webhook secret", () => {
    process.env.CHANNEL_ENCRYPTION_KEY = "test-only-channel-key-with-at-least-32-characters";
    const token = "42:fake_token_for_crypto_tests";
    const encrypted = encryptChannelToken(token);
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(encrypted).not.toContain(token);
    expect(decryptChannelToken(encrypted)).toBe(token);

    const secret = createChannelWebhookSecret();
    const hash = hashChannelWebhookSecret(secret);
    expect(secret.startsWith("chs_")).toBe(true);
    expect(hash).not.toContain(secret);
    expect(verifyChannelWebhookSecret(hash, secret)).toBe(true);
    expect(verifyChannelWebhookSecret(hash, `${secret}x`)).toBe(false);
    expect(verifyChannelWebhookSecret(hash, undefined)).toBe(false);
  });

  it("accepts only public HTTPS callbacks on the default HTTPS port", () => {
    expect(isPublicHttpsCallback("https://support.example.ru/api/channels/webhook/1")).toBe(true);
    expect(isPublicHttpsCallback("https://support.example.ru:443/api/channels/webhook/1")).toBe(true);
    expect(isPublicHttpsCallback("https://support.example.ru:8443/api/channels/webhook/1")).toBe(false);
    expect(isPublicHttpsCallback("http://support.example.ru/api/channels/webhook/1")).toBe(false);
    expect(isPublicHttpsCallback("https://localhost/api/channels/webhook/1")).toBe(false);
    expect(isPublicHttpsCallback("https://127.0.0.1/api/channels/webhook/1")).toBe(false);
    expect(isPublicHttpsCallback("https://192.168.1.10/api/channels/webhook/1")).toBe(false);
    expect(isPublicHttpsCallback("https://[::1]/api/channels/webhook/1")).toBe(false);
  });
});
