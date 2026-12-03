import assert from "node:assert/strict";
import test from "node:test";
import { APICallError } from "ai";
import { buildModelMessages } from "../features/arena/model-messages";
import { calculateBattleChanges, mergeMetricAverage } from "../features/statistics/arena-math";
import { canReadBattle, ownsBattle } from "../lib/arena-access";
import {
  GenerationFailure,
  OPENROUTER_KEY_NAMES,
  openRouterKeys,
  withOpenRouterKeys,
} from "../lib/infrastructure/openrouter-failover";

const env = Object.fromEntries(OPENROUTER_KEY_NAMES.map((name, index) => [name, `fixture-${index}`]));
const keys = openRouterKeys(env);

function apiError(statusCode: number, responseHeaders?: Record<string, string>) {
  return new APICallError({
    statusCode,
    url: "https://openrouter.invalid",
    message: "Fixture error",
    requestBodyValues: {},
    responseHeaders,
  });
}

test("key slots advance on invalid credentials and keep their configured order", async () => {
  const attempted: number[] = [];
  const result = await withOpenRouterKeys({
    keys,
    signal: new AbortController().signal,
    hasOutput: () => false,
    attempt: async (key) => {
      attempted.push(key.slot);
      if (key.slot < 3) throw apiError(401);
      return "answer";
    },
  });
  assert.equal(result, "answer");
  assert.deepEqual(attempted, [1, 2, 3]);
  assert.deepEqual(
    openRouterKeys({ ...env, OPENROUTER_API_KEY_2: " ", OPENROUTER_API_KEY_4: env.OPENROUTER_API_KEY_3 })
      .map((key) => key.slot),
    [1, 3, 5],
  );
});

test("five invalid keys produce one credential failure without revealing a secret", async () => {
  const attempted: number[] = [];
  await assert.rejects(withOpenRouterKeys({
    keys,
    signal: new AbortController().signal,
    hasOutput: () => false,
    attempt: async (key) => {
      attempted.push(key.slot);
      throw apiError(401);
    },
  }), { message: "credentials" });
  assert.deepEqual(attempted, [1, 2, 3, 4, 5]);
});

test("shared limits, policy blocks and interruptions after text make zero backup calls", async () => {
  for (const [status, hasOutput, code] of [[429, false, "rate_limit"], [403, false, "blocked"], [401, true, "credentials"]] as const) {
    const attempted: number[] = [];
    await assert.rejects(withOpenRouterKeys({
      keys,
      signal: new AbortController().signal,
      hasOutput: () => hasOutput,
      attempt: async (key) => {
        attempted.push(key.slot);
        throw apiError(status, { "retry-after": "10" });
      },
    }), (error) => {
      assert.ok(error instanceof GenerationFailure);
      assert.equal(error.code, code);
      if (status === 429) {
        assert.equal(error.scope, "account");
        assert.ok(error.retryAt && error.retryAt.getTime() > Date.now());
      }
      return true;
    });
    assert.deepEqual(attempted, [1]);
  }
});

test("equal losers receive equal Elo penalties and missing measurements do not add weight", () => {
  assert.deepEqual(calculateBattleChanges(1000, [1000, 1000]), [8, 8]);
  assert.deepEqual(calculateBattleChanges(1000, [1000]), [16]);
  assert.equal(mergeMetricAverage(100, 1, null, 0), 100);
  assert.equal(mergeMetricAverage(100, 1, 300, 10), 3100 / 11);
});

test("a public link grants read access and guest ownership requires the browser cookie", () => {
  const guest = { userId: null, browserHash: "guest" };
  const stranger = { userId: null, browserHash: "stranger" };
  const privateBattle = { userId: null, isPublic: false, guestTrial: { browserHash: "guest" } };
  const publicBattle = { ...privateBattle, isPublic: true };
  assert.equal(canReadBattle(stranger, privateBattle), false);
  assert.equal(canReadBattle(stranger, publicBattle), true);
  assert.equal(ownsBattle(stranger, publicBattle), false);
  assert.equal(ownsBattle(guest, privateBattle), true);
  assert.equal(ownsBattle(guest, { ...privateBattle, userId: "account" }), false);
  assert.equal(ownsBattle(guest, { ...privateBattle, guestTrial: null }), false);
});

test("provider messages use only the selected model's stored completed dialogue", () => {
  assert.deepEqual(buildModelMessages([
    { prompt: "Earlier", responses: [
      { modelId: "a", status: "complete", text: "A's reply" },
      { modelId: "b", status: "complete", text: "B's reply" },
    ] },
    { prompt: "Interrupted", responses: [{ modelId: "a", status: "failed", text: "A fragment" }] },
  ], "a", "Next"), [
    { role: "user", content: "Earlier" },
    { role: "assistant", content: "A's reply" },
    { role: "user", content: "Next" },
  ]);
});
