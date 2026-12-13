import { createRouter, publicQuery } from "./middleware";
import {
  folderCreateSchema,
  folderIdSchema,
  folderUpdateSchema,
} from "./validation/folders";
import {
  createFolderScenario,
  deleteFolderScenario,
  listFoldersScenario,
  updateFolderScenario,
} from "./services/folderService";

export const folderRouter = createRouter({
  list: publicQuery.query(() => listFoldersScenario()),
  create: publicQuery
    .input(folderCreateSchema)
    .mutation(({ input }) => createFolderScenario(input)),
  update: publicQuery
    .input(folderUpdateSchema)
    .mutation(({ input }) => updateFolderScenario(input)),
  delete: publicQuery
    .input(folderIdSchema)
    .mutation(({ input }) => deleteFolderScenario(input.id)),
});
