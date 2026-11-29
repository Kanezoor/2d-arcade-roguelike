const DEFAULT_CONFIG = Object.freeze({
  preferredDistance: 178,
  distanceBand: 42,
  orbitSpeedMultiplier: 0.92,
  radialSpeedMultiplier: 0.72,
  directionChangeMs: 1850,
  stuckThresholdMs: 480,
  lungeMinDistance: 105,
  lungeMaxDistance: 235,
  lungeCooldownMs: 2500,
  initialLungeDelayMs: 1100,
  windupMs: 360,
  lungeDurationMs: 260,
  lungeSpeed: 7.8,
  recoveryMs: 650,
  enemyRadius: 16,
});

function stableHash(value) {
  const text = String(value ?? "skirmisher");
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getNow(scene, state, delta) {
  if (Number.isFinite(scene.time?.now)) return scene.time.now;
  state.elapsedMs += delta;
  return state.elapsedMs;
}

function stop(enemy) {
  enemy.sprite.setVelocity(0, 0);
}

function enterRecovery(enemy, now) {
  const state = enemy.skirmisherAI;
  state.phase = "recover";
  state.phaseTimer = enemy.skirmisherConfig.recoveryMs;
  state.nextLungeAt = now + enemy.skirmisherConfig.lungeCooldownMs;
  state.hasHitPlayerThisLunge = true;
  stop(enemy);
  enemy.sprite.clearTint?.();
}

function lineOfSight(environment, from, to) {
  return typeof environment?.hasLineOfSight !== "function" || environment.hasLineOfSight(from, to);
}

function chooseOrbitDirection(enemy, player, environment, currentDirection, config) {
  if (!environment?.isPositionClear || !environment?.hasLineOfSight) return currentDirection;

  const dx = enemy.sprite.x - player.x;
  const dy = enemy.sprite.y - player.y;
  const baseAngle = Math.atan2(dy, dx);
  const candidates = [currentDirection, -currentDirection];
  for (const direction of candidates) {
    const angle = baseAngle + direction * 0.78;
    const point = {
      x: player.x + Math.cos(angle) * config.preferredDistance,
      y: player.y + Math.sin(angle) * config.preferredDistance,
    };
    if (environment.isPositionClear(point.x, point.y, config.enemyRadius) &&
        environment.hasLineOfSight(point, player)) {
      return direction;
    }
  }
  return currentDirection;
}

function ensureState(enemy, scene, config) {
  if (enemy.skirmisherAI) return enemy.skirmisherAI;
  const hash = stableHash(`${enemy.id ?? "enemy"}:${enemy.spawnPointId ?? "slot"}`);
  const now = Number.isFinite(scene.time?.now) ? scene.time.now : 0;
  enemy.skirmisherAI = {
    phase: "orbit",
    phaseTimer: 0,
    orbitDirection: (hash & 1) === 0 ? 1 : -1,
    directionTimer: config.directionChangeMs + (hash % 550),
    nextLungeAt: now + config.initialLungeDelayMs + (hash % 450),
    hasHitPlayerThisLunge: false,
    stuckMs: 0,
    lastX: enemy.sprite.x,
    lastY: enemy.sprite.y,
    lastVelocityMagnitude: 0,
    elapsedMs: 0,
  };
  return enemy.skirmisherAI;
}

function updateOrbit(enemy, scene, player, environment, state, config, delta, now) {
  const dx = player.x - enemy.sprite.x;
  const dy = player.y - enemy.sprite.y;
  const distance = Math.max(0.001, Math.hypot(dx, dy));
  const radialX = dx / distance;
  const radialY = dy / distance;

  state.directionTimer -= delta;
  if (state.directionTimer <= 0) {
    state.orbitDirection *= -1;
    state.directionTimer = config.directionChangeMs;
  }

  const hasSight = lineOfSight(environment,
    { x: enemy.sprite.x, y: enemy.sprite.y }, player);
  if (!hasSight) {
    state.orbitDirection = chooseOrbitDirection(
      enemy, player, environment, state.orbitDirection, config,
    );
  }

  const tangentX = -radialY * state.orbitDirection;
  const tangentY = radialX * state.orbitDirection;
  const distanceError = distance - config.preferredDistance;
  let radialWeight = 0;
  if (distanceError > config.distanceBand) radialWeight = config.radialSpeedMultiplier;
  else if (distanceError < -config.distanceBand) radialWeight = -config.radialSpeedMultiplier;

  // When cover blocks direct sight, favour lateral movement so the skirmisher
  // searches for an opening instead of repeatedly pushing into the obstacle.
  const tangentWeight = hasSight ? config.orbitSpeedMultiplier : 1.12;
  let vx = radialX * radialWeight + tangentX * tangentWeight;
  let vy = radialY * radialWeight + tangentY * tangentWeight;
  const magnitude = Math.hypot(vx, vy) || 1;
  const speed = enemy.speed;
  vx = vx / magnitude * speed + (enemy.kbX ?? 0);
  vy = vy / magnitude * speed + (enemy.kbY ?? 0);

  enemy.sprite.setVelocity(vx, vy);
  enemy.kbX = (enemy.kbX ?? 0) * 0.85;
  enemy.kbY = (enemy.kbY ?? 0) * 0.85;
  state.lastVelocityMagnitude = Math.hypot(vx, vy);

  const moved = Math.hypot(enemy.sprite.x - state.lastX, enemy.sprite.y - state.lastY);
  if (state.lastVelocityMagnitude > 1 && moved < 0.3) state.stuckMs += delta;
  else state.stuckMs = Math.max(0, state.stuckMs - delta * 1.5);
  state.lastX = enemy.sprite.x;
  state.lastY = enemy.sprite.y;
  if (state.stuckMs >= config.stuckThresholdMs) {
    state.orbitDirection *= -1;
    state.directionTimer = config.directionChangeMs * 0.5;
    state.stuckMs = 0;
  }

  const canLunge = distance >= config.lungeMinDistance &&
    distance <= config.lungeMaxDistance &&
    now >= state.nextLungeAt && hasSight;
  if (canLunge) {
    state.phase = "windup";
    state.phaseTimer = config.windupMs;
    state.hasHitPlayerThisLunge = false;
    stop(enemy);
    enemy.sprite.setTint?.(0xffc66d);
  }
}

/**
 * Opt-in skirmisher behavior. It strafes around the player, changes orbit
 * direction, attempts to flank when line-of-sight is blocked, and telegraphs
 * a short contact lunge. Returns true while it owns this enemy's movement.
 */
export function updateSkirmisherAI(enemy, scene) {
  if (enemy?.behavior !== "skirmisher" || !enemy.sprite || enemy.isDead || enemy.sprite.active === false) {
    return false;
  }
  const player = scene.player?.sprite;
  if (!player) return false;

  const config = { ...DEFAULT_CONFIG, ...(enemy.skirmisherConfig ?? {}) };
  const delta = Math.max(0, Math.min(50, scene.game?.loop?.delta ?? 16.67));
  const state = ensureState(enemy, scene, config);
  const now = getNow(scene, state, delta);
  const environment = scene.roomManager?.roomEnvironment;

  if (state.phase === "windup") {
    stop(enemy);
    state.phaseTimer -= delta;
    if (state.phaseTimer <= 0) {
      const angle = Math.atan2(player.y - enemy.sprite.y, player.x - enemy.sprite.x);
      state.lungeVelocity = {
        x: Math.cos(angle) * config.lungeSpeed,
        y: Math.sin(angle) * config.lungeSpeed,
      };
      state.phase = "lunge";
      state.phaseTimer = config.lungeDurationMs;
      state.hasHitPlayerThisLunge = false;
      enemy.sprite.setTint?.(0x83eee5);
      enemy.sprite.setVelocity(state.lungeVelocity.x, state.lungeVelocity.y);
    }
    return true;
  }

  if (state.phase === "lunge") {
    state.phaseTimer -= delta;
    if (state.phaseTimer <= 0) enterRecovery(enemy, now);
    else enemy.sprite.setVelocity(state.lungeVelocity.x, state.lungeVelocity.y);
    return true;
  }

  if (state.phase === "recover") {
    stop(enemy);
    state.phaseTimer -= delta;
    if (state.phaseTimer <= 0) {
      state.phase = "orbit";
      enemy.sprite.clearTint?.();
    }
    return true;
  }

  updateOrbit(enemy, scene, player, environment, state, config, delta, now);
  return true;
}

/** Stops a lunge after its single permitted player-contact hit. */
export function interruptSkirmisherLunge(enemy, scene) {
  if (enemy?.behavior !== "skirmisher" || enemy.skirmisherAI?.phase !== "lunge") return false;
  const config = { ...DEFAULT_CONFIG, ...(enemy.skirmisherConfig ?? {}) };
  const now = Number.isFinite(scene?.time?.now) ? scene.time.now : 0;
  enterRecovery(enemy, now);
  enemy.skirmisherAI.phaseTimer = config.recoveryMs;
  return true;
}

export const SKIRMISHER_DEFAULT_CONFIG = { ...DEFAULT_CONFIG };
