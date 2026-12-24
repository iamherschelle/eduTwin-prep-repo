// TEAM_004: authenticated HTTP routes for item CRUD and completion toggling
import { Hono, type Context } from "hono";
import { createItemSchema, reorderItemsSchema, updateItemSchema } from "../../shared/schemas";
import type { Db } from "../db";
import { createRequireAuth, type AuthVariables } from "../middleware/auth";
import { AppError } from "../middleware/errorHandler";
import { createAuthService } from "../services/auth.service";
import { createItemsService } from "../services/items.service";

async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new AppError(400, "INVALID_JSON", "Request body must be valid JSON");
  }
}

export function itemsRoutes(db: Db) {
  const app = new Hono<{ Variables: AuthVariables }>();
  const requireAuth = createRequireAuth(createAuthService(db));
  const itemsService = createItemsService(db);

  app.use("*", requireAuth);

  app.get("/", async (c) => {
    const user = c.get("user");
    const listId = c.req.param("listId") ?? "";
    const result = await itemsService.listItems(user.id, listId);
    return c.json({ items: result }, 200);
  });

  app.post("/", async (c) => {
    const user = c.get("user");
    const listId = c.req.param("listId") ?? "";
    const input = createItemSchema.parse(await readJsonBody(c));
    // TEAM_006: forward optional dueDate on item creation
    const item = await itemsService.createItem(user.id, listId, input.text, input.dueDate ?? null);
    return c.json({ item }, 201);
  });

  // TEAM_007: atomic item reorder route
  app.put("/order", async (c) => {
    const user = c.get("user");
    const listId = c.req.param("listId") ?? "";
    const input = reorderItemsSchema.parse(await readJsonBody(c));
    const items = await itemsService.reorderItems(user.id, listId, input.itemIds);
    return c.json({ items }, 200);
  });

  app.patch("/:itemId", async (c) => {
    const user = c.get("user");
    const listId = c.req.param("listId") ?? "";
    const itemId = c.req.param("itemId");
    const input = updateItemSchema.parse(await readJsonBody(c));
    const item = await itemsService.updateItem(user.id, listId, itemId, input);
    return c.json({ item }, 200);
  });

  // TEAM_005: literal /completed route must be registered before /:itemId
  app.delete("/completed", async (c) => {
    const user = c.get("user");
    const listId = c.req.param("listId") ?? "";
    const items = await itemsService.clearCompleted(user.id, listId);
    return c.json({ items }, 200);
  });

  app.delete("/:itemId", async (c) => {
    const user = c.get("user");
    const listId = c.req.param("listId") ?? "";
    const itemId = c.req.param("itemId");
    await itemsService.deleteItem(user.id, listId, itemId);
    return c.json({ ok: true }, 200);
  });

  return app;
}
