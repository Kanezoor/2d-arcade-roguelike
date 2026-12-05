import assert from "node:assert/strict";
import { installPhaserStubs, createFakeScene, createOwner } from "./test-support.js";
import WeaponFactory from "../../src/weapons/WeaponFactory.js";
import WeaponModuleFactory from "../../src/weapons/modules/WeaponModuleFactory.js";

installPhaserStubs();
const { scene } = createFakeScene();
const owner = createOwner(scene);
const weapon = WeaponFactory.create("convergent_laser_cannon", owner, { deferVariant: true });
assert.ok(weapon);
assert.equal(weapon.id, "convergent_laser_cannon");
assert.equal(weapon.currentAmmo, 100);
assert.equal(weapon.weaponFamily, "laser");
assert.equal(weapon.supportsManualEnergyCell, true);

const pointer = { worldX: 500, worldY: 100 };
weapon.fireMode.shoot(pointer);
weapon.update(pointer);
assert.equal(weapon.currentAmmo, 99, "One time-based tick should consume one charge.");
assert.equal(weapon.fireMode.isFiring, true);
assert.equal(weapon.fireMode.beam.lastRayCount, 4);

scene.time.now = 721;
weapon.update(pointer);
assert.equal(weapon.fireMode.beam.lastRayCount, 3);
assert.equal(weapon.fireMode.getAssemblyState(), "INNER PAIR FOCUSED");

scene.time.now = 2450;
weapon.update(pointer);
assert.equal(weapon.fireMode.beam.lastRayCount, 1);
assert.equal(weapon.fireMode.getAssemblyState(), "FULL CONVERGENCE");

const currentPower = weapon.getAmmoPowerMultiplier();
assert.ok(currentPower > 1, "Power should increase as the magazine is depleted.");
weapon.fireMode.release();
assert.equal(weapon.fireMode.beam.active, false);
scene.time.now = 2720;
weapon.updateEnergyState();
assert.equal(weapon.currentAmmo, 98, "Automatic energy recovery should restore charges after firing stops.");

const manual = WeaponModuleFactory.create("manualEnergyCell", weapon);
assert.equal(weapon.installModule(manual, 0), true);
assert.equal(weapon.manualEnergyReload, true);
assert.equal(weapon.reload(), true);
assert.equal(weapon.isEnergyReloading, true);
scene.time.now += weapon.stats.manualEnergyReloadMs;
weapon.updateEnergyState();
assert.equal(weapon.currentAmmo, 100);
assert.equal(weapon.isEnergyReloading, false);

const divergent = WeaponModuleFactory.create("divergentEmitters", weapon);
assert.equal(weapon.installModule(divergent, 1), true);
assert.ok(weapon.getEffectiveConvergentStats().outerSpreadAngleDeg > weapon.stats.outerSpreadAngleDeg);
const refraction = WeaponModuleFactory.create("refractionArray", weapon);
assert.equal(weapon.installModule(refraction, 2), true);
assert.equal(weapon.getEffectiveConvergentStats().maxReflections, 2);
const lens = WeaponModuleFactory.create("innerFocusingLens", weapon);
assert.equal(weapon.installModule(lens, 3), true);
assert.ok(weapon.getEffectiveConvergentStats().innerConvergenceMs < weapon.stats.innerConvergenceMs);

weapon.destroy();
console.log("H.14.3 convergent laser weapon tests passed");
