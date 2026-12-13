import nodemailer from "nodemailer";
import { TRPCError } from "@trpc/server";
import type { SmtpStatus } from "@contracts/integrations";

let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;
let transporterUrl: string | null = null;

export function getSmtpStatus(): SmtpStatus {
  const configured = Boolean(process.env.SMTP_URL && process.env.SMTP_FROM);
  return {
    configured,
    from: configured ? process.env.SMTP_FROM! : null,
  };
}

function getTransporter() {
  const smtpUrl = process.env.SMTP_URL;
  if (!smtpUrl || !process.env.SMTP_FROM) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "SMTP не настроен. Добавьте SMTP_URL и SMTP_FROM в серверное окружение.",
    });
  }
  if (!transporter || transporterUrl !== smtpUrl) {
    transporter = nodemailer.createTransport(smtpUrl);
    transporterUrl = smtpUrl;
  }
  return transporter;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export async function sendSmtpMail(input: { to: string; subject: string; text: string }) {
  const mailer = getTransporter();
  const info = await mailer.sendMail({
    from: process.env.SMTP_FROM!,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#172033;white-space:normal">${escapeHtml(input.text).replaceAll("\n", "<br>")}</div>`,
    disableFileAccess: true,
    disableUrlAccess: true,
  }) as { messageId?: string; response?: string; rejected?: unknown[] };
  if (info.rejected && info.rejected.length > 0) {
    throw new Error("SMTP-сервер отклонил получателя");
  }
  return {
    messageId: info.messageId ?? null,
    response: info.response ?? "SMTP-сервер принял сообщение",
  };
}
