import assert from "node:assert/strict";
import StatusEffectSystem from "../../src/combat/statusEffects/StatusEffectSystem.js";
import { statusEffectInteractionRegistry } from "../../src/combat/statusEffects/StatusEffectInteractionRegistry.js";

function makeScene() {
  const scene = {
    time: { now: 0 },
    enemySprites: [],
    bossSprites: [],
    enemies: { getChildren() { return scene.enemySprites; } },
    bosses: { getChildren() { return scene.bossSprites; } },
    trainingDummyManager: { getDummies: () => [] },
  };
  scene.statusEffectSystem = new StatusEffectSystem(scene, { random: () => 0 });
  return scene;
}

function makeTarget(scene, id, x = 0, y = 0) {
  return {
    id, x, y, scene, health: 100, maxHealth: 100, activeStatusEffects: new Map(),
    takeDamage(context) {
      const appliedDamage = Math.max(0, context.finalDamage ?? context.baseDamage ?? 0);
      this.health = Math.max(0, this.health - appliedDamage);
      return { applied: appliedDamage > 0, appliedDamage };
    },
  };
}

assert.equal(statusEffectInteractionRegistry.list().length, 2);

// Thermochemical Breach: Burn ticks receive a 15% bonus only while Corrosion
// is also active on that same target.
{
  const scene = makeScene();
  const target = makeTarget(scene, "thermal-target");
  scene.statusEffectSystem.apply(target, "corrosion");
  scene.statusEffectSystem.apply(target, "burn");
  const active = scene.statusEffectSystem.getActiveInteractions(target);
  assert.ok(active.some(item => item.id === "thermalDecomposition"));

  scene.statusEffectSystem.update(1000);
  // Burn: 1.6 * 1.15 = 1.84; Corrosion: 0.65; total = 2.49.
  assert.ok(Math.abs(target.health - 97.51) < 1e-8);

  scene.statusEffectSystem.remove(target, "corrosion");
  assert.equal(scene.statusEffectSystem.getActiveInteractions(target).length, 0,
    "Thermochemical Breach should deactivate when either required effect expires or is removed");
}

// Ionized Conduction: Radiation + Shock expands the chain radius to 225 units
// and increases the secondary chain coefficient by 20%.
{
  const scene = makeScene();
  const primary = makeTarget(scene, "ionized-primary", 0, 0);
  const candidate = makeTarget(scene, "ionized-neighbor", 200, 0);
  scene.enemySprites = [primary, candidate].map(enemy => ({ enemy, active: true }));

  // Deliberately pass Shock first: the interaction registry must apply the
  // Radiation prerequisite before Shock performs its initial chain calculation.
  const results = scene.statusEffectSystem.applyFromHit(primary, [
    { id: "shock" },
    { id: "radiation" },
  ], {
    source: null,
    appliedDamage: 20,
    baseDamage: 20,
  });
  const shockResult = results.find(item => item.id === "shock");

  assert.ok(scene.statusEffectSystem.getActiveInteractions(primary)
    .some(item => item.id === "ionizedConduction"));
  assert.deepEqual(shockResult.chainedTargets, ["ionized-neighbor"],
    "A 200-unit target is outside the default 180-unit radius but inside the interaction radius");
  assert.ok(Math.abs(candidate.health - 91.6) < 1e-8,
    "The chain hit should be 20 * 0.35 * 1.20 = 8.4 damage");
}

console.log("status-effect-interactions.test.js: Thermal Decomposition and Ionized Conduction interactions passed");


// The minimum chain damage floor must not hide Ionized Conduction's bonus on
// low-damage weapons. A 1.5-damage primary hit floors to 1.0 chain damage
// normally, then Ionized Conduction raises that applied chain hit to 1.2.
{
  const run = ({ ionized }) => {
    const scene = makeScene();
    const primary = makeTarget(scene, ionized ? "low-ionized-primary" : "low-base-primary", 0, 0);
    const candidate = makeTarget(scene, ionized ? "low-ionized-neighbor" : "low-base-neighbor", 50, 0);
    scene.enemySprites = [primary, candidate].map(enemy => ({ enemy, active: true }));
    if (ionized) scene.statusEffectSystem.apply(primary, "radiation");
    const result = scene.statusEffectSystem.apply(primary, "shock", {
      appliedDamage: 1.5,
      baseDamage: 1.5,
    });
    assert.deepEqual(result.chainedTargets, [candidate.id]);
    return 100 - candidate.health;
  };

  const normalChainDamage = run({ ionized: false });
  const ionizedChainDamage = run({ ionized: true });
  assert.ok(Math.abs(normalChainDamage - 1.0) < 1e-8);
  assert.ok(Math.abs(ionizedChainDamage - 1.2) < 1e-8,
    "Ionized Conduction must visibly increase the minimum chain hit from 1.0 to 1.2");
}
