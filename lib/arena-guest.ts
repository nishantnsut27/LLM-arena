import { createHash, randomBytes } from "node:crypto";

export const ARENA_GUEST_COOKIE = "arena_guest";
export const GUEST_VOTE_LIFETIME_MS = 60 * 60 * 1000;

export function newGuestSecret() {
  return randomBytes(32).toString("base64url");
}

export function guestSecretHash(secret: string | undefined) {
  if (!secret || !/^[A-Za-z0-9_-]{43}$/.test(secret)) return null;
  return createHash("sha256").update(secret).digest("hex");
}
