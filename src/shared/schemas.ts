// TEAM_002: shared Zod validation schemas for auth (reused by server and client)
// TEAM_003: add list name, create, and rename schemas
// TEAM_004: add item text, create, and update schemas
// TEAM_006: add strict ISO calendar date validation for optional dueDate
// TEAM_007: add reorderItemsSchema rejecting malformed or duplicate UUIDs
// TEAM_008: add inviteCollaboratorSchema
import { z } from "zod";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Please enter a valid email address")
  .max(255, "Email must be at most 255 characters");

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters");

export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, "Password is required")
    .max(128, "Password must be at most 128 characters"),
});

export const listNameSchema = z
  .string()
  .trim()
  .min(1, "List name is required")
  .max(100, "List name must be at most 100 characters");

export const createListSchema = z.object({
  name: listNameSchema,
});

export const renameListSchema = z.object({
  name: listNameSchema,
});

export const itemTextSchema = z
  .string()
  .trim()
  .min(1, "Item text is required")
  .max(500, "Item text must be at most 500 characters");

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export const dueDateSchema = z.string().refine(isValidIsoDate, {
  message: "Due date must be a valid YYYY-MM-DD date",
});

export const createItemSchema = z.object({
  text: itemTextSchema,
  dueDate: dueDateSchema.nullable().optional(),
});

export const updateItemSchema = z
  .object({
    text: itemTextSchema.optional(),
    done: z.boolean().optional(),
    dueDate: dueDateSchema.nullable().optional(),
  })
  .refine((v) => v.text !== undefined || v.done !== undefined || v.dueDate !== undefined, {
    message: "At least one field must be provided",
  });

export const reorderItemsSchema = z.object({
  itemIds: z
    .array(z.string().uuid("Each item ID must be a valid UUID"))
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "Duplicate item IDs are not allowed",
    }),
});

export const inviteCollaboratorSchema = z.object({
  email: emailSchema,
});

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateListInput = z.infer<typeof createListSchema>;
export type RenameListInput = z.infer<typeof renameListSchema>;
export type CreateItemInput = z.infer<typeof createItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type ReorderItemsInput = z.infer<typeof reorderItemsSchema>;
export type InviteCollaboratorInput = z.infer<typeof inviteCollaboratorSchema>;
