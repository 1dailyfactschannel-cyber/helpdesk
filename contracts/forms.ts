import type { Priority } from "./helpdesk";

export const FORM_FIELD_TYPES = ["text", "email", "phone", "textarea", "select", "checkbox", "file"] as const;
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];

export const FORM_FIELD_TYPE_LABELS: Record<FormFieldType, string> = {
  text: "Текст",
  email: "Email",
  phone: "Телефон",
  textarea: "Многострочный текст",
  select: "Список",
  checkbox: "Флажок",
  file: "Файл",
};

export interface FormField {
  id: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  /** Варианты для type === "select". */
  options: string[];
  placeholder?: string;
}

export type FormFieldInput = Omit<FormField, "id"> & { id?: string };

export interface TicketForm {
  id: number;
  name: string;
  slug: string;
  description: string;
  fields: FormField[];
  priority: Priority;
  enabled: boolean;
  version: number;
  /** Реальное число заявок, созданных через форму. */
  submissions: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

/** Публичное описание формы без служебных полей. */
export interface PublicForm {
  slug: string;
  name: string;
  description: string;
  fields: FormField[];
}

export interface FormSubmissionResult {
  ticketId: number;
}

/** Значения полей отправленной формы: id поля → введённое значение. */
export type FormSubmissionValues = Record<string, string>;

export const FORM_FIELD_LIMITS = {
  maxFields: 20,
  maxOptions: 20,
  maxValueLength: 4000,
  maxLabelLength: 160,
  maxFiles: 5,
} as const;
