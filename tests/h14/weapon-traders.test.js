import assert from "node:assert/strict";
import RunState from "../../src/world/RunState.js";
import WeaponTraderRegistry from "../../src/weapons/traders/WeaponTraderRegistry.js";
import WeaponTraderInventoryFactory from "../../src/weapons/traders/WeaponTraderInventoryFactory.js";
import WeaponLootRandom from "../../src/weapons/stats/WeaponLootRandom.js";
import { createFakeScene, createOwner, installPhaserStubs } from "./test-support.js";

installPhaserStubs();

const { scene } = createFakeScene();
const owner = createOwner(scene);
const runState = new RunState({
  seed: "world-seed-is-independent-from-traders",
  progressionContext: { depth: 4, pathId: "default", modifierIds: [] },
  globalFlags: {
    [WeaponLootRandom.getFlagId()]: { version: 1, state: 0x13579bdf, counter: 0 },
  },
});

// Registry exposes distinct shop identities and specializations.
const junkyard = WeaponTraderRegistry.get("junkyard_arms_dealer");
const capacitor = WeaponTraderRegistry.get("capacitor_technician");
const prismatic = WeaponTraderRegistry.get("prismatic_specialist");
assert.ok(junkyard && capacitor && prismatic);
assert.notDeepEqual(junkyard.affixWeightMultipliers, prismatic.affixWeightMultipliers);
assert.ok(prismatic.weaponWeights.convergent_laser_cannon > prismatic.weaponWeights.continuous_laser_rifle);

// A shop stock is generated once and remains unchanged on subsequent visits.
const stock = WeaponTraderInventoryFactory.getOrCreateStock({
  traderId: "junkyard_arms_dealer",
  stockKey: "floor-4/shop-room-2",
  owner,
  runState,
});
assert.equal(stock.items.length, junkyard.stockSlots);
assert.ok(stock.items.every(item => item.weaponSnapshot.variantSnapshot?.schemaVersion === 4));
const secondVisitStock = WeaponTraderInventoryFactory.getOrCreateStock({
  traderId: "junkyard_arms_dealer",
  stockKey: "floor-4/shop-room-2",
  owner,
  runState,
});
assert.deepEqual(secondVisitStock, stock, "revisiting a trader must not reroll its inventory");

// Restoring the saved stock rebuilds exact weapon instances, including affixes.
const restoredItems = WeaponTraderInventoryFactory.restoreAvailableWeapons(stock, owner);
assert.equal(restoredItems.length, stock.items.length);
for (const entry of restoredItems) {
  const saved = stock.items.find(item => item.slotIndex === entry.slotIndex).weaponSnapshot;
  assert.equal(entry.weapon.instanceId, saved.instanceId);
  assert.deepEqual(entry.weapon.variantSnapshot, saved.variantSnapshot);
  assert.equal(entry.weapon.displayName, WeaponFactoryName(saved));
}

function WeaponFactoryName(snapshot) {
  const entry = restoredItems.find(item => item.weapon.instanceId === snapshot.instanceId);
  return entry?.weapon.displayName;
}

// Sold stock remains sold after RunState serialization and restoration.
const soldId = stock.items[0].weaponSnapshot.instanceId;
assert.equal(WeaponTraderInventoryFactory.markSold(runState, stock.stockKey, soldId), true);
const restoredRun = RunState.fromJSON(JSON.parse(JSON.stringify(runState.toJSON())));
const restoredStock = WeaponTraderInventoryFactory.getOrCreateStock({
  traderId: "junkyard_arms_dealer",
  stockKey: stock.stockKey,
  owner,
  runState: restoredRun,
});
assert.equal(restoredStock.items.find(item => item.weaponSnapshot.instanceId === soldId).sold, true);
assert.equal(WeaponTraderInventoryFactory.restoreAvailableWeapons(restoredStock, owner).length, stock.items.length - 1);

// Trader stock generator uses a key per trader/shop, and all trader instances persist.
const specialistStock = WeaponTraderInventoryFactory.getOrCreateStock({
  traderId: "prismatic_specialist",
  stockKey: "floor-4/shop-room-3",
  owner,
  runState: restoredRun,
});
assert.equal(specialistStock.items.length, prismatic.stockSlots);
assert.ok(specialistStock.items.every(item => item.weaponSnapshot.weaponId === "convergent_laser_cannon" || item.weaponSnapshot.weaponId === "continuous_laser_rifle" || item.weaponSnapshot.weaponId === "charged_laser_cannon"));
const stockRegistry = restoredRun.getGlobalFlag(WeaponTraderInventoryFactory.getRunFlagId());
assert.ok(stockRegistry[stock.stockKey] && stockRegistry[specialistStock.stockKey]);

console.log("weapon-traders.test.js: specialization, stable stock, restore and sold-state persistence passed");
