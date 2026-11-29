import assert from "node:assert/strict";
import RoomDefinition from "../world/RoomDefinition.js";
import { validateRoomLayoutQuality } from "../world/RoomLayoutQualityValidator.js";
import { createDefaultRoomLayoutRegistry } from "../world/RoomLayoutRegistry.js";

function createRoom(overrides = {}) {
  return new RoomDefinition({
    id: "quality-room",
    gridPosition: { x: 1, y: 1 },
    type: "combat",
    templateId: "rectangle",
    width: 800,
    height: 800,
    ports: [
      { id: "north", direction: "north", anchor: { x: 400, y: 0 }, outwardNormal: { x: 0, y: -1 } },
      { id: "south", direction: "south", anchor: { x: 400, y: 800 }, outwardNormal: { x: 0, y: 1 } },
    ],
    ...overrides,
  });
}

const room = createRoom();
const empty = validateRoomLayoutQuality(room, []);
assert.equal(empty.valid, true);
assert.equal(empty.quality.connectedComponentCount, 1);
assert.equal(empty.quality.walkableAreaRatio, 1);
assert.equal(empty.quality.accessibleEntranceCount, 2);

const mixed = validateRoomLayoutQuality(room, [
  { id: "pillar-a", definitionId: "stone_pillar", x: 0.3, y: 0.3, width: 0.09, height: 0.09, rotation: 0 },
  { id: "pillar-b", definitionId: "stone_pillar", x: 0.7, y: 0.3, width: 0.09, height: 0.09, rotation: 0 },
  { id: "barrier-a", definitionId: "wooden_barricade", x: 0.3, y: 0.7, width: 0.15, height: 0.055, rotation: 0.3 },
  { id: "pit-a", definitionId: "pit", x: 0.7, y: 0.7, width: 0.14, height: 0.14, rotation: 0 },
]);
assert.equal(mixed.valid, true, JSON.stringify(mixed.errors));
assert.equal(mixed.quality.coverObjectCount, 3);
assert.ok(mixed.quality.accessibleCoverCount >= 2);

const pitOnly = validateRoomLayoutQuality(room, [
  { id: "pit", definitionId: "pit", x: 0.5, y: 0.5, width: 0.22, height: 0.22, rotation: 0 },
]);
assert.equal(pitOnly.valid, true, "sensor hazards should not block walkable navigation");
assert.equal(pitOnly.quality.walkableAreaRatio, empty.quality.walkableAreaRatio);

const dividingWall = validateRoomLayoutQuality(room, [
  { id: "divider", definitionId: "stone_wall_segment", x: 0.5, y: 0.38, width: 0.95, height: 0.1, rotation: 0 },
]);
assert.equal(dividingWall.valid, false);
assert.ok(dividingWall.errors.some(issue => issue.code === "entrance-disconnected-from-room"));
assert.ok(dividingWall.errors.some(issue => issue.code === "fragmented-walkable-area"));
assert.equal(dividingWall.quality.connectedComponentCount, 2);

const blockedSpawn = validateRoomLayoutQuality(room, [
  { id: "spawn-pillar", definitionId: "stone_pillar", x: 0.5, y: 0.5, width: 0.12, height: 0.12, rotation: 0 },
], { spawnPoints: [{ id: "player-spawn", x: 400, y: 400 }] });
assert.equal(blockedSpawn.valid, false);
assert.ok(blockedSpawn.errors.some(issue => issue.code === "spawn-point-not-walkable"));

const unreachableReward = validateRoomLayoutQuality(room, [
  { id: "divider", definitionId: "stone_wall_segment", x: 0.5, y: 0.38, width: 0.95, height: 0.1, rotation: 0 },
], { rewardPoints: [{ id: "hidden-cache", x: 400, y: 120 }] });
assert.equal(unreachableReward.valid, false);
assert.ok(unreachableReward.errors.some(issue => issue.code === "reward-point-disconnected"));

const registry = createDefaultRoomLayoutRegistry();
const assignment = registry.selectForRoom(room, {
  poolId: "starter",
  obstaclePoolId: "minimal",
  seed: 89123,
});
assert.ok(assignment.validationSummary, "generated rooms should persist their playability summary");
room.setRoomLayout(assignment);
const restoredRoom = new RoomDefinition(room.toJSON());
assert.deepEqual(restoredRoom.roomLayout.validationSummary, assignment.validationSummary);
assert.equal(restoredRoom.validateRoomLayout().valid, true);

console.log("Room layout quality tests passed (walkability, corridor connectivity, entrances, spawn/reward anchors, hazards, cover access and persistence).");
