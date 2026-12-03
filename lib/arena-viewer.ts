import "server-only";

import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import { ARENA_GUEST_COOKIE, guestSecretHash } from "@/lib/arena-guest";
import { prisma } from "@/lib/db";

export async function getArenaViewer() {
  const [{ userId: clerkId }, cookieStore] = await Promise.all([auth(), cookies()]);
  const user = clerkId
    ? await prisma.user.findUnique({ where: { clerkId }, select: { id: true } })
    : null;
  return {
    clerkId,
    userId: user?.id ?? null,
    browserHash: guestSecretHash(cookieStore.get(ARENA_GUEST_COOKIE)?.value),
  };
}

export async function arenaUserId(clerkId: string) {
  const user = await prisma.user.upsert({
    where: { clerkId },
    create: { clerkId },
    update: { clerkId },
    select: { id: true },
  });
  return user.id;
}
