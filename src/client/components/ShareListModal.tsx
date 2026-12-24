// TEAM_008: accessible modal for list owners to invite and remove collaborators by email
// TEAM_009: use theme CSS variables for contrast in light and dark modes
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { inviteCollaboratorSchema } from "../../shared/schemas";
import type {
  CollaboratorDto,
  CollaboratorResponse,
  CollaboratorsResponse,
  ListDto,
} from "../../shared/types";
import { ApiClientError, apiFetch } from "../api/client";

export interface ShareListModalProps {
  list: ListDto | null;
  onClose: () => void;
}

export function ShareListModal({ list, onClose }: ShareListModalProps) {
  const titleId = useId();
  const emailInputRef = useRef<HTMLInputElement>(null);

  const [collaborators, setCollaborators] = useState<CollaboratorDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const loadCollaborators = useCallback(async (listId: string, isActive: () => boolean) => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<CollaboratorsResponse>(`/api/lists/${listId}/collaborators`);
      if (isActive()) setCollaborators(data.collaborators);
    } catch (err) {
      if (isActive()) {
        setLoadError(err instanceof ApiClientError ? err.message : "Could not load collaborators");
      }
    } finally {
      if (isActive()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!list) return;
    let active = true;
    setEmail("");
    setInviteError(null);
    void loadCollaborators(list.id, () => active);
    emailInputRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      active = false;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [list, loadCollaborators, onClose]);

  if (!list) return null;

  async function handleInvite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!list) return;
    setInviteError(null);

    const parsed = inviteCollaboratorSchema.safeParse({ email });
    if (!parsed.success) {
      setInviteError(parsed.error.issues[0]?.message ?? "Please enter a valid email address");
      return;
    }

    setInviting(true);
    try {
      const data = await apiFetch<CollaboratorResponse>(
        `/api/lists/${list.id}/collaborators`,
        {
          method: "POST",
          body: JSON.stringify(parsed.data),
        },
      );
      setCollaborators((prev) =>
        prev.some((c) => c.userId === data.collaborator.userId)
          ? prev
          : [...prev, data.collaborator],
      );
      setEmail("");
    } catch (err) {
      setInviteError(err instanceof ApiClientError ? err.message : "Could not invite collaborator");
    } finally {
      setInviting(false);
    }
  }

  async function handleRemove(userId: string) {
    if (!list) return;
    setRemovingId(userId);
    setInviteError(null);
    try {
      await apiFetch<{ ok: boolean }>(`/api/lists/${list.id}/collaborators/${userId}`, {
        method: "DELETE",
      });
      setCollaborators((prev) => prev.filter((c) => c.userId !== userId));
    } catch (err) {
      setInviteError(err instanceof ApiClientError ? err.message : "Could not remove collaborator");
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "var(--overlay)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
        zIndex: 50,
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{
          backgroundColor: "var(--surface)",
          color: "var(--text)",
          border: "1px solid var(--border)",
          borderRadius: "0.5rem",
          padding: "1.25rem",
          width: "100%",
          maxWidth: 440,
          boxShadow: "0 10px 25px rgba(0, 0, 0, 0.2)",
          display: "grid",
          gap: "1rem",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 id={titleId} style={{ margin: 0, fontSize: "1.125rem" }}>
            Share &ldquo;{list.name}&rdquo;
          </h2>
          <button type="button" onClick={onClose} aria-label="Close share dialog">
            Close
          </button>
        </div>

        <form onSubmit={handleInvite} noValidate style={{ display: "grid", gap: "0.4rem" }}>
          <label htmlFor="invite-email" style={{ fontSize: "0.9rem", fontWeight: 600 }}>
            Invite collaborator by email
          </label>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <input
              ref={emailInputRef}
              id="invite-email"
              type="email"
              placeholder="colleague@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ flex: 1, minWidth: 0 }}
            />
            <button type="submit" disabled={inviting}>
              {inviting ? "Inviting..." : "Invite"}
            </button>
          </div>
          {inviteError && (
            <p role="alert" style={{ color: "var(--danger)", margin: 0, fontSize: "0.85rem" }}>
              {inviteError}
            </p>
          )}
        </form>

        <div style={{ display: "grid", gap: "0.5rem" }}>
          <h3 style={{ margin: 0, fontSize: "0.95rem" }}>Collaborators</h3>
          {loading ? (
            <p style={{ color: "var(--text-muted)", margin: 0, fontSize: "0.9rem" }}>Loading...</p>
          ) : loadError ? (
            <p role="alert" style={{ color: "var(--danger)", margin: 0, fontSize: "0.85rem" }}>
              {loadError}
            </p>
          ) : collaborators.length === 0 ? (
            <p style={{ color: "var(--text-muted)", margin: 0, fontSize: "0.9rem" }}>
              Not shared with anyone yet.
            </p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "0.4rem" }}>
              {collaborators.map((c) => (
                <li
                  key={c.userId}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.5rem",
                    padding: "0.35rem 0.5rem",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: "0.35rem",
                  }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{c.email}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${c.email}`}
                    disabled={removingId === c.userId}
                    onClick={() => void handleRemove(c.userId)}
                  >
                    {removingId === c.userId ? "Removing..." : "Remove"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
