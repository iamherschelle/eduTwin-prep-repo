// TEAM_003: authenticated HTTP routes for list CRUD
// TEAM_008: add collaborator list/invite/remove routes
import { Hono, type Context } from "hono";
import {
  createListSchema,
  inviteCollaboratorSchema,
  renameListSchema,
} from "../../shared/schemas";
import type { Db } from "../db";
import { createRequireAuth, type AuthVariables } from "../middleware/auth";
import { AppError } from "../middleware/errorHandler";
import { createAuthService } from "../services/auth.service";
import { createListsService } from "../services/lists.service";

async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new AppError(400, "INVALID_JSON", "Request body must be valid JSON");
  }
}

export function listsRoutes(db: Db) {
  const app = new Hono<{ Variables: AuthVariables }>();
  const requireAuth = createRequireAuth(createAuthService(db));
  const listsService = createListsService(db);

  app.use("*", requireAuth);

  app.get("/", async (c) => {
    const user = c.get("user");
    const result = await listsService.listForUser(user.id);
    return c.json({ lists: result }, 200);
  });

  app.post("/", async (c) => {
    const user = c.get("user");
    const input = createListSchema.parse(await readJsonBody(c));
    const list = await listsService.createList(user.id, input.name);
    return c.json({ list }, 201);
  });

  app.get("/:id", async (c) => {
    const user = c.get("user");
    const list = await listsService.getList(user.id, c.req.param("id"));
    return c.json({ list }, 200);
  });

  app.patch("/:id", async (c) => {
    const user = c.get("user");
    const input = renameListSchema.parse(await readJsonBody(c));
    const list = await listsService.renameList(user.id, c.req.param("id"), input.name);
    return c.json({ list }, 200);
  });

  app.delete("/:id", async (c) => {
    const user = c.get("user");
    await listsService.deleteList(user.id, c.req.param("id"));
    return c.json({ ok: true }, 200);
  });

  app.get("/:id/collaborators", async (c) => {
    const user = c.get("user");
    const collaborators = await listsService.listCollaboratorsForList(
      user.id,
      c.req.param("id"),
    );
    return c.json({ collaborators }, 200);
  });

  app.post("/:id/collaborators", async (c) => {
    const user = c.get("user");
    const input = inviteCollaboratorSchema.parse(await readJsonBody(c));
    const collaborator = await listsService.inviteCollaborator(
      user.id,
      c.req.param("id"),
      input.email,
    );
    return c.json({ collaborator }, 201);
  });

  app.delete("/:id/collaborators/:userId", async (c) => {
    const user = c.get("user");
    await listsService.removeCollaborator(
      user.id,
      c.req.param("id"),
      c.req.param("userId"),
    );
    return c.json({ ok: true }, 200);
  });

  return app;
}
