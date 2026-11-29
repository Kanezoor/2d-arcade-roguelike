import assert from "node:assert/strict";
import RoomDefinition from "../world/RoomDefinition.js";
import { isPointInsideRoom } from "../world/RoomGeometry.js";
import { resolveRoomPlayerSpawnPosition } from "../world/RoomPlayerSpawnResolver.js";

const wideCircle = new RoomDefinition({
  id: "depth-six-wide-circle",
  gridPosition: { x: 2, y: 2 },
  type: "start",
  shape: "circle",
  footprint: { width: 2, height: 1 },
  width: 1600,
  height: 800,
});

// This reproduces the old Player constructor's fixed (400, 300) location. In a
// wide circle the circle is centred at (800, 400), so that old point is outside.
assert.equal(isPointInsideRoom(wideCircle, 400, 300), false);
const circleSpawn = resolveRoomPlayerSpawnPosition(wideCircle);
assert.deepEqual(
  { x: circleSpawn.x, y: circleSpawn.y },
  { x: 800, y: 400 },
  "initial spawn should use the actual geometry centre, not the old 800x800 prototype coordinate",
);
assert.equal(isPointInsideRoom(wideCircle, circleSpawn.x, circleSpawn.y, 26), true);

const roomWithCentralPillar = new RoomDefinition({
  id: "central-pillar-room",
  gridPosition: { x: 1, y: 1 },
  shape: "square",
  width: 800,
  height: 800,
});
const pillarEnvironment = {
  isPositionClear(x, y, radius) {
    return Math.hypot(x - 400, y - 400) >= 70 + radius;
  },
};
const pillarSpawn = resolveRoomPlayerSpawnPosition(roomWithCentralPillar, {
  environment: pillarEnvironment,
});
assert.ok(pillarSpawn.adjusted, "a blocked room centre should cause a nearby safe spawn to be selected");
assert.ok(Math.hypot(pillarSpawn.x - 400, pillarSpawn.y - 400) >= 88);
assert.equal(isPointInsideRoom(roomWithCentralPillar, pillarSpawn.x, pillarSpawn.y, 26), true);

const hazardEnvironment = {
  isPositionClear: () => true,
  isSafeSpawnPosition(x, y, radius) {
    return Math.hypot(x - 400, y - 400) >= 60 + radius;
  },
};
const hazardSpawn = resolveRoomPlayerSpawnPosition(roomWithCentralPillar, {
  environment: hazardEnvironment,
});
assert.ok(Math.hypot(hazardSpawn.x - 400, hazardSpawn.y - 400) >= 78,
  "the initial player position must not overlap a damaging floor hazard");

const repeatSpawn = resolveRoomPlayerSpawnPosition(wideCircle);
assert.deepEqual(circleSpawn, repeatSpawn, "spawn resolution should be deterministic");

console.log("Room player spawn resolver tests passed (wide circular rooms, obstacle clearance, hazards and determinism).");
