import assert from "node:assert/strict";
import Player from "../../src/entities/Player.js";
import WeaponFactory from "../../src/weapons/WeaponFactory.js";
import WeaponModuleFactory from "../../src/weapons/modules/WeaponModuleFactory.js";
import { createFakeScene, createOwner, installPhaserStubs } from "./test-support.js";

installPhaserStubs();

const pointerEast = { worldX: 200, worldY: 100 };
const pointerSouth = { worldX: 100, worldY: 200 };
const degrees = radians => radians * 180 / Math.PI;
const angularDeltaDegrees = (from, to) => degrees(Math.atan2(Math.sin(to - from), Math.cos(to - from)));

// Movement restrictions apply only while the weapon is actively charging,
// starting or firing. Releasing/ending use restores full movement.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const charged = WeaponFactory.create("charged_laser_cannon", owner, { deferVariant: true });
  assert.equal(charged.getCurrentMovementSpeedMultiplier(), 1);
  charged.fireMode.shoot(pointerEast, true);
  assert.equal(charged.fireMode.isCharging, true);
  assert.equal(charged.getCurrentMovementSpeedMultiplier(), 0.75);
  charged.fireMode.cancelCharge();
  assert.equal(charged.getCurrentMovementSpeedMultiplier(), 1);

  const continuous = WeaponFactory.create("continuous_laser_rifle", owner, { deferVariant: true });
  assert.equal(continuous.getCurrentMovementSpeedMultiplier(), 1);
  continuous.fireMode.shoot(pointerEast);
  assert.equal(continuous.fireMode.isStarting, true);
  assert.equal(continuous.getCurrentMovementSpeedMultiplier(), 0.90);
  continuous.fireMode.release();
  assert.equal(continuous.getCurrentMovementSpeedMultiplier(), 1);
  continuous.fireMode.shoot(pointerEast);
  scene.time.now += continuous.getEffectiveContinuousStats().startupDelayMs;
  continuous.fireMode.update(pointerEast);
  assert.equal(continuous.fireMode.isFiring, true);
  assert.equal(continuous.getCurrentMovementSpeedMultiplier(), 0.90);
  continuous.fireMode.release();

  const convergent = WeaponFactory.create("convergent_laser_cannon", owner, { deferVariant: true });
  assert.equal(convergent.getCurrentMovementSpeedMultiplier(), 1);
  convergent.fireMode.shoot(pointerEast);
  assert.equal(convergent.getCurrentMovementSpeedMultiplier(), 0.60);
  convergent.fireMode.release();
  assert.equal(convergent.getCurrentMovementSpeedMultiplier(), 1);
}

// Player movement uses the active laser's effective speed multiplier.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const weapon = WeaponFactory.create("convergent_laser_cannon", owner, { deferVariant: true });
  weapon.fireMode.isFiring = true;
  let velocity = null;
  const player = Object.assign(Object.create(Player.prototype), {
    scene,
    speed: 5,
    hitReaction: { update: () => false },
    sprite: { setVelocity: (x, y) => { velocity = { x, y }; } },
    cursors: {
      left: { isDown: false }, right: { isDown: true },
      up: { isDown: false }, down: { isDown: false },
    },
    weaponSlots: [weapon],
    activeWeaponSlot: 0,
  });
  player.move();
  assert.equal(velocity.x, 3, "Convergent laser movement is reduced to 60% while active");
  weapon.fireMode.release();
  player.move();
  assert.equal(velocity.x, 5, "Full movement speed returns when firing stops");
}

// Barrel tracking uses each blueprint's maximum turn rate and shortest-angle rotation.
for (const [weaponId, expectedDegrees] of [
  ["charged_laser_cannon", 2.5],
  ["continuous_laser_rifle", 4],
  ["convergent_laser_cannon", 1.5],
]) {
  const { scene } = createFakeScene();
  scene.game.loop.delta = 1000 / 60;
  const weapon = WeaponFactory.create(weaponId, createOwner(scene), { deferVariant: true });
  weapon.beginAimTracking(pointerEast);
  const tracked = weapon.getTrackedAimAngle(pointerSouth);
  assert.ok(Math.abs(angularDeltaDegrees(0, tracked) - expectedDegrees) < 0.03,
    `${weaponId} should rotate at its configured degrees per second`);
}

// Crossing the +/-180-degree boundary follows the short 2-degree path, not 358 degrees.
{
  const { scene } = createFakeScene();
  scene.game.loop.delta = 100;
  const weapon = WeaponFactory.create("charged_laser_cannon", createOwner(scene), { deferVariant: true });
  weapon.trackedAimAngle = 179 * Math.PI / 180;
  const nearNegative180 = { worldX: 0, worldY: 98.25 };
  const next = weapon.getTrackedAimAngle(nearNegative180);
  const moved = angularDeltaDegrees(179 * Math.PI / 180, next);
  assert.ok(moved > 0 && moved < 16, "aim tracking should use the shortest angular direction across wraparound");
}

// Handling modules modify the shared stats without changing unrelated weapon values.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const charged = WeaponFactory.create("charged_laser_cannon", owner, { deferVariant: true });
  assert.ok(charged.installModule(WeaponModuleFactory.create("stabilizedWeaponMount", charged), 0));
  charged.fireMode.shoot(pointerEast, true);
  assert.equal(charged.getCurrentMovementSpeedMultiplier(), 0.83);
  charged.fireMode.cancelCharge();

  const continuous = WeaponFactory.create("continuous_laser_rifle", owner, { deferVariant: true });
  assert.ok(continuous.installModule(WeaponModuleFactory.create("gyroscopicStabilizer", continuous), 0));
  assert.ok(Math.abs(continuous.getCurrentAimRotationDegPerSecond() - 324) < 0.001,
    "Gyroscopic Stabilizer increases a 240 degree/second base turn rate by 35%");
  assert.ok(continuous.installModule(WeaponModuleFactory.create("rapidIgnitionCoil", continuous), 1));
  assert.equal(continuous.getEffectiveContinuousStats().startupDelayMs, 975);
}

// Beam thickness responds to damage and the shared width module.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const continuous = WeaponFactory.create("continuous_laser_rifle", owner, { deferVariant: true });
  const baseWidth = continuous.stats.beamWidth;
  const baseDamage = continuous.baseStats.damagePerTick;
  const basePowerWidth = continuous.getDamageScaledBeamWidth(baseWidth, baseDamage, baseDamage);
  const strongerWidth = continuous.getDamageScaledBeamWidth(baseWidth, baseDamage * 4, baseDamage);
  assert.ok(strongerWidth > basePowerWidth, "more damage must produce a thicker laser beam");
  assert.ok(continuous.installModule(WeaponModuleFactory.create("laserBeamWidthEnhancer", continuous), 0));
  const moduleWidth = continuous.getDamageScaledBeamWidth(baseWidth, baseDamage, baseDamage);
  assert.ok(moduleWidth > basePowerWidth, "Beam Width Enhancer must increase visual and collision width");

  const charged = WeaponFactory.create("charged_laser_cannon", owner, { deferVariant: true });
  const lowChargeWidth = charged.getDamageScaledBeamWidth(charged.stats.beamWidth, charged.stats.damageMin, charged.baseStats.damageMax);
  const fullChargeWidth = charged.getDamageScaledBeamWidth(charged.stats.beamWidth, charged.stats.damageMax, charged.baseStats.damageMax);
  assert.ok(fullChargeWidth > lowChargeWidth, "charged beam width must grow with charged damage");

  const convergent = WeaponFactory.create("convergent_laser_cannon", owner, { deferVariant: true });
  const thinWidth = convergent.getDamageScaledBeamWidth(convergent.stats.finalBeamWidth, convergent.stats.focusedDamagePerTick, convergent.baseStats.focusedDamagePerTick);
  const thickWidth = convergent.getDamageScaledBeamWidth(convergent.stats.finalBeamWidth, convergent.stats.focusedDamagePerTick * 4, convergent.baseStats.focusedDamagePerTick);
  assert.ok(thickWidth > thinWidth, "convergent beam width must grow with effective damage");
}

// New handling/startup stats are included in current variant snapshots and persist after restore.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  for (const weaponId of ["charged_laser_cannon", "continuous_laser_rifle", "convergent_laser_cannon"]) {
    const weapon = WeaponFactory.create(weaponId, owner, { variantSeed: `handling-${weaponId}` });
    assert.ok(Number.isFinite(weapon.stats.firingMovementMultiplier));
    assert.ok(Number.isFinite(weapon.stats.aimRotationDegPerSecond));
    const restored = WeaponFactory.restore(JSON.parse(JSON.stringify(weapon.toJSON())), owner);
    assert.equal(restored.stats.firingMovementMultiplier, weapon.stats.firingMovementMultiplier);
    assert.equal(restored.stats.aimRotationDegPerSecond, weapon.stats.aimRotationDegPerSecond);
    if (weaponId === "continuous_laser_rifle") {
      assert.ok(restored.stats.startupDelayMs >= 1000 && restored.stats.startupDelayMs <= 2000,
        "Common continuous laser startup delay must roll between one and two seconds");
    }
  }
}

console.log("laser-handling-and-beam-scaling.test.js: movement, aim rotation, dynamic widths, modules and persistence passed");
