import assert from "node:assert/strict";
import RoomDefinition from "../world/RoomDefinition.js";
import RoomSpawnProfileRegistry, { createDefaultRoomSpawnProfileRegistry } from "../world/RoomSpawnProfileRegistry.js";
import { isPointInsideRoom } from "../world/RoomGeometry.js";

const registry = createDefaultRoomSpawnProfileRegistry();
const room = new RoomDefinition({
  id: "room-01",
  gridPosition: { x: 0, y: 0 },
  type: "combat",
  shape: "square",
  width: 800,
  height: 800,
});
const environment = {
  isPositionClear(x, y, padding) {
    // Simulate two pillars blocking the upper-left and lower-right anchors.
    return !(Math.hypot(x - 216, y - 216) < padding + 30 || Math.hypot(x - 584, y - 584) < padding + 30);
  },
};
const options = {
  poolId: "basic",
  seed: 445566,
  environment,
  playerPosition: { x: 82, y: 400 },
  entryPositions: [{ x: 82, y: 400 }],
};
const first = registry.selectForRoom(room, options);
const second = registry.selectForRoom(room, options);
assert.deepEqual(first, second, "profile and accepted slots must be deterministic for a room seed");
assert.ok(first.slots.length >= 2, "basic profile should provide at least two valid enemy positions");
for (const slot of first.slots) {
  assert.ok(isPointInsideRoom(room, slot.x, slot.y, 36), `slot ${slot.id} must fit inside the room`);
  assert.ok(environment.isPositionClear(slot.x, slot.y, 34), `slot ${slot.id} must not overlap cover`);
}
assert.ok(first.slots.every((slot, index) => first.slots.slice(index + 1).every(other =>
  Math.hypot(slot.x - other.x, slot.y - other.y) >= 96
)), "spawn points must preserve minimum spacing");

const diamond = new RoomDefinition({ id: "diamond-01", gridPosition: { x: 0, y: 0 }, shape: "diamond", width: 800, height: 800 });
const irregular = registry.selectForRoom(diamond, {
  poolId: "expanded",
  seed: 778899,
  playerPosition: { x: 80, y: 400 },
  entryPositions: [{ x: 80, y: 400 }],
});
assert.ok(irregular.slots.length >= 2, "irregular rooms should receive compatible interior spawn slots");
assert.ok(irregular.slots.every(slot => isPointInsideRoom(diamond, slot.x, slot.y, 36)));

assert.throws(() => new RoomSpawnProfileRegistry([{ id: "bad", poolIds: ["basic"], slots: [{ id: "x", x: 1.2, y: 0.5 }] }]), /normalized/);
console.log("Room spawn profile registry tests passed (compatibility, deterministic slots, obstacle clearance and irregular geometry).");
