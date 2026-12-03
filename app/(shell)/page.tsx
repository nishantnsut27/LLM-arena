import Link from "next/link";
import { ArenaComposer } from "@/features/arena/components/arena-composer";
import { guestTrial } from "@/lib/arena-battles";
import { getArenaViewer } from "@/lib/arena-viewer";
import { getFreeModels } from "@/lib/infrastructure/model-catalog";

export default async function ArenaPage() {
  const [catalog, viewer] = await Promise.all([getFreeModels(), getArenaViewer()]);
  const trial = viewer.clerkId ? null : await guestTrial(viewer.browserHash);

  return (
    <div className="flex flex-col min-h-full">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-6 py-12 text-center sm:py-20">
        <h1 className="mb-4 font-serif text-4xl leading-tight md:text-5xl">Ask three models at once</h1>
        <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          Send one prompt and compare answers, speed, and token usage side by side.
        </p>
        <Link href="/sample" className="mt-5 text-sm font-medium text-primary underline underline-offset-4">
          View a sample battle
        </Link>
      </div>
      <div className="sticky bottom-0 w-full bg-background/95 px-4 pb-4 pt-2 backdrop-blur-sm sm:px-6">
        <div className="mx-auto max-w-4xl">
          <ArenaComposer
            catalog={catalog}
            requiresSignIn={!!trial}
            resumeThreadId={trial?.thread?.userId === null ? trial.threadId ?? undefined : undefined}
          />
          {!viewer.clerkId && !trial && (
            <p className="mt-3 text-center text-xs text-muted-foreground">
              Try one prompt and vote as a guest.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
