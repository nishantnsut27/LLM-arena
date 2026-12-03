import { SignInButton, UserButton } from "@clerk/nextjs";
import Link from "next/link";
import type { ReactNode } from "react";
import { Columns2, Layers, Menu, Trophy } from "lucide-react";
import { NavItem } from "@/components/nav-item";
import { ThemeToggle } from "@/components/theme-toggle";
import { TopBar } from "@/components/top-bar";
import { ClaimGuestBattle, GuestVoteProvider } from "@/features/arena/components/guest-session";
import { listThreadHistory } from "@/features/shell/thread-history";
import type { ThreadGroup } from "@/features/shell/thread-groups";
import { guestTrial } from "@/lib/arena-battles";
import { getArenaViewer } from "@/lib/arena-viewer";

function ArenaNavigation() {
  return (
    <nav aria-label="Main navigation" className="space-y-0.5">
      <NavItem href="/" icon={<Menu size={18} />} label="Arena" />
      <NavItem href="/leaderboard" icon={<Trophy size={18} />} label="Leaderboard" />
      <NavItem href="/models" icon={<Layers size={18} />} label="Models" />
      <NavItem href="/compare" icon={<Columns2 size={18} />} label="Compare" />
    </nav>
  );
}

function ThreadHistory({ groups, signedIn }: { groups: readonly ThreadGroup[]; signedIn: boolean }) {
  return (
    <section aria-label="Your threads">
      <h2 className="mb-3 px-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">Your Threads</h2>
      {groups.length ? groups.map((group) => (
        <div key={group.label} className="mb-4">
          <h3 className="mb-2 px-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">{group.label}</h3>
          {group.threads.map((thread) => (
            <Link key={thread.id} href={`/t/${thread.id}`}
              className="block truncate rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-secondary/50 hover:text-foreground">
              {thread.title}
            </Link>
          ))}
        </div>
      )) : (
        <p className="px-2 text-sm leading-relaxed text-muted-foreground">
          {signedIn ? "Your battles will appear here." : "Sign in to save and continue your battles."}
        </p>
      )}
    </section>
  );
}

function AccountControls({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      {signedIn ? <UserButton /> : (
        <SignInButton mode="modal">
          <button type="button" className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted">
            Sign in
          </button>
        </SignInButton>
      )}
      <ThemeToggle />
    </div>
  );
}

export default async function ShellLayout({ children }: { children: ReactNode }) {
  const viewer = await getArenaViewer();
  const signedIn = !!viewer.clerkId;
  const [groups, trial] = await Promise.all([
    viewer.userId ? listThreadHistory(viewer.userId) : [],
    signedIn ? guestTrial(viewer.browserHash) : null,
  ]);
  const guestThreadToClaim = trial?.thread?.userId === null ? trial.threadId : null;

  return (
    <GuestVoteProvider>
      <div className="flex h-dvh overflow-hidden bg-muted/20">
        <aside className="hidden h-full w-[260px] shrink-0 flex-col border-r border-border bg-background md:flex">
          <div className="px-6 py-6">
            <Link href="/" className="font-serif text-2xl tracking-tight">LLM Arena</Link>
          </div>
          <div className="shrink-0 px-4 py-2"><ArenaNavigation /></div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-6">
            <ThreadHistory groups={groups} signedIn={signedIn} />
          </div>
          <div className="shrink-0 border-t border-border p-4"><AccountControls signedIn={signedIn} /></div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col p-2 md:p-4">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-background shadow-sm">
            <TopBar mobileNav={
              <div className="space-y-4">
                <ArenaNavigation />
                <ThreadHistory groups={groups} signedIn={signedIn} />
                <AccountControls signedIn={signedIn} />
              </div>
            } />
            {guestThreadToClaim && <ClaimGuestBattle threadId={guestThreadToClaim} />}
            <main className="relative min-h-0 flex-1 overflow-y-auto">
              {children}
            </main>
          </div>
        </div>
      </div>
    </GuestVoteProvider>
  );
}
