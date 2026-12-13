import { z } from "zod";
import { SIP_TRANSPORTS } from "@contracts/telephony";

const hostSchema = z.string().trim().min(1).max(255)
  .regex(/^[A-Za-z0-9.-]+$/, "Укажите домен или IPv4 без протокола и порта")
  .refine((value) => !value.startsWith(".") && !value.endsWith(".") && !value.includes(".."), "Некорректный адрес сервера");
const portSchema = z.number().int().min(1).max(65535);
const extensionSchema = z.string().trim().regex(/^[0-9]{2,20}$/, "Добавочный должен содержать от 2 до 20 цифр");
const amiNameSchema = z.string().trim().min(1).max(160).regex(/^[^\r\n\0:]+$/, "Недопустимое имя пользователя AMI");
const contextSchema = z.string().trim().min(2).max(160).regex(/^[A-Za-z0-9_-]+$/, "Контекст может содержать латиницу, цифры, _ и -");
const secretSchema = z.string().min(8).max(512).regex(/^[^\r\n\0]+$/, "Секрет не должен содержать переводы строк").optional();
const callerIdSchema = z.string().trim().max(20).regex(/^\+?[0-9]{3,20}$/, "Caller ID должен содержать только номер").optional();

export const saveTelephonySettingsSchema = z.object({
  expectedVersion: z.number().int().positive().optional(),
  sipServer: hostSchema,
  sipPort: portSchema,
  sipTransport: z.enum(SIP_TRANSPORTS),
  sipExtension: extensionSchema,
  sipDisplayName: z.string().trim().min(2).max(160),
  sipSecret: secretSchema,
  amiHost: hostSchema,
  amiPort: portSchema,
  amiUseTls: z.boolean(),
  amiUsername: amiNameSchema,
  amiSecret: secretSchema,
  dialContext: contextSchema,
  callerId: callerIdSchema,
  callTimeoutSeconds: z.number().int().min(5).max(120),
}).strict();

export const originateCallSchema = z.object({
  ticketId: z.number().int().positive(),
  expectedVersion: z.number().int().positive(),
}).strict();

export const telephonySettingsIdSchema = z.object({ id: z.number().int().positive() }).strict();
