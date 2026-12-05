import assert from "node:assert/strict";
import { createFakeScene, createOwner, installPhaserStubs } from "./test-support.js";
import WeaponFactory from "../../src/weapons/WeaponFactory.js";
import WeaponModuleFactory from "../../src/weapons/modules/WeaponModuleFactory.js";
import WeaponModuleSynergyRegistry from "../../src/weapons/modules/WeaponModuleSynergyRegistry.js";
import { ITEM_DEFINITIONS } from "../../src/inventory/ItemDefinitions.js";
import InventoryItem from "../../src/inventory/InventoryItem.js";

installPhaserStubs();
const ids = ["charged_laser_cannon", "continuous_laser_rifle", "convergent_laser_cannon"];
const createWeapon = (id, seed = `synergy-${id}`) => {
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const weapon = WeaponFactory.create(id, owner, { variantSeed: seed });
  weapon.addModuleSlots(4);
  return { scene, owner, weapon };
};
const install = (weapon, moduleId, slot) => {
  const module = WeaponModuleFactory.create(moduleId, weapon);
  assert.ok(module, `${moduleId} should be registered`);
  assert.ok(ITEM_DEFINITIONS[moduleId], `${moduleId} should have an inventory item definition`);
  assert.equal(new InventoryItem(ITEM_DEFINITIONS[moduleId]).definition.moduleId, moduleId);
  assert.equal(weapon.installModule(module, slot), true, `${moduleId} should install in ${weapon.id}`);
  return module;
};

// General laser modules affect the appropriate statistics on all three lasers
// without mutating the weapon's rolled base/current stats.
for (const weaponId of ids) {
  const { weapon } = createWeapon(weaponId);
  const before = { ...weapon.stats };
  install(weapon, "laserDamageAmplifier", 0);
  install(weapon, "laserEnergyRegulator", 1);
  install(weapon, "laserRangeLens", 2);

  const effective = weaponId === "charged_laser_cannon"
    ? weapon.getEffectiveChargedStats()
    : weaponId === "continuous_laser_rifle"
      ? weapon.getEffectiveContinuousStats()
      : weapon.getEffectiveConvergentStats();

  const damageKey = weaponId === "charged_laser_cannon"
    ? "damageMax"
    : weaponId === "continuous_laser_rifle"
      ? "damagePerTick"
      : "focusedDamagePerTick";
  assert.ok(effective[damageKey] > before[damageKey], `${weaponId} should receive shared damage amplification`);
  assert.ok(effective.energyRechargeMs < before.energyRechargeMs, `${weaponId} should recover energy faster`);
  assert.ok(effective.manualEnergyReloadMs < before.manualEnergyReloadMs, `${weaponId} should swap cells faster`);
  assert.ok(effective.range > before.range, `${weaponId} should receive increased laser range`);
  assert.equal(weapon.stats[damageKey], before[damageKey], "Module stat evaluation must not mutate stored weapon rolls");
  weapon.destroy();
}

// Family-wide synergies are derived from installed IDs and apply only while
// both components are present.
{
  const { weapon } = createWeapon("continuous_laser_rifle", "overpressure-test");
  const baseline = weapon.getEffectiveContinuousStats();
  install(weapon, "laserDamageAmplifier", 0);
  const withAmplifier = weapon.getEffectiveContinuousStats();
  assert.equal(weapon.getActiveModuleSynergies().some(entry => entry.id === "overpressureAperture"), false);
  install(weapon, "laserBeamWidthEnhancer", 1);
  const withSynergy = weapon.getEffectiveContinuousStats();
  assert.ok(withSynergy.damagePerTick > withAmplifier.damagePerTick, "Overpressure synergy should add damage beyond individual modules");
  assert.ok(weapon.getEffectiveLaserBeamWidthMultiplier() > 1.25, "Overpressure synergy should widen the beam beyond the width module alone");
  assert.ok(weapon.getActiveModuleSynergies().some(entry => entry.id === "overpressureAperture"));
  assert.ok(weapon.getStatDisplayEntries().some(entry => entry.label === "Active synergy" && entry.value === "Overpressure Aperture"));

  // Duplicating one component stacks that module's own effect, but the synergy
  // itself activates only once.
  install(weapon, "laserDamageAmplifier", 2);
  assert.equal(weapon.getActiveModuleSynergies().filter(entry => entry.id === "overpressureAperture").length, 1);
  weapon.destroy();
}

// Manual Energy Cell + Energy Regulator activates a shared quick-swap synergy.
{
  const { weapon } = createWeapon("charged_laser_cannon", "cell-circuit-test");
  install(weapon, "laserEnergyRegulator", 0);
  const withoutCell = weapon.getEffectiveChargedStats();
  install(weapon, "manualEnergyCell", 1);
  const withCell = weapon.getEffectiveChargedStats();
  assert.ok(withCell.manualEnergyReloadMs < withoutCell.manualEnergyReloadMs);
  assert.ok(withCell.energyRechargeMs < withoutCell.energyRechargeMs);
  assert.ok(weapon.getActiveModuleSynergies().some(entry => entry.id === "rapidCellCircuit"));
  assert.equal(weapon.manualEnergyReload, true);

  const snapshot = JSON.parse(JSON.stringify(weapon.toJSON()));
  const restored = WeaponFactory.restore(snapshot, weapon.owner);
  assert.deepEqual(restored.getActiveModuleSynergies().map(entry => entry.id), ["rapidCellCircuit"]);
  assert.deepEqual(restored.getEffectiveChargedStats(), weapon.getEffectiveChargedStats());
  restored.destroy();
  weapon.destroy();
}

// Convergent-only combinations are applied after their individual module effects.
{
  const { weapon } = createWeapon("convergent_laser_cannon", "dual-focus-test");
  const base = weapon.getEffectiveConvergentStats();
  install(weapon, "innerFocusingLens", 0);
  const innerOnly = weapon.getEffectiveConvergentStats();
  install(weapon, "outerFocusingLens", 1);
  const dual = weapon.getEffectiveConvergentStats();
  assert.ok(dual.innerConvergenceMs < innerOnly.innerConvergenceMs);
  assert.ok(dual.outerConvergenceMs < base.outerConvergenceMs);
  assert.ok(dual.focusedDamagePerTick > base.focusedDamagePerTick);
  assert.ok(weapon.getActiveModuleSynergies().some(entry => entry.id === "dualStageHarmonics"));
  weapon.destroy();
}

{
  const { weapon } = createWeapon("convergent_laser_cannon", "prismatic-test");
  install(weapon, "divergentEmitters", 0);
  install(weapon, "refractionArray", 1);
  const stats = weapon.getEffectiveConvergentStats();
  assert.equal(stats.maxReflections, 3);
  assert.ok(stats.refractionDamageRetention > weapon.stats.refractionDamageRetention);
  assert.ok(weapon.getActiveModuleSynergies().some(entry => entry.id === "prismaticCascade"));
  weapon.destroy();
}

// Continuous-only synergy improves startup and aim tracking.
{
  const { weapon } = createWeapon("continuous_laser_rifle", "rapid-acquisition-test");
  install(weapon, "rapidIgnitionCoil", 0);
  const coilOnly = weapon.getEffectiveContinuousStats();
  const aimOnly = weapon.getEffectiveLaserHandlingStats();
  install(weapon, "gyroscopicStabilizer", 1);
  const combined = weapon.getEffectiveContinuousStats();
  const aimCombined = weapon.getEffectiveLaserHandlingStats();
  assert.ok(combined.startupDelayMs < coilOnly.startupDelayMs);
  assert.ok(aimCombined.aimRotationDegPerSecond > aimOnly.aimRotationDegPerSecond);
  assert.ok(weapon.getActiveModuleSynergies().some(entry => entry.id === "rapidAcquisition"));
  weapon.destroy();
}


// Installing the same modules into different slot orders produces identical
// effective statistics: modifier order is canonicalized by module ID.
{
  const first = createWeapon("convergent_laser_cannon", "order-independent-mods").weapon;
  const second = createWeapon("convergent_laser_cannon", "order-independent-mods").weapon;
  install(first, "divergentEmitters", 0);
  install(first, "innerFocusingLens", 1);
  install(first, "outerFocusingLens", 2);
  install(first, "refractionArray", 3);
  install(second, "refractionArray", 0);
  install(second, "outerFocusingLens", 1);
  install(second, "innerFocusingLens", 2);
  install(second, "divergentEmitters", 3);
  assert.deepEqual(first.getEffectiveConvergentStats(), second.getEffectiveConvergentStats());
  assert.deepEqual(first.getActiveModuleSynergies().map(entry => entry.id), second.getActiveModuleSynergies().map(entry => entry.id));
  first.destroy();
  second.destroy();
}

// Laser-only modules are rejected by ballistic weapons.
{
  const { owner, weapon } = createWeapon("charged_laser_cannon", "compatibility-test");
  const ballistic = WeaponFactory.create("basic_gun", owner);
  const module = WeaponModuleFactory.create("laserDamageAmplifier", ballistic);
  assert.equal(ballistic.installModule(module, 0), false);
  ballistic.destroy?.();
  weapon.destroy();
}

// Registry metadata is safe to inspect without exposing mutable definitions.
assert.ok(WeaponModuleSynergyRegistry.getDefinitions().length >= 5);
assert.ok(WeaponModuleSynergyRegistry.getDefinitions().every(entry => Array.isArray(entry.requiredModules)));

console.log("H.14.4.5 shared laser modules and synergy tests passed");
