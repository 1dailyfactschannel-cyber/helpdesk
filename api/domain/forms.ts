import type { FormField, FormFieldInput, FormSubmissionValues } from "@contracts/forms";
import { FORM_FIELD_LIMITS } from "@contracts/forms";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PATTERN = /^[+()\d][\d\s()+-]{6,24}$/;

const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i",
  й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t",
  у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "",
  э: "e", ю: "yu", я: "ya",
};

/** URL-безопасный slug из названия формы. Уникальность обеспечивает сервис. */
export function slugifyFormName(name: string): string {
  const transliterated = name
    .toLowerCase()
    .split("")
    .map((char) => TRANSLIT[char] ?? char)
    .join("");
  const slug = transliterated
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return slug || "forma";
}

export type FormDefinitionError = { fieldId?: string; message: string };

/**
 * Гарантирует каждому полю стабильный уникальный id — на него опирается
 * отправка публичной формы. Существующие id сохраняются.
 */
export function normalizeFieldIds(fields: FormFieldInput[]): FormField[] {
  const used = new Set<string>();
  return fields.map((field, index) => {
    let id = (field.id ?? "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    if (!id) id = `field-${index + 1}`;
    while (used.has(id)) id = `${id}-x`;
    used.add(id);
    return {
      id,
      label: field.label.trim(),
      type: field.type,
      required: field.required,
      options: field.options.map((option) => option.trim()).filter(Boolean),
      ...(field.placeholder?.trim() ? { placeholder: field.placeholder.trim() } : {}),
    };
  });
}

/** Проверяет определение формы до сохранения. Возвращает список ошибок, пустой = валидна. */
export function validateFormDefinition(fields: FormFieldInput[]): FormDefinitionError[] {
  const errors: FormDefinitionError[] = [];
  if (fields.length === 0) errors.push({ message: "Добавьте хотя бы одно поле" });
  if (fields.length > FORM_FIELD_LIMITS.maxFields) {
    errors.push({ message: `Не больше ${FORM_FIELD_LIMITS.maxFields} полей в форме` });
  }
  const ids = new Set<string>();
  fields.forEach((field, index) => {
    const label = field.label.trim();
    if (!label) errors.push({ fieldId: field.id, message: `Поле ${index + 1}: укажите название` });
    if (label.length > FORM_FIELD_LIMITS.maxLabelLength) {
      errors.push({ fieldId: field.id, message: `Поле ${index + 1}: название длиннее ${FORM_FIELD_LIMITS.maxLabelLength} символов` });
    }
    if (field.id) {
      if (ids.has(field.id)) errors.push({ fieldId: field.id, message: `Поле ${index + 1}: дублирующийся идентификатор` });
      ids.add(field.id);
    }
    if (field.type === "select") {
      const options = field.options.map((option) => option.trim()).filter(Boolean);
      if (options.length === 0) errors.push({ fieldId: field.id, message: `«${label || `Поле ${index + 1}`}»: добавьте варианты списка` });
      if (options.length > FORM_FIELD_LIMITS.maxOptions) {
        errors.push({ fieldId: field.id, message: `«${label}»: не больше ${FORM_FIELD_LIMITS.maxOptions} вариантов` });
      }
    }
  });
  return errors;
}

export type SubmissionValidation =
  | { ok: true; values: FormSubmissionValues }
  | { ok: false; errors: Record<string, string> };

/**
 * Проверяет отправленные значения по определению формы.
 * Лишние ключи игнорируются, значения обрезаются по длине.
 */
export function validateSubmission(fields: FormField[], payload: FormSubmissionValues): SubmissionValidation {
  const errors: Record<string, string> = {};
  const values: FormSubmissionValues = {};
  for (const field of fields) {
    if (field.type === "file") continue; // файлы загружаются отдельным запросом после создания заявки
    const raw = (payload[field.id] ?? "").trim().slice(0, FORM_FIELD_LIMITS.maxValueLength);
    if (field.type === "checkbox") {
      if (field.required && raw !== "true" && raw !== "1" && raw !== "on") {
        errors[field.id] = "Подтвердите согласие";
      } else {
        values[field.id] = raw ? "Да" : "Нет";
      }
      continue;
    }
    if (!raw) {
      if (field.required) errors[field.id] = "Заполните поле";
      continue;
    }
    if (field.type === "email" && !EMAIL_PATTERN.test(raw)) {
      errors[field.id] = "Укажите корректный email";
      continue;
    }
    if (field.type === "phone" && !PHONE_PATTERN.test(raw)) {
      errors[field.id] = "Укажите корректный телефон";
      continue;
    }
    if (field.type === "select") {
      const options = field.options.map((option) => option.trim()).filter(Boolean);
      if (!options.includes(raw)) {
        errors[field.id] = "Выберите вариант из списка";
        continue;
      }
    }
    values[field.id] = raw;
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, values };
}

/** Контакт заявки: первое текстовое поле — имя, первый email/phone — контактные данные. */
export function extractContact(fields: FormField[], values: FormSubmissionValues) {
  const findValue = (type: FormField["type"]) => {
    const field = fields.find((item) => item.type === type && values[item.id]);
    return field ? values[field.id]! : undefined;
  };
  const customer = findValue("text") ?? findValue("email") ?? "Клиент формы";
  return { customer, email: findValue("email"), phone: findValue("phone") };
}

/** Тема заявки: значение первого select (тема обращения) или название формы. */
export function composeSubject(formName: string, fields: FormField[], values: FormSubmissionValues): string {
  const topic = fields.find((field) => field.type === "select" && values[field.id]);
  const suffix = topic ? values[topic.id]! : undefined;
  return (suffix ? `${formName}: ${suffix}` : formName).slice(0, 240);
}

/** Текст первого клиентского сообщения: пары «поле — значение». */
export function composeSubmissionText(fields: FormField[], values: FormSubmissionValues): string {
  const lines = fields
    .filter((field) => field.type !== "file" && values[field.id])
    .map((field) => `${field.label}:\n${values[field.id]}`);
  return lines.join("\n\n").slice(0, 8000) || "Форма отправлена без заполненных полей";
}
