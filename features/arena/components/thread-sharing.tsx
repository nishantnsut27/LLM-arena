"use client";

import { useState } from "react";
import { Link2 } from "lucide-react";
import { setThreadSharingAction } from "@/lib/actions/thread";

export function ThreadSharing({ threadId, isPublic, isOwner }: {
  threadId: string;
  isPublic: boolean;
  isOwner: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function toggleSharing() {
    setPending(true);
    setError("");
    setMessage("");
    try {
      const result = await setThreadSharingAction(threadId, !isPublic);
      if (!result.ok) setError(result.error);
    } catch {
      setError("Sharing could not be updated. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function copyLink() {
    setError("");
    try {
      await navigator.clipboard.writeText(window.location.href);
      setMessage("Link copied");
    } catch {
      setError("Copy the link from your address bar.");
    }
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-end gap-x-3 gap-y-2 text-xs">
      {isOwner && (
        <span className="text-muted-foreground">{isPublic ? "Anyone with the link" : "Private battle"}</span>
      )}
      {isPublic && (
        <button type="button" onClick={copyLink}
          className="inline-flex items-center gap-1.5 rounded-full border border-input px-3 py-1.5 font-medium hover:bg-muted">
          <Link2 size={14} aria-hidden="true" /> Copy link
        </button>
      )}
      {isOwner && (
        <button type="button" onClick={toggleSharing} disabled={pending}
          className="rounded-full border border-input px-3 py-1.5 font-medium hover:bg-muted disabled:opacity-50">
          {isPublic ? "Make private" : "Share battle"}
        </button>
      )}
      {message && <span role="status">{message}</span>}
      {error && <span role="alert" className="text-destructive">{error}</span>}
    </div>
  );
}
