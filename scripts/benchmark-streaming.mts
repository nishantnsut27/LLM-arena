import { setTimeout } from "node:timers/promises";
import { performance } from "node:perf_hooks";

const fixtures = [
  { name: "Model A", firstChunkMs: 120, nextChunkMs: 180 },
  { name: "Model B", firstChunkMs: 240, nextChunkMs: 260 },
  { name: "Model C", firstChunkMs: 360, nextChunkMs: 340 },
];

async function* stub(fixture: (typeof fixtures)[number]) {
  await setTimeout(fixture.firstChunkMs);
  yield fixture.name;
  await setTimeout(fixture.nextChunkMs);
  yield " completed";
}

async function consume(fixture: (typeof fixtures)[number]) {
  let answer = "";
  for await (const chunk of stub(fixture)) answer += chunk;
  return answer;
}

function median(samples: number[]) {
  return [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)];
}

async function run() {
  const serial: number[] = [];
  const parallel: number[] = [];
  for (let run = 0; run < 5; run++) {
    const serialStarted = performance.now();
    const serialAnswers = [];
    for (const model of fixtures) serialAnswers.push(await consume(model));
    serial.push(performance.now() - serialStarted);

    const parallelStarted = performance.now();
    const parallelAnswers = await Promise.all(fixtures.map(consume));
    parallel.push(performance.now() - parallelStarted);
    if (serialAnswers.some((answer, index) => answer !== parallelAnswers[index])) {
      throw new Error("The two runs produced different fixture answers.");
    }
  }
  console.log("Controlled provider stub, five runs each, time until every answer finishes.");
  console.table([
    { mode: "serial", medianMs: Math.round(median(serial)) },
    { mode: "parallel", medianMs: Math.round(median(parallel)) },
  ]);
}

void run().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
