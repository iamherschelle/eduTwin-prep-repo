// TEAM_002: protected workspace displaying the current user and logout action
// TEAM_003: add two-column layout with ListSidebar and active list management
// TEAM_004: add item fetching, creation, inline edit, toggle done, and delete
// TEAM_005: keep sidebar openCount badges in sync and add Clear completed button
// TEAM_006: support optional dueDate on item creation and updates
// TEAM_007: add optimistic drag-and-drop and keyboard reordering with conflict recovery
// TEAM_008: add Share button and ShareListModal for list owners
// TEAM_009: add theme toggle, mobile sidebar drawer, and theme CSS variables
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { createItemSchema } from "../../shared/schemas";
import type {
  ItemDto,
  ItemResponse,
  ItemsResponse,
  ListDto,
  ListResponse,
  ListsResponse,
} from "../../shared/types";
import { ApiClientError, apiFetch } from "../api/client";
import { ItemRow } from "../components/ItemRow";
import { ListSidebar } from "../components/ListSidebar";
import { ShareListModal } from "../components/ShareListModal";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

export function WorkspacePage() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const drawerToggleRef = useRef<HTMLButtonElement>(null);

  const [lists, setLists] = useState<ListDto[]>([]);
  const [activeListId, setActiveListId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const [items, setItems] = useState<ItemDto[]>([]);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [newItemText, setNewItemText] = useState("");
  const [newItemDueDate, setNewItemDueDate] = useState("");
  const [createItemError, setCreateItemError] = useState<string | null>(null);
  const [creatingItem, setCreatingItem] = useState(false);
  const [clearingCompleted, setClearingCompleted] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverItemId, setDragOverItemId] = useState<string | null>(null);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setDrawerOpen(false);
        drawerToggleRef.current?.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen]);

  function handleSelectList(listId: string) {
    setActiveListId(listId);
    setDrawerOpen(false);
  }

  const setListOpenCount = useCallback((listId: string, openCount: number) => {
    setLists((prev) =>
      prev.map((l) => (l.id === listId ? { ...l, openCount: Math.max(0, openCount) } : l)),
    );
  }, []);

  const loadLists = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<ListsResponse>("/api/lists");
      setLists(data.lists);
      setActiveListId((prev) =>
        prev && data.lists.some((l) => l.id === prev) ? prev : (data.lists[0]?.id ?? null),
      );
    } catch (err) {
      setLoadError(err instanceof ApiClientError ? err.message : "Could not load lists");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadItems = useCallback(async (listId: string, isActive: () => boolean) => {
    setItemsLoading(true);
    setItemsError(null);
    try {
      const data = await apiFetch<ItemsResponse>(`/api/lists/${listId}/items`);
      if (isActive()) {
        setItems(data.items);
        setListOpenCount(listId, data.items.filter((i) => !i.done).length);
      }
    } catch (err) {
      if (isActive()) {
        setItemsError(err instanceof ApiClientError ? err.message : "Could not load items");
      }
    } finally {
      if (isActive()) setItemsLoading(false);
    }
  }, [setListOpenCount]);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  useEffect(() => {
    if (!activeListId) {
      setItems([]);
      setItemsError(null);
      setItemsLoading(false);
      return;
    }
    let active = true;
    // TEAM_010: clear stale items when switching lists so Clear completed never flashes
    setItems([]);
    setNewItemText("");
    setNewItemDueDate("");
    setCreateItemError(null);
    setReorderError(null);
    setDraggedItemId(null);
    setDragOverItemId(null);
    void loadItems(activeListId, () => active);
    return () => {
      active = false;
    };
  }, [activeListId, loadItems]);

  async function handleCreate(name: string) {
    const data = await apiFetch<ListResponse>("/api/lists", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    setLists((prev) => [...prev, data.list]);
    setActiveListId(data.list.id);
  }

  async function handleRename(listId: string, name: string) {
    const data = await apiFetch<ListResponse>(`/api/lists/${listId}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
    setLists((prev) => prev.map((l) => (l.id === listId ? data.list : l)));
  }

  async function handleDelete(listId: string) {
    await apiFetch<{ ok: boolean }>(`/api/lists/${listId}`, {
      method: "DELETE",
    });
    setLists((prev) => {
      const next = prev.filter((l) => l.id !== listId);
      setActiveListId((current) => (current === listId ? (next[0]?.id ?? null) : current));
      return next;
    });
  }

  async function handleCreateItem(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeListId) return;
    setCreateItemError(null);

    const parsed = createItemSchema.safeParse({
      text: newItemText,
      dueDate: newItemDueDate || null,
    });
    if (!parsed.success) {
      setCreateItemError(parsed.error.issues[0]?.message ?? "Item text is required");
      return;
    }

    setCreatingItem(true);
    try {
      const data = await apiFetch<ItemResponse>(`/api/lists/${activeListId}/items`, {
        method: "POST",
        body: JSON.stringify(parsed.data),
      });
      setItems((prev) => {
        const next = [...prev, data.item];
        setListOpenCount(activeListId, next.filter((i) => !i.done).length);
        return next;
      });
      setNewItemText("");
      setNewItemDueDate("");
    } catch (err) {
      setCreateItemError(err instanceof ApiClientError ? err.message : "Could not add item");
    } finally {
      setCreatingItem(false);
    }
  }

  async function handleToggleItem(itemId: string, done: boolean) {
    if (!activeListId) return;
    const data = await apiFetch<ItemResponse>(`/api/lists/${activeListId}/items/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ done }),
    });
    setItems((prev) => {
      const next = prev.map((i) => (i.id === itemId ? data.item : i));
      setListOpenCount(activeListId, next.filter((i) => !i.done).length);
      return next;
    });
  }

  async function handleEditItem(itemId: string, text: string) {
    if (!activeListId) return;
    const data = await apiFetch<ItemResponse>(`/api/lists/${activeListId}/items/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ text }),
    });
    setItems((prev) => prev.map((i) => (i.id === itemId ? data.item : i)));
  }

  async function handleChangeDueDate(itemId: string, dueDate: string | null) {
    if (!activeListId) return;
    const data = await apiFetch<ItemResponse>(`/api/lists/${activeListId}/items/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ dueDate }),
    });
    setItems((prev) => prev.map((i) => (i.id === itemId ? data.item : i)));
  }

  async function handleDeleteItem(itemId: string) {
    if (!activeListId) return;
    await apiFetch<{ ok: boolean }>(`/api/lists/${activeListId}/items/${itemId}`, {
      method: "DELETE",
    });
    setItems((prev) => {
      const next = prev.filter((i) => i.id !== itemId);
      setListOpenCount(activeListId, next.filter((i) => !i.done).length);
      return next;
    });
  }

  async function handleClearCompleted() {
    if (!activeListId) return;
    setClearingCompleted(true);
    setClearError(null);
    try {
      const data = await apiFetch<ItemsResponse>(`/api/lists/${activeListId}/items/completed`, {
        method: "DELETE",
      });
      setItems(data.items);
      setListOpenCount(activeListId, data.items.filter((i) => !i.done).length);
    } catch (err) {
      setClearError(err instanceof ApiClientError ? err.message : "Could not clear completed items");
    } finally {
      setClearingCompleted(false);
    }
  }

  async function persistReorder(nextItems: ItemDto[]) {
    if (!activeListId) return;
    setReorderError(null);
    setItems(nextItems.map((item, idx) => ({ ...item, position: idx })));
    try {
      const data = await apiFetch<ItemsResponse>(`/api/lists/${activeListId}/items/order`, {
        method: "PUT",
        body: JSON.stringify({ itemIds: nextItems.map((i) => i.id) }),
      });
      setItems(data.items);
    } catch (err) {
      setReorderError(
        err instanceof ApiClientError ? err.message : "Could not save item order",
      );
      await loadItems(activeListId, () => true);
    }
  }

  function handleMoveItem(itemId: string, direction: -1 | 1) {
    const index = items.findIndex((i) => i.id === itemId);
    const targetIndex = index + direction;
    if (index === -1 || targetIndex < 0 || targetIndex >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    void persistReorder(next);
  }

  function handleDropItem(targetId: string) {
    const sourceId = draggedItemId;
    setDraggedItemId(null);
    setDragOverItemId(null);
    if (!sourceId || sourceId === targetId) return;

    const fromIndex = items.findIndex((i) => i.id === sourceId);
    const toIndex = items.findIndex((i) => i.id === targetId);
    if (fromIndex === -1 || toIndex === -1) return;

    const next = [...items];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    void persistReorder(next);
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      navigate("/login", { replace: true });
    } finally {
      setLoggingOut(false);
    }
  }

  const activeList = lists.find((l) => l.id === activeListId) ?? null;
  const completedCount = items.filter((i) => i.done).length;

  return (
    <div className="workspace-shell">
      <header className="workspace-header">
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <button
            ref={drawerToggleRef}
            type="button"
            className="drawer-toggle"
            aria-expanded={drawerOpen}
            aria-controls="lists-drawer"
            onClick={() => setDrawerOpen((open) => !open)}
          >
            Lists
          </button>
          <h1 style={{ margin: 0 }}>Todo</h1>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.75rem" }}>
          <button type="button" aria-pressed={theme === "dark"} onClick={toggleTheme}>
            {theme === "dark" ? "Light mode" : "Dark mode"}
          </button>
          <span>{user?.email}</span>
          <button type="button" onClick={handleLogout} disabled={loggingOut}>
            {loggingOut ? "Logging out..." : "Log out"}
          </button>
        </div>
      </header>

      {loading ? (
        <p style={{ color: "var(--text-muted)" }}>Loading lists...</p>
      ) : loadError ? (
        <div role="alert" style={{ display: "grid", gap: "0.5rem", justifyItems: "start" }}>
          <p style={{ color: "var(--danger)", margin: 0 }}>{loadError}</p>
          <button type="button" onClick={() => void loadLists()}>
            Retry
          </button>
        </div>
      ) : (
        <div className="workspace-grid">
          <div
            className={drawerOpen ? "drawer-backdrop open" : "drawer-backdrop"}
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
          <div
            id="lists-drawer"
            className={drawerOpen ? "sidebar-drawer open" : "sidebar-drawer"}
          >
            <button
              type="button"
              className="drawer-close"
              aria-label="Close lists drawer"
              onClick={() => {
                setDrawerOpen(false);
                drawerToggleRef.current?.focus();
              }}
            >
              Close
            </button>
            <ListSidebar
              lists={lists}
              activeListId={activeListId}
              onSelect={handleSelectList}
              onCreate={handleCreate}
              onRename={handleRename}
              onDelete={handleDelete}
            />
          </div>
          <main>
            {activeList ? (
              <section aria-label={activeList.name} style={{ display: "grid", gap: "1rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem" }}>
                  <h2 style={{ margin: 0 }}>{activeList.name}</h2>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    {activeList.isOwner && (
                      <button type="button" onClick={() => setShareModalOpen(true)}>
                        Share
                      </button>
                    )}
                    {!itemsLoading && completedCount > 0 && (
                      <button
                        type="button"
                        disabled={clearingCompleted}
                        onClick={() => void handleClearCompleted()}
                      >
                        {clearingCompleted ? "Clearing..." : `Clear completed (${completedCount})`}
                      </button>
                    )}
                  </div>
                </div>
                {clearError && (
                  <p role="alert" style={{ color: "var(--danger)", margin: 0, fontSize: "0.85rem" }}>
                    {clearError}
                  </p>
                )}
                {reorderError && (
                  <p role="alert" style={{ color: "var(--danger)", margin: 0, fontSize: "0.85rem" }}>
                    {reorderError}
                  </p>
                )}

                <form onSubmit={handleCreateItem} noValidate style={{ display: "grid", gap: "0.35rem" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                    <input
                      type="text"
                      aria-label="New item"
                      placeholder="Add an item..."
                      value={newItemText}
                      onChange={(e) => setNewItemText(e.target.value)}
                      style={{ flex: 1, minWidth: 180 }}
                    />
                    <input
                      type="date"
                      aria-label="New item due date"
                      value={newItemDueDate}
                      onChange={(e) => setNewItemDueDate(e.target.value)}
                    />
                    <button type="submit" disabled={creatingItem}>
                      {creatingItem ? "Adding..." : "Add item"}
                    </button>
                  </div>
                  {createItemError && (
                    <p role="alert" style={{ color: "var(--danger)", margin: 0, fontSize: "0.85rem" }}>
                      {createItemError}
                    </p>
                  )}
                </form>

                {itemsLoading ? (
                  <p style={{ color: "var(--text-muted)", margin: 0 }}>Loading items...</p>
                ) : itemsError ? (
                  <div role="alert" style={{ display: "grid", gap: "0.5rem", justifyItems: "start" }}>
                    <p style={{ color: "var(--danger)", margin: 0 }}>{itemsError}</p>
                    <button type="button" onClick={() => void loadItems(activeList.id, () => true)}>
                      Retry
                    </button>
                  </div>
                ) : items.length === 0 ? (
                  <p style={{ color: "var(--text-muted)", margin: 0 }}>No items yet. Add one above.</p>
                ) : (
                  <ul style={{ listStyle: "none", margin: 0, padding: 0, borderTop: "1px solid var(--border-subtle)" }}>
                    {items.map((item, idx) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        canMoveUp={idx > 0}
                        canMoveDown={idx < items.length - 1}
                        isDragging={draggedItemId === item.id}
                        isDragOver={dragOverItemId === item.id && draggedItemId !== item.id}
                        onToggle={handleToggleItem}
                        onEdit={handleEditItem}
                        onChangeDueDate={handleChangeDueDate}
                        onDelete={handleDeleteItem}
                        onMoveUp={(id) => handleMoveItem(id, -1)}
                        onMoveDown={(id) => handleMoveItem(id, 1)}
                        onDragStart={setDraggedItemId}
                        onDragOver={setDragOverItemId}
                        onDrop={handleDropItem}
                        onDragEnd={() => {
                          setDraggedItemId(null);
                          setDragOverItemId(null);
                        }}
                      />
                    ))}
                  </ul>
                )}
              </section>
            ) : (
              <p style={{ color: "var(--text-muted)", marginTop: 0 }}>
                Select or create a list to get started.
              </p>
            )}
          </main>
        </div>
      )}
      <ShareListModal
        list={shareModalOpen && activeList?.isOwner ? activeList : null}
        onClose={() => setShareModalOpen(false)}
      />
    </div>
  );
}
