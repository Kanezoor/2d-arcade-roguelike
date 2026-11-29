import assert from "node:assert/strict";
import FloorGenerator from "../world/FloorGenerator.js";
import FloorModel from "../world/FloorModel.js";
import { createDefaultProgressionProfileRegistry } from "../progression/ProgressionProfileRegistry.js";
import { createDefaultRoomLayoutRegistry } from "../world/RoomLayoutRegistry.js";
import { createDefaultProceduralRoomPatternRegistry } from "../world/ProceduralRoomPatternRegistry.js";
import RoomCompositionResolver from "../world/RoomCompositionResolver.js";

const profiles = createDefaultProgressionProfileRegistry();
const layouts = createDefaultRoomLayoutRegistry();
const patterns = createDefaultProceduralRoomPatternRegistry();
const resolver = new RoomCompositionResolver({
  authoredLayoutRegistry: layouts,
  proceduralPatternRegistry: patterns,
});

const expectedWeights = {
  1: { light: 65, medium: 35, dense: 0 },
  3: { light: 20, medium: 60, dense: 20 },
  5: { light: 10, medium: 45, dense: 45 },
};
for (const [depth, expected] of Object.entries(expectedWeights)) {
  assert.deepEqual(
    profiles.resolve({ depth: Number(depth), pathId: "default", modifierIds: [] }).contentPools.obstacleDensityWeights,
    expected,
    `depth ${depth} should resolve its intended obstacle-density weights`,
  );
}

function generate(depth, seed) {
  return FloorGenerator.generateForProgression({
    id: `density-${depth}-${seed}`,
    runSeed: seed,
    progressionContext: { depth, pathId: "default", modifierIds: [] },
    profileRegistry: profiles,
    roomLayoutRegistry: layouts,
    proceduralPatternRegistry: patterns,
    roomCompositionResolver: resolver,
    baseGenerationOptions: { roomWidth: 800, roomHeight: 800 },
  });
}

const densityTotals = {
  1: { open: 0, light: 0, medium: 0, dense: 0 },
  3: { open: 0, light: 0, medium: 0, dense: 0 },
  5: { open: 0, light: 0, medium: 0, dense: 0 },
};
let earlyRoomsWithAtLeastFour = 0;
let middleDenseRooms = 0;
let lateDenseRooms = 0;
let lateRoomsWithAtLeastSeven = 0;

for (const depth of [1, 3, 5]) {
  for (let seed = 1; seed <= 36; seed++) {
    const floor = generate(depth, seed + depth * 1000);
    for (const room of floor.rooms.values()) {
      if (room.type !== "combat") continue;
      const assignment = room.roomLayout;
      assert.ok(assignment, `${room.id} must have a room layout assignment`);
      assert.equal(floor.generationVersion, 2, "new floors should carry the H.12.2 generation version");
      assert.ok(Object.hasOwn(densityTotals[depth], assignment.density), `unknown density: ${assignment.density}`);
      assert.equal(assignment.obstacleCount, assignment.placements.length);
      assert.equal(room.validateRoomLayout().valid, true, `${room.id}: ${JSON.stringify(room.validateRoomLayout().errors)}`);

      const count = assignment.placements.length;
      if (assignment.density === "open") assert.equal(count, 0);
      if (assignment.density === "light") assert.ok(count >= 1 && count <= 3, `light density had ${count} placements`);
      if (assignment.density === "medium") assert.ok(count >= 4 && count <= 6, `medium density had ${count} placements`);
      if (assignment.density === "dense") assert.ok(count >= 7 && count <= 10, `dense density had ${count} placements`);

      densityTotals[depth][assignment.density]++;
      if (depth === 1 && count >= 4) earlyRoomsWithAtLeastFour++;
      if (depth === 3 && assignment.density === "dense") middleDenseRooms++;
      if (depth === 5 && assignment.density === "dense") lateDenseRooms++;
      if (depth === 5 && count >= 7) lateRoomsWithAtLeastSeven++;
    }
  }
}

assert.ok(earlyRoomsWithAtLeastFour > 0, "early floors should sometimes contain medium obstacle arrangements");
assert.equal(densityTotals[1].dense, 0, "the early profile should not generate dense arrangements");
assert.ok(densityTotals[1].light > 0 && densityTotals[1].medium > 0 && densityTotals[1].open > 0);
assert.ok(middleDenseRooms > 0, "the middle profile should introduce occasional dense rooms");
assert.ok(lateDenseRooms > middleDenseRooms, "late progression should produce more dense rooms than middle progression");
assert.ok(lateRoomsWithAtLeastSeven > 0, "late progression should generate layouts with at least seven obstacles");

const stableA = generate(5, 987654);
const stableB = generate(5, 987654);
assert.deepEqual(stableA.toJSON(), stableB.toJSON(), "density selection and layout assignments must be deterministic");
const restored = FloorModel.fromJSON(stableA.toJSON());
assert.deepEqual(restored.toJSON(), stableA.toJSON(), "density and obstacle counts must survive floor save/load");

const combatRoom = [...stableA.rooms.values()].find(room => room.type === "combat");
assert.throws(() => resolver.resolveForRoom(combatRoom, {
  poolId: "complex",
  obstaclePoolId: "dangerous",
  seed: 1,
  roomCompositionWeights: { open: 0, authored: 0, procedural: 100 },
  obstacleDensityWeights: { light: 0, medium: 0, dense: 0 },
}), /at least one positive weight/);

console.log("Room obstacle density tests passed (light/medium/dense counts, progression weights, geometry, deterministic generation and save/load).");
