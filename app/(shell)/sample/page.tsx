import type { Metadata } from "next";
import Link from "next/link";
import { ModelResponseCard } from "@/features/arena/components/model-response-card";

export const metadata: Metadata = { title: "Sample battle" };

const prompt = "Why can two requests oversell the last item in stock? Explain how a database transaction can prevent it.";

export default function SampleBattlePage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="font-serif text-4xl">Sample battle</h1>
      <p className="mt-2 text-sm text-muted-foreground">Example answers and timings from a simulated battle.</p>
      <p className="my-6 rounded-xl border border-border bg-secondary/60 px-4 py-3 text-sm">{prompt}</p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <ModelResponseCard
          modelName="Model A"
          status="complete"
          text={"Both requests can read a stock count of 1 before either updates it. Each sees enough stock and accepts an order.\n\nUse one conditional update inside the same transaction as the order. Decrement only if stock is greater than zero, and accept the order only when a row was updated. The second request sees no available stock."}
          timeToFirstToken={410} tokensPerSecond={32.4} inputTokens={25} outputTokens={78} totalTokens={103}
          estimatedCost={0} isFree isWinner
        />
        <ModelResponseCard
          modelName="Model B"
          status="complete"
          text={"A sale has a read and a write. If separate requests interleave those operations, both can see the same item. Lock the inventory row with `SELECT … FOR UPDATE`, check the stock, and write the order in that transaction. The other transaction waits for the lock."}
          timeToFirstToken={720} tokensPerSecond={27.8} inputTokens={25} outputTokens={70} totalTokens={95}
          estimatedCost={0} isFree
        />
        <ModelResponseCard modelName="Model C" status="failed" errorCode="interrupted" />
      </div>
      <p className="mt-5 text-sm text-muted-foreground">The two completed answers were eligible for the vote. Model A won the sample vote.</p>
      <Link href="/" className="mt-6 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
        Start a battle
      </Link>
    </div>
  );
}
