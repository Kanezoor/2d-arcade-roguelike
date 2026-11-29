import assert from "node:assert/strict";
import FloorGenerator from "../world/FloorGenerator.js";
import FloorModel from "../world/FloorModel.js";
import RoomDefinition from "../world/RoomDefinition.js";
import ProceduralRoomPatternRegistry, {
  createDefaultProceduralRoomPatternRegistry,
} from "../world/ProceduralRoomPatternRegistry.js";
import { createDefaultProgressionProfileRegistry } from "../progression/ProgressionProfileRegistry.js";
import { createDefaultRoomLayoutRegistry } from "../world/RoomLayoutRegistry.js";
import RoomEnvironmentRuntime from "../world/RoomEnvironmentRuntime.js";

const patterns = createDefaultProceduralRoomPatternRegistry();
const profiles = createDefaultProgressionProfileRegistry();
const authored = createDefaultRoomLayoutRegistry();

const largeRoom = new RoomDefinition({
  id: "large-composite-test-room",
  gridPosition: { x: 0, y: 0 },
  type: "combat",
  shape: "square",
  templateId: "square",
  sizeTier: "large",
  footprint: { width: 1, height: 1 },
  width: 1000,
  height: 1000,
});

const mixedCompositeA = patterns.generateForRoom(largeRoom, {
  poolId: "intermediate",
  obstaclePoolId: "mixed",
  density: "dense",
  seed: 872341,
});
const mixedCompositeB = patterns.generateForRoom(largeRoom, {
  poolId: "intermediate",
  obstaclePoolId: "mixed",
  density: "dense",
  seed: 872341,
});
assert.ok(mixedCompositeA, "intermediate dense generation should find a valid arrangement");
assert.equal(mixedCompositeA.compositionMode, "multi-motif");
assert.equal(mixedCompositeA.compositionId, "pillar_barricade_crossfire");
assert.equal(mixedCompositeA.obstacleCount, 8);
assert.equal(mixedCompositeA.componentMotifs.length, 2);
assert.deepEqual(mixedCompositeA, mixedCompositeB, "composite selection and placement must be deterministic");
assert.equal(
  new Set(mixedCompositeA.componentMotifs.map(component => component.patternId)).size,
  2,
  "the composition should combine distinct source motifs",
);
assert.equal(new Set(mixedCompositeA.placements.map(placement => placement.id)).size, 8,
  "component prefixes must make all placement IDs unique");
assert.ok(mixedCompositeA.placements.some(placement => placement.definitionId === "stone_pillar"));
assert.ok(mixedCompositeA.placements.some(placement => placement.definitionId === "wooden_barricade"));
largeRoom.setRoomLayout(mixedCompositeA);
assert.equal(largeRoom.validateRoomLayout().valid, true);

class FakeEnvironmentObject {
  constructor(x, y, width, height) {
    Object.assign(this, { x, y, width, height, active: true, body: null });
  }
  setStrokeStyle() { return this; }
  setDepth() { return this; }
  setRotation(rotation) { this.rotation = rotation; if (this.body) this.body.angle = rotation; return this; }
  setFillStyle() { return this; }
  setAlpha() { return this; }
  destroy() { this.active = false; return this; }
}
const runtimeScene = {
  add: {
    rectangle: (x, y, width, height) => new FakeEnvironmentObject(x, y, width, height),
    ellipse: (x, y, width, height) => new FakeEnvironmentObject(x, y, width, height),
  },
  matter: {
    add: {
      gameObject: (object, options) => {
        object.body = { ...options, angle: 0 };
        return object;
      },
    },
  },
};
const mixedRuntime = new RoomEnvironmentRuntime(runtimeScene, largeRoom);
assert.equal(mixedRuntime.objects.length, mixedCompositeA.obstacleCount,
  "the existing environmental runtime should instantiate every placement from a composite");
assert.equal(mixedRuntime.getCoverInstances().length, 8,
  "pillars and barricades from different motifs should all remain usable as cover");
mixedRuntime.destroy();

const largeTenObject = patterns.generateForRoom(largeRoom, {
  poolId: "complex",
  obstaclePoolId: "dangerous",
  density: "dense",
  seed: 4,
});
assert.ok(largeTenObject);
// Some seeds may select other valid late-game layouts before the 10-object
// composition, so find and verify it independently through a deterministic scan.
let tenObjectResult = null;
for (let seed = 1; seed <= 250 && !tenObjectResult; seed++) {
  const candidate = patterns.generateForRoom(largeRoom, {
    poolId: "complex",
    obstaclePoolId: "dangerous",
    density: "dense",
    seed,
  });
  if (candidate?.compositionId === "large_pillar_barricade_field") tenObjectResult = candidate;
}
assert.ok(tenObjectResult, "late large rooms should have access to the 10-object multi-motif composition");
assert.equal(tenObjectResult.obstacleCount, 10);
assert.equal(tenObjectResult.componentMotifs.length, 2);
largeRoom.setRoomLayout(tenObjectResult);
assert.equal(largeRoom.validateRoomLayout().valid, true);

// Hazards combine with cover only in the dangerous late-game pool.
let hazardComposite = null;
for (let seed = 1; seed <= 250 && !hazardComposite; seed++) {
  const candidate = patterns.generateForRoom(largeRoom, {
    poolId: "complex",
    obstaclePoolId: "dangerous",
    density: "dense",
    seed: seed + 1000,
  });
  if (candidate?.compositionId === "pillar_hazard_crossfire") hazardComposite = candidate;
}
assert.ok(hazardComposite, "late dangerous rooms should be able to combine cover and hazards");
assert.ok(hazardComposite.placements.some(placement => placement.definitionId === "pit" || placement.definitionId === "spike_trap"));
assert.ok(hazardComposite.placements.some(placement => placement.definitionId === "stone_pillar"));

// The middle-game mixed pool must not accidentally pull in hazard-only motifs.
const middleAssignment = patterns.generateForRoom(largeRoom, {
  poolId: "intermediate",
  obstaclePoolId: "mixed",
  density: "dense",
  seed: 17,
});
assert.notEqual(middleAssignment?.compositionId, "pillar_hazard_crossfire");

// Composite candidates are explicitly restricted to square and rectangular
// room templates; irregular rooms continue to use compatible single motifs.
const diamondRoom = new RoomDefinition({
  id: "diamond-composite-test-room",
  gridPosition: { x: 0, y: 0 },
  type: "combat",
  shape: "diamond",
  templateId: "diamond",
  sizeTier: "large",
  footprint: { width: 1, height: 1 },
  width: 1000,
  height: 1000,
});
let diamondAssignment = null;
for (let seed = 1; seed <= 30 && !diamondAssignment; seed++) {
  diamondAssignment = patterns.generateForRoom(diamondRoom, {
    poolId: "complex",
    obstaclePoolId: "dangerous",
    density: "dense",
    seed,
  });
}
if (diamondAssignment) assert.notEqual(diamondAssignment.compositionMode, "multi-motif");

function generate(depth, runSeed) {
  return FloorGenerator.generateForProgression({
    id: `multi-motif-${depth}-${runSeed}`,
    runSeed,
    progressionContext: { depth, pathId: "default", modifierIds: [] },
    profileRegistry: profiles,
    roomLayoutRegistry: authored,
    proceduralPatternRegistry: patterns,
    baseGenerationOptions: { roomWidth: 800, roomHeight: 800 },
  });
}

const observed = {
  1: { multi: 0, rooms: 0 },
  3: { multi: 0, rooms: 0 },
  5: { multi: 0, rooms: 0 },
};
let middleCoverBarricade = 0;
let lateHazardMix = 0;
for (const depth of [1, 3, 5]) {
  for (let seed = 1; seed <= 80; seed++) {
    const floor = generate(depth, seed + depth * 10000);
    for (const room of floor.rooms.values()) {
      if (room.type !== "combat") continue;
      observed[depth].rooms++;
      const assignment = room.roomLayout;
      assert.equal(room.validateRoomLayout().valid, true,
        `${room.id}: ${JSON.stringify(room.validateRoomLayout().errors)}`);
      if (assignment.compositionMode === "multi-motif") {
        observed[depth].multi++;
        assert.ok(assignment.componentMotifs.length >= 2);
        assert.equal(assignment.componentMotifs.reduce((sum, component) => sum + component.placementIds.length, 0), assignment.obstacleCount);
        if (depth === 3 && assignment.compositionId === "pillar_barricade_crossfire") middleCoverBarricade++;
        if (depth === 5 && assignment.compositionId === "pillar_hazard_crossfire") lateHazardMix++;
      }
      assert.equal(assignment.obstacleCount, assignment.placements.length);
      assert.equal(new Set(assignment.placements.map(placement => placement.id)).size, assignment.placements.length);
    }
  }
}
assert.equal(observed[1].multi, 0, "starter/minimal early rooms should not use multi-material composites");
assert.ok(observed[3].multi > 0, "middle progression should generate multi-motif rooms");
assert.ok(observed[5].multi > observed[3].multi, "late progression should generate more multi-motif rooms");
assert.ok(middleCoverBarricade > 0, "middle progression should combine pillars and barricades");
assert.ok(lateHazardMix > 0, "late progression should combine cover and hazards");

const persistedFloor = generate(5, 987654);
const restoredFloor = FloorModel.fromJSON(persistedFloor.toJSON());
assert.deepEqual(restoredFloor.toJSON(), persistedFloor.toJSON(), "multi-motif metadata and placements must survive save/load");
for (const room of restoredFloor.rooms.values()) {
  assert.equal(room.validateRoomLayout().valid, true);
  if (room.roomLayout.compositionMode === "multi-motif") {
    assert.ok(room.roomLayout.componentMotifs.length >= 2);
  }
}

// Missing component pattern references are rejected at registration time.
assert.throws(() => new ProceduralRoomPatternRegistry({
  patterns: [],
  compositions: [{
    id: "invalid-composite",
    poolWeights: { complex: 1 },
    density: "dense",
    variants: [{
      id: "missing-source",
      components: [
        { patternId: "does-not-exist-a", idPrefix: "a" },
        { patternId: "does-not-exist-b", idPrefix: "b" },
      ],
    }],
  }],
}), /unknown pattern/);

console.log("Multi-motif room composition tests passed (component reuse, mixed obstacle types, late hazards, geometry validation, determinism, progression and save/load).");
