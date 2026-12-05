import assert from "node:assert/strict";
import RunState from "../../src/world/RunState.js";
import Player from "../../src/entities/Player.js";
import WeaponFactory from "../../src/weapons/WeaponFactory.js";
import WeaponVariantResolver from "../../src/weapons/stats/WeaponVariantResolver.js";
import WeaponLootRandom from "../../src/weapons/stats/WeaponLootRandom.js";
import { LASER_STAT_ROLL_RANGES } from "../../src/weapons/stats/LaserStatRollRanges.js";
import { LASER_FAMILY_PROFILES, LASER_BLUEPRINT_PROFILES } from "../../src/weapons/stats/LaserFamilyProfiles.js";
import WeaponModuleFactory from "../../src/weapons/modules/WeaponModuleFactory.js";
import { createFakeScene, createOwner, installPhaserStubs } from "./test-support.js";

installPhaserStubs();

const supportedWeapons = [
  "charged_laser_cannon",
  "continuous_laser_rifle",
  "convergent_laser_cannon",
];

// Explicit seeds remain reproducible for tests and controlled replays.
for (const weaponId of supportedWeapons) {
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const first = WeaponFactory.create(weaponId, owner, { variantSeed: 123456789 });
  const second = WeaponFactory.create(weaponId, owner, { variantSeed: 123456789 });
  assert.deepEqual(first.variantSnapshot, second.variantSnapshot);
  assert.equal(first.variantSnapshot.schemaVersion, 2);
  assert.equal(first.variantSnapshot.weaponId, weaponId);
  assert.ok(first.variantSnapshot.generatedStats);
  assert.ok(first.variantSnapshot.statRollMultipliers);
  assert.equal(first.displayName.includes("Balanced"), false, "predefined profile names must not be shown");
  assert.equal(first.displayName.includes("Rapid Capacitor"), false, "blueprint profile names must not be shown");
  assert.ok(first.displayName.includes(first.rarity) || first.rarity === "Common");
  assert.ok(first.getStatDisplayEntries().length >= 5, "rolled weapon stats should be inspectable in inventory");
  assert.deepEqual(first.stats, WeaponVariantResolver.apply(first.baseStats, first.variantSnapshot, weaponId));
}

// Ordinary factory creation now produces a fresh random variant without a world seed.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const first = WeaponFactory.create("charged_laser_cannon", owner);
  const second = WeaponFactory.create("charged_laser_cannon", owner);
  assert.equal(first.variantSnapshot.schemaVersion, 2);
  assert.equal(second.variantSnapshot.schemaVersion, 2);
  assert.notEqual(first.variantSeed, second.variantSeed);
  assert.notEqual(first.instanceId, second.instanceId);
}

// A broad seed sample should produce independently varied stats and multiple rarities.
for (const weaponId of supportedWeapons) {
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const snapshots = Array.from({ length: 240 }, (_, index) => (
    WeaponFactory.create(weaponId, owner, { variantSeed: `individual-roll-${weaponId}-${index}` }).variantSnapshot
  ));
  const rarities = new Set(snapshots.map(snapshot => snapshot.rarity));
  assert.ok(rarities.size >= 4, `${weaponId} should be able to roll multiple rarity tiers`);
  const firstRoll = JSON.stringify(snapshots[0].statRollMultipliers);
  assert.ok(snapshots.some(snapshot => JSON.stringify(snapshot.statRollMultipliers) !== firstRoll), `${weaponId} should vary individual stats`);

  for (const snapshot of snapshots) {
    for (const [field, multiplier] of Object.entries(snapshot.statRollMultipliers)) {
      const range = LASER_STAT_ROLL_RANGES[weaponId][field];
      assert.ok(multiplier >= range.min - 0.00001 && multiplier <= range.max + 0.00001, `${field} roll must remain in its allowed range`);
    }
  }
}

// Rarity improves stats in the declared direction: high-is-good grows,
// low-is-good durations shrink, and preference stats remain unbiased.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  let legendary = null;
  for (let seed = 0; seed < 10000 && !legendary; seed += 1) {
    const weapon = WeaponFactory.create("charged_laser_cannon", owner, { variantSeed: seed });
    if (weapon.rarity === "Legendary") legendary = weapon;
  }
  assert.ok(legendary, "legendary weapons should be possible");
  const snap = legendary.variantSnapshot;
  const ranges = LASER_STAT_ROLL_RANGES.charged_laser_cannon;
  const rawDamageMax = legendary.baseStats.damageMax * snap.statRollMultipliers.damageMax;
  const rawCharge = legendary.baseStats.maxChargeMs * snap.statRollMultipliers.maxChargeMs;
  assert.ok(snap.generatedStats.damageMax > rawDamageMax, "legendary rarity should increase damage");
  assert.ok(snap.generatedStats.maxChargeMs < rawCharge, "legendary rarity should reduce charge duration");
  assert.ok(ranges.maxChargeMs.direction === "lower");
}

// Rarity distribution remains weighted; Common should be the most frequent result.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const counts = new Map();
  for (let seed = 0; seed < 1500; seed += 1) {
    const rarity = WeaponFactory.create("continuous_laser_rifle", owner, { variantSeed: `rarity-${seed}` }).rarity;
    counts.set(rarity, (counts.get(rarity) ?? 0) + 1);
  }
  assert.ok((counts.get("Common") ?? 0) > (counts.get("Legendary") ?? 0));
  assert.ok((counts.get("Common") ?? 0) > (counts.get("Rare") ?? 0));
}

// Loot RNG is independent from the world seed: separate runs with the same
// world seed receive independent loot streams.
{
  const runA = new RunState({ seed: 777 });
  const runB = new RunState({ seed: 777 });
  const seedA = WeaponLootRandom.nextSeed(runA);
  const seedB = WeaponLootRandom.nextSeed(runB);
  assert.notEqual(seedA, seedB, "same world seed must not imply identical weapon loot rolls");
}

// Loot RNG state is saved in RunState and continues identically after restoration.
{
  const run = new RunState({
    seed: 777,
    globalFlags: {
      [WeaponLootRandom.getFlagId()]: { version: 1, state: 0x1234abcd, counter: 0 },
    },
  });
  const first = WeaponLootRandom.nextSeed(run);
  assert.ok(Number.isInteger(first));
  const saved = JSON.parse(JSON.stringify(run.toJSON()));
  const restoredRun = RunState.fromJSON(saved);
  assert.equal(WeaponLootRandom.nextSeed(run), WeaponLootRandom.nextSeed(restoredRun));
}

// createLoot consumes the independent saved stream and creates unique instances.
{
  const { scene } = createFakeScene();
  const runState = new RunState({
    seed: "world-seed-is-not-loot-seed",
    globalFlags: {
      [WeaponLootRandom.getFlagId()]: { version: 1, state: 0x2468ace1, counter: 0 },
    },
  });
  scene.roomManager = { runState };
  const owner = createOwner(scene);
  const first = WeaponFactory.createLoot("convergent_laser_cannon", owner, runState);
  const second = WeaponFactory.createLoot("convergent_laser_cannon", owner, runState);
  assert.notEqual(first.instanceId, second.instanceId);
  assert.notEqual(first.variantSeed, second.variantSeed);
  assert.equal(runState.getGlobalFlag(WeaponLootRandom.getFlagId()).counter, 2);
}

// Starting laser pickups are rolled from RunState's independent loot stream.
{
  const { scene } = createFakeScene();
  const runState = new RunState({ seed: 779 });
  scene.roomManager = { runState };
  const owner = createOwner(scene);
  const playerLike = Object.assign(Object.create(Player.prototype), {
    scene,
    sprite: owner.sprite,
    weaponSlots: [],
    activeWeaponSlot: 0,
    chargedLaserCannon: WeaponFactory.create("charged_laser_cannon", owner, { deferVariant: true }),
    continuousLaserRifle: WeaponFactory.create("continuous_laser_rifle", owner, { deferVariant: true }),
    convergentLaserCannon: WeaponFactory.create("convergent_laser_cannon", owner, { deferVariant: true }),
  });
  assert.deepEqual(playerLike.initializeLaserWeaponVariants(runState), [true, true, true]);
  const snapshots = [playerLike.chargedLaserCannon, playerLike.continuousLaserRifle, playerLike.convergentLaserCannon];
  assert.ok(snapshots.every(weapon => weapon.variantSnapshot?.schemaVersion === 2));
  assert.equal(runState.getGlobalFlag(WeaponLootRandom.getFlagId()).counter, 3);
}

// Weapon snapshots preserve rarity, generated base stats, modules and magazine state.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const convergent = WeaponFactory.create("convergent_laser_cannon", owner, { variantSeed: 918273 });
  convergent.currentAmmo = 37;
  const amplifier = WeaponModuleFactory.create("convergentEnergyAmplifier", convergent);
  assert.ok(convergent.installModule(amplifier, 1));
  const manualCell = WeaponModuleFactory.create("manualEnergyCell", convergent);
  assert.ok(convergent.installModule(manualCell, 3));
  const snapshot = JSON.parse(JSON.stringify(convergent.toJSON()));
  const restored = WeaponFactory.restore(snapshot, owner);
  assert.equal(restored.instanceId, convergent.instanceId);
  assert.equal(restored.rarity, convergent.rarity);
  assert.deepEqual(restored.variantSnapshot, convergent.variantSnapshot);
  assert.deepEqual(restored.stats, convergent.stats);
  assert.equal(restored.currentAmmo, 37);
  assert.equal(restored.hasModule("convergentEnergyAmplifier"), true);
  assert.equal(restored.hasModule("manualEnergyCell"), true);
  assert.equal(restored.manualEnergyReload, true);
}

// A player loadout and its weapon instances survive RunState serialization.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const equipped = WeaponFactory.create("continuous_laser_rifle", owner, { variantSeed: "equipped-weapon-seed" });
  equipped.currentAmmo = 61;
  const playerLike = Object.assign(Object.create(Player.prototype), {
    scene,
    sprite: owner.sprite,
    weaponSlots: [equipped],
    activeWeaponSlot: 0,
    laserGun: null,
    chargedLaserCannon: null,
    continuousLaserRifle: equipped,
    convergentLaserCannon: null,
  });
  const runState = new RunState({ seed: 777 });
  playerLike.saveWeaponLoadoutToRunState(runState);
  const restoredRun = RunState.fromJSON(JSON.parse(JSON.stringify(runState.toJSON())));
  const restoredPlayer = Object.assign(Object.create(Player.prototype), {
    scene,
    sprite: owner.sprite,
    weaponSlots: [],
    activeWeaponSlot: 0,
    laserGun: null,
    chargedLaserCannon: null,
    continuousLaserRifle: null,
    convergentLaserCannon: null,
  });
  assert.equal(restoredPlayer.restoreWeaponLoadoutFromRunState(restoredRun), true);
  const restoredWeapon = restoredPlayer.weaponSlots[0];
  assert.equal(restoredWeapon.variantSnapshot.seed, equipped.variantSnapshot.seed);
  assert.equal(restoredWeapon.rarity, equipped.rarity);
  assert.deepEqual(restoredWeapon.stats, equipped.stats);
  assert.equal(restoredWeapon.currentAmmo, 61);
  assert.equal(restoredWeapon.instanceId, equipped.instanceId);
}

// Legacy H.14.4.1 profile snapshots remain loadable, but profile names are no
// longer displayed to the player.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const family = LASER_FAMILY_PROFILES[0];
  const blueprint = LASER_BLUEPRINT_PROFILES.charged_laser_cannon[0];
  const legacySnapshot = {
    schemaVersion: 1,
    weaponId: "charged_laser_cannon",
    seed: 1234,
    familyProfileId: family.id,
    familyProfileName: family.name,
    familyModifiers: { ...family.modifiers },
    blueprintProfileId: blueprint.id,
    blueprintProfileName: blueprint.name,
    blueprintModifiers: { ...blueprint.modifiers },
  };
  const legacyWeapon = WeaponFactory.create("charged_laser_cannon", owner, { variantSnapshot: legacySnapshot });
  assert.ok(Number.isFinite(legacyWeapon.stats.damageMax));
  assert.equal(legacyWeapon.displayName.includes("Balanced"), false);
}


// Backward-compatible non-variant weapons are not affected by laser loot rolls.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const basic = WeaponFactory.create("basic_gun", owner);
  const prototypeLaser = WeaponFactory.create("laser_gun", owner);
  assert.equal(basic.variantSnapshot, null);
  assert.equal(prototypeLaser.variantSnapshot, null);
}

// The legacy createForRun entry point no longer derives a weapon roll from the
// supplied world seed; it consumes the owner's independent RunState loot stream.
{
  const { scene: sceneA } = createFakeScene();
  const { scene: sceneB } = createFakeScene();
  const runA = new RunState({ seed: "shared-world-seed" });
  const runB = new RunState({ seed: "shared-world-seed" });
  sceneA.roomManager = { runState: runA };
  sceneB.roomManager = { runState: runB };
  const weaponA = WeaponFactory.createForRun("charged_laser_cannon", createOwner(sceneA), "shared-world-seed", "drop-1");
  const weaponB = WeaponFactory.createForRun("charged_laser_cannon", createOwner(sceneB), "shared-world-seed", "drop-1");
  assert.notEqual(weaponA.variantSeed, weaponB.variantSeed);
}

console.log("weapon-variants.test.js: independent stat rolls, rarity, loot RNG, stats display and persistence passed");
