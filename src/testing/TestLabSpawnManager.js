import { spawnEnemy, isSpawnPositionClear } from "../managers/EnemyManager.js";
import { isPointInsideRoom } from "../world/RoomGeometry.js";
import Boss from "../entities/Boss.js";

export const TEST_ACTOR_BEHAVIOR_MODES = Object.freeze([
  { id: "full-ai", label: "Full AI" },
  { id: "passive-target", label: "Passive Target" },
  { id: "stationary-attacker", label: "Stationary Attacker" },
  { id: "immobile-ai", label: "Immobile AI" },
]);

export const TEST_ACTOR_HEALTH_MODES = Object.freeze([
  { id: "normal", label: "Normal" },
  { id: "immortal", label: "Immortal" },
]);

const VALID_BEHAVIOR_MODES = new Set(TEST_ACTOR_BEHAVIOR_MODES.map(mode => mode.id));
const VALID_HEALTH_MODES = new Set(TEST_ACTOR_HEALTH_MODES.map(mode => mode.id));

export const TEST_LAB_ENEMY_TYPES = Object.freeze([
  { id: "blue", label: "Blue / Standard" },
  { id: "ranged", label: "Ranged" },
  { id: "brute", label: "Brute" },
  { id: "charger", label: "Charger" },
  { id: "skirmisher", label: "Skirmisher" },
  { id: "summoner", label: "Summoner" },
  { id: "guardian", label: "Guardian" },
  { id: "boss", label: "Boss" },
]);

const DEFAULT_OBSTACLE_SIZE = Object.freeze({
  stone_pillar: [58, 58],
  wooden_barricade: [104, 32],
  stone_wall_segment: [104, 28],
  reinforced_concrete_pillar: [60, 60],
  steel_conduit: [96, 22],
  water_pool: [102, 68],
  pit: [68, 68],
  spike_trap: [64, 52],
});

const clampInteger = (value, min, max, fallback) => Number.isFinite(value)
  ? Math.max(min, Math.min(max, Math.floor(value)))
  : fallback;

/**
 * Developer-only spawn registry. Spawned enemies use the normal Enemy and
 * reward path; spawned obstacles use the active RoomEnvironmentRuntime.
 * These entities are temporary to the current room and never enter saved room
 * layouts or environmental object state.
 */
export default class TestLabSpawnManager {
  constructor(scene) {
    if (!scene) throw new TypeError("TestLabSpawnManager requires a GameScene.");
    this.scene = scene;
    this.entries = [];
    this.nextId = 1;
  }

  getEnemyTypes() {
    return TEST_LAB_ENEMY_TYPES.map(type => ({ ...type }));
  }

  getObstacleTypes() {
    const registry = this.scene?.roomManager?.environmentObjectRegistry;
    return (registry?.list?.() ?? []).map(definition => ({
      id: definition.id,
      label: definition.name,
      category: definition.category,
      definition,
    }));
  }

  getEntries() {
    this.entries = this.entries.filter(entry => {
      if (!entry) return false;
      if (entry.kind === "enemy" || entry.kind === "boss") return Boolean(entry.entity && !entry.entity.isDead && entry.entity.sprite?.active !== false);
      return Boolean(entry.instance?.isTemporary && entry.instance.gameObject?.active !== false);
    });
    return this.entries.map(entry => ({
      id: entry.id,
      kind: entry.kind,
      typeId: entry.typeId,
      label: entry.label,
      x: entry.kind === "enemy" || entry.kind === "boss" ? entry.entity.sprite.x : entry.instance.placement.x,
      y: entry.kind === "enemy" || entry.kind === "boss" ? entry.entity.sprite.y : entry.instance.placement.y,
      destroyed: entry.kind === "obstacle" && Boolean(entry.instance.isDestroyed),
      behaviorMode: entry.kind === "enemy" || entry.kind === "boss"
        ? (entry.entity.testBehaviorMode ?? "full-ai")
        : null,
      healthMode: entry.kind === "enemy" || entry.kind === "boss"
        ? (entry.entity.testHealthMode ?? "normal")
        : null,
      health: entry.kind === "enemy" || entry.kind === "boss" ? entry.entity.health : null,
      maxHealth: entry.kind === "enemy" || entry.kind === "boss" ? entry.entity.maxHealth : null,
    }));
  }

  getEntry(id) {
    return this.entries.find(entry => entry.id === id) ?? null;
  }

  getPlayerAnchor() {
    const player = this.scene?.player?.sprite;
    if (!player || !Number.isFinite(player.x) || !Number.isFinite(player.y)) return null;
    return { x: player.x, y: player.y };
  }

  getCursorAnchor() {
    const pointer = this.scene?.input?.activePointer;
    if (!pointer) return null;
    if (Number.isFinite(pointer.worldX) && Number.isFinite(pointer.worldY)) {
      return { x: pointer.worldX, y: pointer.worldY };
    }
    const worldPoint = this.scene?.cameras?.main?.getWorldPoint?.(pointer.x, pointer.y);
    if (worldPoint && Number.isFinite(worldPoint.x) && Number.isFinite(worldPoint.y)) return worldPoint;
    return null;
  }

  buildCandidatePositions(anchor, { radii = [135, 175, 215, 255, 295], startAngle = -Math.PI / 2, count = 16 } = {}) {
    const candidates = [];
    for (const radius of radii) {
      for (let index = 0; index < count; index++) {
        const angle = startAngle + (Math.PI * 2 * index) / count;
        candidates.push({
          x: anchor.x + Math.cos(angle) * radius,
          y: anchor.y + Math.sin(angle) * radius,
        });
      }
    }
    return candidates;
  }

  isEnemyCandidateClear(x, y) {
    const room = this.scene?.roomManager?.currentRoomData;
    if (!room || !isPointInsideRoom(room, x, y, 34)) return false;
    if (!isSpawnPositionClear(this.scene, x, y, 38)) return false;
    const player = this.getPlayerAnchor();
    if (player && Math.hypot(x - player.x, y - player.y) < 100) return false;
    const activeEnemies = this.scene?.enemies?.getChildren?.() ?? [];
    if (activeEnemies.some(sprite => sprite?.active !== false && sprite.enemy &&
      Math.hypot(x - sprite.x, y - sprite.y) < 58)) return false;
    return true;
  }

  findEnemyPosition(anchor, { preferredAngle = -Math.PI / 2, layout = "near-player" } = {}) {
    if (!anchor) return null;
    const candidates = layout === "at-cursor"
      ? [
          { x: anchor.x, y: anchor.y },
          ...this.buildCandidatePositions(anchor, { radii: [55, 85, 120, 160, 205], startAngle: preferredAngle, count: 16 }),
        ]
      : this.buildCandidatePositions(anchor, {
          radii: [135, 165, 195, 230, 270, 310],
          startAngle: preferredAngle,
          count: 16,
        });
    return candidates.find(point => this.isEnemyCandidateClear(point.x, point.y)) ?? null;
  }

  findObstaclePosition(definition, anchor, { layout = "near-player" } = {}) {
    const runtime = this.scene?.roomManager?.roomEnvironment;
    const room = this.scene?.roomManager?.currentRoomData;
    if (!runtime || !room || !anchor) return null;
    const size = DEFAULT_OBSTACLE_SIZE[definition.id] ?? [64, 64];
    const [width, height] = size;
    const radius = Math.max(width, height) / 2;
    const isSolid = definition.collision?.mode === "solid" && definition.collision?.blocksMovement;
    const player = this.getPlayerAnchor();
    const candidates = layout === "at-cursor"
      ? [
          { x: anchor.x, y: anchor.y },
          ...this.buildCandidatePositions(anchor, { radii: [45, 75, 110, 150, 195], startAngle: -Math.PI / 2, count: 16 }),
        ]
      : this.buildCandidatePositions(anchor, {
          radii: isSolid ? [150, 190, 230, 270, 310] : [105, 145, 185, 225, 265],
          startAngle: -Math.PI / 2,
          count: 16,
        });
    const activeEnemies = this.scene?.enemies?.getChildren?.() ?? [];
    return candidates.find(point => {
      if (!isPointInsideRoom(room, point.x, point.y, radius + 8)) return false;
      if (isSolid && player && Math.hypot(point.x - player.x, point.y - player.y) < radius + 58) return false;
      if (isSolid && activeEnemies.some(sprite => sprite?.active !== false && sprite.enemy &&
        Math.hypot(point.x - sprite.x, point.y - sprite.y) < radius + 34)) return false;
      return runtime.canPlaceTemporaryObject(definition.id, point.x, point.y, width, height);
    }) ?? null;
  }

  spawn(category, typeId, options = {}) {
    if (category === "enemy") return this.spawnEnemies(typeId, options);
    if (category === "obstacle") return this.spawnObstacle(typeId, options);
    return { ok: false, reason: "Choose an enemy or obstacle category." };
  }

  spawnEnemies(enemyType, {
    quantity = 1,
    layout = "near-player",
    behaviorMode = "full-ai",
    healthMode = "normal",
  } = {}) {
    if (!TEST_LAB_ENEMY_TYPES.some(type => type.id === enemyType)) {
      return { ok: false, reason: `Unknown enemy type "${enemyType}".` };
    }
    if (enemyType === "boss") return this.spawnBoss({ layout, behaviorMode, healthMode });
    if (!VALID_BEHAVIOR_MODES.has(behaviorMode)) behaviorMode = "full-ai";
    if (!VALID_HEALTH_MODES.has(healthMode)) healthMode = "normal";
    const room = this.scene?.roomManager?.currentRoomData;
    const anchor = layout === "at-cursor" ? this.getCursorAnchor() : this.getPlayerAnchor();
    if (!room || !anchor) return { ok: false, reason: layout === "at-cursor" ? "Move the pointer into the room before spawning." : "A loaded room and player position are required." };

    const count = clampInteger(quantity, 1, 10, 1);
    const spawned = [];
    const failed = [];
    for (let index = 0; index < count; index++) {
      const preferredAngle = layout === "formation"
        ? -Math.PI / 2 + (Math.PI * 2 * index) / count
        : -Math.PI / 2 + (index * 0.72);
      const position = this.findEnemyPosition(anchor, { preferredAngle, layout });
      if (!position) {
        failed.push(index + 1);
        continue;
      }
      // Do not assign a room-plan ID: test kills still use the real score/XP
      // reward path, but are not written into the room's authored defeat list.
      const enemy = spawnEnemy(this.scene, enemyType, { x: position.x, y: position.y });
      if (!enemy) {
        failed.push(index + 1);
        continue;
      }
      const id = `test-enemy-${this.nextId++}`;
      enemy.isDeveloperSpawned = true;
      enemy.testSpawnId = id;
      enemy.sprite.testSpawned = true;
      enemy.testBehaviorMode = "full-ai";
      enemy.testHealthMode = "normal";
      enemy.setTestBehaviorMode?.(behaviorMode);
      enemy.setTestHealthMode?.(healthMode);
      const type = TEST_LAB_ENEMY_TYPES.find(item => item.id === enemyType);
      const entry = {
        id,
        kind: "enemy",
        typeId: enemyType,
        label: type?.label ?? enemyType,
        entity: enemy,
        sprite: enemy.sprite,
      };
      this.entries.push(entry);
      spawned.push(entry);
    }

    return {
      ok: spawned.length > 0,
      entries: spawned,
      spawnedCount: spawned.length,
      failedCount: failed.length,
      reason: spawned.length ? null : "No safe enemy spawn position is available in this room.",
    };
  }

  spawnBoss({ layout = "near-player", behaviorMode = "full-ai", healthMode = "normal" } = {}) {
    const roomManager = this.scene?.roomManager;
    if (!roomManager?.currentRoomData || !this.scene?.bosses?.add) {
      return { ok: false, reason: "A loaded room is required to spawn a boss." };
    }
    if (roomManager.boss && !roomManager.boss.isDead && roomManager.boss.sprite?.active !== false) {
      return { ok: false, reason: "A boss is already active. Remove or defeat it before spawning another." };
    }
    const anchor = layout === "at-cursor" ? this.getCursorAnchor() : this.getPlayerAnchor();
    if (!anchor) return { ok: false, reason: layout === "at-cursor" ? "Move the pointer into the room before spawning." : "A player position is required." };
    const position = this.findEnemyPosition(anchor, { preferredAngle: -Math.PI / 2, layout });
    if (!position) return { ok: false, reason: "No safe position is available for the test boss." };
    const sprite = this.scene.matter.add.sprite(position.x, position.y, "boss", undefined, {
      isStatic: true,
      ignoreGravity: true,
    });
    sprite.setFixedRotation?.();
    this.scene.bosses.add(sprite);
    const boss = new Boss(sprite, this.scene, { isDeveloperSpawned: true });
    boss.testBehaviorMode = "full-ai";
    boss.testHealthMode = "normal";
    boss.setTestBehaviorMode?.(VALID_BEHAVIOR_MODES.has(behaviorMode) ? behaviorMode : "full-ai");
    boss.setTestHealthMode?.(VALID_HEALTH_MODES.has(healthMode) ? healthMode : "normal");
    boss.testSpawnId = `test-boss-${this.nextId++}`;
    sprite.testSpawned = true;
    roomManager.boss = boss;
    const entry = {
      id: boss.testSpawnId,
      kind: "boss",
      typeId: "boss",
      label: boss.displayName ?? "Boss",
      entity: boss,
      sprite,
    };
    this.entries.push(entry);
    return { ok: true, entries: [entry], spawnedCount: 1, failedCount: 0 };
  }

  spawnObstacle(definitionId, { layout = "near-player" } = {}) {
    const runtime = this.scene?.roomManager?.roomEnvironment;
    const anchor = layout === "at-cursor" ? this.getCursorAnchor() : this.getPlayerAnchor();
    if (!runtime || !anchor) return { ok: false, reason: layout === "at-cursor" ? "Move the pointer into the room before spawning." : "Room environmental runtime or player position is unavailable." };
    const definition = this.scene.roomManager.environmentObjectRegistry.get(definitionId);
    if (!definition) return { ok: false, reason: `Unknown obstacle "${definitionId}".` };
    const position = this.findObstaclePosition(definition, anchor, { layout });
    if (!position) return { ok: false, reason: "No suitable position is available for that obstacle." };
    const [width, height] = DEFAULT_OBSTACLE_SIZE[definitionId] ?? [64, 64];
    const result = runtime.createTemporaryPlacement(definitionId, position.x, position.y, { width, height });
    if (!result.ok) return { ok: false, reason: "The environmental object could not be created." };
    const id = `test-obstacle-${this.nextId++}`;
    result.instance.testSpawnId = id;
    const entry = {
      id,
      kind: "obstacle",
      typeId: definitionId,
      label: definition.name,
      instance: result.instance,
    };
    this.entries.push(entry);
    return { ok: true, entries: [entry], spawnedCount: 1, failedCount: 0 };
  }


  getActorControlState(id) {
    const entry = this.getEntry(id);
    if (!entry || !["enemy", "boss"].includes(entry.kind) || !entry.entity?.isDeveloperSpawned) return null;
    return {
      id: entry.id,
      kind: entry.kind,
      behaviorMode: entry.entity.testBehaviorMode ?? "full-ai",
      healthMode: entry.entity.testHealthMode ?? "normal",
      health: entry.entity.health,
      maxHealth: entry.entity.maxHealth,
    };
  }

  setActorBehaviorMode(id, mode) {
    const entry = this.getEntry(id);
    if (!entry || !["enemy", "boss"].includes(entry.kind) || !entry.entity?.isDeveloperSpawned) {
      return { ok: false, reason: "Select a spawned test enemy or boss first." };
    }
    if (!VALID_BEHAVIOR_MODES.has(mode)) {
      return { ok: false, reason: `Unknown test behavior mode "${mode}".` };
    }
    const actor = entry.entity;
    actor.testBehaviorMode = mode;
    const applied = typeof actor.setTestBehaviorMode === "function"
      ? actor.setTestBehaviorMode(mode)
      : false;
    if (!applied) {
      actor.testBehaviorMode = mode;
      if (mode !== "full-ai") {
        actor.sprite?.setVelocity?.(0, 0);
        if (Number.isFinite(actor.kbX)) actor.kbX = 0;
        if (Number.isFinite(actor.kbY)) actor.kbY = 0;
      }
    }
    return { ok: true, behaviorMode: mode, id: entry.id };
  }

  setActorHealthMode(id, mode) {
    const entry = this.getEntry(id);
    if (!entry || !["enemy", "boss"].includes(entry.kind) || !entry.entity?.isDeveloperSpawned) {
      return { ok: false, reason: "Select a spawned test enemy or boss first." };
    }
    if (!VALID_HEALTH_MODES.has(mode)) {
      return { ok: false, reason: `Unknown test health mode "${mode}".` };
    }
    const applied = typeof entry.entity.setTestHealthMode === "function"
      ? entry.entity.setTestHealthMode(mode)
      : false;
    if (!applied) entry.entity.testHealthMode = mode;
    return { ok: true, healthMode: mode, id: entry.id };
  }

  getActorEntries() {
    return this.getEntries().filter(entry =>
      (entry.kind === "enemy" || entry.kind === "boss") && entry.id && entry.healthMode !== null
    );
  }

  setActorBehaviorModeAll(mode) {
    if (!VALID_BEHAVIOR_MODES.has(mode)) return { ok: false, count: 0, reason: `Unknown test behavior mode "${mode}".` };
    const entries = this.getActorEntries();
    let count = 0;
    for (const entry of entries) {
      if (this.setActorBehaviorMode(entry.id, mode).ok) count += 1;
    }
    return { ok: count > 0, count, behaviorMode: mode, reason: count ? null : "No live test enemies or bosses are available." };
  }

  setActorHealthModeAll(mode) {
    if (!VALID_HEALTH_MODES.has(mode)) return { ok: false, count: 0, reason: `Unknown test health mode "${mode}".` };
    const entries = this.getActorEntries();
    let count = 0;
    for (const entry of entries) {
      if (this.setActorHealthMode(entry.id, mode).ok) count += 1;
    }
    return { ok: count > 0, count, healthMode: mode, reason: count ? null : "No live test enemies or bosses are available." };
  }

  removeAllActors() {
    const ids = this.getActorEntries().map(entry => entry.id);
    let removed = 0;
    for (const id of ids) if (this.remove(id)) removed += 1;
    return removed;
  }

  remove(id) {
    const entry = this.getEntry(id);
    if (!entry) return false;
    if (entry.kind === "enemy" || entry.kind === "boss") {
      this.scene?.statusEffectSystem?.clearTarget?.(entry.entity);
      entry.entity.guardianAuraVisual?.destroy?.();
      if (entry.kind === "boss" && this.scene?.roomManager?.boss === entry.entity) {
        this.scene.roomManager.boss = null;
      }
      if (entry.kind === "boss") this.scene?.bosses?.remove?.(entry.sprite, false, false);
      else this.scene?.enemies?.remove?.(entry.sprite, false, false);
      if (entry.sprite?.active !== false) entry.sprite.destroy?.();
    } else {
      this.scene?.roomManager?.roomEnvironment?.removeTemporaryObject?.(entry.instance);
    }
    this.entries = this.entries.filter(candidate => candidate !== entry);
    return true;
  }

  removeAll() {
    const count = this.entries.length;
    for (const entry of [...this.entries]) this.remove(entry.id);
    // The runtime also owns temporary objects. This catches any object whose
    // tracking entry was pruned after external destruction/recreation.
    this.scene?.roomManager?.roomEnvironment?.removeAllTemporaryObjects?.();
    this.entries = [];
    return count;
  }

  clearAll({ reason = "manual" } = {}) {
    const count = this.removeAll();
    this.lastClearReason = reason;
    return count;
  }

  destroy() {
    this.clearAll({ reason: "scene-shutdown" });
    this.scene = null;
  }
}
