export const ARENA_INITIAL_RATING = 1000;
export const ARENA_K_FACTOR = 32;
export const ARENA_RANKED_BATTLE_MINIMUM = 20;

export function calculateEloChange(ratingA: number, ratingB: number, scoreA: number, k = ARENA_K_FACTOR) {
  const expectedA = 1 / (1 + 10 ** ((ratingB - ratingA) / 400));
  return k * (scoreA - expectedA);
}

export function calculateBattleChanges(winnerRating: number, loserRatings: number[]) {
  const k = ARENA_K_FACTOR / loserRatings.length;
  return loserRatings.map((rating) => calculateEloChange(winnerRating, rating, 1, k));
}

export function mergeMetricAverage(
  previous: number | null,
  previousCount: number,
  incoming: number | null,
  incomingCount: number,
) {
  if (incoming == null || incomingCount === 0) return previous;
  if (previous == null || previousCount === 0) return incoming;
  return (previous * previousCount + incoming * incomingCount) / (previousCount + incomingCount);
}
