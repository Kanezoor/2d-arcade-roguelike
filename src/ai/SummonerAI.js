import { isPointInsideRoom } from "../world/RoomGeometry.js";

const DEFAULT_CONFIG = Object.freeze({
  preferredDistance: 278,
  distanceBand: 48,
  approachSpeedMultiplier: 0.62,
  retreatSpeedMultiplier: 0.9,
  strafeSpeedMultiplier: 0.28,
  initialSummonDelayMs: 2600,
  summonCooldownMs: 7200,
  summonRetryMs: 1400,
  windupMs: 820,
  recoveryMs: 620,
  maxSummonsAlive: 2,
  summonsPerWave: 2,
  summonSpawnRadius: 68,
  minPlayerDistance: 112,
  minEnemySpacing: 42,
  minRoomPadding: 28,
});

function stableHash(value) {
  const text = String(value ?? "summoner");
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function stop(enemy) {
  enemy.sprite.setVelocity(0, 0);
}

function activeSummons(enemy, scene) {
  const fromState = enemy.summonerAI?.summonedMinions ?? [];
  const fromGroup = scene.enemies?.getChildren?.()
    ?.map(sprite => sprite?.enemy)
    .filter(candidate => candidate?.isSummoned && candidate.summonedBy === enemy.id) ?? [];
  const combined = [...new Set([...fromState, ...fromGroup])];
  return combined.filter(minion => !minion.isDead && minion.sprite?.active !== false);
}

function getNextWaveIndex(enemy, scene) {
  const entries = scene.roomManager?.currentRoomData?.enemySpawnPlan?.entries ?? [];
  return entries.reduce((highest, entry) => (
    entry.summonedBy === enemy.id && Number.isInteger(entry.summonWave)
      ? Math.max(highest, entry.summonWave)
      : highest
  ), 0);
}

function ensureState(enemy, scene, config) {
  if (enemy.summonerAI) return enemy.summonerAI;
  const now = Number.isFinite(scene.time?.now) ? scene.time.now : 0;
  const hash = stableHash(`${enemy.id ?? "summoner"}:${enemy.spawnPointId ?? "slot"}`);
  const state = {
    phase: "position",
    phaseTimer: 0,
    nextSummonAt: now + config.initialSummonDelayMs + (hash % 500),
    waveIndex: getNextWaveIndex(enemy, scene),
    summonedMinions: [],
    strafeDirection: (hash & 1) === 0 ? 1 : -1,
    elapsedMs: 0,
  };
  enemy.summonerAI = state;
  state.summonedMinions = activeSummons(enemy, scene);
  return state;
}

function isCandidateClear(scene, enemy, point, config, accepted) {
  const room = scene.roomManager?.currentRoomData;
  const player = scene.player?.sprite;
  const environment = scene.roomManager?.roomEnvironment;
  if (!room || !isPointInsideRoom(room, point.x, point.y, config.minRoomPadding)) return false;
  if (player && Math.hypot(point.x - player.x, point.y - player.y) < config.minPlayerDistance) return false;
  if (typeof environment?.isSafeSpawnPosition === "function") {
    if (!environment.isSafeSpawnPosition(point.x, point.y, 18, "enemy")) return false;
  } else if (typeof environment?.isPositionClear === "function" &&
      !environment.isPositionClear(point.x, point.y, 18)) {
    return false;
  }

  if (accepted.some(existing => Math.hypot(point.x - existing.x, point.y - existing.y) < config.minEnemySpacing)) {
    return false;
  }

  const existingEnemies = scene.enemies?.getChildren?.() ?? [];
  for (const sprite of existingEnemies) {
    const other = sprite?.enemy;
    if (!other || other === enemy || other.isDead || sprite.active === false) continue;
    // Existing actors should not overlap a new minion. The summoner itself is
    // deliberately excluded because the minions are created around its body.
    if (Math.hypot(point.x - sprite.x, point.y - sprite.y) < config.minEnemySpacing) return false;
  }
  return true;
}

function selectSummonPositions(enemy, scene, state, config, desiredCount) {
  const baseHash = stableHash(`${enemy.id ?? "summoner"}:${state.waveIndex + 1}`);
  const startIndex = baseHash % 8;
  const radii = [config.summonSpawnRadius, config.summonSpawnRadius + 24];
  const candidates = [];
  for (const radius of radii) {
    for (let offset = 0; offset < 8; offset++) {
      const index = (startIndex + offset) % 8;
      const angle = index * (Math.PI / 4);
      candidates.push({
        x: Math.round(enemy.sprite.x + Math.cos(angle) * radius),
        y: Math.round(enemy.sprite.y + Math.sin(angle) * radius),
      });
    }
  }

  const selected = [];
  for (const point of candidates) {
    if (!isCandidateClear(scene, enemy, point, config, selected)) continue;
    selected.push(point);
    if (selected.length >= desiredCount) break;
  }
  return selected;
}

function updatePositioning(enemy, player, state, config) {
  const dx = player.x - enemy.sprite.x;
  const dy = player.y - enemy.sprite.y;
  const distance = Math.max(0.001, Math.hypot(dx, dy));
  const towardX = dx / distance;
  const towardY = dy / distance;
  let vx = 0;
  let vy = 0;

  if (distance < config.preferredDistance - config.distanceBand) {
    vx = -towardX * enemy.speed * config.retreatSpeedMultiplier;
    vy = -towardY * enemy.speed * config.retreatSpeedMultiplier;
  } else if (distance > config.preferredDistance + config.distanceBand) {
    vx = towardX * enemy.speed * config.approachSpeedMultiplier;
    vy = towardY * enemy.speed * config.approachSpeedMultiplier;
  } else {
    const tangentX = -towardY * state.strafeDirection;
    const tangentY = towardX * state.strafeDirection;
    vx = tangentX * enemy.speed * config.strafeSpeedMultiplier;
    vy = tangentY * enemy.speed * config.strafeSpeedMultiplier;
  }

  enemy.sprite.setVelocity(vx + (enemy.kbX ?? 0), vy + (enemy.kbY ?? 0));
  enemy.kbX = (enemy.kbX ?? 0) * 0.82;
  enemy.kbY = (enemy.kbY ?? 0) * 0.82;
}

/**
 * Ranged-support archetype. Maintains distance and periodically summons up to
 * two persistent, low-threat melee minions into clear room-local positions.
 * `spawnMinion` is supplied by EnemyManager to keep spawn/persistence ownership
 * outside the AI module.
 */
export function updateSummonerAI(enemy, scene, spawnMinion) {
  if (enemy?.behavior !== "summoner" || !enemy.sprite || enemy.isDead || enemy.sprite.active === false) {
    return false;
  }
  const player = scene.player?.sprite;
  if (!player) return false;

  const config = { ...DEFAULT_CONFIG, ...(enemy.summonerConfig ?? {}) };
  const delta = Math.max(0, Math.min(50, scene.game?.loop?.delta ?? 16.67));
  const state = ensureState(enemy, scene, config);
  const now = Number.isFinite(scene.time?.now) ? scene.time.now : (state.elapsedMs += delta);
  state.summonedMinions = activeSummons(enemy, scene);

  if (state.phase === "windup") {
    stop(enemy);
    state.phaseTimer -= delta;
    if (state.phaseTimer > 0) return true;

    const remaining = Math.max(0, config.maxSummonsAlive - state.summonedMinions.length);
    const desired = Math.min(config.summonsPerWave, remaining);
    const positions = selectSummonPositions(enemy, scene, state, config, desired);
    const waveIndex = state.waveIndex + 1;
    let spawned = 0;
    for (let index = 0; index < positions.length; index++) {
      const minion = typeof spawnMinion === "function"
        ? spawnMinion(enemy, positions[index], waveIndex, index + 1)
        : null;
      if (minion) {
        state.summonedMinions.push(minion);
        spawned++;
      }
    }

    if (spawned > 0) {
      state.waveIndex = waveIndex;
      state.nextSummonAt = now + config.summonCooldownMs;
      state.phase = "recover";
      state.phaseTimer = config.recoveryMs;
    } else {
      // A dense room can temporarily leave no clear summon locations. Retry
      // later instead of repeatedly showing a telegraph that cannot complete.
      state.nextSummonAt = now + config.summonRetryMs;
      state.phase = "position";
      state.phaseTimer = 0;
    }
    enemy.sprite.clearTint?.();
    return true;
  }

  if (state.phase === "recover") {
    stop(enemy);
    state.phaseTimer -= delta;
    if (state.phaseTimer <= 0) state.phase = "position";
    return true;
  }

  updatePositioning(enemy, player, state, config);
  const atCapacity = state.summonedMinions.length >= config.maxSummonsAlive;
  if (!atCapacity && now >= state.nextSummonAt) {
    const possiblePositions = selectSummonPositions(enemy, scene, state, config,
      Math.min(config.summonsPerWave, config.maxSummonsAlive - state.summonedMinions.length));
    if (possiblePositions.length > 0) {
      state.phase = "windup";
      state.phaseTimer = config.windupMs;
      stop(enemy);
      enemy.sprite.setTint?.(0xd879f9);
    } else {
      state.nextSummonAt = now + config.summonRetryMs;
    }
  }
  return true;
}

export const SUMMONER_DEFAULT_CONFIG = { ...DEFAULT_CONFIG };
