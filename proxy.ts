import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { ARENA_GUEST_COOKIE, guestSecretHash, newGuestSecret } from "@/lib/arena-guest";

export default clerkMiddleware((_, request) => {
  const response = NextResponse.next();
  if (
    request.method === "GET" &&
    request.nextUrl.pathname === "/" &&
    !guestSecretHash(request.cookies.get(ARENA_GUEST_COOKIE)?.value)
  ) {
    response.cookies.set(ARENA_GUEST_COOKIE, newGuestSecret(), {
      httpOnly: true,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      path: "/",
      maxAge: 365 * 24 * 60 * 60,
    });
  }
  return response;
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)',
  ],
};
