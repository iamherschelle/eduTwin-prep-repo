// TEAM_010: idempotency test for seedDatabase against real Postgres
import { afterAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { createDb } from "../src/server/db";
import {
  DEFAULT_COLLAB_EMAIL,
  DEFAULT_JUDGE_EMAIL,
  seedDatabase,
} from "../src/server/db/seed";
import { items, listCollaborators, lists, users } from "../src/server/db/schema";

const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("seedDatabase idempotency", () => {
  const { db, close } = createDb(url ?? "postgres://unused");

  afterAll(() => close());

  test("creates sample accounts, lists, items, and share without duplicating on re-run", async () => {
    await seedDatabase(db);
    await seedDatabase(db);

    const judgeRows = await db
      .select()
      .from(users)
      .where(eq(users.email, DEFAULT_JUDGE_EMAIL.toLowerCase()));
    const collabRows = await db
      .select()
      .from(users)
      .where(eq(users.email, DEFAULT_COLLAB_EMAIL.toLowerCase()));

    expect(judgeRows).toHaveLength(1);
    expect(collabRows).toHaveLength(1);

    const judgeLists = await db
      .select()
      .from(lists)
      .where(eq(lists.ownerId, judgeRows[0].id));
    expect(judgeLists.map((l) => l.name).sort()).toEqual(["Groceries", "Home Chores", "Work"]);

    const expectedCounts: Record<string, number> = {
      Groceries: 4,
      "Home Chores": 3,
      Work: 3,
    };
    for (const list of judgeLists) {
      const listItems = await db.select().from(items).where(eq(items.listId, list.id));
      expect(listItems).toHaveLength(expectedCounts[list.name]);
    }

    const workList = judgeLists.find((l) => l.name === "Work")!;
    const shareRows = await db
      .select()
      .from(listCollaborators)
      .where(
        and(
          eq(listCollaborators.listId, workList.id),
          eq(listCollaborators.userId, collabRows[0].id),
        ),
      );
    expect(shareRows).toHaveLength(1);
  });
});
