import assert from "node:assert/strict";
import TestLabSpawnManager from "../../src/testing/TestLabSpawnManager.js";
import { createDefaultEnvironmentalObjectRegistry } from "../../src/world/EnvironmentalObjectRegistry.js";
import { createDefaultMaterialProfileRegistry } from "../../src/world/MaterialProfileRegistry.js";
import RoomEnvironmentRuntime from "../../src/world/RoomEnvironmentRuntime.js";
import { updateEnemies } from "../../src/managers/EnemyManager.js";
import RoomManager from "../../src/managers/RoomManager.js";

function makeGameObject(x, y, width = 24, height = 24) {
  return {
    x, y, width, height, active: true, alpha: 1, body: null,
    setFixedRotation() { return this; },
    setVelocity(vx, vy) { this.velocityX = vx; this.velocityY = vy; return this; },
    setTint() { return this; },
    clearTint() { return this; },
    setStrokeStyle() { return this; },
    setDepth() { return this; },
    setRotation() { return this; },
    setFillStyle() { return this; },
    setAlpha(value) { this.alpha = value; return this; },
    setSensor(value) { this.body = this.body ?? {}; this.body.isSensor = value; return this; },
    setOrigin() { return this; },
    setPosition(nextX, nextY) { this.x = nextX; this.y = nextY; return this; },
    setText(value) { this.text = value; return this; },
    setVisible(value) { this.visible = value; return this; },
    destroy() { this.active = false; },
  };
}

function makeGroup() {
  const children = [];
  return {
    add(item) { if (!children.includes(item)) children.push(item); return item; },
    remove(item) { const index = children.indexOf(item); if (index >= 0) children.splice(index, 1); return item; },
    getChildren() { return children; },
  };
}

const PhaserMath = {
  Clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
  FloatBetween: (min, max) => (min + max) / 2,
  Angle: { Between: (x1, y1, x2, y2) => Math.atan2(y2 - y1, x2 - x1) },
  Distance: { Between: (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1) },
};
globalThis.Phaser ??= { Math: PhaserMath };
globalThis.Phaser.Math = { ...globalThis.Phaser.Math, ...PhaserMath };

let experienceGained = 0;
const room = {
  id: "test-lab-room",
  width: 800,
  height: 800,
  shape: "rectangle",
  outlinePoints: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 800 }, { x: 0, y: 800 }],
  roomLayout: { placements: [] },
};
let persistedObjectState = 0;
let persistedEffectState = 0;
const roomState = {
  getEnvironmentalObjectState: () => null,
  getEnvironmentalObjectEffects: () => ({}),
  setEnvironmentalObjectState() { persistedObjectState += 1; },
  setEnvironmentalObjectEffects() { persistedEffectState += 1; },
};
const scene = {
  isGameOver: false,
  score: 0,
  time: { now: 0 },
  game: { loop: { delta: 16 } },
  tweens: { add() {} },
  add: {
    rectangle: (x, y, width, height) => makeGameObject(x, y, width, height),
    ellipse: (x, y, width, height) => makeGameObject(x, y, width, height),
    text: (x, y, text) => Object.assign(makeGameObject(x, y), { text }),
  },
  matter: {
    add: {
      gameObject(object, options) { object.body = { ...options }; return object; },
      sprite(x, y) { return makeGameObject(x, y); },
    },
  },
  enemies: makeGroup(),
  bosses: makeGroup(),
  input: { activePointer: { x: 620, y: 540, worldX: 620, worldY: 540 } },
  player: {
    sprite: makeGameObject(400, 400),
    gainExperience(value) { experienceGained += value; },
  },
  statusEffectSystem: { clearTarget() {} },
};
const objectRegistry = createDefaultEnvironmentalObjectRegistry();
const materialRegistry = createDefaultMaterialProfileRegistry();
const roomEnvironment = new RoomEnvironmentRuntime(scene, room, {
  registry: objectRegistry,
  materialRegistry,
  roomState,
});
let bossDefeatedCalls = 0;
scene.roomManager = {
  currentRoomData: room,
  currentRoomId: room.id,
  isEncounterActive: false,
  environmentObjectRegistry: objectRegistry,
  roomEnvironment,
  boss: null,
  bossDefeated() { bossDefeatedCalls += 1; },
};

const manager = new TestLabSpawnManager(scene);
assert.equal(manager.getEnemyTypes().length, 8, "all seven regular enemy archetypes and the boss test spawn should be available");
assert.ok(manager.getObstacleTypes().some(item => item.id === "water_pool"));
assert.ok(manager.getObstacleTypes().some(item => item.id === "reinforced_concrete_pillar"));

const spawnedEnemies = manager.spawn("enemy", "blue", { quantity: 3, layout: "formation" });
assert.equal(spawnedEnemies.ok, true);
assert.equal(spawnedEnemies.spawnedCount, 3);
assert.ok(spawnedEnemies.entries.every(entry => entry.entity.isDeveloperSpawned));
assert.ok(spawnedEnemies.entries.every(entry => entry.entity.score > 0 && entry.entity.xp > 0),
  "test-spawned enemies retain their normal score and XP rewards");
assert.ok(spawnedEnemies.entries.every(entry => entry.entity.id === null),
  "test enemies do not enter the saved authored room-defeat list");

// Test actors expose independent behavior and health controls through the spawn manager.
const controlledEntry = spawnedEnemies.entries[2];
assert.deepEqual(manager.getActorControlState(controlledEntry.id), {
  id: controlledEntry.id,
  kind: "enemy",
  behaviorMode: "full-ai",
  healthMode: "normal",
  health: controlledEntry.entity.health,
  maxHealth: controlledEntry.entity.maxHealth,
});
assert.equal(manager.setActorBehaviorMode(controlledEntry.id, "passive-target").ok, true);
assert.equal(controlledEntry.entity.testBehaviorMode, "passive-target");
assert.equal(controlledEntry.sprite.velocityX ?? 0, 0, "switching to Passive Target immediately stops horizontal movement");
assert.equal(controlledEntry.sprite.velocityY ?? 0, 0, "switching to Passive Target immediately stops vertical movement");
assert.equal(manager.setActorBehaviorMode(controlledEntry.id, "immobile-ai").ok, true);
assert.equal(controlledEntry.entity.testBehaviorMode, "immobile-ai");
assert.equal(manager.setActorBehaviorMode(controlledEntry.id, "invalid-mode").ok, false);
assert.equal(manager.setActorHealthMode(controlledEntry.id, "immortal").ok, true);
assert.equal(controlledEntry.entity.testHealthMode, "immortal");
assert.equal(manager.setActorHealthMode(controlledEntry.id, "invalid-mode").ok, false);


// Behavior and health can now be chosen before enemies are spawned.
const preconfiguredSpawn = manager.spawn("enemy", "ranged", {
  quantity: 2,
  layout: "formation",
  behaviorMode: "stationary-attacker",
  healthMode: "immortal",
});
assert.equal(preconfiguredSpawn.ok, true);
assert.ok(preconfiguredSpawn.entries.every(entry => entry.entity.testBehaviorMode === "stationary-attacker"),
  "spawned ranged actors receive the selected behavior before first update");
assert.ok(preconfiguredSpawn.entries.every(entry => entry.entity.testHealthMode === "immortal" && entry.entity.health === entry.entity.maxHealth),
  "spawned actors receive Immortal health and start at full HP");

const allBehaviorResult = manager.setActorBehaviorModeAll("immobile-ai");
assert.equal(allBehaviorResult.count, 5, "Select All applies behavior to every current test enemy/boss");
assert.ok(manager.getActorEntries().every(entry => entry.behaviorMode === "immobile-ai"));
assert.equal(manager.setActorBehaviorModeAll("full-ai").count, 5);
const allHealthResult = manager.setActorHealthModeAll("immortal");
assert.equal(allHealthResult.count, 5);
assert.ok(manager.getActorEntries().every(entry => entry.healthMode === "immortal"));
const normalHealthResult = manager.setActorHealthModeAll("normal");
assert.equal(normalHealthResult.count, 5);
assert.ok(manager.getActorEntries().every(entry => entry.healthMode === "normal"),
  "group health mode can be returned to Normal before reward-path testing");

// A cleared encounter must not freeze developer-spawned enemies.
updateEnemies(scene);
assert.ok(spawnedEnemies.entries.some(entry => Math.hypot(entry.sprite.velocityX ?? 0, entry.sprite.velocityY ?? 0) > 0),
  "test-spawned full-AI enemies keep updating after the normal room encounter is cleared");

// Normal enemy death still awards score and XP through the real Enemy path.
const rewardEnemy = spawnedEnemies.entries[0].entity;
const previousScore = scene.score;
const previousXp = experienceGained;
rewardEnemy.takeDamage({ finalDamage: rewardEnemy.health + 1, baseDamage: rewardEnemy.health + 1, hitX: rewardEnemy.sprite.x, hitY: rewardEnemy.sprite.y, knockbackStrength: 0 });
assert.equal(scene.score, previousScore + rewardEnemy.score);
assert.equal(experienceGained, previousXp + rewardEnemy.xp);
assert.equal(rewardEnemy.isDead, true);

const spawnedObstacle = manager.spawn("obstacle", "wooden_barricade");
assert.equal(spawnedObstacle.ok, true);
assert.equal(spawnedObstacle.spawnedCount, 1);
assert.equal(spawnedObstacle.entries[0].instance.isTemporary, true);
assert.equal(roomEnvironment.getTemporaryObjects().length, 1);
roomEnvironment.persistInstanceState(spawnedObstacle.entries[0].instance);
roomEnvironment.persistElementalEffects(spawnedObstacle.entries[0].instance);
assert.equal(persistedObjectState, 0, "temporary test obstacles must never persist structural damage into room state");
assert.equal(persistedEffectState, 0, "temporary test obstacles must never persist elemental effects into room state");

// Cursor placement allows controlled test setups away from the player.
const cursorObstacle = manager.spawn("obstacle", "steel_conduit", { layout: "at-cursor" });
assert.equal(cursorObstacle.ok, true, "cursor placement should create environmental objects at a requested world position");
assert.ok(Math.hypot(cursorObstacle.entries[0].instance.placement.x - 620, cursorObstacle.entries[0].instance.placement.y - 540) < 1,
  "a clear cursor position is used directly without shifting the obstacle");

// Bosses are available as real test entities, but defeating/removing them must
// not complete the normal room or trigger the production boss-clear path.
assert.equal(scene.bosses.getChildren().length, 0);
const testBossSpawn = manager.spawn("enemy", "boss", {
  behaviorMode: "immobile-ai",
  healthMode: "immortal",
});
assert.equal(testBossSpawn.ok, true);
assert.equal(testBossSpawn.spawnedCount, 1);
const testBoss = testBossSpawn.entries[0].entity;
assert.equal(testBoss.isDeveloperSpawned, true);
assert.equal(testBoss.testBehaviorMode, "immobile-ai", "Boss receives selected behavior before its first update");
assert.equal(testBoss.testHealthMode, "immortal", "Boss receives selected health mode before its first update");
assert.equal(testBoss.health, testBoss.maxHealth, "immortal test boss starts at full HP");
assert.equal(scene.roomManager.boss, testBoss);
assert.equal(manager.remove(testBossSpawn.entries[0].id), true);
assert.equal(scene.roomManager.boss, null);
assert.equal(scene.bosses.getChildren().length, 0);
assert.equal(bossDefeatedCalls, 0, "removing a test boss must not trigger normal boss encounter completion");

const lethalTestBossSpawn = manager.spawn("enemy", "boss");
assert.equal(lethalTestBossSpawn.ok, true);
lethalTestBossSpawn.entries[0].entity.die();
assert.equal(scene.roomManager.boss, null);
assert.equal(bossDefeatedCalls, 0, "defeating a test boss must not complete the normal boss room");
manager.getEntries();

// Test actors award normal score/XP but never prevent the authored encounter
// from opening its exit once all authored enemies are gone.
const roomManagerForClear = Object.create(RoomManager.prototype);
let completeRoomCalls = 0;
Object.assign(roomManagerForClear, {
  isTransitioning: false,
  isRunComplete: false,
  isBossRoom: false,
  isRoomCleared: false,
  scene: {
    isGameOver: false,
    enemies: { getChildren: () => [
      { active: true, enemy: { isDeveloperSpawned: true } },
      { active: true, enemy: { isDeveloperSpawned: false } },
    ] },
  },
  completeRoom() { completeRoomCalls += 1; },
});
roomManagerForClear.update();
assert.equal(completeRoomCalls, 0, "an authored living enemy keeps the room encounter active");
roomManagerForClear.scene.enemies.getChildren = () => [
  { active: true, enemy: { isDeveloperSpawned: true } },
];
roomManagerForClear.update();
assert.equal(completeRoomCalls, 1, "developer-spawned test enemies do not block room completion");

const remainingBeforeCleanup = manager.getEntries().length;
assert.equal(remainingBeforeCleanup, 6, "dead test enemies and bosses are pruned while live enemies and obstacles remain selectable");
const removed = manager.removeAll();
assert.equal(removed, 6);
assert.equal(manager.getEntries().length, 0);
assert.equal(scene.enemies.getChildren().filter(sprite => sprite.active !== false).length, 0,
  "cleanup removes test enemies without invoking their reward/death path");
assert.equal(roomEnvironment.getTemporaryObjects().length, 0,
  "cleanup removes spawned obstacles from the live environmental system");
assert.equal(scene.bosses.getChildren().length, 0, "cleanup leaves no test boss in the active boss group");
assert.equal(scene.score, previousScore + rewardEnemy.score, "removing remaining test actors does not award additional points");

// Dynamic environment support is available even when a room has no authored placements.
assert.equal(roomEnvironment.room.roomLayout.placements.length, 0);
const second = roomEnvironment.createTemporaryPlacement("water_pool", 550, 540, { width: 100, height: 68 });
assert.equal(second.ok, true);
assert.equal(second.instance.runtimeData.materialComposition[0], "water");
assert.equal(roomEnvironment.removeTemporaryObject(second.instance), true);
assert.equal(roomEnvironment.getTemporaryObjects().length, 0);

manager.destroy();
roomEnvironment.destroy();
console.log("test-lab-spawn.test.js: real enemy/boss spawning, normal rewards, room-clear isolation, cursor/near-player placement, temporary environmental objects, non-persistence, selection registry and cleanup passed");
