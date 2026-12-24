// TEAM_003: sidebar component for switching, creating, inline renaming, and deleting lists
// TEAM_009: use theme CSS variables and drawer-compatible layout
import { useState, type FormEvent, type KeyboardEvent } from "react";
import { createListSchema, renameListSchema } from "../../shared/schemas";
import type { ListDto } from "../../shared/types";
import { ApiClientError } from "../api/client";
import { ConfirmModal } from "./ConfirmModal";

export interface ListSidebarProps {
  lists: ListDto[];
  activeListId: string | null;
  onSelect: (listId: string) => void;
  onCreate: (name: string) => Promise<void>;
  onRename: (listId: string, name: string) => Promise<void>;
  onDelete: (listId: string) => Promise<void>;
}

export function ListSidebar({
  lists,
  activeListId,
  onSelect,
  onCreate,
  onRename,
  onDelete,
}: ListSidebarProps) {
  const [newName, setNewName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ListDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreateError(null);
    const parsed = createListSchema.safeParse({ name: newName });
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? "List name is required");
      return;
    }

    setCreating(true);
    try {
      await onCreate(parsed.data.name);
      setNewName("");
    } catch (err) {
      setCreateError(err instanceof ApiClientError ? err.message : "Could not create list");
    } finally {
      setCreating(false);
    }
  }

  function startRename(list: ListDto) {
    setEditingId(list.id);
    setEditingName(list.name);
    setEditError(null);
  }

  function cancelRename() {
    setEditingId(null);
    setEditingName("");
    setEditError(null);
  }

  async function submitRename(listId: string) {
    setEditError(null);
    const parsed = renameListSchema.safeParse({ name: editingName });
    if (!parsed.success) {
      setEditError(parsed.error.issues[0]?.message ?? "List name is required");
      return;
    }

    setSavingEdit(true);
    try {
      await onRename(listId, parsed.data.name);
      cancelRename();
    } catch (err) {
      setEditError(err instanceof ApiClientError ? err.message : "Could not rename list");
    } finally {
      setSavingEdit(false);
    }
  }

  function handleRenameKeyDown(e: KeyboardEvent<HTMLInputElement>, listId: string) {
    if (e.key === "Escape") {
      e.preventDefault();
      cancelRename();
    } else if (e.key === "Enter") {
      e.preventDefault();
      void submitRename(listId);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof ApiClientError ? err.message : "Could not delete list");
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <aside aria-label="Lists" style={{ display: "grid", gap: "1rem", alignContent: "start", minWidth: 0 }}>
      <form onSubmit={handleCreate} noValidate style={{ display: "grid", gap: "0.4rem" }}>
        <label htmlFor="new-list-name" style={{ fontWeight: 600, fontSize: "0.9rem" }}>
          New list
        </label>
        <div style={{ display: "flex", gap: "0.4rem" }}>
          <input
            id="new-list-name"
            type="text"
            placeholder="Groceries, Work..."
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            style={{ flex: 1, minWidth: 0 }}
          />
          <button type="submit" disabled={creating}>
            {creating ? "..." : "Add"}
          </button>
        </div>
        {createError && (
          <p role="alert" style={{ color: "var(--danger)", margin: 0, fontSize: "0.85rem" }}>
            {createError}
          </p>
        )}
      </form>

      {deleteError && (
        <p role="alert" style={{ color: "var(--danger)", margin: 0, fontSize: "0.85rem" }}>
          {deleteError}
        </p>
      )}

      <nav aria-label="Your lists">
        {lists.length === 0 ? (
          <p style={{ color: "var(--text-muted)", margin: 0, fontSize: "0.9rem" }}>
            No lists yet. Create one above.
          </p>
        ) : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "0.35rem" }}>
            {lists.map((list) => {
              const isActive = list.id === activeListId;
              const isEditing = list.id === editingId;

              return (
                <li
                  key={list.id}
                  style={{
                    padding: "0.4rem",
                    borderRadius: "0.35rem",
                    backgroundColor: isActive ? "var(--active-row)" : "transparent",
                    display: "grid",
                    gap: "0.35rem",
                    minWidth: 0,
                  }}
                >
                  {isEditing ? (
                    <div style={{ display: "grid", gap: "0.35rem" }}>
                      <input
                        type="text"
                        aria-label={`Rename ${list.name}`}
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => handleRenameKeyDown(e, list.id)}
                        autoFocus
                      />
                      {editError && (
                        <p role="alert" style={{ color: "var(--danger)", margin: 0, fontSize: "0.8rem" }}>
                          {editError}
                        </p>
                      )}
                      <div style={{ display: "flex", gap: "0.35rem" }}>
                        <button type="button" onClick={() => void submitRename(list.id)} disabled={savingEdit}>
                          Save
                        </button>
                        <button type="button" onClick={cancelRename} disabled={savingEdit}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                      <button
                        type="button"
                        onClick={() => onSelect(list.id)}
                        aria-current={isActive ? "page" : undefined}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          textAlign: "left",
                          background: "none",
                          border: "none",
                          padding: "0.15rem 0",
                          fontWeight: isActive ? 700 : 400,
                          cursor: "pointer",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {list.name}
                      </button>
                      {/* TEAM_005: open-item count badge */}
                      <span
                        aria-label={`${list.openCount} open ${list.openCount === 1 ? "item" : "items"}`}
                        style={{
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          minWidth: "1.4rem",
                          textAlign: "center",
                          padding: "0.1rem 0.4rem",
                          borderRadius: "9999px",
                          backgroundColor: "var(--surface-alt)",
                          color: "var(--text)",
                          border: "1px solid var(--border)",
                        }}
                      >
                        {list.openCount}
                      </span>
                      {!list.isOwner && (
                        /* TEAM_008: indicate lists shared with the current user */
                        <span
                          style={{
                            fontSize: "0.7rem",
                            fontWeight: 600,
                            padding: "0.1rem 0.35rem",
                            borderRadius: "0.25rem",
                            border: "1px solid var(--border)",
                            color: "var(--text-muted)",
                          }}
                        >
                          Shared
                        </span>
                      )}
                      {list.isOwner && (
                        <>
                          {/* TEAM_010: compact action buttons so rows never overflow the sidebar border */}
                          <button
                            type="button"
                            aria-label={`Rename ${list.name}`}
                            style={{ padding: "0.2rem 0.45rem", fontSize: "0.85rem", flexShrink: 0 }}
                            onClick={() => startRename(list)}
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${list.name}`}
                            style={{ padding: "0.2rem 0.45rem", fontSize: "0.85rem", flexShrink: 0 }}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(list);
                            }}
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      <ConfirmModal
        open={deleteTarget !== null}
        title="Delete list?"
        description={`Delete "${deleteTarget?.name ?? ""}" and all of its items? This cannot be undone.`}
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </aside>
  );
}
