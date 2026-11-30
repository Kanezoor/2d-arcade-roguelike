import { isPointInsideRoom } from "../world/RoomGeometry.js";

const DEFAULT_CONFIG = Object.freeze({
  protectionRadius: 188,
  protectedDamageMultiplier: 0.65,
  allySearchRadius: 315,
  guardOffset: 72,
  guardMoveSpeedMultiplier: 0.92,
  soloPreferredDistance: 158,
  soloDistanceBand: 34,
  arrivalDistance: 13,
  routeSampleSpacing: 24,
  allyPathClearance: 44,
  stagingOffset: 60,
  routeReplanIntervalMs: 350,
  roomPadding: 30,
  auraFillColor: 0x43b9e8,
  auraStrokeColor: 0x69d7ff,
});

function stop(enemy) {
  enemy.sprite.setVelocity(0, 0);
}

function getLivingEnemies(scene) {
  return (scene.enemies?.getChildren?.() ?? [])
    .map(sprite => sprite?.enemy)
    .filter(candidate => candidate && !candidate.isDead && candidate.sprite?.active !== false);
}

function healthRatio(enemy) {
  const maxHealth = Math.max(1, Number(enemy.maxHealth) || 1);
  return Math.max(0, Math.min(1, (Number(enemy.health) || 0) / maxHealth));
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function ensureState(enemy) {
  if (enemy.guardianAI) return enemy.guardianAI;
  enemy.guardianAI = {
    home: { x: enemy.sprite.x, y: enemy.sprite.y },
    targetId: null,
    nextTargetScanAt: 0,
    elapsedMs: 0,
    guardRoute: null,
    routeTargetId: null,
    nextRoutePlanAt: 0,
  };
  return enemy.guardianAI;
}

function ensureAura(enemy, scene, config) {
  if (enemy.guardianAuraVisual || typeof scene.add?.circle !== "function") return;
  const aura = scene.add.circle(
    enemy.sprite.x,
    enemy.sprite.y,
    config.protectionRadius,
    config.auraFillColor,
    0.045,
  );
  aura.setStrokeStyle?.(2, config.auraStrokeColor, 0.26);
  aura.setDepth?.(-2);
  enemy.guardianAuraVisual = aura;
}

function selectProtectedAlly(enemy, allies, player, state, config) {
  const eligible = allies.filter(ally => {
    if (ally === enemy || ally.behavior === "guardian" || ally.isSummoned && ally.summonedBy === enemy.id) return false;
    return distance(enemy.sprite, ally.sprite) <= config.allySearchRadius;
  });
  if (!eligible.length) return null;

  const score = ally => {
    const fromGuardian = distance(enemy.sprite, ally.sprite);
    const fromPlayer = player ? distance(player, ally.sprite) : 0;
    // Prefer nearby, injured allies and modestly prioritize allies closer to
    // the player, where the Guardian's bodyguard position matters most.
    return fromGuardian * 0.58 + healthRatio(ally) * 70 + fromPlayer * 0.18;
  };

  const current = eligible.find(ally => ally.id && ally.id === state.targetId);
  const best = [...eligible].sort((a, b) => score(a) - score(b))[0];
  if (current && best !== current && score(best) + 38 >= score(current)) return current;
  return best;
}

function isRouteClear(environment, from, to, padding, spacing) {
  if (typeof environment?.isPositionClear !== "function") return true;
  const length = distance(from, to);
  const steps = Math.max(1, Math.ceil(length / spacing));
  for (let index = 1; index < steps; index++) {
    const t = index / steps;
    const x = from.x + (to.x - from.x) * t;
    const y = from.y + (to.y - from.y) * t;
    if (!environment.isPositionClear(x, y, padding)) return false;
  }
  return true;
}

function distancePointToSegment(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= 1e-8) return distance(point, start);
  const t = Math.max(0, Math.min(1,
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared,
  ));
  return distance(point, { x: start.x + dx * t, y: start.y + dy * t });
}

function isSafeApproachSegment(from, to, ally, environment, config) {
  // Enemies have Matter bodies too. Do not plan a straight approach through
  // the ally being protected; route around its side instead.
  if (distancePointToSegment(ally.sprite, from, to) < config.allyPathClearance) return false;
  return isRouteClear(environment, from, to, 18, config.routeSampleSpacing);
}

function chooseGuardRoute(enemy, ally, player, scene, config) {
  const room = scene.roomManager?.currentRoomData;
  const environment = scene.roomManager?.roomEnvironment;
  if (!room || !ally?.sprite || !player) return null;

  const dx = player.x - ally.sprite.x;
  const dy = player.y - ally.sprite.y;
  const length = Math.max(0.001, Math.hypot(dx, dy));
  const towardPlayer = { x: dx / length, y: dy / length };
  const perpendicular = { x: -towardPlayer.y, y: towardPlayer.x };
  const current = { x: enemy.sprite.x, y: enemy.sprite.y };
  const offset = config.guardOffset;
  const stagingOffset = Math.max(config.allyPathClearance + 12, config.stagingOffset);

  // All final guard positions remain in the player's forward hemisphere.
  // This deliberately excludes the old directly-behind-the-ally fallback.
  // If the frontal point is blocked, the Guardian can take a forward flank.
  const angleOptions = [
    { angle: 0, rank: 0 },
    { angle: -32, rank: 1 },
    { angle: 32, rank: 1 },
    { angle: -58, rank: 2 },
    { angle: 58, rank: 2 },
  ];
  const routes = [];

  for (const option of angleOptions) {
    const radians = option.angle * Math.PI / 180;
    const dir = {
      x: towardPlayer.x * Math.cos(radians) - towardPlayer.y * Math.sin(radians),
      y: towardPlayer.x * Math.sin(radians) + towardPlayer.y * Math.cos(radians),
    };
    const goal = {
      x: ally.sprite.x + dir.x * offset,
      y: ally.sprite.y + dir.y * offset,
    };

    if (!isPointInsideRoom(room, goal.x, goal.y, config.roomPadding)) continue;
    if (typeof environment?.isPositionClear === "function" && !environment.isPositionClear(goal.x, goal.y, 22)) continue;

    // First try a direct route if it does not cross the protected ally.
    if (isSafeApproachSegment(current, goal, ally, environment, config)) {
      routes.push({
        score: option.rank * 180 + distance(current, goal),
        waypoints: [goal],
      });
      continue;
    }

    // If the Guardian is on the far side of the ally, route around either
    // flank before moving to the forward guard position. This avoids trying
    // to push through the Summoner or another protected enemy's Matter body.
    for (const side of [-1, 1]) {
      const waypoint = {
        x: ally.sprite.x + perpendicular.x * stagingOffset * side,
        y: ally.sprite.y + perpendicular.y * stagingOffset * side,
      };
      if (!isPointInsideRoom(room, waypoint.x, waypoint.y, config.roomPadding)) continue;
      if (typeof environment?.isPositionClear === "function" && !environment.isPositionClear(waypoint.x, waypoint.y, 22)) continue;
      if (!isSafeApproachSegment(current, waypoint, ally, environment, config)) continue;
      if (!isSafeApproachSegment(waypoint, goal, ally, environment, config)) continue;

      routes.push({
        score: option.rank * 180 + distance(current, waypoint) + distance(waypoint, goal),
        waypoints: [waypoint, goal],
      });
    }
  }

  routes.sort((a, b) => a.score - b.score);
  return routes[0]?.waypoints ?? null;
}

function isGuardRouteStillValid(enemy, ally, route, scene, config) {
  if (!Array.isArray(route) || route.length === 0) return true;
  const room = scene.roomManager?.currentRoomData;
  const environment = scene.roomManager?.roomEnvironment;
  let previous = { x: enemy.sprite.x, y: enemy.sprite.y };
  for (const point of route) {
    if (!isPointInsideRoom(room, point.x, point.y, config.roomPadding)) return false;
    if (typeof environment?.isPositionClear === "function" && !environment.isPositionClear(point.x, point.y, 22)) return false;
    if (!isSafeApproachSegment(previous, point, ally, environment, config)) return false;
    previous = point;
  }
  return true;
}

function moveTowards(enemy, target, config) {
  const dx = target.x - enemy.sprite.x;
  const dy = target.y - enemy.sprite.y;
  const length = Math.hypot(dx, dy);
  if (length <= config.arrivalDistance) {
    stop(enemy);
    return true;
  }
  enemy.sprite.setVelocity(
    dx / length * enemy.speed * config.guardMoveSpeedMultiplier + (enemy.kbX ?? 0),
    dy / length * enemy.speed * config.guardMoveSpeedMultiplier + (enemy.kbY ?? 0),
  );
  enemy.kbX = (enemy.kbX ?? 0) * 0.84;
  enemy.kbY = (enemy.kbY ?? 0) * 0.84;
  return false;
}

function applyProtection(enemy, allies, config) {
  for (const ally of allies) {
    if (ally === enemy || ally.behavior === "guardian" || ally.isDead || ally.sprite?.active === false) continue;
    if (distance(enemy.sprite, ally.sprite) > config.protectionRadius) continue;
    ally.damageTakenMultiplier = Math.min(
      Number.isFinite(ally.damageTakenMultiplier) ? ally.damageTakenMultiplier : 1,
      config.protectedDamageMultiplier,
    );
    ally.protectedByGuardianId = enemy.id ?? "guardian";
  }
}

/**
 * Defensive support archetype. Positions itself between a nearby ally and the
 * player, and reduces incoming damage for allies inside its protection radius.
 * Returns true while it owns movement for this update.
 */
export function updateGuardianAI(enemy, scene) {
  if (enemy?.behavior !== "guardian" || !enemy.sprite || enemy.isDead || enemy.sprite.active === false) {
    return false;
  }
  const player = scene.player?.sprite;
  if (!player) return false;

  const config = { ...DEFAULT_CONFIG, ...(enemy.guardianConfig ?? {}) };
  const state = ensureState(enemy);
  const allies = getLivingEnemies(scene);
  const environment = scene.roomManager?.roomEnvironment;
  const delta = Math.max(0, Math.min(50, scene.game?.loop?.delta ?? 16.67));
  state.elapsedMs += delta;

  ensureAura(enemy, scene, config);
  enemy.guardianAuraVisual?.setPosition?.(enemy.sprite.x, enemy.sprite.y);
  applyProtection(enemy, allies, config);

  if (state.elapsedMs >= state.nextTargetScanAt) {
    const target = selectProtectedAlly(enemy, allies, player, state, config);
    state.targetId = target?.id ?? null;
    state.nextTargetScanAt = state.elapsedMs + 420;
  }

  const target = allies.find(ally => ally.id && ally.id === state.targetId && ally !== enemy);
  if (target) {
    // Replan when the protected ally changes or the current route ages out.
    // Keeping a short-lived route prevents the Guardian from oscillating as
    // the player moves, while still allowing it to react to changing geometry.
    const routeTargetChanged = state.routeTargetId !== target.id;
    const routeExpired = state.elapsedMs >= state.nextRoutePlanAt;
    const routeInvalid = state.guardRoute?.length > 0
      && !isGuardRouteStillValid(enemy, target, state.guardRoute, scene, config);
    const routeNotPlanned = state.guardRoute === null;
    if (routeTargetChanged || routeExpired || routeInvalid || routeNotPlanned) {
      state.guardRoute = chooseGuardRoute(enemy, target, player, scene, config) ?? [];
      state.routeTargetId = target.id;
      state.nextRoutePlanAt = state.elapsedMs + config.routeReplanIntervalMs;
    }

    while (state.guardRoute.length > 0) {
      const reached = moveTowards(enemy, state.guardRoute[0], config);
      if (!reached) break;
      state.guardRoute.shift();
    }
    if (state.guardRoute.length === 0) stop(enemy);
    return true;
  }

  state.guardRoute = null;
  state.routeTargetId = null;

  // If the Guardian has no ally to protect, it defends its own position but
  // will engage a nearby player rather than remaining completely inert.
  const dx = player.x - enemy.sprite.x;
  const dy = player.y - enemy.sprite.y;
  const playerDistance = Math.max(0.001, Math.hypot(dx, dy));
  if (playerDistance > config.soloPreferredDistance + config.soloDistanceBand) {
    enemy.sprite.setVelocity(
      dx / playerDistance * enemy.speed * 0.55,
      dy / playerDistance * enemy.speed * 0.55,
    );
  } else if (playerDistance < config.soloPreferredDistance - config.soloDistanceBand) {
    enemy.sprite.setVelocity(
      -dx / playerDistance * enemy.speed * 0.3,
      -dy / playerDistance * enemy.speed * 0.3,
    );
  } else {
    stop(enemy);
  }
  return true;
}

export const GUARDIAN_DEFAULT_CONFIG = { ...DEFAULT_CONFIG };
