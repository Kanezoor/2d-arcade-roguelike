import assert from "node:assert/strict";
import WeaponFactory from "../../src/weapons/WeaponFactory.js";
import WeaponAffixResolver from "../../src/weapons/affixes/WeaponAffixResolver.js";
import { createFakeScene, createOwner, installPhaserStubs } from "./test-support.js";

installPhaserStubs();

const weaponIds = ["charged_laser_cannon", "continuous_laser_rifle", "convergent_laser_cannon"];

for (const weaponId of weaponIds) {
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const first = WeaponFactory.create(weaponId, owner, { variantSeed: `affix-seed-${weaponId}` });
  const second = WeaponFactory.create(weaponId, owner, { variantSeed: `affix-seed-${weaponId}` });
  assert.deepEqual(first.affix, second.affix, "same weapon seed must reproduce affix selection");
  assert.deepEqual(first.variantSnapshot, second.variantSnapshot);
}

// Forced affix selection is deterministic and modifies the individually rolled stats.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const weapon = WeaponFactory.create("continuous_laser_rifle", owner, {
    variantSeed: "forced-rapid-affix",
    forceAffixId: "rapid",
  });
  assert.equal(weapon.affix.id, "rapid");
  assert.match(weapon.displayName, /^Rapid Continuous Laser Rifle · /);
  assert.ok(weapon.stats.damageIntervalMs < weapon.variantSnapshot.rolledStatsBeforeAffix.damageIntervalMs);
  assert.ok(weapon.stats.damagePerTick < weapon.variantSnapshot.rolledStatsBeforeAffix.damagePerTick);
  assert.deepEqual(weapon.stats, weapon.variantSnapshot.generatedStats);
}

// Suffix affixes use suffix naming and preserve the generated weapon's rarity.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const weapon = WeaponFactory.create("charged_laser_cannon", owner, {
    variantSeed: "forced-efficient-affix",
    forceAffixId: "efficient",
  });
  assert.match(weapon.displayName, /^Charged Laser Cannon of Efficiency · /);
  assert.equal(weapon.affix.placement, "suffix");
  assert.ok(weapon.stats.energyRechargeMs < weapon.variantSnapshot.rolledStatsBeforeAffix.energyRechargeMs);
}

// Invalid affixes cannot be assigned to incompatible weapon types.
assert.throws(
  () => WeaponAffixResolver.roll("charged_laser_cannon", () => 0.1, { forceAffixId: "divergent" }),
  /not valid for weapon/
);

// Affix data is preserved when weapon instances are serialized and restored.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const weapon = WeaponFactory.create("convergent_laser_cannon", owner, {
    variantSeed: "restore-prismatic",
    forceAffixId: "prismatic",
  });
  const restored = WeaponFactory.restore(JSON.parse(JSON.stringify(weapon.toJSON())), owner);
  assert.deepEqual(restored.affix, weapon.affix);
  assert.deepEqual(restored.variantSnapshot, weapon.variantSnapshot);
  assert.deepEqual(restored.stats, weapon.stats);
  assert.equal(restored.displayName, weapon.displayName);
}


// Schema-2 random-stat snapshots from H.14.4.1 remain readable after schema 3 adds affixes.
{
  const { scene } = createFakeScene();
  const owner = createOwner(scene);
  const generated = WeaponFactory.create("charged_laser_cannon", owner, { variantSeed: "schema-two-compat" });
  const oldSnapshot = JSON.parse(JSON.stringify(generated.variantSnapshot));
  oldSnapshot.schemaVersion = 2;
  delete oldSnapshot.affix;
  delete oldSnapshot.rolledStatsBeforeAffix;
  const restored = WeaponFactory.create("charged_laser_cannon", owner, { variantSnapshot: oldSnapshot });
  assert.equal(restored.affix, null);
  assert.deepEqual(restored.stats, oldSnapshot.generatedStats);
}

// Probability is rarity-sensitive and trader bonuses can raise affix frequency.
assert.equal(WeaponAffixResolver.getAffixChance("Common"), 0.24);
assert.ok(WeaponAffixResolver.getAffixChance("Legendary") > WeaponAffixResolver.getAffixChance("Common"));
assert.equal(WeaponAffixResolver.getAffixChance("Common", 0.5), 0.74);

console.log("weapon-affixes.test.js: deterministic affix rolls, trade-offs, naming and persistence passed");
