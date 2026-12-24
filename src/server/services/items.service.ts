// TEAM_004: items service reusing listsService.getAccessibleList for ACL enforcement
// TEAM_006: support setting and clearing optional dueDate
// TEAM_007: add atomic reorderItems using VALUES update in a transaction
import { and, asc, eq, max, sql } from "drizzle-orm";
import type { ItemDto } from "../../shared/types";
import type { Db } from "../db";
import { items } from "../db/schema";
import { AppError } from "../middleware/errorHandler";
import { createListsService } from "./lists.service";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id);
}

function toItemDto(row: typeof items.$inferSelect): ItemDto {
  return {
    id: row.id,
    listId: row.listId,
    text: row.text,
    done: row.done,
    dueDate: row.dueDate ?? null,
    position: row.position,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface UpdateItemPatch {
  text?: string;
  done?: boolean;
  dueDate?: string | null;
}

export function createItemsService(db: Db) {
  const listsService = createListsService(db);

  async function listItems(userId: string, listId: string): Promise<ItemDto[]> {
    await listsService.getAccessibleList(userId, listId, "collaborator");
    const rows = await db
      .select()
      .from(items)
      .where(eq(items.listId, listId))
      .orderBy(asc(items.position), asc(items.createdAt));
    return rows.map(toItemDto);
  }

  async function createItem(
    userId: string,
    listId: string,
    text: string,
    dueDate: string | null = null,
  ): Promise<ItemDto> {
    await listsService.getAccessibleList(userId, listId, "collaborator");
    const created = await db.transaction(async (tx) => {
      const [agg] = await tx
        .select({ maxPos: max(items.position) })
        .from(items)
        .where(eq(items.listId, listId));
      const nextPosition = (agg?.maxPos ?? -1) + 1;
      const [row] = await tx
        .insert(items)
        .values({ listId, text, dueDate, position: nextPosition })
        .returning();
      return row;
    });
    return toItemDto(created);
  }

  async function updateItem(
    userId: string,
    listId: string,
    itemId: string,
    patch: UpdateItemPatch,
  ): Promise<ItemDto> {
    if (!isValidUuid(itemId)) {
      throw new AppError(404, "NOT_FOUND", "Item not found");
    }
    await listsService.getAccessibleList(userId, listId, "collaborator");

    const updates: Partial<typeof items.$inferInsert> = { updatedAt: new Date() };
    if (patch.text !== undefined) updates.text = patch.text;
    if (patch.done !== undefined) updates.done = patch.done;
    if (patch.dueDate !== undefined) updates.dueDate = patch.dueDate;

    const [updated] = await db
      .update(items)
      .set(updates)
      .where(and(eq(items.id, itemId), eq(items.listId, listId)))
      .returning();

    if (!updated) {
      throw new AppError(404, "NOT_FOUND", "Item not found");
    }
    return toItemDto(updated);
  }

  async function deleteItem(userId: string, listId: string, itemId: string): Promise<void> {
    if (!isValidUuid(itemId)) {
      throw new AppError(404, "NOT_FOUND", "Item not found");
    }
    await listsService.getAccessibleList(userId, listId, "collaborator");

    const deleted = await db
      .delete(items)
      .where(and(eq(items.id, itemId), eq(items.listId, listId)))
      .returning({ id: items.id });

    if (deleted.length === 0) {
      throw new AppError(404, "NOT_FOUND", "Item not found");
    }
  }

// TEAM_005: add clearCompleted removing done items and returning remaining items
  async function clearCompleted(userId: string, listId: string): Promise<ItemDto[]> {
    await listsService.getAccessibleList(userId, listId, "collaborator");
    await db
      .delete(items)
      .where(and(eq(items.listId, listId), eq(items.done, true)));
    const remaining = await db
      .select()
      .from(items)
      .where(eq(items.listId, listId))
      .orderBy(asc(items.position), asc(items.createdAt));
    return remaining.map(toItemDto);
  }

  async function reorderItems(
    userId: string,
    listId: string,
    itemIds: string[],
  ): Promise<ItemDto[]> {
    await listsService.getAccessibleList(userId, listId, "collaborator");

    const updated = await db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: items.id })
        .from(items)
        .where(eq(items.listId, listId));
      const existingSet = new Set(existing.map((r) => r.id));

      if (existing.length !== itemIds.length || itemIds.some((id) => !existingSet.has(id))) {
        throw new AppError(
          409,
          "ORDER_CONFLICT",
          "Item list is out of date or contains invalid item IDs",
        );
      }

      if (itemIds.length > 0) {
        const valueTuples = itemIds.map((id, idx) => sql`(${id}::uuid, ${idx}::int)`);
        await tx.execute(sql`
          UPDATE ${items}
          SET position = v.pos, updated_at = NOW()
          FROM (VALUES ${sql.join(valueTuples, sql`, `)}) AS v(id, pos)
          WHERE ${items.id} = v.id AND ${items.listId} = ${listId}
        `);
      }

      return tx
        .select()
        .from(items)
        .where(eq(items.listId, listId))
        .orderBy(asc(items.position), asc(items.createdAt));
    });

    return updated.map(toItemDto);
  }

  return {
    listItems,
    createItem,
    updateItem,
    deleteItem,
    clearCompleted,
    reorderItems,
  };
}

export type ItemsService = ReturnType<typeof createItemsService>;
