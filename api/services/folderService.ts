import type { TicketFolderCriteria } from "@contracts/folders";
import { FOLDER_LIMITS } from "@contracts/folders";
import { ApplicationError } from "../applicationError";
import { normalizeFolderCriteria, validateFolder } from "../domain/folders";
import * as queries from "../queries/folders";

export async function listFoldersScenario() {
  return queries.listFolders();
}

export async function createFolderScenario(input: { name: string; criteria: unknown }) {
  const name = input.name.trim();
  const criteria = normalizeFolderCriteria(input.criteria);
  const criteriaError = validateFolder(criteria);
  if (criteriaError) throw new ApplicationError("VALIDATION_ERROR", criteriaError);
  if ((await queries.countFolders()) >= FOLDER_LIMITS.maxFolders) {
    throw new ApplicationError("CONFLICT", `Достигнут лимит папок (${FOLDER_LIMITS.maxFolders}). Удалите неиспользуемые.`);
  }
  const id = await queries.insertFolder({
    name,
    criteria,
    position: await queries.nextFolderPosition(),
  });
  const created = await queries.getFolder(id);
  if (!created) throw new Error("Не удалось прочитать созданную папку");
  return created;
}

export async function updateFolderScenario(input: {
  id: number;
  expectedVersion: number;
  name?: string;
  criteria?: unknown;
}) {
  const patch: { name?: string; criteria?: TicketFolderCriteria } = {};
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.criteria !== undefined) {
    const criteria = normalizeFolderCriteria(input.criteria);
    const criteriaError = validateFolder(criteria);
    if (criteriaError) throw new ApplicationError("VALIDATION_ERROR", criteriaError);
    patch.criteria = criteria;
  }
  const updated = await queries.updateFolder(input.id, input.expectedVersion, patch);
  if (updated === null) throw new ApplicationError("NOT_FOUND", "Папка не найдена");
  if (updated === "conflict") {
    throw new ApplicationError("CONFLICT", "Папка уже изменена в другой сессии. Обновите данные и повторите.");
  }
  return updated;
}

export async function deleteFolderScenario(id: number) {
  if (!(await queries.deleteFolder(id))) {
    throw new ApplicationError("NOT_FOUND", "Папка не найдена");
  }
  return { ok: true as const };
}
