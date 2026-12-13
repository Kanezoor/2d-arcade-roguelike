import Enemy from "../entities/Enemy.js";
import DamageSystem from "../combat/DamageSystem.js";
import DamageContext from "../combat/DamageContext.js";
import DamageType from "../combat/DamageType.js";
import { isPointInsideRoom } from "../world/RoomGeometry.js";
import { updateCoverCombatAI } from "../ai/CoverCombatAI.js";
import { updateSkirmisherAI } from "../ai/SkirmisherAI.js";
import { updateSummonerAI } from "../ai/SummonerAI.js";
import { updateGuardianAI } from "../ai/GuardianAI.js";
import { updateEnvironmentalTacticalAI, resolveEnvironmentalTacticalProfile } from "../ai/EnvironmentalTacticalAI.js";
import { resolveEnemyCounterplayProfileId } from "../combat/EnemyCounterplayProfileRegistry.js";
import { resolveEnemyBurnReactionProfileId } from "../ai/EnemyBurnReactionSystem.js";

export function isSpawnPositionClear(scene, x, y, padding = 42) {
  const environment = scene.roomManager?.roomEnvironment;
  // Prefer the environment runtime's shape-aware collision query. The fallback
  // keeps compatibility with tests and scenes that expose only game objects.
  if (typeof environment?.isPositionClear === "function") {
    if (!environment.isPositionClear(x, y, padding)) return false;
    if (typeof environment.isSafeSpawnPosition === "function" &&
        !environment.isSafeSpawnPosition(x, y, padding, "enemy")) return false;
    return true;
  }
  const objects = environment?.getGameObjects?.() ?? [];
  return objects.every(object => {
    const environmentalObject = object.environmentalObject;
    if (!environmentalObject?.blocksMovement || typeof object.getBounds !== "function") return true;
    const bounds = object.getBounds();
    const nearestX = Math.max(bounds.x, Math.min(x, bounds.x + bounds.width));
    const nearestY = Math.max(bounds.y, Math.min(y, bounds.y + bounds.height));
    return Math.hypot(x - nearestX, y - nearestY) >= padding;
  });
}

export function createEnemies(scene) {

  scene.enemies = scene.add.group();
}

function resolveLegacySpawnPoint(scene, room) {
  // Compatibility for older callers that do not yet provide a saved spawn
  // slot. These are deterministic room-relative anchors, not random samples
  // around the player. New room loading always supplies an explicit plan.
  const anchors = [
    { x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 },
    { x: 0.25, y: 0.75 }, { x: 0.75, y: 0.75 },
    { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.8 },
  ].map(point => ({ x: Math.round(point.x * room.width), y: Math.round(point.y * room.height) }));
  const player = scene.player?.sprite;
  anchors.sort((a, b) => {
    const da = player ? Math.hypot(a.x - player.x, a.y - player.y) : 0;
    const db = player ? Math.hypot(b.x - player.x, b.y - player.y) : 0;
    return db - da;
  });
  return anchors.find(point =>
    isPointInsideRoom(room, point.x, point.y, 36) &&
    isSpawnPositionClear(scene, point.x, point.y, 42)
  ) ?? null;
}

export function spawnEnemy(scene, enemyType = "blue", spawnOptions = {}) {
  if (scene.isGameOver) return null;

  const room = scene.roomManager?.currentRoomData;
  if (!room) return null;

  let rx = Number.isFinite(spawnOptions.x) ? spawnOptions.x : null;
  let ry = Number.isFinite(spawnOptions.y) ? spawnOptions.y : null;

  if (rx === null || ry === null) {
    const fallback = resolveLegacySpawnPoint(scene, room);
    if (!fallback) {
      console.warn(`No safe enemy spawn anchor was available in room "${room.id}".`);
      return null;
    }
    rx = fallback.x;
    ry = fallback.y;
  }

  // Explicit room spawn plans are authoritative. Refuse an invalid saved point
  // rather than silently moving an enemy to a random location.
  if (!isPointInsideRoom(room, rx, ry, 24) || !isSpawnPositionClear(scene, rx, ry, 34)) {
    console.warn(`Skipping invalid enemy spawn point for room "${room.id}" at (${rx}, ${ry}).`);
    return null;
  }

  const isBrute = enemyType === 'brute';
  const isRanged = enemyType === 'ranged';
  const isCharger = enemyType === 'charger';
  const isSkirmisher = enemyType === 'skirmisher';
  const isSummoner = enemyType === 'summoner';
  const isGuardian = enemyType === "guardian";

  let key;

  if (isRanged) {
    key = 'rangedEnemy'
  } else if (isSkirmisher) {
    key = 'skirmisherEnemy'
  } else if (isSummoner) {
    key = 'summonerEnemy'
  } else if (isGuardian) {
    key = "guardianEnemy"
  } else if (isCharger) {
    key = 'chargerEnemy'
  } else if (isBrute) {
    key = 'purpleBrute'
  } else {
    key = 'blueEnemy'
  }

  const sprite = scene.matter.add.sprite(
    rx, 
    ry, 
    key,
    undefined,
    {
      ignoreGravity: true,
      frictionAir: 0,
      density: 0.01,
    }
  );

  sprite.setFixedRotation();
  scene.enemies.add(sprite);

  let config;

  if (isGuardian) {
    config = {
      health: 11,
      speed: 2.0,
      hasPoise: true,
      poiseConfig: {
        maxPoise: 6.5,
        recoveryDelayMs: 1800,
        recoveryPerSecond: 15,
        breakDurationMs: 650,
        postBreakRecoveryRatio: 0.35,
        postBreakRecoveryDelayMs: 700,
        antiStunlockDurationMs: 1500,
        antiStunlockDamageMultiplier: 0.42,
      },
      damage: 8,
      score: 38,
      color: 0x3e9bc9,
      knockbackResistance: 0.78,
      behavior: "guardian",
      guardianTactics: {
        protectionRadius: 188,
        protectedDamageMultiplier: 0.65,
        allySearchRadius: 315,
        guardOffset: 72,
        guardMoveSpeedMultiplier: 0.92,
        soloPreferredDistance: 158,
        soloDistanceBand: 34,
        arrivalDistance: 13,
        routeSampleSpacing: 24,
        roomPadding: 30,
      },
      xp: 48,
      hitReactionDistance: 12,
      hitPushDuration: 75,
      hitStunDuration: 100,
    };
  } else if (isSummoner) {
    config = {
      health: 7,
      speed: 2.15,
      damage: 6,
      score: 36,
      color: 0xb44bd1,
      knockbackResistance: 0.58,
      behavior: "summoner",
      summonerTactics: {
        preferredDistance: 278,
        distanceBand: 48,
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
      },
      xp: 45,
      hitReactionDistance: 14,
      hitPushDuration: 55,
      hitStunDuration: 80,
    };
  } else if (isSkirmisher) {
    config = {
      health: 4,
      speed: 3.25,
      damage: 8,
      score: 24,
      color: 0x20c6b8,
      knockbackResistance: 0.28,
      behavior: "skirmisher",
      skirmisherTactics: {
        preferredDistance: 178,
        distanceBand: 42,
        orbitSpeedMultiplier: 0.92,
        directionChangeMs: 1850,
        lungeMinDistance: 105,
        lungeMaxDistance: 235,
        lungeCooldownMs: 2500,
        windupMs: 360,
        lungeDurationMs: 260,
        lungeSpeed: 7.8,
        recoveryMs: 650,
      },
      xp: 28,
      hitReactionDistance: 18,
      hitPushDuration: 65,
      hitStunDuration: 100,
    };
  } else if(isRanged) {
    config = {
      health: 2,
      speed: 4,
      damage: 8,
      score: 25,
      color: 0xffa500,
      knockbackResistance: 0.2,
      preferredDistance: 250,
      state: 'kite',
      burstShots: 3,
      burstDelay: 150,
      burstCooldown: 1500,
      repositionTime: 500,
      coverTactics: {
        enabled: true,
        hideDurationMs: 650,
        searchRetryMs: 1100,
        burstShots: 2,
        burstDelayMs: 180,
      },
      xp: 30,
      hitReactionDistance: 10,
      hitPushDuration: 50,
      hitStunDuration: 80,
    };
  } else if (isCharger) {
    config = {
      health: 15,
      speed: 2.5,
      hasPoise: true,
      poiseConfig: {
        maxPoise: 12,
        recoveryDelayMs: 1900,
        recoveryPerSecond: 12,
        breakDurationMs: 750,
        postBreakRecoveryRatio: 0.4,
        postBreakRecoveryDelayMs: 850,
        antiStunlockDurationMs: 1800,
        antiStunlockDamageMultiplier: 0.4,
      },
      damage: 10,
      score: 30,
      color: 0xff8800,
      behavior: 'charger',
      chargeTriggerDistance: 300,
      chargeTelegraphTime: 600,
      chargeCooldown: 1800,
      chargeSpeed: 7,
      chargeDuration: 500,
      chargeRecovery: 600,
      chargeKnockback: 3000,
      xp: 40,
      hitReactionDistance: 25,
      hitPushDuration: 80,
      hitStunDuration: 120,
      chargeHitReactionDistance: 30,
      chargeHitPushDuration: 120,
      chargeHitStunDuration: 300,
    }
  }
  else if (isBrute) {
    config = {
      health:6,
      speed:1.5,
      hasPoise: true,
      poiseConfig: {
        maxPoise: 4.5,
        recoveryDelayMs: 1800,
        recoveryPerSecond: 13,
        breakDurationMs: 600,
        postBreakRecoveryRatio: 0.35,
        postBreakRecoveryDelayMs: 650,
        antiStunlockDurationMs: 1400,
        antiStunlockDamageMultiplier: 0.42,
      },
      damage:20,
      score:30,
      color:0x800080,
      knockbackResistance:1,
      xp: 35,
      hitReactionDistance: 35,
      hitStunDuration: 160,
    }
  } else {
    config = {
      health:3,
      speed:4,
      damage:10,
      score:10,
      color:0x0000ff,
      knockbackResistance:0.35,
      xp: 20,
      hitReactionDistance: 20,
      hitStunDuration: 120,
    }
  }

  if (spawnOptions.summoned) {
    // Summoned minions are persistent encounter entries, but intentionally do
    // not award score/XP: otherwise the Summoner could be used as an XP farm.
    config = {
      ...config,
      health: 2,
      speed: 3.35,
      damage: 6,
      score: 0,
      xp: 0,
      color: 0xb58ac6,
      knockbackResistance: 0.28,
    };
    sprite.setTint?.(0xb58ac6);
  }
  if (typeof spawnOptions.hasPoise === "boolean") config.hasPoise = spawnOptions.hasPoise;
  if (spawnOptions.poiseConfig && typeof spawnOptions.poiseConfig === "object") {
    config.poiseConfig = { ...(config.poiseConfig ?? {}), ...structuredClone(spawnOptions.poiseConfig) };
  }
  const requestedHealthBarMode = spawnOptions.healthBarMode ?? config.healthBarMode ?? "on-damage";
  config.healthBarMode = ["always", "on-damage", "hidden"].includes(requestedHealthBarMode)
    ? requestedHealthBarMode
    : "on-damage";
  config.id = spawnOptions.id ?? null;
  config.spawnPointId = spawnOptions.spawnPointId ?? null;
  config.spawnRole = spawnOptions.role ?? null;
  config.isSummoned = Boolean(spawnOptions.summoned);
  config.summonedBy = spawnOptions.summonedBy ?? null;
  config.enemyType = enemyType;
  config.burnReactionProfileId = spawnOptions.burnReactionProfileId ??
    resolveEnemyBurnReactionProfileId(enemyType, null, Boolean(spawnOptions.summoned));
  config.burnReactionConfig = spawnOptions.burnReactionConfig && typeof spawnOptions.burnReactionConfig === "object"
    ? { ...spawnOptions.burnReactionConfig }
    : {};
  config.counterplayProfileId = resolveEnemyCounterplayProfileId(
    enemyType,
    spawnOptions.counterplayProfileId,
    Boolean(spawnOptions.summoned),
  );
  config.environmentalTacticsProfileId = spawnOptions.environmentalTacticsProfileId ??
    resolveEnvironmentalTacticalProfile(enemyType, Boolean(spawnOptions.summoned));
  config.environmentalTacticsConfig = spawnOptions.environmentalTacticsConfig && typeof spawnOptions.environmentalTacticsConfig === "object"
    ? { ...spawnOptions.environmentalTacticsConfig }
    : {};
  return new Enemy(sprite, config, scene);
}

function spawnSummonedMinion(scene, summoner, position, waveIndex, index) {
  const room = scene.roomManager?.currentRoomData;
  const plan = room?.enemySpawnPlan;
  if (!room || !plan || !summoner) return null;

  const ownerId = summoner.id ?? `${room.id}:summoner:${summoner.spawnPointId ?? "slot"}`;
  const id = `${ownerId}:summon-${waveIndex}-${index}`;
  const spawnPointId = `${ownerId}:summon-slot-${waveIndex}-${index}`;
  if (plan.entries.some(entry => entry.id === id)) return null;

  const minion = spawnEnemy(scene, "blue", {
    id,
    spawnPointId,
    role: "melee",
    x: position.x,
    y: position.y,
    summoned: true,
    summonedBy: ownerId,
    summonWave: waveIndex,
  });
  if (!minion) return null;

  // Add the successful summon to the room's canonical spawn plan. It will be
  // recreated at this exact position on revisit unless its stable ID was
  // recorded as defeated in RoomState.
  room.setEnemySpawnPlan({
    ...plan,
    entries: [...plan.entries, {
      id,
      enemyType: "blue",
      spawnPointId,
      x: position.x,
      y: position.y,
      role: "melee",
      tier: 1,
      budgetCost: 0,
      summoned: true,
      summonedBy: ownerId,
      summonWave: waveIndex,
    }],
  });
  return minion;
}

function stopTestActorMovement(enemy, sprite) {
  sprite?.setVelocity?.(0, 0);
  if (Number.isFinite(enemy?.kbX)) enemy.kbX = 0;
  if (Number.isFinite(enemy?.kbY)) enemy.kbY = 0;
}

function updateEnemyBehaviorAI(scene, sprite, enemy, { allowReactiveResponses = true } = {}) {
  // Environmental awareness and Burn reactions are distinct from the enemy's
  // attack/ability AI. Stationary Attacker suppresses these movement-oriented
  // responses, while Immobile AI continues to process them without moving.
  if (allowReactiveResponses && updateEnvironmentalTacticalAI(enemy, scene)) return;
  if (allowReactiveResponses && scene.enemyBurnReactionSystem?.updateEnemy?.(enemy)) return;

  if (enemy.behavior === "guardian" && updateGuardianAI(enemy, scene)) {
    return;
  }

  if (enemy.behavior === "summoner" && updateSummonerAI(
    enemy,
    scene,
    (summoner, position, waveIndex, index) => spawnSummonedMinion(
      scene, summoner, position, waveIndex, index,
    ),
  )) {
    return;
  }

  if (enemy.behavior === "skirmisher" && updateSkirmisherAI(enemy, scene)) {
    return;
  }

  // Only explicitly configured ranged archetypes use cover. If no suitable
  // cover exists, the helper returns false and the legacy AI remains active.
  if (enemy.usesCover && updateCoverCombatAI(enemy, scene)) {
    return;
  }

  if (enemy.behavior === 'charger') {
    enemy.updateCharger();
    return;
  }
  if (enemy.state === 'burst') {
    enemy.updateBurst();
    return;
  }

  if (enemy.state === 'reposition') {
    enemy.updateReposition();
    return;
  }

  if (enemy.state === 'kite') {
    const distance = Phaser.Math.Distance.Between(
      sprite.x,
      sprite.y,
      scene.player.sprite.x,
      scene.player.sprite.y
    );

    const angle = Phaser.Math.Angle.Between(
      sprite.x,
      sprite.y,
      scene.player.sprite.x,
      scene.player.sprite.y
    );

    if (distance > enemy.preferredDistance + 30) {
      sprite.setVelocity(
        Math.cos(angle) * enemy.speed,
        Math.sin(angle) * enemy.speed,
      );
    } else if (distance < enemy.preferredDistance - 30) {
      sprite.setVelocity(
        -Math.cos(angle) * enemy.speed,
        -Math.sin(angle) * enemy.speed,
      );
    } else {
      sprite.setVelocity(0, 0);

      if (
        scene.time.now - enemy.lastBurst >= enemy.burstCooldown
      ) {
        enemy.startBurst();
      }
    }
    return;
  }

  const angle = Phaser.Math.Angle.Between(
    sprite.x,
    sprite.y,
    scene.player.sprite.x,
    scene.player.sprite.y
  );

  sprite.setVelocity(
    Math.cos(angle) * enemy.speed + enemy.kbX,
    Math.sin(angle) * enemy.speed + enemy.kbY
  );

  enemy.kbX *= 0.85;
  enemy.kbY *= 0.85;
}

export function updateEnemies(scene) {
  const sprites = scene.enemies.getChildren();
  // Cleared rooms normally leave the encounter AI dormant. Developer-spawned
  // test enemies are an explicit exception so the Combat Test Lab still works
  // after the procedural encounter has been defeated.
  const encounterActive = !scene.roomManager || scene.roomManager.isEncounterActive !== false;
  const updateableSprites = encounterActive
    ? sprites
    : sprites.filter(sprite => sprite?.enemy?.isDeveloperSpawned === true);
  if (!encounterActive) {
    sprites.filter(sprite => !updateableSprites.includes(sprite)).forEach(sprite => sprite.setVelocity(0, 0));
  }

  // Protection is recalculated by living Guardians every frame. Reset first so
  // allies immediately lose the benefit when a Guardian dies or moves away.
  updateableSprites.forEach(sprite => {
    const ally = sprite?.enemy;
    if (!ally) return;
    ally.damageTakenMultiplier = 1;
    ally.protectedByGuardianId = null;
  });

  // Test behavior/health controls are read only for developer-spawned actors.
  // Production enemies retain the exact normal AI and lethal-damage behavior.
  updateableSprites.forEach(sprite => {
    const enemy = sprite.enemy;
    if (!enemy || enemy.isDead || sprite.active === false) return;

    enemy.updatePoise?.(scene.game?.loop?.delta ?? 0);
    if (enemy.isPoiseBroken) {
      stopTestActorMovement(enemy, sprite);
      return;
    }
    if (scene.statusEffectSystem?.isStunned?.(enemy)) {
      stopTestActorMovement(enemy, sprite);
      return;
    }

    const testMode = enemy.isDeveloperSpawned === true
      ? enemy.testBehaviorMode ?? "full-ai"
      : "full-ai";

    if (testMode === "passive-target") {
      stopTestActorMovement(enemy, sprite);
      return;
    }

    updateEnemyBehaviorAI(scene, sprite, enemy, {
      allowReactiveResponses: testMode !== "stationary-attacker",
    });

    if (testMode === "stationary-attacker" || testMode === "immobile-ai") {
      stopTestActorMovement(enemy, sprite);
    }
  });
}

export function hitEnemy(scene, bullet, sprite) {

  const enemy = sprite.enemy;

  const context = new DamageContext({
    source: bullet,
    target: enemy,
    baseDamage: bullet.projectile
      ? bullet.projectile.getImpactDamage()
      : bullet.damage,
    type: bullet.projectile?.damageType ?? bullet.damageType ?? DamageType.KINETIC,
    hitX: bullet.x,
    hitY: bullet.y,
    knockBackStrength: 2.5,
  });

  DamageSystem.apply(context);
}