import { prisma } from "@/lib/db";
import {
  ARENA_INITIAL_RATING,
  ARENA_RANKED_BATTLE_MINIMUM,
  calculateBattleChanges,
  mergeMetricAverage,
} from "./arena-math";

export { ARENA_INITIAL_RATING, ARENA_K_FACTOR, ARENA_RANKED_BATTLE_MINIMUM, calculateEloChange } from "./arena-math";

export type Confidence = "Low" | "Medium" | "High";

export type ArenaModelStats = {
  modelId: string;
  modelName: string;
  rating: number;
  rank: number | null;
  provisional: boolean;
  confidence: Confidence;
  winRate: number | null;
  wins: number;
  losses: number;
  battles: number;
  votes: number;
  completedResponses: number;
  avgTimeToFirstToken: number | null;
  avgTokensPerSecond: number | null;
  avgInputTokens: number | null;
  avgOutputTokens: number | null;
  avgTotalTokens: number | null;
  avgCostUsd: number | null;
  isFree: boolean;
};

export type HeadToHeadStats = {
  modelA: ArenaModelStats;
  modelB: ArenaModelStats;
  battles: number;
  modelAWins: number;
  modelBWins: number;
  modelAWinRate: number | null;
  modelBWinRate: number | null;
  recentModelAWinRate: number | null;
  recentBattleCount: number;
};

type MutableStats = Omit<ArenaModelStats, "rating" | "rank" | "provisional" | "confidence" | "winRate"> & {
  rating: number;
};

function confidenceFor(battles: number): Confidence {
  if (battles < ARENA_RANKED_BATTLE_MINIMUM) return "Low";
  if (battles < 100) return "Medium";
  return "High";
}

function emptyModelStats(modelId: string, modelName: string, isFree = false): ArenaModelStats {
  return {
    modelId,
    modelName,
    rating: ARENA_INITIAL_RATING,
    rank: null,
    provisional: true,
    confidence: "Low",
    winRate: null,
    wins: 0,
    losses: 0,
    battles: 0,
    votes: 0,
    completedResponses: 0,
    avgTimeToFirstToken: null,
    avgTokensPerSecond: null,
    avgInputTokens: null,
    avgOutputTokens: null,
    avgTotalTokens: null,
    avgCostUsd: null,
    isFree,
  };
}

function roundNullable(value: number | null | undefined, digits = 0): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

async function buildArenaStats(scopeUserId: string | null) {
  const performanceScope = { isImported: false, thread: scopeUserId ? { userId: scopeUserId } : undefined };
  const metrics = {
    timeToFirstToken: true,
    tokensPerSecond: true,
    inputTokens: true,
    outputTokens: true,
    totalTokens: true,
    costUsd: true,
  } as const;

  const [performanceRows, votes] = await Promise.all([
    prisma.modelResponse.groupBy({
      by: ["modelId", "modelNameSnapshot"],
      where: { status: "complete", turn: performanceScope },
      _count: { _all: true, ...metrics },
      _avg: metrics,
      orderBy: [{ _max: { createdAt: "asc" } }, { modelNameSnapshot: "asc" }],
    }),
    prisma.vote.findMany({
      where: { userId: scopeUserId ?? undefined, turn: { isImported: false } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        createdAt: true,
        winnerModelId: true,
        participantModelIds: true,
        turn: {
          select: {
            responses: {
              where: { status: "complete" },
              orderBy: { modelId: "asc" },
              select: { modelId: true, modelNameSnapshot: true },
            },
          },
        },
      },
    }),
  ]);

  const stats = new Map<string, MutableStats>();
  const ensureStats = (modelId: string, modelName: string): MutableStats => {
    const current = stats.get(modelId);
    if (current) return current;
    const created: MutableStats = {
      modelId,
      modelName,
      rating: ARENA_INITIAL_RATING,
      wins: 0,
      losses: 0,
      battles: 0,
      votes: 0,
      completedResponses: 0,
      avgTimeToFirstToken: null,
      avgTokensPerSecond: null,
      avgInputTokens: null,
      avgOutputTokens: null,
      avgTotalTokens: null,
      avgCostUsd: null,
      isFree: false,
    };
    stats.set(modelId, created);
    return created;
  };

  const metricCounts = new Map<string, Map<keyof typeof metrics, number>>();
  for (const row of performanceRows) {
    const target = ensureStats(row.modelId, row.modelNameSnapshot);
    const counts = metricCounts.get(row.modelId) ?? new Map();
    const mergeAverage = (current: number | null, metric: keyof typeof metrics) => {
      const previousCount = counts.get(metric) ?? 0;
      const incomingCount = row._count[metric];
      counts.set(metric, previousCount + incomingCount);
      return mergeMetricAverage(current, previousCount, row._avg[metric], incomingCount);
    };

    target.modelName = row.modelNameSnapshot;
    target.completedResponses += row._count._all;
    target.avgTimeToFirstToken = mergeAverage(target.avgTimeToFirstToken, "timeToFirstToken");
    target.avgTokensPerSecond = mergeAverage(target.avgTokensPerSecond, "tokensPerSecond");
    target.avgInputTokens = mergeAverage(target.avgInputTokens, "inputTokens");
    target.avgOutputTokens = mergeAverage(target.avgOutputTokens, "outputTokens");
    target.avgTotalTokens = mergeAverage(target.avgTotalTokens, "totalTokens");
    target.avgCostUsd = mergeAverage(target.avgCostUsd, "costUsd");
    metricCounts.set(row.modelId, counts);
  }

  const validVotes: Array<{
    id: string;
    createdAt: Date;
    winnerModelId: string;
    participantIds: string[];
  }> = [];

  for (const vote of votes) {
    const savedParticipants = new Set(vote.participantModelIds);
    const participants = vote.turn.responses.filter((response) => savedParticipants.has(response.modelId));
    const winner = participants.find((response) => response.modelId === vote.winnerModelId);
    if (!winner || participants.length < 2) continue;

    const winnerStats = ensureStats(winner.modelId, winner.modelNameSnapshot);
    const losers = participants.filter((response) => response.modelId !== winner.modelId)
      .map((response) => ensureStats(response.modelId, response.modelNameSnapshot));
    const changes = calculateBattleChanges(winnerStats.rating, losers.map((loser) => loser.rating));

    winnerStats.wins += 1;
    winnerStats.battles += 1;
    winnerStats.votes += 1;

    losers.forEach((loserStats, index) => {
      loserStats.losses += 1;
      loserStats.battles += 1;
      loserStats.votes += 1;

      winnerStats.rating += changes[index];
      loserStats.rating -= changes[index];
    });

    validVotes.push({
      id: vote.id,
      createdAt: vote.createdAt,
      winnerModelId: vote.winnerModelId,
      participantIds: participants.map((response) => response.modelId),
    });
  }

  const rows: ArenaModelStats[] = Array.from(stats.values()).map((row) => ({
    ...row,
    rating: Math.round(row.rating),
    rank: null,
    provisional: row.battles < ARENA_RANKED_BATTLE_MINIMUM,
    confidence: confidenceFor(row.battles),
    winRate: row.battles > 0 ? row.wins / row.battles : null,
    avgTimeToFirstToken: roundNullable(row.avgTimeToFirstToken),
    avgTokensPerSecond: roundNullable(row.avgTokensPerSecond, 1),
    avgInputTokens: roundNullable(row.avgInputTokens),
    avgOutputTokens: roundNullable(row.avgOutputTokens),
    avgTotalTokens: roundNullable(row.avgTotalTokens),
    avgCostUsd: roundNullable(row.avgCostUsd, 10),
    isFree: row.isFree,
  }));

  rows.sort((a, b) => {
    if (a.provisional !== b.provisional) return a.provisional ? 1 : -1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    if (b.battles !== a.battles) return b.battles - a.battles;
    return a.modelName.localeCompare(b.modelName);
  });

  let rank = 0;
  for (const row of rows) {
    if (!row.provisional) row.rank = ++rank;
  }

  return { rows, validVotes };
}

export async function getLeaderboardStandings(scopeUserId: string | null): Promise<ArenaModelStats[]> {
  return (await buildArenaStats(scopeUserId)).rows;
}

export async function getHeadToHeadStats(
  modelAId: string,
  modelBId: string,
  scopeUserId: string | null = null,
  modelNames?: { modelA: string; modelB: string; modelAIsFree?: boolean; modelBIsFree?: boolean },
): Promise<HeadToHeadStats | null> {
  if (!modelAId || !modelBId || modelAId === modelBId) return null;

  const { rows, validVotes } = await buildArenaStats(scopeUserId);
  const modelA = rows.find((row) => row.modelId === modelAId) ??
    (modelNames ? emptyModelStats(modelAId, modelNames.modelA, modelNames.modelAIsFree) : null);
  const modelB = rows.find((row) => row.modelId === modelBId) ??
    (modelNames ? emptyModelStats(modelBId, modelNames.modelB, modelNames.modelBIsFree) : null);
  if (!modelA || !modelB) return null;

  // The catalog is the source of truth for whether a model is free; a DB row
  // resolved above defaults to `false` and must be corrected here so that
  // "Free" vs "$0.00" rendering stays consistent across the app.
  if (modelNames?.modelAIsFree != null) modelA.isFree = modelNames.modelAIsFree;
  if (modelNames?.modelBIsFree != null) modelB.isFree = modelNames.modelBIsFree;

  const directOutcomes = validVotes.filter(
    (vote) =>
      vote.participantIds.includes(modelAId) &&
      vote.participantIds.includes(modelBId) &&
      (vote.winnerModelId === modelAId || vote.winnerModelId === modelBId),
  );
  const modelAWins = directOutcomes.filter((vote) => vote.winnerModelId === modelAId).length;
  const modelBWins = directOutcomes.length - modelAWins;
  const recent = directOutcomes.slice(-20);
  const recentModelAWins = recent.filter((vote) => vote.winnerModelId === modelAId).length;

  return {
    modelA,
    modelB,
    battles: directOutcomes.length,
    modelAWins,
    modelBWins,
    modelAWinRate: directOutcomes.length > 0 ? modelAWins / directOutcomes.length : null,
    modelBWinRate: directOutcomes.length > 0 ? modelBWins / directOutcomes.length : null,
    recentModelAWinRate: recent.length > 0 ? recentModelAWins / recent.length : null,
    recentBattleCount: recent.length,
  };
}
