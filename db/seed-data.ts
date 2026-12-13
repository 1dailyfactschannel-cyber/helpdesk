import type { Ticket } from "@contracts/helpdesk";
import type { Priority } from "@contracts/helpdesk";
import type { FormField } from "@contracts/forms";

export type SeedTicket = Omit<Ticket, "customerSince" | "slaStage" | "resolutionTime" | "version" | "workMode" | "lastActivityAt" | "organization" | "labels" | "customFields" | "contactId">;

const baseHistory = [
  { id: 1798, subject: "Вопрос по работе личного кабинета", date: "28 ноября", status: "Решена" },
  { id: 1732, subject: "Уточнение условий обслуживания", date: "14 ноября", status: "Решена" },
];

export const seedTickets: SeedTicket[] = [
  {
    id: 1842,
    subject: "Не приходит код подтверждения",
    customer: "Анна Смирнова",
    initials: "АС",
    channel: "MAX",
    preview: "Уже трижды запросила код, но сообщение так и не пришло…",
    priority: "Высокий",
    status: "Новая",
    assignee: "Алексей Морозов",
    group: "Поддержка продукта",
    slaMinutes: 12,
    time: "12:48",
    unread: 2,
    email: "anna.smirnova@example.ru",
    phone: "+7 921 384-20-46",
    handle: "@anna_smirnova",
    tags: ["Мобильное приложение", "Авторизация"],
    messages: [
      { id: "m1", kind: "system", author: "MAX", text: "Диалог создан из сообщения в MAX · бот «Первичная обработка»", time: "12:41" },
      { id: "m2", kind: "bot", author: "Бот первичной обработки", text: "Здравствуйте! Я помогу создать заявку. Выберите тему обращения или опишите проблему.", time: "12:41" },
      { id: "m3", kind: "client", author: "Анна Смирнова", text: "Здравствуйте! Не могу войти в приложение — не приходит код подтверждения.", time: "12:43" },
      { id: "m4", kind: "bot", author: "Бот первичной обработки", text: "Проверьте, пожалуйста, что номер указан верно. Если код не пришёл в течение двух минут, я передам обращение оператору.", time: "12:43" },
      { id: "m5", kind: "client", author: "Анна Смирнова", text: "Номер верный. Уже трижды запросила код, но сообщение так и не пришло. Последняя попытка была пять минут назад.", time: "12:48", attachment: "Детали ошибки.txt" },
      { id: "m6", kind: "note", author: "Мария Крылова", text: "Похожий случай был вчера у клиентов одного региона. Проверьте статус SMS-шлюза перед ответом.", time: "12:50" },
    ],
    history: baseHistory,
  },
  {
    id: 1841,
    subject: "Ошибка оплаты заказа №82914",
    customer: "Максим Волков",
    initials: "МВ",
    channel: "Telegram",
    preview: "Деньги списались, а заказ остался в статусе «Ожидает оплату».",
    priority: "Критический",
    status: "В работе",
    assignee: "Алексей Морозов",
    group: "Платежи",
    slaMinutes: 28,
    time: "12:44",
    unread: 1,
    email: "max.volkov@example.ru",
    phone: "+7 903 118-42-17",
    handle: "@max_volkov",
    tags: ["Оплата", "Заказ"],
    messages: [
      { id: "m1", kind: "system", author: "Telegram", text: "Сообщение получено через Telegram · @support_bridge_bot", time: "12:36" },
      { id: "m2", kind: "client", author: "Максим Волков", text: "Оплатил заказ №82914 картой. Деньги списались, а заказ остался в статусе «Ожидает оплату».", time: "12:38" },
      { id: "m3", kind: "operator", author: "Алексей Морозов", text: "Максим, добрый день! Проверяю платёж по номеру заказа. Уточните, пожалуйста, последние четыре цифры карты.", time: "12:42" },
      { id: "m4", kind: "client", author: "Максим Волков", text: "Карта заканчивается на 4417. В банке операция успешная.", time: "12:44" },
    ],
    history: baseHistory,
  },
  {
    id: 1839,
    subject: "Перезвонить по заказу №82877",
    customer: "Елена Орлова",
    initials: "ЕО",
    channel: "Телефония",
    preview: "Пропущенный вызов · ожидание в очереди 01:48.",
    priority: "Высокий",
    status: "Новая",
    assignee: "Не назначен",
    group: "Входящая линия",
    slaMinutes: -5,
    time: "12:32",
    unread: 1,
    email: "elena.orlova@example.ru",
    phone: "+7 911 628-33-09",
    handle: "Не указан",
    tags: ["Обратный звонок", "Заказ"],
    messages: [
      { id: "m1", kind: "system", author: "Телефония", text: "Пропущенный входящий звонок · очередь «Продажи» · ожидание 01:48", time: "12:30" },
      { id: "m2", kind: "system", author: "Автоматизация", text: "Создана заявка на обратный звонок. Срок первого ответа — 15 минут.", time: "12:30" },
      { id: "m3", kind: "note", author: "Руководитель смены", text: "На линии сейчас три свободных оператора. Назначить ближайшему доступному.", time: "12:34" },
    ],
    history: [{ id: 1810, subject: "Уточнение статуса доставки", date: "5 декабря", status: "Решена" }],
  },
  {
    id: 1837,
    subject: "Нужен закрывающий документ за ноябрь",
    customer: "Игорь Лебедев",
    initials: "ИЛ",
    channel: "Email",
    preview: "Добрый день! Прошу направить акт и счёт-фактуру за ноябрь.",
    priority: "Средний",
    status: "Ожидает клиента",
    assignee: "Мария Крылова",
    group: "Документы",
    slaMinutes: 64,
    time: "12:18",
    unread: 0,
    email: "i.lebedev@northgroup.ru",
    phone: "+7 812 640-18-55",
    handle: "Не указан",
    tags: ["Документы", "B2B"],
    messages: [
      { id: "m1", kind: "client", author: "Игорь Лебедев", text: "Добрый день! Прошу направить акт и счёт-фактуру за ноябрь для ООО «Северная группа».", time: "11:54" },
      { id: "m2", kind: "operator", author: "Мария Крылова", text: "Игорь, добрый день! Документы подготовим. Уточните, пожалуйста, нужна ли подписанная электронная версия или оригиналы по почте?", time: "12:10" },
      { id: "m3", kind: "client", author: "Игорь Лебедев", text: "Достаточно электронной версии, спасибо.", time: "12:18" },
    ],
    history: baseHistory,
  },
  {
    id: 1835,
    subject: "Как изменить адрес доставки?",
    customer: "Дарья Белова",
    initials: "ДБ",
    channel: "MAX",
    preview: "Заказ ещё не передан в доставку, хочу указать другой адрес.",
    priority: "Средний",
    status: "В работе",
    assignee: "Алексей Морозов",
    group: "Поддержка продукта",
    slaMinutes: 93,
    time: "11:56",
    unread: 0,
    email: "daria.belova@example.ru",
    phone: "+7 965 020-74-31",
    handle: "@daria_belova",
    tags: ["Доставка"],
    messages: [
      { id: "m1", kind: "client", author: "Дарья Белова", text: "Заказ ещё не передан в доставку, хочу указать другой адрес. Как это сделать?", time: "11:49" },
      { id: "m2", kind: "operator", author: "Алексей Морозов", text: "Дарья, здравствуйте! Пришлите, пожалуйста, номер заказа и новый адрес — проверю возможность изменения.", time: "11:54" },
      { id: "m3", kind: "client", author: "Дарья Белова", text: "Заказ №82761. Новый адрес: Санкт-Петербург, Лиговский проспект, 74.", time: "11:56" },
    ],
    history: baseHistory,
  },
  {
    id: 1831,
    subject: "Консультация по корпоративному тарифу",
    customer: "ООО «Север»",
    initials: "СВ",
    channel: "Телефония",
    preview: "Завершённый звонок · 06:24 · требуется отправить КП.",
    priority: "Низкий",
    status: "В работе",
    assignee: "Мария Крылова",
    group: "Продажи",
    slaMinutes: 180,
    time: "11:22",
    unread: 0,
    email: "office@sever-example.ru",
    phone: "+7 812 555-01-42",
    handle: "Не указан",
    tags: ["Тарифы", "B2B"],
    messages: [
      { id: "m1", kind: "system", author: "Телефония", text: "Входящий звонок принят · оператор Мария Крылова · длительность 06:24", time: "11:18" },
      { id: "m2", kind: "note", author: "Мария Крылова", text: "Компания на 25 сотрудников. Запросили расчёт корпоративного тарифа и тестовый доступ на 14 дней.", time: "11:22" },
    ],
    history: [],
  },
];


export const seedEmailTemplates = [
  {
    id: "created",
    name: "Заявка создана",
    subject: "Заявка №{{ticket.id}} принята",
    body: "Здравствуйте, {{client.name}}!\n\nВаша заявка №{{ticket.id}} зарегистрирована. Мы уже передали её специалисту группы «{{ticket.group}}».\n\nПервый ответ — в течение {{sla.first_response}}.\n\nСледить за статусом можно по ссылке: {{ticket.url}}",
  },
  {
    id: "reply",
    name: "Новый ответ оператора",
    subject: "Новый ответ по заявке №{{ticket.id}}",
    body: "Здравствуйте, {{client.name}}!\n\nОператор {{agent.name}} ответил на вашу заявку №{{ticket.id}}.\n\n{{reply.text}}\n\nОткрыть переписку: {{ticket.url}}",
  },
  {
    id: "resolved",
    name: "Заявка решена",
    subject: "Заявка №{{ticket.id}} решена",
    body: "Здравствуйте, {{client.name}}!\n\nМы отметили вашу заявку №{{ticket.id}} как решённую. Если вопрос остался, просто ответьте на это письмо.\n\nОцените качество обслуживания: {{csat.url}}",
  },
];

export const seedForms: {
  name: string;
  slug: string;
  description: string;
  fields: FormField[];
  priority: Priority;
  enabled: boolean;
}[] = [
  {
    name: "Обращение в поддержку",
    slug: "obraschenie-v-podderzhku",
    description: "Опишите вопрос — ответ придёт на вашу почту.",
    fields: [
      { id: "name", label: "Ваше имя", type: "text", required: true, options: [], placeholder: "Как к вам обращаться" },
      { id: "email", label: "Email для ответа", type: "email", required: true, options: [], placeholder: "name@company.ru" },
      { id: "topic", label: "Тема обращения", type: "select", required: true, options: ["Оплата и тарифы", "Доставка заказа", "Техническая проблема", "Другое"] },
      { id: "message", label: "Опишите проблему", type: "textarea", required: true, options: [], placeholder: "Что случилось и что вы уже пробовали" },
      { id: "file", label: "Вложения", type: "file", required: false, options: [] },
    ],
    priority: "Средний",
    enabled: true,
  },
];
