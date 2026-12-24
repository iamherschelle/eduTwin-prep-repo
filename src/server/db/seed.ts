// TEAM_010: idempotent seed script for reviewer/judge account, collaborator, and sample lists
import { and, eq } from "drizzle-orm";
import { parseEnv } from "../config/env";
import { createDb, type Db } from "./index";
import { items, listCollaborators, lists, users } from "./schema";

export const DEFAULT_JUDGE_EMAIL = process.env.SEED_JUDGE_EMAIL ?? "judge@example.com";
export const DEFAULT_JUDGE_PASSWORD = process.env.SEED_JUDGE_PASSWORD ?? "JudgePass123!";
export const DEFAULT_COLLAB_EMAIL = process.env.SEED_COLLAB_EMAIL ?? "alex@example.com";
export const DEFAULT_COLLAB_PASSWORD = process.env.SEED_COLLAB_PASSWORD ?? "AlexPass123!";

function relativeIsoDate(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function ensureUser(db: Db, email: string, password: string) {
  const normalized = email.trim().toLowerCase();
  const [existing] = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
  if (existing) return existing;

  const passwordHash = await Bun.password.hash(password, { algorithm: "argon2id" });
  const [created] = await db
    .insert(users)
    .values({ email: normalized, passwordHash })
    .returning();
  return created;
}

interface SampleItem {
  text: string;
  done: boolean;
  dueOffsetDays?: number;
}

async function ensureListWithItems(
  db: Db,
  ownerId: string,
  name: string,
  sampleItems: SampleItem[],
) {
  let [list] = await db
    .select()
    .from(lists)
    .where(and(eq(lists.ownerId, ownerId), eq(lists.name, name)))
    .limit(1);

  if (!list) {
    [list] = await db.insert(lists).values({ ownerId, name }).returning();
  }

  const existingItems = await db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.listId, list.id))
    .limit(1);

  if (existingItems.length === 0) {
    await db.insert(items).values(
      sampleItems.map((item, idx) => ({
        listId: list.id,
        text: item.text,
        done: item.done,
        dueDate: item.dueOffsetDays !== undefined ? relativeIsoDate(item.dueOffsetDays) : null,
        position: idx,
      })),
    );
  }

  return list;
}

export async function seedDatabase(db: Db) {
  const judge = await ensureUser(db, DEFAULT_JUDGE_EMAIL, DEFAULT_JUDGE_PASSWORD);
  const collaborator = await ensureUser(db, DEFAULT_COLLAB_EMAIL, DEFAULT_COLLAB_PASSWORD);

  await ensureListWithItems(db, judge.id, "Groceries", [
    { text: "Oat milk", done: false, dueOffsetDays: 1 },
    { text: "Sourdough bread", done: false },
    { text: "Bananas", done: true },
    { text: "Coffee beans", done: false, dueOffsetDays: -1 },
  ]);

  await ensureListWithItems(db, judge.id, "Home Chores", [
    { text: "Water indoor plants", done: false },
    { text: "Take out recycling", done: true },
    { text: "Pay electric bill", done: false, dueOffsetDays: 3 },
  ]);

  const workList = await ensureListWithItems(db, judge.id, "Work", [
    { text: "Prepare sprint demo", done: false, dueOffsetDays: 2 },
    { text: "Review PR feedback", done: false },
    { text: "Update README", done: true },
  ]);

  await db
    .insert(listCollaborators)
    .values({ listId: workList.id, userId: collaborator.id })
    .onConflictDoNothing();

  return { judgeEmail: judge.email, collaboratorEmail: collaborator.email };
}

if (import.meta.main) {
  const env = parseEnv(process.env);
  const { db, close } = createDb(env.DATABASE_URL);
  try {
    const result = await seedDatabase(db);
    console.log(`Seeded accounts: ${result.judgeEmail}, ${result.collaboratorEmail}`);
  } finally {
    await close();
  }
}
