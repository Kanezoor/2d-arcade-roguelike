/**
 * Resolves the gameplay target represented by a Matter sprite when it overlaps
 * an environmental contact hazard. Kept Phaser-independent for focused tests.
 */
export function resolveEnvironmentalHazardTarget(targetSprite, player = null) {
  if (!targetSprite) return null;
  if (targetSprite === player?.sprite) return { kind: "player", target: player };
  if (targetSprite.trainingDummy) {
    return { kind: "trainingDummy", target: targetSprite.trainingDummy };
  }
  if (targetSprite.enemy || targetSprite.boss) {
    return { kind: "enemy", target: targetSprite.enemy ?? targetSprite.boss };
  }
  return null;
}
