import assert from "node:assert/strict";
import RoomManager from "../managers/RoomManager.js";
import RoomDefinition from "../world/RoomDefinition.js";
import RoomState from "../world/RoomState.js";
import { createDefaultRoomSpawnProfileRegistry } from "../world/RoomSpawnProfileRegistry.js";
import { createDefaultEnemyEncounterPlanner } from "../world/EnemyEncounterPlanner.js";

const room = new RoomDefinition({
  id: "room-02",
  gridPosition: { x: 1, y: 1 },
  type: "combat",
  shape: "square",
  width: 800,
  height: 800,
});
const roomState = new RoomState(room.id);
const sprites = [];
const manager = Object.create(RoomManager.prototype);
manager.floor = {
  id: "floor-spawn-test",
  seed: 445566,
  depth: 1,
  pathId: "default",
  generationProfile: {
    contentPools: { enemyPoolId: "basic", enemySpawnProfilePoolId: "basic" },
    difficulty: { encounterBudget: 10, maxEnemyTier: 1 },
  },
  getRoomState: id => id === room.id ? roomState : null,
};
manager.runSeed = 445566;
manager.runProgressionContext = { modifierIds: [] };
manager.roomSpawnProfileRegistry = createDefaultRoomSpawnProfileRegistry();
manager.enemyEncounterPlanner = createDefaultEnemyEncounterPlanner();
manager.roomEnvironment = { isPositionClear: () => true };
manager.currentRoomId = room.id;
manager.currentRoomData = room;
manager.scene = {
  roomManager: manager,
  player: { sprite: { x: 80, y: 400 } },
  matter: {
    add: {
      sprite(x, y, texture) {
        const sprite = {
          x, y, texture, active: true,
          setFixedRotation() { return this; },
          setVelocity() { return this; },
          destroy() { this.active = false; },
        };
        sprites.push(sprite);
        return sprite;
      },
    },
  },
  enemies: { add() {} },
};

const plan = manager.createEnemySpawnPlan(room);
assert.ok(plan.entries.length >= 2);
manager.scene.player.sprite.x = 720;
manager.scene.player.sprite.y = 400;
assert.deepEqual(manager.createEnemySpawnPlan(room), plan,
  "spawn plans must not change based on which doorway/player arrival point initiated first entry");
manager.scene.player.sprite.x = 80;
manager.scene.player.sprite.y = 400;
assert.equal(plan.poolId, "basic");
assert.ok(plan.entries.every(entry => entry.x > 0 && entry.x < room.width && entry.y > 0 && entry.y < room.height));
room.setEnemySpawnPlan(plan);
const firstSpawned = manager.spawnRoomEncounter(room, roomState);
assert.equal(firstSpawned.length, plan.entries.length);
assert.deepEqual(sprites.map(sprite => [sprite.x, sprite.y]), plan.entries.map(entry => [entry.x, entry.y]));

const firstDefeatedId = plan.entries[0].id;
roomState.recordDefeatedEnemy(firstDefeatedId);
sprites.length = 0;
const revisitedSpawned = manager.spawnRoomEncounter(room, roomState);
assert.equal(revisitedSpawned.length, plan.entries.length - 1, "defeated stable enemy ids should not respawn when revisiting a room");
assert.ok(!revisitedSpawned.some(enemy => enemy.id === firstDefeatedId));

console.log("Room manager enemy spawn integration tests passed (progression pool, saved positions and defeated-enemy persistence).");
