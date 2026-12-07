import assert from "node:assert/strict";
import EnvironmentalObjectRegistry, { createDefaultEnvironmentalObjectRegistry } from "../../src/world/EnvironmentalObjectRegistry.js";
import MaterialProfileRegistry, { createDefaultMaterialProfileRegistry } from "../../src/world/MaterialProfileRegistry.js";
import EnvironmentalDamageSystem from "../../src/world/EnvironmentalDamageSystem.js";
import RoomEnvironmentRuntime from "../../src/world/RoomEnvironmentRuntime.js";
import RoomState from "../../src/world/RoomState.js";
import { createDefaultRoomLayoutRegistry } from "../../src/world/RoomLayoutRegistry.js";
import RoomManager from "../../src/managers/RoomManager.js";
import DamageSystem from "../../src/combat/DamageSystem.js";

function makeGameObject(x, y, width, height) {
  return {
    x, y, width, height, active: true, alpha: 1, body: null,
    setStrokeStyle() { return this; },
    setDepth() { return this; },
    setRotation() { return this; },
    setFillStyle() { return this; },
    setAlpha(value) { this.alpha = value; return this; },
    setSensor(value) { this.body = this.body ?? {}; this.body.isSensor = value; return this; },
    destroy() { this.active = false; },
  };
}

function makeScene() {
  return {
    add: {
      ellipse: (...args) => makeGameObject(...args),
      rectangle: (...args) => makeGameObject(...args),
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

const materialRegistry = createDefaultMaterialProfileRegistry();
const objectRegistry = createDefaultEnvironmentalObjectRegistry();
const defaultLayouts = createDefaultRoomLayoutRegistry();
for (const layout of defaultLayouts.toJSON()) {
  for (const variant of layout.variants) {
    for (const placement of variant.placements) {
      assert.ok(objectRegistry.has(placement.definitionId), `layout ${layout.id} references registered object ${placement.definitionId}`);
    }
  }
}
assert.ok(defaultLayouts.get("mixed_pillar_barricades").variants[0].placements.some(
  placement => placement.definitionId === "reinforced_concrete_pillar"
), "a procedural layout makes the layered composite pillar available in normal play");

// Material profiles expose physical traits for the later reaction subsprint.
assert.equal(materialRegistry.get("wood").traits.flammability, 0.95);
assert.ok(materialRegistry.get("steel").traits.conductivity > 0.9);
assert.equal(materialRegistry.get("stone").damageMultipliers.laser, 0);
const copiedWood = materialRegistry.get("wood");
copiedWood.damageMultipliers.kinetic = 999;
assert.equal(materialRegistry.get("wood").damageMultipliers.kinetic, 0.8, "profiles are cloned on read");

// The registry rejects malformed layers and mismatched aggregate integrity.
assert.throws(() => new MaterialProfileRegistry({ profiles: [{ id: "bad", hardness: -1 }] }), /hardness/);
assert.throws(() => new EnvironmentalObjectRegistry({ definitions: [{
  id: "bad-layered", destructible: { maxHealth: 10 },
  structure: { layers: [{ materialId: "wood", maxIntegrity: 8 }] },
}] }), /must equal destructible.maxHealth/);

const structuralDamage = new EnvironmentalDamageSystem({ materialRegistry });
const concrete = materialRegistry.get("concrete");
const ordinaryPellet = structuralDamage.calculate({ baseDamage: 1, type: "kinetic" }, concrete);
const upgradedSlug = structuralDamage.calculate({ baseDamage: 8, type: "kinetic" }, concrete);
const laser = structuralDamage.calculate({ baseDamage: 100, type: "laser" }, concrete);
assert.ok(ordinaryPellet.damage > 0 && ordinaryPellet.damage < 0.1,
  "a weak ballistic hit chips concrete only very slowly");
assert.ok(upgradedSlug.damage > ordinaryPellet.damage * 40,
  "a high-damage ballistic hit overcomes concrete hardness much more effectively");
assert.equal(laser.damage, 0, "concrete is immune to laser structural damage even at high output");

// A wooden surface is vulnerable to ordinary bullets; ignition properties are data-only here.
const woodHit = structuralDamage.calculate({ baseDamage: 1, type: "kinetic" }, materialRegistry.get("wood"));
assert.ok(woodHit.damage >= 0.7 && woodHit.damage <= 0.8);

const room = {
  id: "environment-material-test",
  width: 800,
  height: 600,
  roomLayout: {
    placements: [
      { id: "wood-cover", definitionId: "wooden_barricade", x: 180, y: 180, width: 100, height: 24, rotation: 0 },
      { id: "reinforced-pillar", definitionId: "reinforced_concrete_pillar", x: 420, y: 220, width: 62, height: 62, rotation: 0 },
    ],
  },
};
const roomState = new RoomState(room.id);
const runtime = new RoomEnvironmentRuntime(makeScene(), room, {
  registry: objectRegistry,
  materialRegistry,
  roomState,
  onWarning: message => { throw new Error(message); },
});
const woodObject = runtime.getInstance("wood-cover");
const pillar = runtime.getInstance("reinforced-pillar");
assert.equal(woodObject.runtimeData.exposedMaterialId, "wood");
assert.equal(pillar.runtimeData.exposedMaterialId, "concrete");
assert.deepEqual(pillar.runtimeData.materialComposition, ["concrete", "steel"]);
assert.equal(runtime.getInstance("wood-cover").runtimeData.exposedMaterialId, "wood");
assert.equal(runtime.getExposedMaterial(runtime.getInstance("reinforced-pillar")).id, "concrete");
assert.equal(runtime.getExposedMaterial({ ...runtime.getInstance("wood-cover"), definition: objectRegistry.get("spike_trap") }).id, "metal",
  "non-destructible obstacles still expose their physical material profile");
assert.equal(pillar.health, 24);
assert.deepEqual(runtime.getInstance("wood-cover").runtimeData.materialComposition, ["wood"]);

// The real RoomManager damage entry point runs typed DamageSystem resolution
// first, then applies the exposed material's structural response.
let environmentTelemetry = null;
const testWeapon = { stats: { structuralPenetrationMultiplier: 1 } };
const managerHit = RoomManager.prototype.damageEnvironmentalObject.call({
  roomEnvironment: runtime,
  scene: {
    time: { now: 50 },
    weaponTestingLab: { recordEnvironmentDamage(weapon, result) { environmentTelemetry = { weapon, result }; } },
  },
}, woodObject.gameObject, {
  source: { weapon: testWeapon },
  baseDamage: 1,
  type: "kinetic",
});
assert.equal(managerHit.applied, true);
assert.equal(managerHit.damage, 0.8);
assert.equal(managerHit.requestedDamage, 1);
assert.equal(environmentTelemetry.weapon, testWeapon);

const weakConcreteDamage = runtime.applyDamageToObject(pillar.gameObject, {
  baseDamage: 1,
  type: "kinetic",
});
assert.ok(weakConcreteDamage.applied);
assert.ok(weakConcreteDamage.damage < 0.1);
assert.equal(pillar.runtimeData.exposedMaterialId, "concrete");

// A stronger hit can destroy the exposed concrete shell, exposing a distinct steel core.
const highPowerHit = runtime.applyDamageToObject(pillar.gameObject, {
  baseDamage: 100,
  type: "kinetic",
  source: { weapon: { stats: { structuralPenetrationMultiplier: 1 } } },
});
assert.equal(highPowerHit.materialId, "concrete");
assert.equal(highPowerHit.exposedMaterialId, "steel");
assert.equal(pillar.layerHealth[0], 0);
assert.equal(pillar.layerHealth[1], 6);
assert.equal(pillar.health, 6);
assert.equal(pillar.runtimeData.blocksProjectiles, true,
  "breaking an outer layer does not remove collision while the core remains");

// Layer integrity survives room visits; old aggregate-only snapshots are still accepted.
const savedPillar = roomState.getEnvironmentalObjectState("reinforced-pillar");
assert.deepEqual(savedPillar.layerHealth, [0, 6]);
const secondVisit = new RoomEnvironmentRuntime(makeScene(), room, {
  registry: objectRegistry,
  materialRegistry,
  roomState,
  onWarning: message => { throw new Error(message); },
});
const restoredPillar = secondVisit.getInstance("reinforced-pillar");
assert.equal(restoredPillar.health, 6);
assert.equal(restoredPillar.runtimeData.exposedMaterialId, "steel");

const legacyRoomState = new RoomState(room.id, {
  environmentObjectStates: {
    "reinforced-pillar": { definitionId: "reinforced_concrete_pillar", health: 9, maxHealth: 24, destroyed: false },
  },
});
const legacyRuntime = new RoomEnvironmentRuntime(makeScene(), room, {
  registry: objectRegistry,
  materialRegistry,
  roomState: legacyRoomState,
  onWarning: message => { throw new Error(message); },
});
const migratedPillar = legacyRuntime.getInstance("reinforced-pillar");
assert.equal(migratedPillar.health, 9);
assert.equal(migratedPillar.runtimeData.exposedMaterialId, "concrete");
assert.deepEqual(migratedPillar.layerHealth, [9, 0]);
assert.deepEqual(legacyRuntime.getInstance("wood-cover").runtimeData.materialComposition, ["wood"]);

// Material resolution is applied after the universal typed damage calculation,
// including DamageSystem results passed through RoomManager's damage entry point.
const typedContext = { type: "kinetic", baseDamage: 5 };
const typedResolution = DamageSystem.calculate({ ...typedContext, target: woodObject.gameObject });
const forwarded = structuralDamage.calculate({
  ...typedContext,
  baseDamage: typedResolution.finalDamage,
  damageResolution: typedResolution,
}, materialRegistry.get("wood"));
assert.ok(forwarded.damage > 0);
const mixedResolution = structuralDamage.calculate({
  baseDamage: 6,
  damageResolution: {
    damageType: "hybrid",
    finalDamage: 6,
    components: [
      { damageType: "kinetic", finalDamage: 3 },
      { damageType: "explosive", finalDamage: 3 },
    ],
  },
}, concrete);
assert.ok(mixedResolution.damage > 0);
assert.equal(mixedResolution.components.length, 2, "hybrid damage is resolved per component against the exposed material");

runtime.destroy();
secondVisit.destroy();
legacyRuntime.destroy();
console.log("environmental-materials.test.js: material registry, material vulnerabilities, penetration scaling, composite layers, collision retention and room-state migration passed");
