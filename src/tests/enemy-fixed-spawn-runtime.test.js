import assert from "node:assert/strict";
import { spawnEnemy } from "../managers/EnemyManager.js";

const spawned = [];
const sprite = {
  x: 0, y: 0, active: true,
  setFixedRotation() { return this; },
  setVelocity() { return this; },
};
const scene = {
  isGameOver: false,
  roomManager: {
    currentRoomData: { id: "room-fixed", width: 800, height: 800, shape: "square" },
    roomEnvironment: { isPositionClear: () => true },
  },
  player: { sprite: { x: 82, y: 400 } },
  matter: { add: { sprite(x, y, key) { spawned.push({ x, y, key }); sprite.x = x; sprite.y = y; return sprite; } } },
  enemies: { add(value) { assert.equal(value, sprite); } },
};

const enemy = spawnEnemy(scene, "blue", {
  id: "room-fixed:enemy-01", spawnPointId: "northwest", role: "melee", x: 240, y: 230,
});
assert.ok(enemy);
assert.deepEqual(spawned[0], { x: 240, y: 230, key: "blueEnemy" }, "spawnEnemy must use exact authored room-local coordinates");
assert.equal(enemy.id, "room-fixed:enemy-01");
assert.equal(enemy.spawnPointId, "northwest");

const invalidScene = {
  ...scene,
  roomManager: {
    currentRoomData: scene.roomManager.currentRoomData,
    roomEnvironment: { isPositionClear: () => false },
  },
};
const previousCount = spawned.length;
const skipped = spawnEnemy(invalidScene, "blue", { x: 300, y: 300, id: "invalid" });
assert.equal(skipped, null, "invalid saved spawn points should be skipped instead of moved randomly");
assert.equal(spawned.length, previousCount);
console.log("Fixed enemy spawn runtime tests passed (explicit coordinates and invalid-point rejection).");
