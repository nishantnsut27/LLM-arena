export type BattleViewer = {
  userId: string | null;
  browserHash: string | null;
};

export type BattleAccess = {
  userId: string | null;
  isPublic: boolean;
  guestTrial: { browserHash: string } | null;
};

export function ownsBattle(viewer: BattleViewer, battle: BattleAccess): boolean {
  if (battle.userId) return battle.userId === viewer.userId;
  return viewer.browserHash !== null && battle.guestTrial?.browserHash === viewer.browserHash;
}

export function canReadBattle(viewer: BattleViewer, battle: BattleAccess): boolean {
  return battle.isPublic || ownsBattle(viewer, battle);
}
