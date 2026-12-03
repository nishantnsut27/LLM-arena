import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { Client } from "pg";

const baseline = "00000000000000_baseline";
const archivedMigration = "20260908120000_arena_integrity_indexes";
const require = createRequire(import.meta.url);

test("baselining a populated legacy database preserves links, answers, and standings", async () => {
  const databaseUrl = process.env.ARENA_UPGRADE_TEST_DATABASE_URL;
  assert.ok(databaseUrl, "Set ARENA_UPGRADE_TEST_DATABASE_URL to an empty, disposable PostgreSQL database.");

  const sql = new Client({ connectionString: databaseUrl });
  await sql.connect();
  try {
    const { rows: tables } = await sql.query(`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
    `);
    assert.deepEqual(tables, [], "The upgrade fixture needs an empty database");
    const legacySchema = readFileSync(`prisma/migrations/${baseline}/migration.sql`, "utf8");
    const archivedSql = readFileSync(`prisma/migration-history/${archivedMigration}/migration.sql`);
    await sql.query("BEGIN");
    await sql.query(legacySchema);
    await sql.query(`
      CREATE TABLE "_prisma_migrations" (
        id VARCHAR(36) PRIMARY KEY,
        checksum VARCHAR(64) NOT NULL,
        finished_at TIMESTAMPTZ,
        migration_name VARCHAR(255) NOT NULL,
        logs TEXT,
        rolled_back_at TIMESTAMPTZ,
        started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        applied_steps_count INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO "User" (id, "clerkId", "updatedAt")
      VALUES ('owner', 'clerk-owner', now()), ('voter', 'clerk-voter', now());
      INSERT INTO "Thread" (id, "userId", "updatedAt") VALUES ('legacy-thread', 'owner', now());
      INSERT INTO "Turn" (id, "threadId", prompt) VALUES ('legacy-turn', 'legacy-thread', 'Saved prompt');
      INSERT INTO "ModelResponse" (id, "turnId", "modelId", "modelNameSnapshot", status, text, "timeToFirstToken")
      VALUES
        ('legacy-a', 'legacy-turn', 'model-a', 'Model A', 'complete', 'Saved answer A', 120),
        ('legacy-b', 'legacy-turn', 'model-b', 'Model B', 'complete', 'Saved answer B', null),
        ('legacy-c', 'legacy-turn', 'model-c', 'Model C', 'streaming', null, null);
      INSERT INTO "Vote" (id, "turnId", "userId", "winnerModelId")
      VALUES ('legacy-vote', 'legacy-turn', 'voter', 'model-a');
    `);
    await sql.query(
      `INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, applied_steps_count)
       VALUES ($1, $2, now(), $3, 1)`,
      [randomUUID(), createHash("sha256").update(archivedSql).digest("hex"), archivedMigration],
    );
    await sql.query("COMMIT");

    const prismaCli = require.resolve("prisma/build/index.js");
    const runPrisma = (...args: string[]) => execFileSync(process.execPath, [prismaCli, "migrate", ...args], {
      env: { ...process.env, DATABASE_URL: databaseUrl, DIRECT_DATABASE_URL: databaseUrl },
      stdio: "inherit",
    });
    runPrisma("resolve", "--applied", baseline);
    runPrisma("deploy");
    runPrisma("deploy");

    process.env.DATABASE_URL = databaseUrl;
    const { prisma } = await import("../lib/db");
    const { getLeaderboardStandings } = await import("../features/statistics/arena-statistics");
    try {
      const thread = await prisma.thread.findUniqueOrThrow({
        where: { id: "legacy-thread" },
        include: { turns: { include: { responses: { orderBy: { id: "asc" } }, vote: true } } },
      });
      assert.equal(thread.isPublic, true);
      assert.equal((await prisma.thread.create({ data: {} })).isPublic, false);
      const [turn] = thread.turns;
      assert.equal(turn.prompt, "Saved prompt");
      assert.deepEqual(turn.responses.map(({ status, text }) => [status, text]), [
        ["complete", "Saved answer A"],
        ["complete", "Saved answer B"],
        ["failed", null],
      ]);
      assert.equal(turn.vote?.id, "legacy-vote");
      assert.equal(turn.vote?.userId, "voter");
      assert.deepEqual(turn.vote?.participantModelIds, ["model-a", "model-b"]);
      assert.equal(await prisma.vote.count(), 1);

      const global = await getLeaderboardStandings(null);
      assert.deepEqual(global.map(({ modelId, wins, losses, avgTimeToFirstToken }) =>
        [modelId, wins, losses, avgTimeToFirstToken]), [
        ["model-a", 1, 0, 120],
        ["model-b", 0, 1, null],
      ]);
      assert.equal((await getLeaderboardStandings("voter")).find((row) => row.modelId === "model-a")?.wins, 1);
      assert.equal((await getLeaderboardStandings("owner")).find((row) => row.modelId === "model-a")?.wins, 0);
      const { rows: migrations } = await sql.query(
        'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY migration_name',
      );
      assert.deepEqual(migrations.map((row) => row.migration_name), [
        baseline, archivedMigration, "20261203000000_arena_reliability",
      ]);
    } finally {
      await prisma.$disconnect();
    }
  } finally {
    await sql.end();
  }
});
