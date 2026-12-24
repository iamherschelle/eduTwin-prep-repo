// TEAM_003: lists service with unified getAccessibleList helper (extended in Ticket 08 for sharing)
// TEAM_005: compute openCount via SQL FILTER aggregation in list queries
// TEAM_008: extend ACL and list queries for collaborators, add invite/list/remove methods
import { and, asc, eq, isNotNull, or, sql } from "drizzle-orm";
import type { CollaboratorDto, ListDto } from "../../shared/types";
import type { Db } from "../db";
import { items, listCollaborators, lists, users } from "../db/schema";
import { AppError } from "../middleware/errorHandler";

export type ListRole = "owner" | "collaborator";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id);
}

function toListDto(row: typeof lists.$inferSelect, isOwner: boolean, openCount: number): ListDto {
  return {
    id: row.id,
    name: row.name,
    ownerId: row.ownerId,
    isOwner,
    openCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface AccessibleListResult {
  list: typeof lists.$inferSelect;
  isOwner: boolean;
}

export function createListsService(db: Db) {
  async function countOpenItems(listId: string): Promise<number> {
    const [row] = await db
      .select({
        openCount: sql<number>`(COUNT(*) FILTER (WHERE ${items.done} = false))::int`,
      })
      .from(items)
      .where(eq(items.listId, listId));
    return Number(row?.openCount ?? 0);
  }

  async function getAccessibleList(
    userId: string,
    listId: string,
    minRole: ListRole = "collaborator",
  ): Promise<AccessibleListResult> {
    if (!isValidUuid(listId)) {
      throw new AppError(404, "NOT_FOUND", "List not found");
    }

    const [list] = await db.select().from(lists).where(eq(lists.id, listId)).limit(1);
    if (!list) {
      throw new AppError(404, "NOT_FOUND", "List not found");
    }

    if (list.ownerId === userId) {
      return { list, isOwner: true };
    }

    const [collab] = await db
      .select({ userId: listCollaborators.userId })
      .from(listCollaborators)
      .where(and(eq(listCollaborators.listId, listId), eq(listCollaborators.userId, userId)))
      .limit(1);

    if (!collab) {
      throw new AppError(404, "NOT_FOUND", "List not found");
    }

    if (minRole === "owner") {
      throw new AppError(403, "FORBIDDEN", "Only the list owner can perform this action");
    }

    return { list, isOwner: false };
  }

  async function listForUser(userId: string): Promise<ListDto[]> {
    const rows = await db
      .select({
        list: lists,
        openCount: sql<number>`(COUNT(DISTINCT ${items.id}) FILTER (WHERE ${items.done} = false))::int`,
      })
      .from(lists)
      .leftJoin(
        listCollaborators,
        and(eq(listCollaborators.listId, lists.id), eq(listCollaborators.userId, userId)),
      )
      .leftJoin(items, eq(items.listId, lists.id))
      .where(or(eq(lists.ownerId, userId), isNotNull(listCollaborators.userId)))
      .groupBy(lists.id)
      .orderBy(asc(lists.createdAt));
    return rows.map((row) =>
      toListDto(row.list, row.list.ownerId === userId, Number(row.openCount ?? 0)),
    );
  }

  async function createList(userId: string, name: string): Promise<ListDto> {
    const [created] = await db
      .insert(lists)
      .values({ ownerId: userId, name })
      .returning();
    return toListDto(created, true, 0);
  }

  async function getList(userId: string, listId: string): Promise<ListDto> {
    const { list, isOwner } = await getAccessibleList(userId, listId, "collaborator");
    const openCount = await countOpenItems(list.id);
    return toListDto(list, isOwner, openCount);
  }

  async function renameList(userId: string, listId: string, name: string): Promise<ListDto> {
    const { list, isOwner } = await getAccessibleList(userId, listId, "owner");
    const [updated] = await db
      .update(lists)
      .set({ name, updatedAt: new Date() })
      .where(eq(lists.id, list.id))
      .returning();
    const openCount = await countOpenItems(updated.id);
    return toListDto(updated, isOwner, openCount);
  }

  async function deleteList(userId: string, listId: string): Promise<void> {
    const { list } = await getAccessibleList(userId, listId, "owner");
    await db.delete(lists).where(eq(lists.id, list.id));
  }

  async function listCollaboratorsForList(
    userId: string,
    listId: string,
  ): Promise<CollaboratorDto[]> {
    await getAccessibleList(userId, listId, "owner");
    const rows = await db
      .select({
        userId: users.id,
        email: users.email,
        createdAt: listCollaborators.createdAt,
      })
      .from(listCollaborators)
      .innerJoin(users, eq(listCollaborators.userId, users.id))
      .where(eq(listCollaborators.listId, listId))
      .orderBy(asc(listCollaborators.createdAt));
    return rows.map((r) => ({
      userId: r.userId,
      email: r.email,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async function inviteCollaborator(
    userId: string,
    listId: string,
    email: string,
  ): Promise<CollaboratorDto> {
    await getAccessibleList(userId, listId, "owner");
    const normalizedEmail = email.trim().toLowerCase();

    const [target] = await db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!target) {
      throw new AppError(404, "USER_NOT_FOUND", "No account found with that email");
    }

    if (target.id === userId) {
      throw new AppError(400, "CANNOT_SHARE_WITH_SELF", "You already own this list");
    }

    await db
      .insert(listCollaborators)
      .values({ listId, userId: target.id })
      .onConflictDoNothing();

    const [row] = await db
      .select({ createdAt: listCollaborators.createdAt })
      .from(listCollaborators)
      .where(and(eq(listCollaborators.listId, listId), eq(listCollaborators.userId, target.id)))
      .limit(1);

    return {
      userId: target.id,
      email: target.email,
      createdAt: (row?.createdAt ?? new Date()).toISOString(),
    };
  }

  async function removeCollaborator(
    userId: string,
    listId: string,
    collaboratorUserId: string,
  ): Promise<void> {
    await getAccessibleList(userId, listId, "owner");
    if (!isValidUuid(collaboratorUserId)) {
      throw new AppError(404, "NOT_FOUND", "Collaborator not found");
    }

    const deleted = await db
      .delete(listCollaborators)
      .where(
        and(
          eq(listCollaborators.listId, listId),
          eq(listCollaborators.userId, collaboratorUserId),
        ),
      )
      .returning({ userId: listCollaborators.userId });

    if (deleted.length === 0) {
      throw new AppError(404, "NOT_FOUND", "Collaborator not found");
    }
  }

  return {
    getAccessibleList,
    listForUser,
    createList,
    getList,
    renameList,
    deleteList,
    listCollaboratorsForList,
    inviteCollaborator,
    removeCollaborator,
  };
}

export type ListsService = ReturnType<typeof createListsService>;
