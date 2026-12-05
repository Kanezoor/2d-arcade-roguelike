import assert from "node:assert/strict";
import DamageContext from "../../src/combat/DamageContext.js";
import DamageSystem from "../../src/combat/DamageSystem.js";
import DamageType from "../../src/combat/DamageType.js";
import { damageTypeRegistry } from "../../src/combat/DamageTypeRegistry.js";
import { statusEffectRegistry } from "../../src/combat/statusEffects/StatusEffectRegistry.js";
import StatusEffectSystem from "../../src/combat/statusEffects/StatusEffectSystem.js";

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

function makeTarget(scene, {
  id,
  x = 0,
  y = 0,
  health = 100,
  damageDefense = {},
  statusEffectConfig = {},
} = {}) {
  return {
    id,
    x,
    y,
    scene,
    health,
    maxHealth: health,
    damageDefense,
    statusEffectConfig: { enabled: true, acceptedIds: null, immunities: [], resistances: {}, ...statusEffectConfig },
    activeStatusEffects: new Map(),
    takeDamage(context) {
      const appliedDamage = Math.max(0, context.finalDamage ?? context.baseDamage ?? 0);
      this.health = Math.max(0, this.health - appliedDamage);
      return { applied: appliedDamage > 0, appliedDamage };
    },
  };
}

assert.ok(statusEffectRegistry.has("burn"));
assert.ok(statusEffectRegistry.has("radiation"));
assert.ok(statusEffectRegistry.has("corrosion"));
assert.ok(statusEffectRegistry.has("shock"));
assert.equal(damageTypeRegistry.get(DamageType.RADIATION).defenseFamily, "radiation");

// Burn and radiation tick through DamageSystem and retain the standard DoT
// policy: flat armor is ignored unless the target opts in, while resistances apply.
{
  const scene = makeScene();
  const target = makeTarget(scene, {
    id: "burn-target",
    damageDefense: { flatArmor: 100, dotFlatArmorMode: "ignore" },
  });
  const result = scene.statusEffectSystem.apply(target, "burn", { source: null, appliedDamage: 10 });
  assert.equal(result.applied, true);
  scene.time.now = 1000;
  scene.statusEffectSystem.update(1000);
  assert.equal(target.health, 98.4);
  assert.equal(scene.statusEffectSystem.getActiveEffects(target)[0].id, "burn");

  const radioactive = makeTarget(scene, {
    id: "radiation-target",
    statusEffectConfig: { resistances: { radiation: 0.5 } },
  });
  const radiation = scene.statusEffectSystem.apply(radioactive, "radiation");
  assert.equal(radiation.applied, true);
  assert.equal(radiation.durationMs, 3500);
  scene.time.now = 2000;
  scene.statusEffectSystem.update(1000);
  assert.equal(radioactive.health, 99.45, "50% status resistance should halve radiation tick potency");
}

// Intensity effects stack to their definition's cap, respect the configured
// reapplication interval, and refresh duration.
{
  const scene = makeScene();
  const target = makeTarget(scene, { id: "stack-target" });
  scene.statusEffectSystem.apply(target, "burn");
  scene.time.now = 800;
  scene.statusEffectSystem.update(800);
  const second = scene.statusEffectSystem.apply(target, "burn");
  assert.equal(second.stacks, 2);
  scene.time.now = 1000;
  scene.statusEffectSystem.update(200);
  assert.equal(target.health, 96.8, "two burn stacks should tick at 2x base potency");
  scene.time.now = 1600;
  scene.statusEffectSystem.update(600);
  const third = scene.statusEffectSystem.apply(target, "burn");
  assert.equal(third.stacks, 3);
  scene.time.now = 2000;
  scene.statusEffectSystem.update(400);
  assert.equal(target.health, 92, "three burn stacks should tick at 3x base potency");
  scene.time.now = 2200;
  scene.statusEffectSystem.update(200);
  const cooldown = scene.statusEffectSystem.apply(target, "burn");
  assert.equal(cooldown.applied, false, "rapid reapplication should respect the proc cooldown");
  assert.equal(cooldown.reason, "reapply-cooldown");
}

// Corrosion reduces only the matching armor-family layer. Universal armor and
// exact-type armor remain intact.
{
  const scene = makeScene();
  const target = makeTarget(scene, {
    id: "corroded-target",
    damageDefense: {
      flatArmor: 2,
      flatArmorByFamily: { physical: 5 },
      flatArmorByType: { kinetic: 1 },
    },
  });
  scene.statusEffectSystem.apply(target, "corrosion");
  const resolution = DamageSystem.calculate(new DamageContext({ target, baseDamage: 20, type: DamageType.KINETIC }));
  assert.equal(resolution.flatArmorBreakdown.universal, 2);
  assert.equal(resolution.flatArmorBreakdown.family, 3.75);
  assert.equal(resolution.flatArmorBreakdown.type, 1);
  assert.equal(resolution.flatArmorBreakdown.statusReduction, 1.25);
  assert.equal(resolution.effectiveFlatArmor, 6.75);
  assert.equal(resolution.finalDamage, 13.25);
}

// Shock stuns its primary target and chains one electric hit to at most the
// configured number of nearest targets. Secondary shocks do not chain again.
{
  const scene = makeScene();
  const primary = makeTarget(scene, { id: "shock-primary", x: 0, y: 0 });
  const nearA = makeTarget(scene, { id: "shock-near-a", x: 40, y: 0 });
  const nearB = makeTarget(scene, { id: "shock-near-b", x: 80, y: 0 });
  const tooFar = makeTarget(scene, { id: "shock-far", x: 500, y: 0 });
  scene.enemySprites = [primary, nearA, nearB, tooFar].map(enemy => ({ enemy, active: true }));

  const result = scene.statusEffectSystem.apply(primary, "shock", { appliedDamage: 20, baseDamage: 20 });
  assert.equal(result.applied, true);
  assert.equal(result.chainedTargets.length, 2);
  assert.equal(scene.statusEffectSystem.isStunned(primary), true);
  assert.equal(scene.statusEffectSystem.isStunned(nearA), true);
  assert.equal(scene.statusEffectSystem.isStunned(nearB), true);
  assert.equal(nearA.health, 93);
  assert.equal(nearB.health, 93);
  assert.equal(tooFar.health, 100);

  scene.time.now = 400;
  scene.statusEffectSystem.update(400);
  assert.equal(scene.statusEffectSystem.isStunned(nearA), false, "secondary stun should expire on its shorter duration");
  assert.equal(scene.statusEffectSystem.isStunned(primary), true, "primary stun should last longer");
}

// Status immunities and zero-damage hits prevent application.
{
  const scene = makeScene();
  const immune = makeTarget(scene, { statusEffectConfig: { immunities: ["burn"] } });
  assert.equal(scene.statusEffectSystem.apply(immune, "burn").applied, false);

  const armored = makeTarget(scene, { damageDefense: { flatArmor: 100 } });
  const weapon = { id: "test-weapon", scene, statusEffects: [{ id: "burn", chance: 1 }] };
  const context = new DamageContext({ source: { scene, weapon }, target: armored, baseDamage: 10, type: DamageType.KINETIC });
  assert.equal(DamageSystem.apply(context), false);
  assert.equal(scene.statusEffectSystem.getActiveEffects(armored).length, 0);
}

// Weapon definitions can opt into on-hit status effects without modifying the
// shared DamageSystem; the hit must first deal positive damage.
{
  const scene = makeScene();
  const target = makeTarget(scene, { id: "weapon-proc-target" });
  const weapon = { id: "burning-test-gun", scene, statusEffects: [{ id: "burn", chance: 1 }] };
  const context = new DamageContext({ source: { scene, weapon }, target, baseDamage: 10, type: DamageType.KINETIC });
  DamageSystem.apply(context);
  assert.equal(scene.statusEffectSystem.getActiveEffects(target).some(effect => effect.id === "burn"), true);
}


// Expiration removes the effect cleanly; explicit cleanup supports room transitions.
{
  const scene = makeScene();
  const target = makeTarget(scene, { id: "expiry-target" });
  scene.statusEffectSystem.apply(target, "burn");
  assert.equal(scene.statusEffectSystem.getActiveEffects(target).length, 1);
  scene.statusEffectSystem.update(5000);
  assert.equal(scene.statusEffectSystem.getActiveEffects(target).length, 0);
  scene.statusEffectSystem.apply(target, "radiation");
  scene.statusEffectSystem.clearAll();
  assert.equal(scene.statusEffectSystem.getActiveEffects(target).length, 0);
  assert.equal(target.statusStunnedUntil, 0);
}

console.log("status-effects.test.js: registry, DoT ticking, intensity stacks, corrosion armor shred, shock stun/chain, immunity and weapon on-hit status application passed");
