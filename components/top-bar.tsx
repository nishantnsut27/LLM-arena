"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

function describe(pathname: string) {
  if (pathname.startsWith("/t/")) return "Battle";
  if (pathname === "/sample") return "Sample battle";
  if (pathname.startsWith("/leaderboard")) return "Leaderboard";
  if (pathname.startsWith("/models")) return "Models";
  if (pathname.startsWith("/compare")) return "Compare";
  return "Arena";
}

export function TopBar({ mobileNav }: { mobileNav: ReactNode }) {
  const pathname = usePathname();
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background px-4 sm:px-6">
      <div className="md:hidden">
        <Popover key={pathname}>
          <PopoverTrigger asChild>
            <button type="button" aria-label="Open navigation"
              className="flex size-9 items-center justify-center rounded-lg border border-border hover:bg-muted">
              <Menu size={18} aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            aria-label="Site navigation"
            align="start"
            className="max-h-[75dvh] w-64 overflow-y-auto"
          >
            {mobileNav}
          </PopoverContent>
        </Popover>
      </div>
      <span className="text-sm font-medium text-foreground">{describe(pathname)}</span>
    </header>
  );
}
