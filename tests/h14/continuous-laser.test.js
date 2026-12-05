import assert from "node:assert/strict";
import ContinuousLaserRifle from "../../src/weapons/ContinuousLaserRifle.js";
import WeaponFactory from "../../src/weapons/WeaponFactory.js";
import WeaponModuleFactory from "../../src/weapons/modules/WeaponModuleFactory.js";
import { createEnemySprite, createFakeScene, createOwner, installPhaserStubs } from "./test-support.js";

installPhaserStubs();
const pointer = { worldX: 900, worldY: 100 };

{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const enemyRecord = createEnemySprite();
  scene.enemySprites = [enemyRecord.sprite];
  const weapon = WeaponFactory.create("continuous_laser_rifle", owner, { deferVariant: true });

  assert.ok(weapon instanceof ContinuousLaserRifle, "factory creates the continuous laser rifle");
  assert.equal(weapon.currentAmmo, 100, "rifle starts with a full 100-charge magazine");

  weapon.shoot(pointer, true);
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 99, "first damage tick consumes one charge");
  assert.equal(enemyRecord.hits.length, 1, "first tick applies one damage event");
  assert.equal(enemyRecord.hits[0].baseDamage, weapon.stats.damagePerTick);
  assert.equal(weapon.fireMode.isFiring, true);

  scene.time.now = 40;
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 99, "render frames between ticks do not consume additional ammo");
  assert.equal(enemyRecord.hits.length, 1, "render frames between ticks do not repeat damage");

  scene.time.now = weapon.stats.damageIntervalMs;
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 98, "next timed tick consumes exactly one more charge");
  assert.equal(enemyRecord.hits.length, 2, "next timed tick applies the next damage event");

  weapon.release();
  assert.equal(weapon.fireMode.isFiring, false, "releasing the trigger stops the beam");
  assert.equal(weapon.fireMode.beam.active, false);
}

{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const weapon = new ContinuousLaserRifle(owner);
  weapon.currentAmmo = 1;
  weapon.shoot(pointer, true);
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 0, "last magazine charge is consumed by a damage tick");

  scene.time.now += weapon.stats.damageIntervalMs;
  weapon.update(pointer);
  assert.equal(weapon.fireMode.isFiring, false, "empty magazine stops the beam");
  assert.equal(weapon.fireMode.lockedUntilRelease, true, "empty magazine requires trigger release");

  scene.time.now += weapon.stats.energyRechargeMs;
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 0, "holding fire on an empty magazine does not silently recharge it");

  weapon.release();
  scene.time.now += weapon.stats.energyRechargeMs / weapon.stats.magazineSize;
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 1, "automatic recovery restores one charge per configured interval");
}

{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const weapon = new ContinuousLaserRifle(owner);
  const module = WeaponModuleFactory.create("manualEnergyCell", weapon);
  assert.ok(module, "manual energy cell module is registered");
  assert.equal(weapon.installModule(module), true, "manual energy cell installs on continuous laser");

  weapon.shoot(pointer, true);
  weapon.update(pointer);
  scene.time.now = weapon.stats.damageIntervalMs;
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 98);

  assert.equal(weapon.reload(), true, "manual reload is allowed with a partially used magazine");
  assert.equal(weapon.isEnergyReloading, true);
  assert.equal(weapon.fireMode.isFiring, false, "manual reload interrupts the beam");
  assert.equal(weapon.fireMode.lockedUntilRelease, true, "reload requires trigger release when it interrupts active fire");

  scene.time.now += weapon.stats.manualEnergyReloadMs - 1;
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 98, "magazine is not refilled before manual reload completes");
  scene.time.now += 1;
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 100, "manual cell swap restores a full magazine");
  assert.equal(weapon.isEnergyReloading, false);
  weapon.shoot(pointer, true);
  assert.equal(weapon.fireMode.isFiring, false, "a reload interrupted during held fire requires release before firing again");

  scene.time.now += weapon.stats.energyRechargeMs;
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 100, "manual mode disables automatic magazine recovery");

  weapon.release();
  assert.equal(weapon.fireMode.lockedUntilRelease, false);
  weapon.removeModule(module);
  assert.equal(weapon.manualEnergyReload, false, "removing the module restores automatic recovery");
}

{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const weapon = new ContinuousLaserRifle(owner);
  const enemyRecord = createEnemySprite();
  scene.enemySprites = [enemyRecord.sprite];
  const environmentHits = [];
  const blocker = {
    active: true,
    environmentalObject: { blocksProjectiles: true, destructible: true },
    getBounds: () => ({ x: 200, y: 80, width: 20, height: 40 }),
  };
  scene.roomManager.roomEnvironment.getGameObjects = () => [blocker];
  scene.roomManager.damageEnvironmentalObject = (target, context) => environmentHits.push({ target, context });
  globalThis.Phaser.Geom.Intersects.LineToRectangle = (line, bounds) => {
    return bounds.x <= line.x2 && bounds.x + bounds.width >= line.x1 && bounds.y <= 100 && bounds.y + bounds.height >= 100;
  };

  weapon.shoot(pointer, true);
  weapon.update(pointer);
  assert.equal(environmentHits.length, 1, "beam damages the first blocking destructible obstacle");
  assert.equal(enemyRecord.hits.length, 0, "beam does not damage enemies beyond blocking cover");
  assert.equal(weapon.currentAmmo, 99, "blocked damage tick still consumes energy");
}


{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const enemyRecord = createEnemySprite();
  scene.enemySprites = [enemyRecord.sprite];
  const weapon = new ContinuousLaserRifle(owner);

  weapon.shoot(pointer, true);
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 99);
  weapon.release();

  scene.time.now = 40;
  weapon.shoot(pointer, true);
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 99, "a rapid tap does not bypass the damage cadence");
  assert.equal(enemyRecord.hits.length, 1);

  scene.time.now = weapon.stats.damageIntervalMs;
  weapon.update(pointer);
  assert.equal(weapon.currentAmmo, 98, "the next charge is consumed when the next damage tick is due");
  assert.equal(enemyRecord.hits.length, 2);
}


{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const legacyLaser = WeaponFactory.create("laser_gun", owner);
  assert.equal(legacyLaser.currentAmmo, Infinity, "the original prototype laser remains unlimited");
  legacyLaser.shoot(pointer, true);
  legacyLaser.update(pointer);
  assert.equal(legacyLaser.fireMode.beam.active, true, "the original prototype laser still activates its beam");
  legacyLaser.stop();
}

console.log("continuous-laser.test.js: 6 scenarios passed");
