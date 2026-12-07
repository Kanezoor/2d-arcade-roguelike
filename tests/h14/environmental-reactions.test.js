import assert from "node:assert/strict";
import { createDefaultMaterialProfileRegistry } from "../../src/world/MaterialProfileRegistry.js";
import { createDefaultEnvironmentalObjectRegistry } from "../../src/world/EnvironmentalObjectRegistry.js";
import { createDefaultRoomLayoutRegistry } from "../../src/world/RoomLayoutRegistry.js";
import { validateRoomLayout } from "../../src/world/RoomLayoutValidator.js";
import RoomDefinition from "../../src/world/RoomDefinition.js";
import FloorGenerator from "../../src/world/FloorGenerator.js";
import RoomEnvironmentRuntime from "../../src/world/RoomEnvironmentRuntime.js";
import RoomState from "../../src/world/RoomState.js";
import RoomManager from "../../src/managers/RoomManager.js";
import TrainingDummy from "../../src/entities/TrainingDummy.js";

import DamageSystem from "../../src/combat/DamageSystem.js";
import DamageContext from "../../src/combat/DamageContext.js";
import { resolveEnvironmentalHazardTarget } from "../../src/world/EnvironmentalHazardTarget.js";

function makeGameObject(x, y, width, height, fillColor = null, alpha = 1) {
  return {
    x, y, width, height, fillColor, active: true, alpha, body: null,
    setStrokeStyle() { return this; },
    setDepth() { return this; },
    setRotation() { return this; },
    setFillStyle(color) { this.fillColor = color; return this; },
    setAlpha(value) { this.alpha = value; return this; },
    setSensor(value) { this.body = this.body ?? {}; this.body.isSensor = value; return this; },
    destroy() { this.active = false; },
  };
}

function makeScene(now = 0) {
  return {
    time: { now },
    add: {
      ellipse: (...args) => makeGameObject(...args),
      rectangle: (...args) => makeGameObject(...args),
      circle: (...args) => makeGameObject(...args),
      text: (x, y, text) => ({
        x, y, text, visible: true,
        setText(value) { this.text = value; return this; },
        setPosition(px, py) { this.x = px; this.y = py; return this; },
        setVisible(value) { this.visible = value; return this; },
        setOrigin() { return this; },
        setDepth() { return this; },
        destroy() { this.active = false; },
      }),
    },
    matter: {
      add: {
        gameObject(object, options) {
          object.body = { ...options };
          return object;
        },
      },
    },
  };
}

const materials = createDefaultMaterialProfileRegistry();
const objects = createDefaultEnvironmentalObjectRegistry();
const layouts = createDefaultRoomLayoutRegistry();
assert.ok(materials.has("water"), "water must be a registered conductive material");
assert.ok(objects.has("water_pool"), "water pools must be registered as reactive surfaces");
assert.ok(objects.has("steel_conduit"), "steel conduits must be registered as conductive structures");
assert.ok(layouts.get("wet_maintenance_lane"), "a procedural room layout must make the new water/steel interactions playable");
assert.ok(materials.get("water").traits.conductivity >= 0.9);
assert.ok(objects.get("water_pool").reactions.electrifiedHazard.affects.includes("trainingDummy"),
  "electrified water should support Training Dummy damage feedback for gameplay testing");
assert.ok(layouts.get("wet_maintenance_lane").variants[0].placements.every(placement => objects.has(placement.definitionId)));
const wetRoomDefinition = new RoomDefinition({
  id: "wet-layout-validation",
  gridPosition: { x: 0, y: 0 },
  type: "combat",
  shape: "square",
  footprint: { width: 1, height: 1 },
  sizeTier: "medium",
  width: 800,
  height: 800,
  ports: [],
});
const wetLayoutDefinition = layouts.get("wet_maintenance_lane");
const wetLayoutQuality = validateRoomLayout(wetRoomDefinition, wetLayoutDefinition.variants[0].placements);
assert.equal(wetLayoutQuality.valid, true,
  `wet maintenance layout must remain playable: ${wetLayoutQuality.errors.map(issue => issue.code).join(", ")}`);
const forcedWetSelection = layouts.selectForRoom(wetRoomDefinition, {
  poolId: "intermediate",
  seed: 7,
  density: "medium",
  excludeLayoutIds: layouts.listPool("intermediate").filter(layout => layout.id !== "wet_maintenance_lane").map(layout => layout.id),
});
assert.equal(forcedWetSelection.layoutId, "wet_maintenance_lane");
assert.equal(forcedWetSelection.fallbackUsed, false);
assert.ok(layouts.listPool("starter").some(layout => layout.id === "wet_maintenance_lane"),
  "wet maintenance must be eligible in the starter room-layout pool");
const wetSmallRoomDefinition = new RoomDefinition({
  id: "wet-layout-small-validation",
  gridPosition: { x: 0, y: 0 },
  type: "combat",
  shape: "square",
  footprint: { width: 1, height: 1 },
  sizeTier: "small",
  width: 700,
  height: 700,
  ports: [],
});
const wetSmallQuality = validateRoomLayout(wetSmallRoomDefinition, wetLayoutDefinition.variants[0].placements);
assert.equal(wetSmallQuality.valid, true,
  `wet maintenance must fit a small room: ${wetSmallQuality.errors.map(issue => issue.code).join(", ")}`);
const forcedStarterWetSelection = layouts.selectForRoom(wetSmallRoomDefinition, {
  poolId: "starter",
  seed: 19,
  density: "medium",
  excludeLayoutIds: layouts.listPool("starter").filter(layout => layout.id !== "wet_maintenance_lane").map(layout => layout.id),
});
assert.equal(forcedStarterWetSelection.layoutId, "wet_maintenance_lane");
assert.equal(forcedStarterWetSelection.fallbackUsed, false);

// The actual early progression profile uses the starter + minimal pools and
// prefers light rooms. Ensure a small authored water/steel layout survives
// real generated room entrances and the minimal obstacle filter.
const wetCornerDefinition = layouts.get("wet_maintenance_corner");
assert.ok(wetCornerDefinition, "an early-game conductive test corner must be registered");
assert.ok(layouts.listPool("starter").some(layout => layout.id === "wet_maintenance_corner"));
const earlyFloor = FloorGenerator.generate({
  id: "wet-corner-progression-validation",
  seed: 1,
  roomCount: 12,
  minRooms: 12,
  maxRooms: 12,
  minMainPathRooms: 7,
  maxMainPathRooms: 8,
  roomSizeWeights: { small: 1, medium: 0, large: 0 },
  roomLayoutPoolId: "starter",
});
const earlyCombatRooms = [...earlyFloor.rooms.values()].filter(room => room.type === "combat");
assert.ok(earlyCombatRooms.length > 0);
for (const earlyRoom of earlyCombatRooms) {
  const cornerQuality = validateRoomLayout(earlyRoom, wetCornerDefinition.variants[0].placements);
  assert.equal(cornerQuality.valid, true,
    `wet corner must preserve generated room ${earlyRoom.id} entrances: ${cornerQuality.errors.map(issue => issue.code).join(", ")}`);
  const forcedCorner = layouts.selectForRoom(earlyRoom, {
    poolId: "starter",
    obstaclePoolId: "minimal",
    seed: 23,
    density: "light",
    excludeLayoutIds: layouts.listPool("starter").filter(layout => layout.id !== "wet_maintenance_corner").map(layout => layout.id),
  });
  assert.equal(forcedCorner.layoutId, "wet_maintenance_corner",
    `wet corner must survive the starter/minimal selection rules for ${earlyRoom.id}`);
  assert.equal(forcedCorner.fallbackUsed, false);
}

const room = {
  id: "environment-reaction-test",
  width: 800,
  height: 600,
  roomLayout: {
    placements: [
      { id: "wood-a", definitionId: "wooden_barricade", x: 180, y: 180, width: 100, height: 24, rotation: 0 },
      { id: "wood-b", definitionId: "wooden_barricade", x: 280, y: 180, width: 100, height: 24, rotation: 0 },
      { id: "wood-c", definitionId: "wooden_barricade", x: 380, y: 180, width: 100, height: 24, rotation: 0 },
      { id: "wood-d", definitionId: "wooden_barricade", x: 480, y: 180, width: 100, height: 24, rotation: 0 },
      { id: "wood-e", definitionId: "wooden_barricade", x: 580, y: 180, width: 100, height: 24, rotation: 0 },
      { id: "wood-f", definitionId: "wooden_barricade", x: 680, y: 180, width: 100, height: 24, rotation: 0 },
      { id: "steel-a", definitionId: "steel_conduit", x: 390, y: 320, width: 96, height: 18, rotation: 0 },
      { id: "water-a", definitionId: "water_pool", x: 300, y: 320, width: 110, height: 54, rotation: 0 },
      { id: "water-b", definitionId: "water_pool", x: 470, y: 320, width: 110, height: 54, rotation: 0 },
      { id: "concrete-a", definitionId: "reinforced_concrete_pillar", x: 620, y: 320, width: 60, height: 60, rotation: 0 },
      { id: "beam-wood", definitionId: "wooden_barricade", x: 680, y: 500, width: 100, height: 24, rotation: 0 },
    ],
  },
};

const state = new RoomState(room.id);
const runtime = new RoomEnvironmentRuntime(makeScene(), room, {
  registry: objects,
  materialRegistry: materials,
  roomState: state,
  random: () => 0,
  onWarning: message => { throw new Error(message); },
});

// Incendiary Rounds status proc ignites a wooden obstacle even though the direct hit is ballistic.
const woodA = runtime.getInstance("wood-a");
assert.equal(runtime.getInstance("water-a").identityMarker.text, "WATER");
assert.equal(runtime.getInstance("steel-a").identityMarker.text, "STEEL CONDUIT");
const ignite = runtime.applyDamageToObject(woodA.gameObject, {
  baseDamage: 1,
  type: "kinetic",
  statusEffects: [{ id: "burn", chance: 1, stacks: 1 }],
});
assert.ok(ignite.reactions.includes("fire"));
assert.ok(woodA.elementalEffects.fire);
assert.match(woodA.reactionMarker.text, /FIRE/);

// Environmental DoT is already scaled by material flammability/corrosion
// susceptibility. It must not be reduced a second time by generic impact
// multipliers and penetration, and the player must see its actual amount.
const feedbackRoom = {
  id: "environment-feedback-test",
  width: 800,
  height: 600,
  roomLayout: { placements: [
    { id: "feedback-wood", definitionId: "wooden_barricade", x: 220, y: 220, width: 120, height: 28, rotation: 0 },
    { id: "feedback-concrete", definitionId: "reinforced_concrete_pillar", x: 420, y: 220, width: 64, height: 64, rotation: 0 },
    { id: "feedback-steel", definitionId: "steel_conduit", x: 620, y: 220, width: 120, height: 20, rotation: 0 },
  ] },
};
const feedbackRuntime = new RoomEnvironmentRuntime(makeScene(), feedbackRoom, {
  registry: objects,
  materialRegistry: materials,
  roomState: new RoomState(feedbackRoom.id),
  random: () => 0,
  onWarning: message => { throw new Error(message); },
});
const feedbackWood = feedbackRuntime.getInstance("feedback-wood");
const feedbackPillar = feedbackRuntime.getInstance("feedback-concrete");
const feedbackSteel = feedbackRuntime.getInstance("feedback-steel");
feedbackRuntime.applyDamageToObject(feedbackWood.gameObject, {
  baseDamage: 0.01,
  type: "kinetic",
  statusEffects: [
    { id: "burn", chance: 1, stacks: 1 },
    { id: "corrosion", chance: 1, stacks: 1 },
  ],
});
const feedbackWoodBeforeTick = feedbackWood.health;
feedbackRuntime.update(1000);
const feedbackWoodDotDamage = feedbackWoodBeforeTick - feedbackWood.health;
assert.ok(Math.abs(feedbackWoodDotDamage - 4.18) < 0.08,
  `wood should receive the material-scaled Fire + Acid damage once, got ${feedbackWoodDotDamage}`);
assert.equal(feedbackWood.gameObject.fillColor, 0x754c2d,
  "the wooden barricade should visibly darken after meaningful elemental damage");
assert.match(feedbackWood.reactionMarker.text, /HP 5\.8 \/ 10\.0/);
assert.match(feedbackWood.reactionMarker.text, /FIRE -2\.09/);
assert.match(feedbackWood.reactionMarker.text, /ACID -2\.09/);

feedbackRuntime.applyDamageToObject(feedbackPillar.gameObject, {
  baseDamage: 0.01,
  type: "kinetic",
  statusEffects: [{ id: "corrosion", chance: 1, stacks: 1 }],
});
const concreteBeforeTick = feedbackPillar.health;
feedbackRuntime.update(1000);
assert.ok(Math.abs((concreteBeforeTick - feedbackPillar.health) - 0.684) < 0.03,
  "concrete corrosion should remain slow but now deal its intended susceptibility-scaled damage");
assert.match(feedbackPillar.reactionMarker.text, /ACID/);
assert.match(feedbackPillar.reactionMarker.text, /HP/);

feedbackRuntime.applyDamageToObject(feedbackSteel.gameObject, {
  baseDamage: 0.01,
  type: "kinetic",
  statusEffects: [{ id: "corrosion", chance: 1, stacks: 1 }],
});
const steelBeforeTick = feedbackSteel.health;
feedbackRuntime.update(1000);
assert.ok(Math.abs((steelBeforeTick - feedbackSteel.health) - 2.204) < 0.03,
  "steel corrosion should reflect its lower resistance without a second penetration penalty");
assert.match(feedbackSteel.reactionMarker.text, /ACID/);
assert.match(feedbackSteel.reactionMarker.text, /ACID -2\.20/);

// Without further impacts, timed elemental labels expire and damage readouts
// disappear instead of looking permanently attached to the obstacle.
feedbackRuntime.update(7000);
assert.equal(feedbackWood.elementalEffects.fire, undefined);
assert.equal(feedbackWood.elementalEffects.corrosion, undefined);
assert.equal(feedbackWood.reactionMarker.visible, false);
assert.equal(feedbackPillar.elementalEffects.corrosion, undefined);
feedbackRuntime.destroy();

// RoomManager.isTransitioning is set as a room-clear latch by completeRoom(),
// not only during a real scene transition. Environmental effects must keep
// ticking in the still-loaded, cleared room.
const clearedRoomDefinition = {
  id: "environment-after-clear-test",
  width: 800,
  height: 600,
  roomLayout: { placements: [
    { id: "cleared-wood", definitionId: "wooden_barricade", x: 300, y: 240, width: 120, height: 28, rotation: 0 },
  ] },
};
const clearedRoomRuntime = new RoomEnvironmentRuntime(makeScene(), clearedRoomDefinition, {
  registry: objects,
  materialRegistry: materials,
  roomState: new RoomState(clearedRoomDefinition.id),
  random: () => 0,
  onWarning: message => { throw new Error(message); },
});
const clearedWood = clearedRoomRuntime.getInstance("cleared-wood");
clearedRoomRuntime.applyDamageToObject(clearedWood.gameObject, {
  baseDamage: 0.01,
  type: "kinetic",
  statusEffects: [{ id: "burn", chance: 1 }],
});
const clearedWoodBeforeTick = clearedWood.health;
const clearedRoomManager = Object.create(RoomManager.prototype);
clearedRoomManager.isTransitioning = true; // matches RoomManager.completeRoom()
clearedRoomManager.scene = { isRoomTransitioning: false, isGameOver: false };
clearedRoomManager.roomEnvironment = clearedRoomRuntime;
clearedRoomManager.updateEnvironment(1000);
assert.ok(clearedWood.health < clearedWoodBeforeTick,
  "fire/corrosion environmental effects must continue ticking after all enemies are dead and the room is cleared");
const afterClearTickHealth = clearedWood.health;
clearedRoomManager.scene.isRoomTransitioning = true;
clearedRoomManager.updateEnvironment(1000);
assert.equal(clearedWood.health, afterClearTickHealth,
  "environment simulation should still pause during an actual room transition");
clearedRoomRuntime.destroy();

// A sustained beam reuses one source object every frame. Its elemental proc
// must respect weapon cadence instead of stacking once per rendered frame.
const beamProcTarget = runtime.getInstance("beam-wood");
const beamProcSource = {};
runtime.applyDamageToObject(beamProcTarget.gameObject, {
  source: beamProcSource,
  baseDamage: 1,
  type: "laser",
  statusEffects: [{ id: "burn", chance: 1, stacks: 1 }],
});
assert.equal(beamProcTarget.elementalEffects.fire.intensity, 1);
runtime.applyDamageToObject(beamProcTarget.gameObject, {
  source: beamProcSource,
  baseDamage: 1,
  type: "laser",
  statusEffects: [{ id: "burn", chance: 1, stacks: 1 }],
});
assert.equal(beamProcTarget.elementalEffects.fire.intensity, 1,
  "repeated line checks from one beam must not add a Burn stack every frame");
runtime.update(350);
runtime.applyDamageToObject(beamProcTarget.gameObject, {
  source: beamProcSource,
  baseDamage: 1,
  type: "laser",
  statusEffects: [{ id: "burn", chance: 1, stacks: 1 }],
});
assert.equal(beamProcTarget.elementalEffects.fire.intensity, 2,
  "sustained beams may proc again after the bounded environmental proc cadence");

const woodHealthBeforeBurnTick = woodA.health;
runtime.update(1000);
assert.ok(woodA.health < woodHealthBeforeBurnTick, "burn ticks must damage the current exposed structural layer");

// Spread is bounded per initial burn chain and requires nearby flammable structures.
runtime.update(400);
const firstSpreadTargets = woodA.elementalEffects.fire.spreadTargets;
assert.ok(firstSpreadTargets.length <= 1, "one spread attempt may ignite no more than one object");
assert.ok(woodA.elementalEffects.fire.spreadTargets.length <= 2, "one burning object has a two-target spread cap");
assert.ok(runtime.getInstance("wood-b").elementalEffects.fire || runtime.getInstance("wood-c").elementalEffects.fire,
  "a deterministic nearby flammable object should catch fire");
const fireChainId = woodA.elementalEffects.fire.chainId;
runtime.update(2700);
const chainMembers = runtime.objects.filter(instance => instance.elementalEffects?.fire?.chainId === fireChainId);
assert.ok(chainMembers.length <= 4, "one initial ignition may spread to no more than three additional objects across the entire chain");

// Corrosion proc degrades susceptible steel over time, independent of kinetic weapon damage.
const steel = runtime.getInstance("steel-a");
const corrosiveHit = runtime.applyDamageToObject(steel.gameObject, {
  baseDamage: 1,
  type: "kinetic",
  statusEffects: [{ id: "corrosion", chance: 1, stacks: 1 }],
});
assert.ok(corrosiveHit.reactions.includes("corrosion"));
const steelBeforeCorrosion = steel.health;
runtime.update(1000);
assert.ok(steel.health < steelBeforeCorrosion, "corrosion must damage susceptible steel through structural damage resolution");
assert.match(steel.reactionMarker.text, /ACID/);

// High-resistance materials are not treated as equally vulnerable to corrosion.
const concrete = runtime.getInstance("concrete-a");
const concreteCorrosion = runtime.applyDamageToObject(concrete.gameObject, {
  baseDamage: 1,
  type: "kinetic",
  statusEffects: [{ id: "corrosion", chance: 1, stacks: 1 }],
});
assert.ok(concreteCorrosion.reactions.includes("corrosion"));
const concreteBefore = concrete.health;
runtime.update(1000);
assert.ok(concrete.health <= concreteBefore);
assert.ok((concreteBefore - concrete.health) < (steelBeforeCorrosion - steel.health) + 1e-6,
  "high corrosion resistance and concrete material response must reduce its corrosion damage");

// Shock uses conductivity rather than structural durability and arcs to at most two nearby conductive surfaces.
const waterA = runtime.getInstance("water-a");
const shock = runtime.applyDamageToObject(waterA.gameObject, {
  baseDamage: 1,
  type: "laser",
  statusEffects: [{ id: "shock", chance: 1 }],
});
assert.ok(shock.reactions.includes("shock"));
assert.equal(waterA.runtimeData.isElectrified, true);
assert.equal(waterA.runtimeData.hazard.damageType, "electric");
assert.equal(waterA.elementalEffects.shock.expiresAt - runtime.clockNow, 1400,
  "successful environmental Shock procs should remain readable for the longer water electrification window");
assert.ok(shock.elementalReaction.shock.chainedTargets.length <= 2);
assert.ok(runtime.getInstance("steel-a").runtimeData.isElectrified || runtime.getInstance("water-b").runtimeData.isElectrified,
  "shock should arc to nearby conductive material");
const hazardDefinition = objects.get("water_pool").reactions.electrifiedHazard;
const hazardScene = makeScene();
hazardScene.weaponTestingLab = null;
hazardScene.statusEffectSystem = null;
hazardScene.time = { now: 1000 };
const dummyHazardTarget = new TrainingDummy(hazardScene, {
  id: "water-hazard-dummy",
  x: waterA.placement.x,
  y: waterA.placement.y,
  healthMode: "infinite",
});
const dummyHazardResolution = resolveEnvironmentalHazardTarget(dummyHazardTarget.sprite, { sprite: {} });
assert.equal(dummyHazardResolution.kind, "trainingDummy",
  "overlapping Training Dummies should be classified as environmental hazard targets");
assert.equal(dummyHazardResolution.target, dummyHazardTarget);
const dummyHazardHit = DamageSystem.apply(new DamageContext({
  source: waterA.gameObject,
  target: dummyHazardResolution.target,
  baseDamage: hazardDefinition.damage,
  type: hazardDefinition.damageType,
}));
assert.ok(dummyHazardHit && dummyHazardTarget.totalDamage > 0,
  "electrified-water hazard damage should appear in Training Dummy damage tracking");
dummyHazardTarget.destroy();
assert.ok(waterA.reactionMarker.text.includes("ELECTRIFIED"),
  "water should clearly identify its active electrical hazard");
runtime.update(1200);
assert.equal(waterA.runtimeData.isElectrified, true,
  "water electrification should remain visible long enough to recognize and test");
runtime.update(300);
assert.equal(waterA.runtimeData.isElectrified, false, "electrification should expire rather than remain hazardous indefinitely");
assert.equal(waterA.runtimeData.hazard, null);
runtime.update(1200); // Visible charge has expired; allow the anti-retrigger cooldown to elapse.

// A laser line can react with non-blocking water without treating the puddle as projectile-blocking cover.
const lineManager = Object.create(RoomManager.prototype);
lineManager.roomEnvironment = runtime;
lineManager.scene = { time: { now: runtime.clockNow }, weaponTestingLab: null };
const lineHits = lineManager.applyEnvironmentalLineReactions(
  { x: 240, y: 320 },
  { x: 360, y: 320 },
  { source: { statusEffects: [{ id: "shock", chance: 1 }] }, baseDamage: 3, type: "laser" },
);
assert.ok(lineHits.length >= 1, "beam segment reaction scanning should find conductive non-blocking water surfaces");
assert.ok(lineHits.some(result => result.reactions?.includes("shock")),
  "a successful Shock module proc from a laser line must electrify a conductive water surface");
assert.ok(runtime.objects.filter(instance => instance.definition.id === "water_pool")
  .some(instance => instance.runtimeData.isElectrified),
  "at least one water pool intersected by the electric laser line should become electrified");
assert.equal(waterA.runtimeData.blocksProjectiles, false, "water must remain a pass-through surface for ordinary projectiles");

// Active elemental effects persist as remaining room-local simulation time, including on non-destructible water.
const persistentFire = runtime.objects.find(instance => instance.elementalEffects?.fire);
assert.ok(persistentFire, "at least one secondary fire should still be active for the persistence check");
const persistentFireId = persistentFire.placement.id;
const savedFire = state.getEnvironmentalObjectEffects(persistentFireId);
const savedShock = state.getEnvironmentalObjectEffects("water-a");
assert.ok(savedFire.fire?.remainingMs > 0);
assert.ok(savedShock.shock?.remainingMs > 0);
runtime.destroy();
const restoredRuntime = new RoomEnvironmentRuntime(makeScene(0), room, {
  registry: objects,
  materialRegistry: materials,
  roomState: state,
  random: () => 0,
  onWarning: message => { throw new Error(message); },
});
assert.ok(restoredRuntime.getInstance(persistentFireId).elementalEffects.fire, "burn should resume when revisiting the same room");
assert.ok(restoredRuntime.getInstance("water-a").elementalEffects.shock, "temporary electrification should preserve its remaining duration on room revisit");
assert.equal(restoredRuntime.getInstance("water-a").runtimeData.hazard.damageType, "electric");
restoredRuntime.update(7000);
assert.equal(restoredRuntime.getInstance("water-a").runtimeData.isElectrified, false, "restored electrical charge must expire after its saved remaining time");
restoredRuntime.destroy();

console.log("environmental-reactions.test.js: burn ignition/ticks/spread bounds, corrosion material response, conductive shock chains, water hazards, beam interactions and room-state persistence passed");
