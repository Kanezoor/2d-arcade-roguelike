import assert from "node:assert/strict";
import { installPhaserStubs, createFakeScene, createOwner } from "./test-support.js";
import WeaponFactory from "../../src/weapons/WeaponFactory.js";
import WeaponModuleFactory from "../../src/weapons/modules/WeaponModuleFactory.js";
import { ITEM_DEFINITIONS } from "../../src/inventory/ItemDefinitions.js";
import InventoryItem from "../../src/inventory/InventoryItem.js";

installPhaserStubs();
const { scene } = createFakeScene();
const owner = createOwner(scene);
const weapon = WeaponFactory.create("convergent_laser_cannon", owner, { deferVariant: true });
const base = weapon.getEffectiveConvergentStats();

const moduleCases = [
  ["divergentEmitters", "divergentEmitters"],
  ["refractionArray", "refractionArray"],
  ["innerFocusingLens", "innerFocusingLens"],
  ["convergentEnergyAmplifier", "convergentEnergyAmplifier"],
  ["outerFocusingLens", "outerFocusingLens"],
];
for (let index = 0; index < moduleCases.length; index++) {
  const [moduleId, itemKey] = moduleCases[index];
  const module = WeaponModuleFactory.create(moduleId, weapon);
  assert.ok(module, `${moduleId} should be registered in the module factory.`);
  assert.equal(weapon.installModule(module, index), true);
  assert.ok(ITEM_DEFINITIONS[itemKey], `${itemKey} should have an inventory item definition.`);
  assert.equal(new InventoryItem(ITEM_DEFINITIONS[itemKey]).definition.moduleId, moduleId);
}

const modified = weapon.getEffectiveConvergentStats();
assert.ok(modified.outerSpreadAngleDeg > base.outerSpreadAngleDeg);
assert.equal(modified.maxReflections, 2);
assert.ok(modified.innerConvergenceMs < base.innerConvergenceMs * 1.01, "Inner lens module should accelerate first-stage convergence.");
assert.ok(modified.outerConvergenceMs < base.outerConvergenceMs * 1.01, "Outer lens module should accelerate second-stage convergence.");
assert.ok(modified.focusedDamagePerTick > base.focusedDamagePerTick);
assert.ok(modified.beamWidthMultiplier > base.beamWidthMultiplier);

const incompatibleWeapon = WeaponFactory.create("basic_gun", owner);
const refraction = WeaponModuleFactory.create("refractionArray", incompatibleWeapon);
assert.equal(incompatibleWeapon.installModule(refraction, 0), false, "Convergent-only modules should reject ballistic weapons.");

weapon.destroy();
incompatibleWeapon.destroy();
console.log("H.14.3 convergent laser module tests passed");
