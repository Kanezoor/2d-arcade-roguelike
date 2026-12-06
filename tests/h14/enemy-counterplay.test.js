import assert from "node:assert/strict";
import Enemy from "../../src/entities/Enemy.js";
import Boss from "../../src/entities/Boss.js";
import DamageContext from "../../src/combat/DamageContext.js";
import DamageSystem from "../../src/combat/DamageSystem.js";
import StatusEffectSystem from "../../src/combat/statusEffects/StatusEffectSystem.js";
import RoomDefinition from "../../src/world/RoomDefinition.js";
import {
  enemyCounterplayProfileRegistry,
  resolveEnemyCounterplayProfileId,
} from "../../src/combat/EnemyCounterplayProfileRegistry.js";

const scene = { time: { now: 0 } };
const makeSprite = () => ({ active: true, x: 0, y: 0, setVelocity() {} });

// Existing enemy archetypes receive explicit counterplay profiles while
// summoned minions remain standard unless a room/spawner explicitly overrides.
assert.equal(resolveEnemyCounterplayProfileId("brute"), "armored");
assert.equal(resolveEnemyCounterplayProfileId("guardian"), "construct");
assert.equal(resolveEnemyCounterplayProfileId("summoner"), "organic");
assert.equal(resolveEnemyCounterplayProfileId("skirmisher"), "agile");
assert.equal(resolveEnemyCounterplayProfileId("guardian", null, true), "standard");
assert.equal(resolveEnemyCounterplayProfileId("blue"), "standard");

// Profiles are cloned on read so runtime mutation cannot corrupt the registry.
const profileCopy = enemyCounterplayProfileRegistry.get("construct");
profileCopy.statusEffects.immunities.push("burn");
assert.deepEqual(enemyCounterplayProfileRegistry.get("construct").statusEffects.immunities, ["poison"]);

// Construct/Guardian: poison immunity, shorter shock, vulnerability to corrosion.
{
  const guardian = new Enemy(makeSprite(), {
    health: 100, speed: 1, damage: 1, score: 1,
    counterplayProfileId: "construct",
  }, scene);
  assert.ok(guardian.statusEffectImmunities.includes("poison"));
  const corrosive = DamageSystem.calculate(new DamageContext({ target: guardian, baseDamage: 10, type: "corrosive" }));
  assert.equal(corrosive.finalDamage, 12.5);
  const statusScene = { time: { now: 0 }, enemies: { getChildren: () => [] }, bosses: { getChildren: () => [] }, trainingDummyManager: { getDummies: () => [] } };
  statusScene.statusEffectSystem = new StatusEffectSystem(statusScene, { random: () => 0 });
  const shock = statusScene.statusEffectSystem.apply(guardian, "shock");
  assert.equal(shock.durationMs, 585);
  assert.equal(guardian.statusStunnedUntil, 455);
}

// Organic/Summoner: corrosion is reduced while radiation damage is amplified.
{
  const summoner = new Enemy(makeSprite(), {
    health: 100, speed: 1, damage: 1, score: 1,
    counterplayProfileId: "organic",
  }, scene);
  const corrosive = DamageSystem.calculate(new DamageContext({ target: summoner, baseDamage: 10, type: "corrosive" }));
  const radiation = DamageSystem.calculate(new DamageContext({ target: summoner, baseDamage: 10, type: "radiation" }));
  assert.equal(corrosive.finalDamage, 7.5);
  assert.equal(radiation.finalDamage, 12.5);

  const statusScene = { time: { now: 0 }, enemies: { getChildren: () => [] }, bosses: { getChildren: () => [] }, trainingDummyManager: { getDummies: () => [] } };
  statusScene.statusEffectSystem = new StatusEffectSystem(statusScene, { random: () => 0 });
  const corrosion = statusScene.statusEffectSystem.apply(summoner, "corrosion");
  assert.equal(corrosion.durationMs, 4500);
}

// Armored Brute: mild physical mitigation, corrosion weakness, shock resistance.
{
  const brute = new Enemy(makeSprite(), {
    health: 100, speed: 1, damage: 1, score: 1,
    counterplayProfileId: "armored",
  }, scene);
  const physical = DamageSystem.calculate(new DamageContext({ target: brute, baseDamage: 10, type: "physical" }));
  const corrosive = DamageSystem.calculate(new DamageContext({ target: brute, baseDamage: 10, type: "corrosive" }));
  assert.equal(physical.finalDamage, 9);
  assert.equal(corrosive.finalDamage, 11.5);
}

// Bosses support room-selected counterplay profiles, but remain neutral by default.
{
  const boss = new Boss(makeSprite(), scene, { counterplayProfileId: "crystalline" });
  assert.equal(boss.counterplayProfileId, "crystalline");
  assert.equal(DamageSystem.calculate(new DamageContext({ target: boss, baseDamage: 10, type: "laser" })).finalDamage, 6);
  assert.equal(DamageSystem.calculate(new DamageContext({ target: boss, baseDamage: 10, type: "kinetic" })).finalDamage, 12.5);
  const defaultBoss = new Boss(makeSprite(), scene);
  assert.equal(DamageSystem.calculate(new DamageContext({ target: defaultBoss, baseDamage: 10, type: "laser" })).finalDamage, 10);
}

// A boss room may serialize its selected counterplay profile.
{
  const room = new RoomDefinition({
    id: "profiled-boss-room",
    gridPosition: { x: 0, y: 0 },
    type: "boss",
    bossCounterplayProfileId: "crystalline",
  });
  assert.equal(room.toJSON().bossCounterplayProfileId, "crystalline");
}

console.log("enemy-counterplay.test.js: archetype profiles, typed weaknesses/resistances, status resistance, boss configuration and room serialization passed");
