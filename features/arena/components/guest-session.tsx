"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { claimGuestThreadAction } from "@/lib/actions/thread";

type GuestVote = { turnId: string; token: string };
const GuestVoteContext = createContext<{
  vote: GuestVote | null;
  rememberVote: (vote: GuestVote | null) => void;
} | null>(null);

export function GuestVoteProvider({ children }: { children: ReactNode }) {
  const [vote, rememberVote] = useState<GuestVote | null>(null);
  return <GuestVoteContext value={{ vote, rememberVote }}>{children}</GuestVoteContext>;
}

export function useGuestVote() {
  const guestVote = useContext(GuestVoteContext);
  if (!guestVote) throw new Error("A battle must render within the guest vote provider.");
  return guestVote;
}

export function ClaimGuestBattle({ threadId }: { threadId: string }) {
  const requested = useRef<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (requested.current === threadId) return;
    requested.current = threadId;
    void claimGuestThreadAction(threadId)
      .then((result) => { if (!result.ok) setError(result.error); })
      .catch(() => setError("Your guest battle could not be saved to your account yet."));
  }, [threadId]);

  return error ? <p role="alert" className="px-4 py-2 text-sm text-destructive">{error}</p> : null;
}
