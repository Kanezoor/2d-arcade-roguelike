import assert from "node:assert/strict";
import EnvironmentalPowerSystem from "../../src/world/EnvironmentalPowerSystem.js";
import EnvironmentalReactionSystem from "../../src/world/EnvironmentalReactionSystem.js";
import RoomEnvironmentRuntime from "../../src/world/RoomEnvironmentRuntime.js";
import RoomState from "../../src/world/RoomState.js";
import Player from "../../src/entities/Player.js";
import ChainLightningCoilModule from "../../src/weapons/modules/ChainLightningCoilModule.js";
import Weapon from "../../src/weapons/Weapon.js";
import RoomManager from "../../src/managers/RoomManager.js";
import { createDefaultEnvironmentalObjectRegistry } from "../../src/world/EnvironmentalObjectRegistry.js";
import { createDefaultMaterialProfileRegistry } from "../../src/world/MaterialProfileRegistry.js";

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
    matter: { add: { gameObject(object, options) { object.body = { ...options }; return object; } } },
  };
}

const hybridPower = EnvironmentalPowerSystem.resolve("electric", {
  type: "laser",
  baseDamage: 50,
  damageResolution: {
    damageType: "hybrid",
    finalDamage: 50,
    components: [
      { damageType: "kinetic", finalDamage: 38 },
      { damageType: "electric", finalDamage: 12 },
    ],
  },
});
assert.equal(hybridPower.power, 12,
  "hybrid attacks must contribute only the resolved Electric component, not their full damage");
assert.equal(hybridPower.sourceKind, "damage-component");

const moduleShockPower = EnvironmentalPowerSystem.resolve("electric", {
  type: "laser",
  baseDamage: 40,
  damageResolution: { damageType: "laser", finalDamage: 40 },
  statusEffects: [{ id: "shock", chance: 0.08, environmentalChance: 0.30, environmentalPowerRatio: 0.35 }],
});
assert.equal(moduleShockPower.power, 14,
  "a Shock module should convert its configured fraction of resolved hit power to environmental power");
assert.equal(moduleShockPower.sourceKind, "status-effect");

const stringShockPower = EnvironmentalPowerSystem.resolve("electric", {
  baseDamage: 20,
  type: "laser",
  damageResolution: { damageType: "laser", finalDamage: 20 },
  statusEffects: ["shock"],
});
assert.equal(stringShockPower.power, 7,
  "legacy string status effects should receive the default environmental power ratio");

const provider = {
  getEnvironmentalPowerContribution(element) {
    return element === "electric" ? { power: 5, powerMultiplier: 1.5, transferMultiplier: 1.2 } : null;
  },
};
const providerPower = EnvironmentalPowerSystem.resolve("electric", { environmentalPowerProvider: provider });
assert.equal(providerPower.power, 7.5, "passive power providers should contribute flat power and a multiplier");
assert.equal(providerPower.transferMultiplier, 1.2);

const playerSourceProvider = {
  getEnvironmentalPowerContribution() { return { power: 6, powerMultiplier: 1.25 }; },
};
const playerProvidedPower = EnvironmentalPowerSystem.resolve("electric", {
  type: "laser",
  damageResolution: { damageType: "laser", finalDamage: 22 },
  environmentalPowerProvider: playerSourceProvider,
});
assert.equal(playerProvidedPower.power, 7.5,
  "a registered player passive should contribute environmental power independently of the weapon damage type");
assert.equal(playerProvidedPower.sourceKind, "passive-source");

assert.equal(EnvironmentalPowerSystem.decayPower(20, 2600, 2600), 10,
  "stored environmental charge should decay by half over one configured half-life");
assert.equal(EnvironmentalPowerSystem.calculateHazardDamage(3, 10, 0.2), 5);
assert.equal(EnvironmentalPowerSystem.calculateHazardDamage(3, 1000, 0.2), 203,
  "environmental damage must not have an arbitrary fixed maximum");

const module = new ChainLightningCoilModule({ weaponFamily: "laser" });
const shockSpec = module.getStatusEffects()[0];
assert.equal(shockSpec.chance, 0.08, "the existing enemy Shock proc chance must remain unchanged");
assert.equal(shockSpec.environmentalChance, 0.30, "environmental Shock chance should be independently more accessible");
assert.equal(shockSpec.environmentalPowerRatio, 0.35);

const scene = makeScene();
const room = {
  id: "environmental-power-test",
  width: 700,
  height: 500,
  roomLayout: { placements: [
    { id: "water-main", definitionId: "water_pool", x: 250, y: 240, width: 130, height: 64, rotation: 0 },
    { id: "water-hybrid", definitionId: "water_pool", x: 520, y: 240, width: 130, height: 64, rotation: 0 },
    { id: "steel-near", definitionId: "steel_conduit", x: 340, y: 240, width: 96, height: 18, rotation: 0 },
  ] },
};
const materials = createDefaultMaterialProfileRegistry();
const definitions = createDefaultEnvironmentalObjectRegistry();
const runtime = new RoomEnvironmentRuntime(scene, room, {
  registry: definitions,
  materialRegistry: materials,
  roomState: new RoomState(room.id),
  random: () => 0,
});
const water = runtime.getInstance("water-main");

// The actual RoomManager environmental hit path must preserve hybrid weapon
// components, so only the resolved Electric share powers the puddle.
const splitWeapon = Object.create(Weapon.prototype);
splitWeapon.damageComponents = [
  { type: "kinetic", ratio: 0.75 },
  { type: "electric", ratio: 0.25 },
];
splitWeapon.moduleSlots = [];
const manager = Object.create(RoomManager.prototype);
manager.roomEnvironment = runtime;
manager.scene = { time: { now: runtime.clockNow, weaponTestingLab: null } };
const hybridTarget = runtime.getInstance("water-hybrid");
const hybridAttackContext = {
  source: { weapon: splitWeapon },
  weapon: splitWeapon,
  target: hybridTarget.gameObject,
  baseDamage: 60,
  type: "kinetic",
};
assert.equal(manager.canReactToEnvironmentalImpact(hybridTarget.gameObject, hybridAttackContext), true,
  "the projectile/beam preflight must recognize the Electric component of a hybrid weapon before damage is applied");
const hybridResult = manager.damageEnvironmentalObject(hybridTarget.gameObject, {
  source: { weapon: splitWeapon },
  weapon: splitWeapon,
  target: water.gameObject,
  baseDamage: 60,
  type: "kinetic",
});
assert.ok(hybridResult.reactions.includes("shock"),
  "a direct Electric component in a hybrid hit should reliably electrify conductive water");
assert.equal(hybridResult.elementalReaction.shock.powerResolution.power, 15,
  "weapon component profiles must feed the real environment hit path using the resolved Electric share");

const chanceRoom = {
  id: "environmental-shock-proc-chance-test",
  width: 400,
  height: 300,
  roomLayout: { placements: [
    { id: "chance-water", definitionId: "water_pool", x: 180, y: 150, width: 120, height: 60, rotation: 0 },
  ] },
};
const chanceRuntime = new RoomEnvironmentRuntime(makeScene(), chanceRoom, {
  registry: definitions,
  materialRegistry: materials,
  roomState: new RoomState(chanceRoom.id),
  random: () => 0.29,
});
const chanceHit = chanceRuntime.applyDamageToObject(chanceRuntime.getInstance("chance-water").gameObject, {
  source: {},
  baseDamage: 40,
  type: "laser",
  damageResolution: { damageType: "laser", finalDamage: 40 },
  statusEffects: [{ id: "shock", chance: 0.08, environmentalChance: 0.30, environmentalPowerRatio: 0.35 }],
});
assert.ok(chanceHit.reactions.includes("shock"),
  "environmental Shock should use the separate 30% proc chance rather than the enemy 8% proc chance");
chanceRuntime.destroy();

const firstCharge = runtime.applyEnvironmentalPower(water.gameObject, {
  element: "electric", power: 20, allowChain: false, sourceId: "charged-weapon-hit",
});
assert.equal(firstCharge.applied, true, "direct environmental power API should charge a conductive puddle");
assert.ok(firstCharge.hazardDamage > 3, "stronger input should raise contact damage above its base value");
const firstHazardDamage = water.runtimeData.hazard.damage;
assert.ok(Math.abs(firstHazardDamage - (3 + 20 * 0.96 * (1 - 0.03) * 0.2)) < 1e-6,
  "water charge should include material conductivity and electrical resistance in transfer efficiency");

runtime.update(300);
const secondCharge = runtime.applyEnvironmentalPower(water.gameObject, {
  element: "electric", power: 20, allowChain: false, sourceId: "charged-weapon-hit",
});
assert.equal(secondCharge.applied, true, "repeated power input after the minimum interval should add charge");
assert.ok(secondCharge.chargePower > firstCharge.chargePower,
  "successive hits should accumulate charge after accounting for natural decay");
assert.ok(water.runtimeData.hazard.damage > firstHazardDamage,
  "accumulated charge should increase live contact damage");

runtime.update(1300);
const decayedHazardDamage = water.runtimeData.hazard.damage;
assert.ok(decayedHazardDamage < secondCharge.hazardDamage,
  "stored charge and contact damage should decay while the puddle remains electrified");

// A fresh high-energy input is deliberately uncapped. Balance is governed by
// power transfer, charge decay and contact cadence rather than a damage ceiling.
const uncappedResult = runtime.applyEnvironmentalPower(water.gameObject, {
  element: "electric", power: 500, allowChain: false, sourceId: "high-output-source",
});
assert.equal(uncappedResult.applied, true);
assert.ok(uncappedResult.hazardDamage > 10,
  "sufficiently high environmental input must be able to create contact damage above ten");

const savedPower = runtime.roomState.getEnvironmentalObjectEffects("water-main").shock.chargePower;
assert.ok(savedPower > 0, "stored charge must be persisted with the room's active electrical state");
const persistedState = runtime.roomState;
runtime.destroy();
const restoredRuntime = new RoomEnvironmentRuntime(makeScene(0), room, {
  registry: definitions,
  materialRegistry: materials,
  roomState: persistedState,
  random: () => 0,
});
const restoredWater = restoredRuntime.getInstance("water-main");
assert.ok(restoredWater.elementalEffects.shock, "active electrical state should restore when revisiting a room");
assert.ok(restoredWater.runtimeData.hazard.damage > 10,
  "restored charge should preserve its scaled contact damage");
restoredRuntime.destroy();

// Player equipment can register passive power, and the same contribution hook
// is read by weapon attacks through EnvironmentalPowerSystem.
const playerLike = Object.create(Player.prototype);
playerLike.environmentalPowerSources = [];
const passiveSourceIndex = playerLike.registerEnvironmentalPowerSource({
  element: "electric", power: 6, powerMultiplier: 1.25, sourceId: "capacitive-shoulder-pad",
});
const playerPassive = playerLike.getEnvironmentalPowerContribution("electric");
assert.equal(playerPassive.power, 6);
assert.equal(playerPassive.powerMultiplier, 1.25);
assert.equal(playerLike.unregisterEnvironmentalPowerSource(passiveSourceIndex), true);
assert.equal(playerLike.getEnvironmentalPowerContribution("electric"), null);

// A periodic passive can also deterministically charge an object without a weapon hit.
const passiveRuntime = new RoomEnvironmentRuntime(makeScene(), room, {
  registry: definitions,
  materialRegistry: materials,
  roomState: new RoomState("passive-environmental-power-test"),
  random: () => 0,
});
const passiveResult = passiveRuntime.applyEnvironmentalPower(passiveRuntime.getInstance("water-main").gameObject, {
  element: "electric", power: 18, sourceId: "capacitive-shoulder-pad", sourceKind: "passive-source",
  allowChain: false,
});
assert.equal(passiveResult.applied, true,
  "passive equipment should use the same environmental power interface as weapons");
assert.equal(passiveResult.powerResolution.sourceKind, "passive-source");
passiveRuntime.destroy();

console.log("environmental-power.test.js: hybrid electric component extraction, Shock-module environmental chance/power, passive providers, uncapped charge accumulation, decay, material transfer, persistence and passive source API passed");
