import assert from "node:assert/strict";
import RoomDefinition from "../world/RoomDefinition.js";
import FloorModel from "../world/FloorModel.js";

const plan = {
  version: 1,
  profileId: "standard-quadrants",
  poolId: "basic",
  seed: 102030,
  encounterBudget: 10,
  spentBudget: 8,
  entries: [
    { id: "room-01:enemy-01", enemyType: "blue", spawnPointId: "northwest", x: 220, y: 220, role: "melee", tier: 1, budgetCost: 2 },
    { id: "room-01:enemy-02", enemyType: "ranged", spawnPointId: "northeast", x: 580, y: 220, role: "ranged", tier: 1, budgetCost: 3 },
  ],
};
const room = new RoomDefinition({ id: "room-01", gridPosition: { x: 0, y: 0 }, type: "combat", width: 800, height: 800 });
room.setEnemySpawnPlan(plan);
const snapshot = room.toJSON();
const restoredRoom = new RoomDefinition(snapshot);
assert.deepEqual(restoredRoom.enemySpawnPlan, plan, "room spawn plans must survive RoomDefinition serialization");

const floor = new FloorModel({
  id: "spawn-plan-floor",
  rooms: [restoredRoom],
  gridWidth: 1,
  gridHeight: 1,
});
const floorRoundTrip = FloorModel.fromJSON(floor.toJSON());
assert.deepEqual(floorRoundTrip.getRoomDefinition("room-01").enemySpawnPlan, plan,
  "room spawn plans must survive floor save/load");

assert.throws(() => room.setEnemySpawnPlan({ ...plan, entries: [plan.entries[0], { ...plan.entries[1], spawnPointId: "northwest" }] }), /reuses spawn point/);
assert.throws(() => room.setEnemySpawnPlan({ ...plan, entries: [{ ...plan.entries[0], x: 900 }] }), /room-local coordinates/);
assert.throws(() => room.setEnemySpawnPlan({ ...plan, entries: [{ ...plan.entries[0], id: "" }] }), /room-local coordinates/);
console.log("Room enemy spawn plan tests passed (validation and RoomDefinition/FloorModel persistence).");
