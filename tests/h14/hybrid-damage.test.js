import assert from "node:assert/strict";
import DamageContext from "../../src/combat/DamageContext.js";
import DamageSystem from "../../src/combat/DamageSystem.js";
import WeaponTestingLab from "../../src/weapons/testing/WeaponTestingLab.js";
import Weapon from "../../src/weapons/Weapon.js";
import { installPhaserStubs } from "./test-support.js";

installPhaserStubs();

function makeRunState() {
  const flags = {};
  return {
    getGlobalFlag(id, fallback = null) { return Object.hasOwn(flags, id) ? structuredClone(flags[id]) : fallback; },
    setGlobalFlag(id, value) { flags[id] = structuredClone(value); return true; },
  };
}

const target = {
  id: "hybrid-test-target",
  health: 200,
  maxHealth: 200,
  damageDefense: {
    flatArmor: 2,
    flatArmorByFamily: { physical: 8, thermal: 1 },
    resistances: { thermal: 0.2 },
  },
  takeDamage(context) {
    const appliedDamage = Math.min(this.health, context.finalDamage);
    this.health -= appliedDamage;
    return { applied: appliedDamage > 0, appliedDamage };
  },
};
target.sprite = { enemy: target };
const scene = { time: { now: 100 }, weaponTestingLab: null };
const weapon = new Weapon({ scene, sprite: { x: 100, y: 100 } });
weapon.loadDefinition({
  id: "hybrid-prototype",
  name: "Hybrid Prototype",
  description: "Synthetic hybrid weapon used by the regression test.",
  rarity: "Common",
  weaponFamily: "hybrid",
  stats: {},
  slots: 0,
  fireMode: "single",
  damageComponents: [
    { type: "kinetic", ratio: 0.6 },
    { type: "laser", ratio: 0.25 },
    { type: "fire", ratio: 0.15 },
  ],
});
weapon.instanceId = "hybrid-prototype-1";
const lab = new WeaponTestingLab(scene, makeRunState());
scene.weaponTestingLab = lab;
assert.equal(lab.startRecording(weapon).ok, true);

const context = new DamageContext({
  source: { weapon },
  target,
  baseDamage: 100,
});
assert.deepEqual(context.damageComponents.map(component => component.baseDamage), [60, 25, 15]);
const result = DamageSystem.apply(context);
assert.ok(result);

// 60 kinetic: (60 - universal 2 - physical 8) = 50.
// 25 laser: (25 - universal 2) = 23; laser does not use physical armor.
// 15 fire: (15 - universal 2 - thermal 1) * 0.8 = 9.6.
assert.equal(context.damageResolution.damageType, "hybrid");
assert.equal(context.damageResolution.components.length, 3);
assert.equal(context.damageResolution.components[0].finalDamage, 50);
assert.equal(context.damageResolution.components[1].finalDamage, 23);
assert.ok(Math.abs(context.damageResolution.components[2].finalDamage - 9.6) < 1e-9);
assert.ok(Math.abs(context.finalDamage - 82.6) < 1e-9);
assert.ok(Math.abs(target.health - 117.4) < 1e-9);

const report = lab.stopRecording().report;
assert.ok(Math.abs(report.metrics.totalDamage - 82.6) < 1e-9);
assert.ok(Math.abs(report.metrics.damageByType.kinetic - 50) < 1e-9);
assert.ok(Math.abs(report.metrics.damageByType.laser - 23) < 1e-9);
assert.ok(Math.abs(report.metrics.damageByType.fire - 9.6) < 1e-9);
assert.equal(report.metrics.damageEvents, 1, "A hybrid hit is one hit event, not three separate target hits.");

// Explicit component amounts are also supported, without ratios.
const explicit = new DamageContext({
  target,
  baseDamage: 12,
  damageComponents: [
    { type: "laser", amount: 8 },
    { type: "fire", amount: 4 },
  ],
});
assert.deepEqual(explicit.damageComponents.map(component => component.baseDamage), [8, 4]);

console.log("hybrid-damage.test.js: independent component defenses, additive flat armor, proportional telemetry and one-hit application passed");
