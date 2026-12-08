import { isPointInsideRoom } from "../world/RoomGeometry.js";

/**
 * Role-sensitive awareness profiles. These tune willingness to give a live
 * enemy-affecting environmental hazard space; they do not redefine enemy roles
 * or make any existing archetype an elite.
 */
export const ENVIRONMENTAL_TACTICAL_PROFILES = Object.freeze({
  standard: Object.freeze({
    enabled: true,
    detectionRadius: 28,
    safeMargin: 14,
    escapeDistance: 76,
    actorRadius: 15,
    replanIntervalMs: 480,
    speedMultiplier: 1.05,
    roomPadding: 32,
  }),
  "low-sensitivity": Object.freeze({
    enabled: true,
    detectionRadius: 12,
    safeMargin: 8,
    escapeDistance: 62,
    actorRadius: 19,
    replanIntervalMs: 600,
    speedMultiplier: 0.92,
    roomPadding: 30,
  }),
  ranged: Object.freeze({
    enabled: true,
    detectionRadius: 132,
    safeMargin: 22,
    escapeDistance: 112,
    actorRadius: 15,
    replanIntervalMs: 520,
    speedMultiplier: 1.04,
    roomPadding: 34,
  }),
  support: Object.freeze({
    enabled: true,
    detectionRadius: 118,
    safeMargin: 20,
    escapeDistance: 104,
    actorRadius: 17,
    replanIntervalMs: 540,
    speedMultiplier: 1.02,
    roomPadding: 34,
  }),
  agile: Object.freeze({
    enabled: true,
    detectionRadius: 76,
    safeMargin: 14,
    escapeDistance: 88,
    actorRadius: 14,
    replanIntervalMs: 440,
    speedMultiplier: 1.08,
    roomPadding: 30,
  }),
  charger: Object.freeze({
    enabled: true,
    detectionRadius: 34,
    safeMargin: 12,
    escapeDistance: 78,
    actorRadius: 18,
    replanIntervalMs: 560,
    speedMultiplier: 1,
    roomPadding: 32,
  }),
});

const ANGLE_OFFSETS = [0, 28, -28, 55, -55, 82, -82, 112, -112, 145, -145, 180];
const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function getNow(scene) {
  return Number.isFinite(scene?.time?.now) ? scene.time.now : 0;
}

function getProfile(enemy) {
  const profileId = String(enemy?.environmentalTacticsProfileId ?? "standard").toLowerCase();
  const base = ENVIRONMENTAL_TACTICAL_PROFILES[profileId] ?? ENVIRONMENTAL_TACTICAL_PROFILES.standard;
  const overrides = enemy?.environmentalTacticsConfig ?? {};
  return {
    ...base,
    ...overrides,
    enabled: overrides.enabled !== false && base.enabled !== false,
    detectionRadius: Math.max(0, finite(overrides.detectionRadius, base.detectionRadius)),
    safeMargin: Math.max(0, finite(overrides.safeMargin, base.safeMargin)),
    escapeDistance: Math.max(24, finite(overrides.escapeDistance, base.escapeDistance)),
    actorRadius: Math.max(4, finite(overrides.actorRadius, base.actorRadius)),
    replanIntervalMs: Math.max(100, finite(overrides.replanIntervalMs, base.replanIntervalMs)),
    speedMultiplier: Math.max(0.1, finite(overrides.speedMultiplier, base.speedMultiplier)),
    roomPadding: Math.max(0, finite(overrides.roomPadding, base.roomPadding)),
  };
}

function isCommittedAttack(enemy) {
  if (enemy.behavior === "charger" && ["telegraph", "charge", "chargeRecovery"].includes(enemy.state)) return true;
  if (enemy.behavior === "skirmisher" && ["windup", "lunge"].includes(enemy.skirmisherAI?.phase)) return true;
  if (enemy.behavior === "summoner" && enemy.summonerAI?.phase === "windup") return true;
  if (enemy.state === "burst" || enemy.coverAIState === "firing") return true;
  return false;
}

function hazardClearance(environment, point, actorRadius) {
  if (typeof environment?.getHazardClearanceAt === "function") {
    return environment.getHazardClearanceAt(point.x, point.y, actorRadius, "enemy");
  }
  return Infinity;
}

function isSafePoint(environment, point, profile, clearance) {
  if (typeof environment?.isPositionClear === "function" &&
      !environment.isPositionClear(point.x, point.y, profile.actorRadius)) return false;
  if (typeof environment?.isPositionSafeFromHazards === "function") {
    return environment.isPositionSafeFromHazards(
      point.x,
      point.y,
      profile.actorRadius,
      "enemy",
      clearance,
    );
  }
  return hazardClearance(environment, point, profile.actorRadius) >= clearance;
}

function pathIsNavigable(environment, start, end, profile) {
  const length = distance(start, end);
  const steps = Math.max(2, Math.ceil(length / 24));
  for (let index = 1; index <= steps; index++) {
    const t = index / steps;
    const point = {
      x: start.x + (end.x - start.x) * t,
      y: start.y + (end.y - start.y) * t,
    };
    if (typeof environment?.isPositionClear === "function" &&
        !environment.isPositionClear(point.x, point.y, profile.actorRadius)) return false;
  }
  return true;
}

function getThreats(enemy, environment, profile) {
  const hazards = environment?.getActiveHazards?.("enemy") ?? [];
  const current = { x: enemy.sprite.x, y: enemy.sprite.y };
  return hazards.map(entry => {
    const instance = entry?.instance;
    if (!instance?.placement || !entry?.hazard) return null;
    const clearance = typeof environment.getHazardClearanceForInstanceAt === "function"
      ? environment.getHazardClearanceForInstanceAt(instance, current.x, current.y, profile.actorRadius)
      : hazardClearance(environment, current, profile.actorRadius);
    const distanceToCenter = distance(current, instance.placement);
    return {
      ...entry,
      clearance,
      distanceToCenter,
      urgency: Math.max(0.1, entry.hazard.damage) * (1 + Math.max(0, profile.detectionRadius - clearance) / Math.max(24, profile.detectionRadius)),
    };
  }).filter(entry => entry && entry.clearance <= profile.detectionRadius);
}

function stableDirection(enemy) {
  const source = `${enemy.id ?? "enemy"}:${enemy.spawnPointId ?? "slot"}`;
  let hash = 2166136261;
  for (let index = 0; index < source.length; index++) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) / 0xffffffff) * Math.PI * 2;
}

function chooseEvasionTarget(enemy, scene, environment, threats, profile) {
  const room = scene.roomManager?.currentRoomData;
  if (!room || typeof environment?.getHazardClearanceAt !== "function") return null;

  const origin = { x: enemy.sprite.x, y: enemy.sprite.y };
  let awayX = 0;
  let awayY = 0;
  let requiredDistance = profile.escapeDistance;

  for (const threat of threats) {
    const dx = origin.x - threat.instance.placement.x;
    const dy = origin.y - threat.instance.placement.y;
    const length = Math.max(0.001, Math.hypot(dx, dy));
    const weight = threat.urgency / length;
    awayX += dx / length * weight;
    awayY += dy / length * weight;
    requiredDistance = Math.max(requiredDistance,
      profile.escapeDistance + Math.max(0, profile.detectionRadius - threat.clearance) + profile.safeMargin);
  }

  const baseAngle = Math.hypot(awayX, awayY) > 1e-5
    ? Math.atan2(awayY, awayX)
    : stableDirection(enemy);
  const maximumDistance = Math.min(280, Math.max(profile.escapeDistance, requiredDistance));
  const targetClearance = profile.detectionRadius + profile.safeMargin;
  const candidates = [];

  for (const angleOffset of ANGLE_OFFSETS) {
    const angle = baseAngle + angleOffset * Math.PI / 180;
    for (const scale of [1, 1.25]) {
      const radius = maximumDistance * scale;
      const candidate = {
        x: origin.x + Math.cos(angle) * radius,
        y: origin.y + Math.sin(angle) * radius,
      };
      if (!isPointInsideRoom(room, candidate.x, candidate.y, profile.roomPadding)) continue;
      if (!pathIsNavigable(environment, origin, candidate, profile)) continue;

      const clearance = hazardClearance(environment, candidate, profile.actorRadius);
      const pathSafe = isSafePoint(environment, candidate, profile, targetClearance);
      let pathExposure = 0;
      const pathSteps = 5;
      for (let step = 1; step < pathSteps; step++) {
        const t = step / pathSteps;
        const sample = {
          x: origin.x + (candidate.x - origin.x) * t,
          y: origin.y + (candidate.y - origin.y) * t,
        };
        const sampleClearance = hazardClearance(environment, sample, profile.actorRadius);
        if (sampleClearance < 0) pathExposure += Math.abs(sampleClearance) + 8;
      }

      const travelCost = distance(origin, candidate);
      const safetyShortfall = Math.max(0, targetClearance - clearance);
      const score = pathExposure * 18 + safetyShortfall * 7 + travelCost * 0.16 - Math.min(240, clearance) * 0.08;
      candidates.push({ ...candidate, score, clearance, pathSafe });
    }
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => a.score - b.score);
  const best = candidates[0];
  const currentClearance = hazardClearance(environment, origin, profile.actorRadius);
  if (best.clearance <= currentClearance + 8 && !best.pathSafe) return null;
  return { x: best.x, y: best.y };
}

function clearEvadeState(enemy) {
  enemy.environmentalTacticalState = null;
}

/**
 * Gives enemies a bounded opportunity to move away from active hazards that
 * actually affect enemies. Returns true while it temporarily owns movement.
 * It never interrupts telegraphed/committed attacks.
 */
export function updateEnvironmentalTacticalAI(enemy, scene) {
  if (!enemy?.sprite || enemy.isDead || enemy.sprite.active === false) return false;
  const profile = getProfile(enemy);
  if (!profile.enabled || isCommittedAttack(enemy)) {
    clearEvadeState(enemy);
    return false;
  }

  const environment = scene.roomManager?.roomEnvironment;
  if (!environment?.getActiveHazards || !environment?.getHazardClearanceAt) {
    clearEvadeState(enemy);
    return false;
  }

  const now = getNow(scene);
  const threats = getThreats(enemy, environment, profile);
  if (!threats.length) {
    clearEvadeState(enemy);
    return false;
  }

  let state = enemy.environmentalTacticalState;
  if (state?.target && now < state.replanAt && isSafePoint(environment, state.target, profile, profile.detectionRadius)) {
    // Keep a stable destination between replans so the enemy does not wobble
    // between different escape directions on consecutive frames.
  } else {
    const target = chooseEvasionTarget(enemy, scene, environment, threats, profile);
    if (!target) {
      clearEvadeState(enemy);
      return false;
    }
    state = {
      target,
      replanAt: now + profile.replanIntervalMs,
    };
    enemy.environmentalTacticalState = state;
    // Do not resume a stale cover position after stepping away from a hazard.
    enemy.coverPlan = null;
    if (enemy.usesCover) enemy.coverAIState = "searching";
    if (enemy.guardianAI) enemy.guardianAI.guardRoute = null;
  }

  const dx = state.target.x - enemy.sprite.x;
  const dy = state.target.y - enemy.sprite.y;
  const length = Math.hypot(dx, dy);
  if (length <= 14) {
    enemy.sprite.setVelocity?.(0, 0);
    clearEvadeState(enemy);
    return true;
  }

  const speed = Math.max(0.1, enemy.speed * profile.speedMultiplier);
  enemy.sprite.setVelocity(
    dx / length * speed + (enemy.kbX ?? 0),
    dy / length * speed + (enemy.kbY ?? 0),
  );
  enemy.kbX = (enemy.kbX ?? 0) * 0.82;
  enemy.kbY = (enemy.kbY ?? 0) * 0.82;
  return true;
}

export function resolveEnvironmentalTacticalProfile(enemyType, isSummoned = false) {
  if (isSummoned) return "standard";
  switch (String(enemyType ?? "blue").toLowerCase()) {
    case "ranged": return "ranged";
    case "guardian":
    case "summoner": return "support";
    case "skirmisher": return "agile";
    case "charger": return "charger";
    case "brute": return "low-sensitivity";
    default: return "standard";
  }
}
