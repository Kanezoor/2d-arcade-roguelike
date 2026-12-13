import { isPointInsideRoom } from "../world/RoomGeometry.js";

const DEFAULT_PROFILES = Object.freeze({
  none: Object.freeze({ mode: "none" }),
  flee: Object.freeze({
    mode: "flee",
    durationMs: 880,
    cooldownMs: 5200,
    speedMultiplier: 1.55,
    escapeDistance: 104,
    actorRadius: 15,
    roomPadding: 32,
    indicatorLabel: "FLEEING",
  }),
  reposition: Object.freeze({
    mode: "reposition",
    durationMs: 520,
    cooldownMs: 3900,
    speedMultiplier: 1.85,
    escapeDistance: 70,
    actorRadius: 14,
    roomPadding: 30,
    indicatorLabel: "DODGING",
  }),
  extinguish: Object.freeze({
    mode: "extinguish",
    durationMs: 1120,
    cooldownMs: 6500,
    stacksToRemove: 1,
    indicatorLabel: "EXTINGUISHING",
  }),
});

const ENEMY_TYPE_REACTIONS = Object.freeze({
  blue: "flee",
  ranged: "flee",
  summoner: "flee",
  skirmisher: "reposition",
  brute: "extinguish",
  guardian: "none",
  charger: "none",
});

const ANGLE_OFFSETS = [0, -28, 28, -58, 58, -92, 92, -132, 132, 180];
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;

export function resolveEnemyBurnReactionProfileId(enemyType, explicitId = null, isSummoned = false) {
  if (typeof explicitId === "string" && explicitId.trim()) return explicitId.trim().toLowerCase();
  if (isSummoned) return "none";
  return ENEMY_TYPE_REACTIONS[String(enemyType ?? "blue").trim().toLowerCase()] ?? "none";
}

export function resolveEnemyBurnReactionProfile(profileId, overrides = {}) {
  const base = DEFAULT_PROFILES[String(profileId ?? "none").trim().toLowerCase()] ?? DEFAULT_PROFILES.none;
  const merged = { ...base, ...(overrides && typeof overrides === "object" ? overrides : {}) };
  return {
    ...merged,
    mode: ["none", "flee", "reposition", "extinguish"].includes(merged.mode) ? merged.mode : "none",
    durationMs: Math.max(0, finite(merged.durationMs, base.durationMs ?? 0)),
    cooldownMs: Math.max(0, finite(merged.cooldownMs, base.cooldownMs ?? 0)),
    speedMultiplier: Math.max(0.1, finite(merged.speedMultiplier, base.speedMultiplier ?? 1)),
    escapeDistance: Math.max(24, finite(merged.escapeDistance, base.escapeDistance ?? 72)),
    actorRadius: Math.max(4, finite(merged.actorRadius, base.actorRadius ?? 15)),
    roomPadding: Math.max(0, finite(merged.roomPadding, base.roomPadding ?? 30)),
    stacksToRemove: Math.max(1, Math.floor(finite(merged.stacksToRemove, base.stacksToRemove ?? 1))),
  };
}

function isCommittedAttack(enemy) {
  if (enemy.behavior === "charger" && ["telegraph", "charge", "chargeRecovery"].includes(enemy.state)) return true;
  if (enemy.behavior === "skirmisher" && ["windup", "lunge"].includes(enemy.skirmisherAI?.phase)) return true;
  if (enemy.behavior === "summoner" && enemy.summonerAI?.phase === "windup") return true;
  if (enemy.state === "burst" || enemy.coverAIState === "firing") return true;
  return false;
}

function isAliveEnemy(enemy) {
  return Boolean(enemy && !enemy.isDead && enemy.sprite && enemy.sprite.active !== false && !enemy.isSummoned && !enemy.isBoss && !enemy.sprite.boss);
}

function pathIsClear(environment, start, end, profile) {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const steps = Math.max(2, Math.ceil(length / 22));
  for (let index = 1; index <= steps; index++) {
    const t = index / steps;
    const x = start.x + (end.x - start.x) * t;
    const y = start.y + (end.y - start.y) * t;
    if (typeof environment?.isPositionClear === "function" && !environment.isPositionClear(x, y, profile.actorRadius)) {
      return false;
    }
  }
  return true;
}

function chooseReactionTarget(enemy, scene, profile) {
  const player = scene?.player?.sprite;
  if (!player || !Number.isFinite(player.x) || !Number.isFinite(player.y)) return null;

  const origin = { x: enemy.sprite.x, y: enemy.sprite.y };
  const baseAngle = Math.atan2(origin.y - player.y, origin.x - player.x);
  const side = stableSide(enemy);
  const offsets = profile.mode === "reposition"
    ? [90 * side, 65 * side, 115 * side, -90 * side, -65 * side, -115 * side, 0, 180]
    : ANGLE_OFFSETS;
  const room = scene?.roomManager?.currentRoomData;
  const environment = scene?.roomManager?.roomEnvironment;
  const candidates = [];

  for (const offset of offsets) {
    for (const scale of [1, 1.2]) {
      const angle = baseAngle + offset * Math.PI / 180;
      const target = {
        x: origin.x + Math.cos(angle) * profile.escapeDistance * scale,
        y: origin.y + Math.sin(angle) * profile.escapeDistance * scale,
      };
      if (room && !isPointInsideRoom(room, target.x, target.y, profile.roomPadding)) continue;
      if (!pathIsClear(environment, origin, target, profile)) continue;
      if (typeof environment?.isPositionSafeFromHazards === "function" &&
          !environment.isPositionSafeFromHazards(target.x, target.y, profile.actorRadius, "enemy", 12)) continue;

      const distanceFromPlayer = Math.hypot(target.x - player.x, target.y - player.y);
      const desiredAngle = profile.mode === "reposition"
        ? baseAngle + 90 * side * Math.PI / 180
        : baseAngle;
      const angularDifference = Math.abs(Math.atan2(
        Math.sin(angle - desiredAngle),
        Math.cos(angle - desiredAngle),
      ));
      const directionPenalty = angularDifference * 50;
      const travelCost = Math.hypot(target.x - origin.x, target.y - origin.y);
      const playerDistanceBonus = profile.mode === "flee" ? distanceFromPlayer * 0.08 : 0;
      candidates.push({ ...target, score: directionPenalty + travelCost * 0.15 - playerDistanceBonus });
    }
  }

  candidates.sort((a, b) => a.score - b.score);
  return candidates[0] ?? null;
}

function stableSide(enemy) {
  const source = `${enemy.id ?? "enemy"}:${enemy.spawnPointId ?? "slot"}`;
  let hash = 0;
  for (let index = 0; index < source.length; index++) hash = (hash * 31 + source.charCodeAt(index)) | 0;
  return (hash & 1) === 0 ? 1 : -1;
}

/**
 * Small, data-driven enemy reactions to a newly applied Burn effect.
 * It changes movement/short recovery behavior only; Burn damage continues
 * through StatusEffectSystem and bosses/constructs can remain steadfast.
 */
export default class EnemyBurnReactionSystem {
  constructor(scene) {
    this.scene = scene;
  }

  now() {
    return finite(this.scene?.statusEffectSystem?.now?.(), finite(this.scene?.time?.now, 0));
  }

  onBurnApplied(target, { isNewApplication = false } = {}) {
    if (!isNewApplication || !isAliveEnemy(target) || isCommittedAttack(target)) return false;
    if (target.isDeveloperSpawned && ["passive-target", "stationary-attacker"].includes(target.testBehaviorMode)) return false;
    const now = this.now();
    if (finite(target.burnReactionCooldownUntil) > now) return false;

    const profile = resolveEnemyBurnReactionProfile(target.burnReactionProfileId, target.burnReactionConfig);
    if (profile.mode === "none" || profile.durationMs <= 0) return false;

    const state = {
      mode: profile.mode,
      startedAt: now,
      endsAt: now + profile.durationMs,
      cooldownMs: profile.cooldownMs,
      stacksToRemove: profile.stacksToRemove,
      indicatorLabel: profile.indicatorLabel ?? null,
      target: null,
      profile,
    };

    if (profile.mode === "flee" || profile.mode === "reposition") {
      state.target = chooseReactionTarget(target, this.scene, profile);
      if (!state.target) return false;
    }

    target.burnReactionState = state;
    target.burnReactionCooldownUntil = now + profile.cooldownMs;
    if (profile.mode === "extinguish") target.sprite.setVelocity?.(0, 0);
    return true;
  }

  updateEnemy(enemy) {
    const state = enemy?.burnReactionState;
    if (!state) return false;
    if (!isAliveEnemy(enemy)) {
      this.clearTarget(enemy);
      return false;
    }

    if (isCommittedAttack(enemy)) {
      this.clearTarget(enemy);
      return false;
    }

    const now = this.now();
    if (now >= state.endsAt) {
      if (state.mode === "extinguish") {
        this.scene?.statusEffectSystem?.removeStacks?.(enemy, "burn", state.stacksToRemove);
      }
      this.clearTarget(enemy);
      return false;
    }

    if (state.mode === "extinguish") {
      enemy.sprite.setVelocity?.(0, 0);
      return true;
    }

    const dx = state.target.x - enemy.sprite.x;
    const dy = state.target.y - enemy.sprite.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= 9) {
      enemy.sprite.setVelocity?.(0, 0);
      return true;
    }

    const speed = Math.max(0.1, finite(enemy.speed, 1) * state.profile.speedMultiplier);
    enemy.sprite.setVelocity?.(dx / distance * speed, dy / distance * speed);
    return true;
  }

  clearTarget(enemy) {
    if (!enemy) return;
    enemy.burnReactionState = null;
  }
}

export { DEFAULT_PROFILES as ENEMY_BURN_REACTION_PROFILES };
