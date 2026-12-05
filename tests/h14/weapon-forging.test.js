import assert from "node:assert/strict";
import RunState from "../../src/world/RunState.js";
import Player from "../../src/entities/Player.js";
import WeaponFactory from "../../src/weapons/WeaponFactory.js";
import WeaponForgeService from "../../src/weapons/forge/WeaponForgeService.js";
import WeaponForgeRegistry from "../../src/weapons/forge/WeaponForgeRegistry.js";
import WeaponModuleFactory from "../../src/weapons/modules/WeaponModuleFactory.js";
import { createFakeScene, createOwner, installPhaserStubs } from "./test-support.js";

installPhaserStubs();

function createForgePlayer(scene, { currency = 1000, refinementCore = 0 } = {}) {
  const owner = createOwner(scene);
  Object.assign(owner, {
    currency,
    forgeMaterials: { refinementCore },
    persistCalls: 0,
    persistWeaponLoadout() { this.persistCalls += 1; return true; },
    grantForgeMaterial(materialId, amount = 1) {
      this.forgeMaterials[materialId] = (this.forgeMaterials[materialId] ?? 0) + amount;
      return this.forgeMaterials[materialId];
    },
  });
  return owner;
}

// Cheap random forging chooses one eligible stat, applies a beneficial change,
// spends currency, increments enhancement level, and persists the weapon.
{
  const { scene } = createFakeScene();
  const player = createForgePlayer(scene, { currency: 500 });
  const weapon = WeaponFactory.create("charged_laser_cannon", player, { variantSeed: "forge-random-case" });
  const quote = WeaponForgeService.getQuote(player, weapon);
  assert.equal(quote.available, true);
  assert.equal(quote.randomUpgrade.currencyCost, 30);
  assert.ok(quote.eligibleStats.length > 5);

  const result = WeaponForgeService.randomUpgrade(player, weapon, new RunState({ seed: 777 }));
  assert.equal(result.success, true);
  assert.equal(result.mode, "random");
  assert.equal(result.enhancementLevel, 1);
  assert.equal(weapon.enhancementLevel, 1);
  assert.equal(player.currency, 470);
  assert.equal(player.persistCalls, 1);
  assert.equal(weapon.forgeState.history.length, 1);
  const selected = quote.eligibleStats.find(entry => entry.statId === result.statId);
  assert.ok(selected);
  if (selected.direction === "higher") assert.ok(result.afterValue > result.beforeValue);
  else assert.ok(result.afterValue < result.beforeValue);
  assert.match(weapon.displayName, /\+1$/);
  assert.ok(weapon.getStatDisplayEntries().some(entry => entry.label === "Enhancement" && entry.value === "+1"));
}

// Targeted forging requires the selected eligible stat, currency and a
// Refinement Core; it gives a predictable 5% improvement.
{
  const { scene } = createFakeScene();
  const player = createForgePlayer(scene, { currency: 500, refinementCore: 1 });
  const weapon = WeaponFactory.create("continuous_laser_rifle", player, { variantSeed: "forge-target-case" });
  const before = weapon.stats.damagePerTick;
  const result = WeaponForgeService.targetedUpgrade(player, weapon, "damagePerTick");
  assert.equal(result.success, true);
  assert.equal(result.mode, "targeted");
  assert.equal(result.statId, "damagePerTick");
  assert.ok(Math.abs(result.afterValue / before - 1.05) < 0.00001);
  assert.equal(player.currency, 420);
  assert.equal(player.forgeMaterials.refinementCore, 0);
  assert.equal(weapon.enhancementLevel, 1);
  assert.equal(weapon.forgeState.history[0].materialId, "refinementCore");
}

// Failed targeted operations do not consume currency or materials.
{
  const { scene } = createFakeScene();
  const player = createForgePlayer(scene, { currency: 500, refinementCore: 0 });
  const weapon = WeaponFactory.create("continuous_laser_rifle", player, { variantSeed: 11 });
  const before = JSON.stringify(weapon.toJSON());
  const result = WeaponForgeService.targetedUpgrade(player, weapon, "damagePerTick");
  assert.equal(result.success, false);
  assert.match(result.reason, /refinementCore/);
  assert.equal(player.currency, 500);
  assert.equal(JSON.stringify(weapon.toJSON()), before);

  const invalidStat = WeaponForgeService.targetedUpgrade(player, weapon, "innerSpreadAngleDeg");
  assert.equal(invalidStat.success, false);
  assert.equal(player.currency, 500);
}

// Rarity, rolls and affixes remain untouched. Forging adds a separate layer
// and applies after the original generated/affixed statistics.
{
  const { scene } = createFakeScene();
  const player = createForgePlayer(scene, { currency: 2000, refinementCore: 5 });
  const weapon = WeaponFactory.create("convergent_laser_cannon", player, { variantSeed: "forge-layer-case" });
  const rollSnapshot = JSON.stringify(weapon.variantSnapshot);
  const baseGeneratedDamage = weapon.variantSnapshot.generatedStats.focusedDamagePerTick;
  for (let index = 0; index < 3; index += 1) {
    const result = WeaponForgeService.targetedUpgrade(player, weapon, "focusedDamagePerTick");
    assert.equal(result.success, true);
  }
  assert.equal(weapon.enhancementLevel, 3);
  assert.equal(JSON.stringify(weapon.variantSnapshot), rollSnapshot);
  assert.ok(weapon.stats.focusedDamagePerTick > baseGeneratedDamage);
  assert.equal(weapon.rarity, weapon.variantSnapshot.rarity);
}

// +5 is the enhancement cap. A repeatedly targeted stat also stops at its
// individual 1.25x cap and cannot be pushed further.
{
  const { scene } = createFakeScene();
  const player = createForgePlayer(scene, { currency: 5000, refinementCore: 10 });
  const weapon = WeaponFactory.create("charged_laser_cannon", player, { variantSeed: "forge-cap-case" });
  for (let level = 0; level < 5; level += 1) {
    const result = WeaponForgeService.targetedUpgrade(player, weapon, "damageMax");
    assert.equal(result.success, true);
  }
  assert.equal(weapon.enhancementLevel, 5);
  assert.ok(Math.abs(weapon.forgeState.statMultipliers.damageMax - 1.25) < 1e-8);
  const currencyBefore = player.currency;
  const rejected = WeaponForgeService.randomUpgrade(player, weapon, new RunState({ seed: 999 }));
  assert.equal(rejected.success, false);
  assert.match(rejected.reason, /maximum enhancement/);
  assert.equal(player.currency, currencyBefore);
}

// Lower-is-better statistics are improved by reducing their effective value.
{
  const { scene } = createFakeScene();
  const player = createForgePlayer(scene, { currency: 1000, refinementCore: 1 });
  const weapon = WeaponFactory.create("charged_laser_cannon", player, { variantSeed: "forge-lower-case" });
  const before = weapon.stats.maxChargeMs;
  const result = WeaponForgeService.targetedUpgrade(player, weapon, "maxChargeMs");
  assert.equal(result.success, true);
  assert.ok(result.afterValue < before);
  assert.ok(weapon.forgeState.statMultipliers.maxChargeMs < 1);
}

// Weapon snapshots preserve forge history, rolls, installed modules and
// ammunition. Restoring does not apply forge bonuses twice.
{
  const { scene } = createFakeScene();
  const player = createForgePlayer(scene, { currency: 1000, refinementCore: 3 });
  const weapon = WeaponFactory.create("convergent_laser_cannon", player, { variantSeed: "forge-restore-case" });
  WeaponForgeService.targetedUpgrade(player, weapon, "focusedDamagePerTick");
  const amplifier = WeaponModuleFactory.create("convergentEnergyAmplifier", weapon);
  assert.ok(weapon.installModule(amplifier, 1));
  weapon.currentAmmo = 38;
  const snapshot = JSON.parse(JSON.stringify(weapon.toJSON()));
  const restored = WeaponFactory.restore(snapshot, player);
  assert.deepEqual(restored.forgeState, weapon.forgeState);
  assert.deepEqual(restored.stats, weapon.stats);
  assert.deepEqual(restored.variantSnapshot, weapon.variantSnapshot);
  assert.equal(restored.currentAmmo, 38);
  assert.equal(restored.hasModule("convergentEnergyAmplifier"), true);
}

// Player loadout persistence includes currency and forging materials so a
// future server/save-slot can restore the full forging wallet.
{
  const { scene } = createFakeScene();
  const runState = new RunState({ seed: 42 });
  scene.roomManager = { runState };
  const player = Object.assign(Object.create(Player.prototype), {
    scene,
    sprite: { x: 100, y: 100 },
    currency: 345,
    forgeMaterials: { refinementCore: 2 },
    weaponSlots: [],
    activeWeaponSlot: 0,
    laserGun: null,
    chargedLaserCannon: null,
    continuousLaserRifle: null,
    convergentLaserCannon: null,
  });
  const weapon = WeaponFactory.create("continuous_laser_rifle", player, { variantSeed: "forge-player-save" });
  player.weaponSlots = [weapon];
  player.continuousLaserRifle = weapon;
  const forgeResult = WeaponForgeService.targetedUpgrade(player, weapon, "damagePerTick");
  assert.equal(forgeResult.success, true);
  assert.equal(player.currency, 265);
  assert.equal(player.forgeMaterials.refinementCore, 1);

  const restoredRun = RunState.fromJSON(JSON.parse(JSON.stringify(runState.toJSON())));
  const restoredPlayer = Object.assign(Object.create(Player.prototype), {
    scene,
    sprite: player.sprite,
    currency: 0,
    forgeMaterials: { refinementCore: 0 },
    weaponSlots: [],
    activeWeaponSlot: 0,
    laserGun: null,
    chargedLaserCannon: null,
    continuousLaserRifle: null,
    convergentLaserCannon: null,
  });
  assert.equal(restoredPlayer.restoreWeaponLoadoutFromRunState(restoredRun), true);
  assert.equal(restoredPlayer.currency, player.currency);
  assert.deepEqual(restoredPlayer.forgeMaterials, player.forgeMaterials);
  const restoredWeapon = restoredPlayer.weaponSlots[0];
  assert.equal(restoredWeapon.enhancementLevel, 1);
  assert.deepEqual(restoredWeapon.forgeState, weapon.forgeState);
  assert.deepEqual(restoredWeapon.stats, weapon.stats);
}

// Invalid or unknown forge data is rejected instead of silently corrupting a weapon.
{
  const weapon = WeaponForgeRegistry.createDefaultState();
  weapon.statMultipliers.unknownStat = 1.1;
  assert.throws(() => WeaponForgeRegistry.validateState(weapon, "charged_laser_cannon"), /Invalid forge stat multiplier/);
}

console.log("weapon-forging.test.js: random/targeted enhancements, caps, costs and persistence passed");
