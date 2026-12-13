import { getDb } from "../api/queries/connection";
import { contacts, emailTemplates, messages, ticketEvents, ticketForms, tickets } from "./schema";
import { seedEmailTemplates, seedForms, seedTickets } from "./seed-data";
import { defaultWorkMode } from "../api/domain/ticketWorkflow";
import type { TicketEventType } from "../contracts/helpdesk";
import { asc, eq, isNull } from "drizzle-orm";

function eventTypeForSystemMessage(text: string): TicketEventType {
  if (text.startsWith("Статус:")) return "status";
  if (text.startsWith("Приоритет:")) return "priority";
  if (text.startsWith("Исполнитель:")) return "assignee";
  if (text.startsWith("Отдел:")) return "team";
  if (text.startsWith("Департамент:")) return "department";
  if (text.startsWith("Режим:")) return "work_mode";
  return "system";
}

/** Восстанавливает журнал событий из существующей переписки для заявок, у которых его ещё нет. */
async function backfillTicketEvents(db: ReturnType<typeof getDb>) {
  const withEvents = new Set(
    (await db.select({ ticketId: ticketEvents.ticketId }).from(ticketEvents)).map((row) => row.ticketId),
  );
  const allTickets = await db.select().from(tickets).where(isNull(tickets.archivedAt));
  const missing = allTickets.filter((ticket) => !withEvents.has(ticket.id));
  if (missing.length === 0) return;
  for (const ticket of missing) {
    const timeline = await db.select().from(messages)
      .where(eq(messages.ticketId, ticket.id))
      .orderBy(asc(messages.createdAt), asc(messages.id));
    const rows: Array<typeof ticketEvents.$inferInsert> = [];
    const creationMessage = timeline.find((message) => message.kind === "system" && message.text.includes("Заявка создана"));
    rows.push({
      ticketId: ticket.id,
      type: "created",
      actor: creationMessage?.author ?? "Система",
      text: (creationMessage?.text ?? "Заявка создана").slice(0, 500),
      createdAt: ticket.createdAt,
    });
    for (const message of timeline) {
      if (message === creationMessage) continue;
      const base = { ticketId: ticket.id, actor: message.author.slice(0, 160), createdAt: message.createdAt };
      if (message.kind === "system") rows.push({ ...base, type: eventTypeForSystemMessage(message.text), text: message.text.slice(0, 500) });
      else if (message.kind === "client") rows.push({ ...base, type: "incoming", text: `Входящее сообщение: ${message.text.replace(/\s+/g, " ").trim()}`.slice(0, 500) });
      else if (message.kind === "operator") rows.push({ ...base, type: "outgoing", text: `Ответ клиенту: ${message.text.replace(/\s+/g, " ").trim()}`.slice(0, 500) });
      else if (message.kind === "bot") rows.push({ ...base, type: "outgoing", text: `Ответ бота: ${message.text.replace(/\s+/g, " ").trim()}`.slice(0, 500) });
      else if (message.kind === "note") rows.push({ ...base, type: "note", text: `Внутренняя заметка: ${message.text.replace(/\s+/g, " ").trim()}`.slice(0, 500) });
    }
    await db.insert(ticketEvents).values(rows);
  }
  console.log(`Журнал событий восстановлен для заявок: ${missing.length}.`);
}

const monthIndexes: Record<string, number> = { ноября: 10, декабря: 11 };

function at(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date;
}

function historyDate(label: string) {
  const [day, month] = label.split(" ");
  const date = new Date();
  date.setMonth(monthIndexes[month] ?? 10, Number(day));
  date.setHours(12, 0, 0, 0);
  return date;
}

async function seed() {
  const db = getDb();
  const existingTemplates = await db.select({ id: emailTemplates.id }).from(emailTemplates);
  const templateIds = new Set(existingTemplates.map((template) => template.id));
  const missingTemplates = seedEmailTemplates.filter((template) => !templateIds.has(template.id));
  if (missingTemplates.length > 0) {
    await db.insert(emailTemplates).values(missingTemplates);
    console.log(`Почтовые шаблоны добавлены: ${missingTemplates.length}.`);
  }

  const existingFormSlugs = new Set(
    (await db.select({ slug: ticketForms.slug }).from(ticketForms)).map((form) => form.slug),
  );
  const missingForms = seedForms.filter((form) => !existingFormSlugs.has(form.slug));
  for (const form of missingForms) {
    await db.insert(ticketForms).values({
      ...form,
      fields: form.fields.map((field) => ({ ...field })),
      publishedAt: new Date(),
    });
  }
  if (missingForms.length > 0) console.log(`Формы добавлены: ${missingForms.length}.`);

  await backfillTicketEvents(db);

  const existing = await db.select({ id: tickets.id }).from(tickets).limit(1);
  if (existing.length > 0) {
    console.log("Заявки уже существуют — начальное наполнение заявок пропущено.");
    process.exit(0);
  }

  console.log("Создание начальных клиентов, заявок и сообщений…");
  const now = new Date();
  await db.transaction(async (tx) => {
    const contactIds = new Map<string, number>();
    for (const item of seedTickets) {
      const [contact] = await tx.insert(contacts).values({
        name: item.customer,
        initials: item.initials,
        email: item.email === "Не указан" ? null : item.email,
        phone: item.phone === "Не указан" ? null : item.phone,
        messengerHandle: item.handle === "Не указан" ? null : item.handle,
        createdAt: new Date(2024, 2, 1, 12, 0),
        updatedAt: now,
      }).$returningId();
      contactIds.set(item.customer, contact.id);
    }

    const usedIds = new Set(seedTickets.map((item) => item.id));
    let fallbackHistoryId = 1798;
    const uniqueHistoryId = (preferred: number) => {
      if (!usedIds.has(preferred)) {
        usedIds.add(preferred);
        return preferred;
      }
      while (usedIds.has(fallbackHistoryId)) fallbackHistoryId -= 1;
      usedIds.add(fallbackHistoryId);
      return fallbackHistoryId;
    };

    for (const item of seedTickets) {
      const contactId = contactIds.get(item.customer)!;
      const firstOperatorMessage = item.messages.find((message) => message.kind === "operator");
      const firstResponseAt = firstOperatorMessage ? at(firstOperatorMessage.time) : null;
      const lastActivityAt = at(item.time);
      await tx.insert(tickets).values({
        id: item.id,
        contactId,
        subject: item.subject,
        preview: item.preview,
        channel: item.channel,
        workMode: defaultWorkMode(item.channel),
        priority: item.priority,
        status: item.status,
        assignee: item.assignee,
        groupName: item.group,
        tags: item.tags,
        unread: item.unread,
        firstResponseDueAt: firstResponseAt
          ? new Date(firstResponseAt.getTime() - 30 * 60_000)
          : new Date(now.getTime() + item.slaMinutes * 60_000),
        resolutionDueAt: new Date(now.getTime() + (firstResponseAt ? item.slaMinutes : 480) * 60_000),
        firstResponseAt,
        lastActivityAt,
        createdAt: at(item.messages[0]?.time ?? item.time),
        updatedAt: lastActivityAt,
      });
      if (item.messages.length > 0) {
        await tx.insert(messages).values(item.messages.map((message) => ({
          ticketId: item.id,
          kind: message.kind,
          author: message.author,
          text: message.text,
          attachmentName: message.attachment ?? null,
          createdAt: at(message.time),
        })));
      }

      for (const history of item.history) {
        const createdAt = historyDate(history.date);
        const resolvedAt = new Date(createdAt.getTime() + 24 * 60 * 60_000);
        await tx.insert(tickets).values({
          id: uniqueHistoryId(history.id),
          contactId,
          subject: history.subject,
          preview: history.subject,
          channel: "Email",
          priority: "Низкий",
          status: "Решена",
          assignee: "Алексей Морозов",
          groupName: "Поддержка продукта",
          tags: [],
          unread: 0,
          firstResponseDueAt: new Date(createdAt.getTime() + 2 * 60 * 60_000),
          resolutionDueAt: resolvedAt,
          firstResponseAt: new Date(createdAt.getTime() + 60 * 60_000),
          resolvedAt,
          archivedAt: resolvedAt,
          lastActivityAt: resolvedAt,
          createdAt,
          updatedAt: resolvedAt,
        });
      }
    }
  });
  console.log("Начальные данные созданы.");
  process.exit(0);
}

seed().catch((error) => {
  console.error("Не удалось создать начальные данные:", error);
  process.exit(1);
});
