import assert from "node:assert/strict";
import EnemyEncounterPlanner, { createDefaultEnemyEncounterPlanner } from "../world/EnemyEncounterPlanner.js";

const planner = createDefaultEnemyEncounterPlanner();
const room = { id: "room-encounter-test" };
const slots = [
  { id: "nw", x: 210, y: 210, allowedRoles: ["melee", "heavy", "charger"] },
  { id: "ne", x: 590, y: 210, allowedRoles: ["ranged", "heavy"] },
  { id: "sw", x: 210, y: 590, allowedRoles: ["melee", "heavy", "charger"] },
  { id: "se", x: 590, y: 590, allowedRoles: ["melee", "ranged", "heavy", "charger"] },
  { id: "north", x: 400, y: 160, allowedRoles: ["ranged", "heavy"] },
  { id: "south", x: 400, y: 640, allowedRoles: ["melee", "charger"] },
];
const spawnProfile = { profileId: "test-slots", slots };
const early = planner.planEncounter(room, spawnProfile, {
  poolId: "basic", seed: 12345, encounterBudget: 10, maxEnemyTier: 1,
});
const earlyAgain = planner.planEncounter(room, spawnProfile, {
  poolId: "basic", seed: 12345, encounterBudget: 10, maxEnemyTier: 1,
});
assert.deepEqual(early, earlyAgain, "encounter lineup must be deterministic");
assert.ok(early.entries.length >= 2 && early.entries.length <= slots.length);
assert.ok(early.spentBudget <= 10);
assert.ok(early.entries.every(entry => ["blue", "ranged"].includes(entry.enemyType)), "early pool must not include tier-2 enemies");
assert.equal(new Set(early.entries.map(entry => entry.spawnPointId)).size, early.entries.length);
assert.equal(new Set(early.entries.map(entry => entry.id)).size, early.entries.length);

const advanced = planner.planEncounter(room, spawnProfile, {
  poolId: "advanced", seed: 98765, encounterBudget: 22, maxEnemyTier: 3,
});
assert.ok(advanced.entries.length >= early.entries.length);
assert.ok(advanced.spentBudget <= 22);
assert.ok(advanced.entries.every(entry => ["blue", "ranged", "brute", "charger"].includes(entry.enemyType)));

const explicit = planner.planEncounter(room, spawnProfile, {
  poolId: "basic", seed: 1, encounterBudget: 10, maxEnemyTier: 1,
  explicitGroups: [{ type: "brute", count: 1 }, { type: "blue", count: 2 }],
});
assert.deepEqual(explicit.entries.map(entry => entry.enemyType), ["brute", "blue", "blue"]);
assert.equal(explicit.explicit, true, "hand-authored room enemy groups should remain authoritative");

assert.throws(() => new EnemyEncounterPlanner({ archetypes: {}, pools: { bad: [{ type: "missing", weight: 1 }] } }), /invalid/);
console.log("Enemy encounter planner tests passed (pool filtering, budgets, deterministic lineups and authored overrides).");
