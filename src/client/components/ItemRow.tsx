// TEAM_004: item row with completion checkbox, inline edit (Enter/blur save, Esc cancel), and delete
// TEAM_006: add due-date picker, clear button, and accessible overdue badge
// TEAM_007: add drag handle, drag-and-drop handlers, and keyboard move up/down buttons
// TEAM_009: use theme CSS variables for contrast in light and dark modes
import { useRef, useState, type KeyboardEvent } from "react";
import { itemTextSchema } from "../../shared/schemas";
import type { ItemDto } from "../../shared/types";
import { ApiClientError } from "../api/client";

export interface ItemRowProps {
  item: ItemDto;
  canMoveUp: boolean;
  canMoveDown: boolean;
  isDragging?: boolean;
  isDragOver?: boolean;
  onToggle: (itemId: string, done: boolean) => Promise<void>;
  onEdit: (itemId: string, text: string) => Promise<void>;
  onChangeDueDate: (itemId: string, dueDate: string | null) => Promise<void>;
  onDelete: (itemId: string) => Promise<void>;
  onMoveUp: (itemId: string) => void;
  onMoveDown: (itemId: string) => void;
  onDragStart: (itemId: string) => void;
  onDragOver: (itemId: string) => void;
  onDrop: (itemId: string) => void;
  onDragEnd: () => void;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function ItemRow({
  item,
  canMoveUp,
  canMoveDown,
  isDragging = false,
  isDragOver = false,
  onToggle,
  onEdit,
  onChangeDueDate,
  onDelete,
  onMoveUp,
  onMoveDown,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: ItemRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef(false);
  const savingRef = useRef(false);

  function startEdit() {
    cancelRef.current = false;
    setDraft(item.text);
    setError(null);
    setEditing(true);
  }

  function cancelEdit() {
    cancelRef.current = true;
    setDraft(item.text);
    setError(null);
    setEditing(false);
  }

  async function saveEdit() {
    if (cancelRef.current || savingRef.current) return;
    const parsed = itemTextSchema.safeParse(draft);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Item text is required");
      return;
    }
    if (parsed.data === item.text) {
      setError(null);
      setEditing(false);
      return;
    }

    savingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await onEdit(item.id, parsed.data);
      setEditing(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update item");
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      cancelEdit();
    } else if (e.key === "Enter") {
      e.preventDefault();
      void saveEdit();
    }
  }

  async function handleToggle() {
    setBusy(true);
    setError(null);
    try {
      await onToggle(item.id, !item.done);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update item");
    } finally {
      setBusy(false);
    }
  }

  async function handleDueDateChange(nextValue: string | null) {
    setBusy(true);
    setError(null);
    try {
      await onChangeDueDate(item.id, nextValue);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update due date");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    setError(null);
    try {
      await onDelete(item.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not delete item");
    } finally {
      setBusy(false);
    }
  }

  const isOverdue = Boolean(item.dueDate && !item.done && item.dueDate < getLocalTodayIso());

  return (
    <li
      draggable={!editing && !busy}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", item.id);
        onDragStart(item.id);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        onDragOver(item.id);
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(item.id);
      }}
      onDragEnd={onDragEnd}
      style={{
        display: "grid",
        gap: "0.25rem",
        padding: "0.45rem 0.5rem",
        borderBottom: "1px solid var(--border-subtle)",
        borderTop: isDragOver ? "2px solid var(--accent)" : undefined,
        opacity: isDragging ? 0.5 : 1,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <span
          aria-hidden="true"
          title="Drag to reorder"
          style={{
            cursor: editing || busy ? "default" : "grab",
            color: "var(--text-muted)",
            userSelect: "none",
            lineHeight: 1,
            padding: "0 0.15rem",
          }}
        >
          ⋮⋮
        </span>
        <input
          type="checkbox"
          checked={item.done}
          disabled={busy}
          aria-label={`Mark "${item.text}" as ${item.done ? "not done" : "done"}`}
          onChange={() => void handleToggle()}
        />
        {editing ? (
          <input
            type="text"
            aria-label={`Edit ${item.text}`}
            value={draft}
            disabled={busy}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={() => void saveEdit()}
            style={{ flex: 1, minWidth: 0 }}
          />
        ) : (
          <span
            onClick={startEdit}
            style={{
              flex: 1,
              minWidth: 0,
              cursor: "text",
              textDecoration: item.done ? "line-through" : "none",
              color: item.done ? "var(--text-muted)" : "var(--text)",
              overflowWrap: "anywhere",
            }}
          >
            {item.text}
          </span>
        )}
        <button
          type="button"
          aria-label={`Move "${item.text}" up`}
          disabled={busy || !canMoveUp}
          onClick={() => onMoveUp(item.id)}
        >
          ↑
        </button>
        <button
          type="button"
          aria-label={`Move "${item.text}" down`}
          disabled={busy || !canMoveDown}
          onClick={() => onMoveDown(item.id)}
        >
          ↓
        </button>
        {!editing && (
          <button type="button" aria-label={`Edit "${item.text}"`} disabled={busy} onClick={startEdit}>
            Edit
          </button>
        )}
        <button type="button" aria-label={`Delete "${item.text}"`} disabled={busy} onClick={() => void handleDelete()}>
          Delete
        </button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.45rem", paddingLeft: "1.5rem", fontSize: "0.8rem" }}>
        {item.dueDate && (
          <span
            style={
              isOverdue
                ? {
                    backgroundColor: "var(--danger-bg)",
                    color: "var(--danger-text)",
                    border: "1px solid var(--danger-text)",
                    borderRadius: "0.25rem",
                    padding: "0.1rem 0.4rem",
                    fontWeight: 700,
                  }
                : {
                    backgroundColor: "var(--surface-alt)",
                    color: "var(--text-muted)",
                    border: "1px solid var(--border)",
                    borderRadius: "0.25rem",
                    padding: "0.1rem 0.4rem",
                  }
            }
          >
            {isOverdue ? `Overdue: ${item.dueDate}` : `Due: ${item.dueDate}`}
          </span>
        )}
        <input
          type="date"
          aria-label={`Due date for "${item.text}"`}
          value={item.dueDate ?? ""}
          disabled={busy}
          onChange={(e) => void handleDueDateChange(e.target.value || null)}
        />
        {item.dueDate && (
          <button
            type="button"
            aria-label={`Clear due date for "${item.text}"`}
            disabled={busy}
            onClick={() => void handleDueDateChange(null)}
          >
            Clear date
          </button>
        )}
      </div>
      {error && (
        <p role="alert" style={{ color: "var(--danger)", margin: 0, fontSize: "0.8rem" }}>
          {error}
        </p>
      )}
    </li>
  );
}
