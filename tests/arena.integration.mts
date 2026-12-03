import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { guestSecretHash, newGuestSecret } from "../lib/arena-guest";

const databaseUrl = process.env.ARENA_TEST_DATABASE_URL;
if (!databaseUrl) throw new Error("Set ARENA_TEST_DATABASE_URL to a disposable, migrated PostgreSQL database.");
process.env.DATABASE_URL = databaseUrl;

const { prisma } = await import("../lib/db");
const {
  addBattleTurn,
  claimGuestBattle,
  claimResponse,
  createBattle,
  expireStaleResponses,
  finishResponse,
  recordBattleVote,
  retryBattleResponse,
} = await import("../lib/arena-battles");
const { getLeaderboardStandings } = await import("../features/statistics/arena-statistics");

const label = `fixture-${randomUUID()}`;
const modelIds = ["a", "b", "c"].map((id) => `${label}/${id}`);
const models = modelIds.map((id) => ({ id, name: id }));
const browserHashes: string[] = [];

function randomBrowser() {
  const hash = guestSecretHash(newGuestSecret());
  assert.ok(hash);
  browserHashes.push(hash);
  return hash;
}

after(async () => {
  await prisma.guestTrial.deleteMany({ where: { browserHash: { in: browserHashes } } });
  await prisma.thread.deleteMany({ where: { title: { startsWith: label } } });
  await prisma.user.deleteMany({ where: { clerkId: { startsWith: label } } });
  await prisma.$disconnect();
});

test("guest trial is unique, answers settle once, and sign-in preserves the vote", async () => {
  const browserHash = randomBrowser();
  const guest = { userId: null, browserHash };
  const trials = await Promise.all([
    createBattle(`${label} guest`, models, { browserHash }),
    createBattle(`${label} duplicate`, models, { browserHash }),
  ]);
  assert.equal(trials.filter((trial) => trial.ok).length, 1);
  const trial = trials.find((item) => item.ok);
  assert.ok(trial?.ok);
  const { threadId, turnId, voteToken } = trial.data;
  assert.ok(voteToken);
  assert.equal(await prisma.thread.count({ where: { title: { startsWith: label } } }), 1);
  assert.equal((await prisma.thread.findUniqueOrThrow({ where: { id: threadId } })).isPublic, false);

  const responses = await prisma.modelResponse.findMany({ where: { turnId }, orderBy: { modelId: "asc" } });
  const [a, b, c] = responses;
  const attempts = await Promise.all([claimResponse(a.id), claimResponse(a.id)]);
  assert.equal(attempts.filter(Boolean).length, 1);
  const attemptA = attempts.find(Boolean);
  const attemptB = await claimResponse(b.id);
  assert.ok(attemptA && attemptB);
  await finishResponse(a.id, attemptA, { status: "complete", text: "First", timeToFirstToken: 100 });
  await finishResponse(b.id, attemptB, { status: "complete", text: "Second" });
  assert.deepEqual(await recordBattleVote(turnId, a.id, guest, voteToken), {
    ok: false, error: "Wait for every model to finish before voting.",
  });
  const attemptC = await claimResponse(c.id);
  assert.ok(attemptC);
  await finishResponse(c.id, attemptC, { status: "failed", failureCode: "timeout" });

  assert.equal(await claimResponse(a.id), null);
  assert.deepEqual(await recordBattleVote(turnId, a.id, guest), { ok: false, error: "Sign in to vote" });
  assert.equal((await recordBattleVote(turnId, a.id, { userId: null, browserHash: randomBrowser() }, voteToken)).ok, false);
  const votes = await Promise.all([
    recordBattleVote(turnId, a.id, guest, voteToken),
    recordBattleVote(turnId, b.id, guest, voteToken),
  ]);
  assert.equal(votes.filter((vote) => vote.ok).length, 1);
  const storedVote = await prisma.vote.findUniqueOrThrow({ where: { turnId } });
  assert.equal(storedVote.userId, null);
  assert.deepEqual(storedVote.participantModelIds, modelIds.slice(0, 2));
  assert.equal((await getLeaderboardStandings(null)).find((row) => row.modelId === a.modelId)?.battles, 1);

  const account = await prisma.user.create({ data: { clerkId: `${label}-owner` } });
  const visitor = await prisma.user.create({ data: { clerkId: `${label}-visitor` } });
  assert.equal(await claimGuestBattle(threadId, randomBrowser(), visitor.id), false);
  assert.equal(await claimGuestBattle(threadId, browserHash, account.id), true);
  assert.equal(await claimGuestBattle(threadId, browserHash, account.id), true);
  const claimedVote = await prisma.vote.findUniqueOrThrow({ where: { turnId } });
  assert.equal(claimedVote.id, storedVote.id);
  assert.equal(claimedVote.userId, account.id);
  assert.equal((await retryBattleResponse(c.id, account.id)).ok, false);
  assert.equal((await addBattleTurn(threadId, "Private follow-up", models, visitor.id)).ok, false);

  await prisma.thread.update({ where: { id: threadId }, data: { isPublic: true } });
  const fork = await addBattleTurn(threadId, "Shared follow-up", models, visitor.id);
  assert.ok(fork.ok && fork.data.threadId !== threadId);
  assert.equal(await prisma.turn.count({ where: { threadId: fork.data.threadId, isImported: true } }), 1);
  const scoped = await getLeaderboardStandings(account.id);
  assert.equal(scoped.find((row) => row.modelId === a.modelId)?.battles, 1);
  assert.equal((await getLeaderboardStandings(null)).find((row) => row.modelId === a.modelId)?.completedResponses, 1);

  const sharedVote = await createBattle(`${label} shared`, models.slice(0, 2), { userId: account.id });
  assert.ok(sharedVote.ok);
  await prisma.thread.update({ where: { id: sharedVote.data.threadId }, data: { isPublic: true } });
  await prisma.modelResponse.updateMany({ where: { turnId: sharedVote.data.turnId }, data: { status: "complete" } });
  const pick = await prisma.modelResponse.findFirstOrThrow({ where: { turnId: sharedVote.data.turnId, modelId: a.modelId } });
  assert.equal((await recordBattleVote(sharedVote.data.turnId, pick.id, { userId: visitor.id, browserHash: null })).ok, true);
  assert.equal((await getLeaderboardStandings(visitor.id)).find((row) => row.modelId === a.modelId)?.wins, 1);
  assert.equal((await getLeaderboardStandings(account.id)).find((row) => row.modelId === a.modelId)?.battles, 1);
});

test("an expired attempt can be retried and its late completion is discarded", async () => {
  const user = await prisma.user.create({ data: { clerkId: `${label}-retry` } });
  const created = await createBattle(`${label} retry`, models, { userId: user.id });
  assert.ok(created.ok);
  const { threadId, turnId } = created.data;
  const response = await prisma.modelResponse.findFirstOrThrow({ where: { turnId } });
  const first = await claimResponse(response.id);
  assert.ok(first);
  await prisma.modelResponse.update({ where: { id: response.id }, data: { startedAt: new Date(0) } });
  assert.equal((await expireStaleResponses(threadId)).count, 1);
  assert.equal((await retryBattleResponse(response.id, user.id)).ok, true);
  const second = await claimResponse(response.id);
  assert.ok(second);
  assert.notEqual(first, second);
  assert.equal((await finishResponse(response.id, first, { status: "complete", text: "Old" })).count, 0);
  assert.equal((await finishResponse(response.id, second, { status: "complete", text: "New" })).count, 1);
});
