import { describe, expect, it } from "vitest";
import {
  composeSubject,
  composeSubmissionText,
  extractContact,
  normalizeFieldIds,
  slugifyFormName,
  validateFormDefinition,
  validateSubmission,
} from "./forms";
import type { FormField } from "@contracts/forms";

const baseFields: FormField[] = [
  { id: "name", label: "Ваше имя", type: "text", required: true, options: [] },
  { id: "email", label: "Email для ответа", type: "email", required: true, options: [] },
  { id: "topic", label: "Тема обращения", type: "select", required: true, options: ["Оплата", "Доставка"] },
  { id: "message", label: "Опишите проблему", type: "textarea", required: true, options: [] },
  { id: "file", label: "Вложения", type: "file", required: false, options: [] },
];

describe("slugifyFormName", () => {
  it("транслитерирует кириллицу и чистит slug", () => {
    expect(slugifyFormName("Обращение в поддержку")).toBe("obraschenie-v-podderzhku");
  });

  it("оставляет латиницу и цифры, схлопывает разделители", () => {
    expect(slugifyFormName("  Support  Form  2 ")).toBe("support-form-2");
  });

  it("возвращает запасной slug для пустого результата", () => {
    expect(slugifyFormName("!!!")).toBe("forma");
  });
});

describe("validateFormDefinition", () => {
  it("принимает корректную форму", () => {
    expect(validateFormDefinition(baseFields)).toEqual([]);
  });

  it("требует хотя бы одно поле", () => {
    expect(validateFormDefinition([])[0]?.message).toContain("хотя бы одно поле");
  });

  it("требует варианты у списка", () => {
    const errors = validateFormDefinition([{ id: "s", label: "Тема", type: "select", required: true, options: [] }]);
    expect(errors[0]?.message).toContain("варианты списка");
  });

  it("отклоняет пустое название и дубли id", () => {
    const errors = validateFormDefinition([
      { id: "a", label: " ", type: "text", required: false, options: [] },
      { id: "a", label: "Дубль", type: "text", required: false, options: [] },
    ]);
    expect(errors.some((error) => error.message.includes("название"))).toBe(true);
    expect(errors.some((error) => error.message.includes("дублирующийся"))).toBe(true);
  });
});

describe("normalizeFieldIds", () => {
  it("сохраняет существующие id и назначает отсутствующие", () => {
    const fields = normalizeFieldIds([
      { label: "Имя", type: "text", required: true, options: [] },
      { id: "Email", label: "Почта", type: "email", required: true, options: [] },
      { label: "Текст", type: "textarea", required: false, options: [] },
    ]);
    expect(fields.map((field) => field.id)).toEqual(["field-1", "email", "field-3"]);
  });

  it("разрешает коллизии и чистит опции", () => {
    const fields = normalizeFieldIds([
      { id: "a", label: "Один", type: "text", required: false, options: [] },
      { id: "a", label: "Два", type: "select", required: false, options: ["  А  ", " "] },
    ]);
    expect(fields[0]?.id).toBe("a");
    expect(fields[1]?.id).toBe("a-x");
    expect(fields[1]?.options).toEqual(["А"]);
  });
});

describe("validateSubmission", () => {
  it("принимает полную корректную отправку", () => {
    const result = validateSubmission(baseFields, {
      name: "Анна Смирнова",
      email: "anna@example.ru",
      topic: "Оплата",
      message: "Не прошёл платёж",
    });
    expect(result.ok).toBe(true);
  });

  it("требует обязательные поля", () => {
    const result = validateSubmission(baseFields, { message: "Только текст" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.name).toBe("Заполните поле");
      expect(result.errors.email).toBe("Заполните поле");
    }
  });

  it("проверяет формат email", () => {
    const result = validateSubmission(baseFields, { name: "Анна", email: "не-почта", topic: "Оплата", message: "Текст" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.email).toContain("корректный email");
  });

  it("отклоняет значение вне списка", () => {
    const result = validateSubmission(baseFields, { name: "Анна", email: "a@b.ru", topic: "Своё значение", message: "Текст" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.topic).toContain("из списка");
  });

  it("игнорирует лишние ключи и поля-файлы", () => {
    const result = validateSubmission(baseFields, {
      name: "Анна", email: "a@b.ru", topic: "Оплата", message: "Текст",
      unknown: "x", file: "exploit.exe",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.values.unknown).toBeUndefined();
      expect(result.values.file).toBeUndefined();
    }
  });

  it("нормализует checkbox в Да/Нет и требует обязательный флажок", () => {
    const fields: FormField[] = [{ id: "agree", label: "Согласие", type: "checkbox", required: true, options: [] }];
    const denied = validateSubmission(fields, {});
    expect(denied.ok).toBe(false);
    const accepted = validateSubmission(fields, { agree: "true" });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.values.agree).toBe("Да");
  });
});

describe("extractContact", () => {
  it("берёт имя из первого текстового поля и контакты по типам", () => {
    const values = { name: "Анна Смирнова", email: "anna@example.ru", topic: "Оплата", message: "Текст" };
    expect(extractContact(baseFields, values)).toEqual({
      customer: "Анна Смирнова",
      email: "anna@example.ru",
      phone: undefined,
    });
  });

  it("использует email как имя, если текстовых полей нет", () => {
    const fields: FormField[] = [{ id: "email", label: "Email", type: "email", required: true, options: [] }];
    expect(extractContact(fields, { email: "a@b.ru" }).customer).toBe("a@b.ru");
  });
});

describe("composeSubject / composeSubmissionText", () => {
  it("строит тему из названия формы и выбранной темы", () => {
    expect(composeSubject("Обращение в поддержку", baseFields, { topic: "Оплата" }))
      .toBe("Обращение в поддержку: Оплата");
  });

  it("собирает текст из пар поле-значение без файлов и пустых", () => {
    const text = composeSubmissionText(baseFields, { name: "Анна", email: "a@b.ru", topic: "Оплата", message: "Не прошёл платёж" });
    expect(text).toContain("Ваше имя:\nАнна");
    expect(text).toContain("Опишите проблему:\nНе прошёл платёж");
    expect(text).not.toContain("Вложения");
  });
});
