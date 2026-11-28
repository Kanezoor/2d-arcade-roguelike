import assert from "node:assert/strict";
import FloorGenerator from "../world/FloorGenerator.js";
import FloorModel from "../world/FloorModel.js";
import { createDefaultProgressionProfileRegistry } from "../progression/ProgressionProfileRegistry.js";
import { createDefaultRoomLayoutRegistry } from "../world/RoomLayoutRegistry.js";
import { createDefaultProceduralRoomPatternRegistry } from "../world/ProceduralRoomPatternRegistry.js";
import RoomCompositionResolver from "../world/RoomCompositionResolver.js";

const profiles = createDefaultProgressionProfileRegistry();
const authored = createDefaultRoomLayoutRegistry();
const procedural = createDefaultProceduralRoomPatternRegistry();

function generate(depth, runSeed, pathId = "default", floorId = `hybrid-${depth}-${runSeed}`) {
  return FloorGenerator.generateForProgression({
    id: floorId,
    runSeed,
    progressionContext: { depth, pathId, modifierIds: [] },
    profileRegistry: profiles,
    roomLayoutRegistry: authored,
    proceduralPatternRegistry: procedural,
    baseGenerationOptions: { roomWidth: 800, roomHeight: 800 },
  });
}

const earlyWeights = profiles.resolve({ depth: 1, pathId: "default", modifierIds: [] }).contentPools.roomCompositionWeights;
const middleWeights = profiles.resolve({ depth: 3, pathId: "default", modifierIds: [] }).contentPools.roomCompositionWeights;
const lateWeights = profiles.resolve({ depth: 5, pathId: "default", modifierIds: [] }).contentPools.roomCompositionWeights;
assert.deepEqual(earlyWeights, { open: 35, authored: 40, procedural: 25 });
assert.deepEqual(middleWeights, { open: 20, authored: 40, procedural: 40 });
assert.deepEqual(lateWeights, { open: 10, authored: 35, procedural: 55 });

const earlyA = generate(1, 9123);
const earlyB = generate(1, 9123);
assert.deepEqual(earlyA.toJSON(), earlyB.toJSON(), "hybrid composition selection must be deterministic");
assert.ok([...earlyA.rooms.values()].every(room => room.roomLayout?.compositionType), "progression-generated rooms must record their composition type");

const earlyCounts = { open: 0, authored: 0, procedural: 0 };
let earlyCombatCount = 0;
let earlyFilledCombatCount = 0;
for (let seed = 1; seed <= 30; seed++) {
  const floor = generate(1, seed);
  for (const room of floor.rooms.values()) {
    const layout = room.roomLayout;
    assert.ok(earlyCounts[layout.compositionType] !== undefined, `unknown composition type: ${layout.compositionType}`);
    earlyCounts[layout.compositionType]++;
    const report = room.validateRoomLayout();
    assert.equal(report.valid, true, `${room.id}: ${JSON.stringify(report.errors)}`);
    if (room.type === "combat") {
      earlyCombatCount++;
      if (layout.placements.length > 0) earlyFilledCombatCount++;
    } else {
      assert.equal(layout.compositionType, "open", "non-combat rooms stay open in the first hybrid pass");
      assert.equal(layout.placements.length, 0);
    }
    assert.ok(layout.compositionId);
    assert.ok(Number.isInteger(layout.seed));
  }
}
assert.ok(earlyCounts.open > 0 && earlyCounts.authored > 0 && earlyCounts.procedural > 0,
  `early profile should exercise all composition strategies: ${JSON.stringify(earlyCounts)}`);
assert.ok(earlyFilledCombatCount > 0 && earlyCombatCount > 0,
  "early combat rooms should now receive environmental arrangements more regularly");
assert.ok(earlyFilledCombatCount / earlyCombatCount > 0.4,
  `more than 40% of sampled early combat rooms should contain an arrangement (got ${(earlyFilledCombatCount / earlyCombatCount * 100).toFixed(1)}%)`);
const proceduralVariants = new Set();
for (let seed = 1; seed <= 30; seed++) {
  const floor = generate(1, seed);
  for (const room of floor.rooms.values()) {
    if (room.roomLayout.compositionType === "procedural") proceduralVariants.add(room.roomLayout.variantId);
  }
}
assert.ok(proceduralVariants.size > 1, "procedural arrangements should exhibit seeded variation");
const sampleCombatRoom = [...earlyA.rooms.values()].find(room => room.type === "combat");
const invalidWeightsResolver = new RoomCompositionResolver({
  authoredLayoutRegistry: authored,
  proceduralPatternRegistry: procedural,
});
assert.throws(() => invalidWeightsResolver.resolveForRoom(sampleCombatRoom, {
  poolId: "starter", obstaclePoolId: "minimal", seed: 1,
  roomCompositionWeights: { open: 0, authored: 0, procedural: 0 },
}), /at least one positive weight/);

const middleCounts = { open: 0, authored: 0, procedural: 0 };
const lateCounts = { open: 0, authored: 0, procedural: 0 };
for (let seed = 1; seed <= 24; seed++) {
  for (const [depth, counts] of [[3, middleCounts], [5, lateCounts]]) {
    const floor = generate(depth, seed + 400);
    for (const room of floor.rooms.values()) {
      counts[room.roomLayout.compositionType]++;
      assert.equal(room.validateRoomLayout().valid, true,
        `${room.id} depth ${depth}: ${JSON.stringify(room.validateRoomLayout().errors)}`);
      if (room.roomLayout.compositionType === "procedural") {
        assert.match(room.roomLayout.layoutId, /^procedural_/);
        assert.ok(room.roomLayout.placements.length > 0);
      }
    }
  }
}
assert.ok(middleCounts.procedural > 0 && middleCounts.authored > 0 && middleCounts.open > 0);
assert.ok(lateCounts.procedural > middleCounts.procedural,
  "late profile should produce more procedural compositions than the middle profile across the sample");

// Composition data is part of RoomDefinition and therefore survives floor saves.
const restored = FloorModel.fromJSON(earlyA.toJSON());
assert.deepEqual(restored.toJSON(), earlyA.toJSON());
for (const room of restored.rooms.values()) {
  assert.equal(room.validateRoomLayout().valid, true);
}

// Path content-pool overlays can deliberately force open layouts without changing the generator.
profiles.registerPath({
  id: "open-route-test",
  contentPoolOverrides: {
    roomCompositionWeights: { open: 100, authored: 0, procedural: 0 },
  },
});
const openRoute = generate(3, 789, "open-route-test");
assert.ok([...openRoute.rooms.values()].every(room => (
  room.roomLayout.compositionType === "open" && room.roomLayout.placements.length === 0
)));

console.log("Hybrid room composition tests passed (authored/procedural/open selection, progression weights, geometry validation, deterministic generation and save/load).");
