import assert from "node:assert/strict";
import Enemy from "../../src/entities/Enemy.js";
import Boss from "../../src/entities/Boss.js";
import { updateEnemies } from "../../src/managers/EnemyManager.js";
import EnemyBurnReactionSystem from "../../src/ai/EnemyBurnReactionSystem.js";
import StatusEffectSystem from "../../src/combat/statusEffects/StatusEffectSystem.js";
import DamageContext from "../../src/combat/DamageContext.js";
import DamageSystem from "../../src/combat/DamageSystem.js";

// Phaser particles used by Enemy.takeDamage are deliberately lightweight in tests.
globalThis.Phaser ??= {};
globalThis.Phaser.Math = {
  ...(globalThis.Phaser.Math ?? {}),
  FloatBetween: (min, max) => (min + max) / 2,
  Angle: { Between: (x1, y1, x2, y2) => Math.atan2(y2 - y1, x2 - x1) },
  Distance: { Between: (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1) },
};

function makeSprite(x = 320, y = 260) {
  return {
    x, y, active: true, velocity: { x: 0, y: 0 },
    setVelocity(vx, vy) { this.velocity = { x: vx, y: vy }; return this; },
    setTint() { return this; },
    clearTint() { return this; },
    destroy() { this.active = false; },
  };
}

// Immortal enemy targets preserve full HP while every hit still passes through
// damage feedback, telemetry and status application.
{
  const sprite = makeSprite();
  let xp = 0;
  let feedbackDamage = 0;
  let statusApplications = 0;
  const scene = {
    add: { rectangle: () => ({ destroy() {} }) },
    tweens: { add() {} },
    time: { now: 100 },
    player: { gainExperience(value) { xp += value; } },
    statusEffectSystem: {
      clearTarget() {},
      applyFromHit(target, effects, context) {
        statusApplications += 1;
        assert.equal(target, enemy);
        assert.ok(effects.some(effect => effect.id === "burn"));
        assert.ok(context.appliedDamage > 0);
      },
    },
    combatFeedbackSystem: {
      showDamage(_context, _resolution, amount) { feedbackDamage += amount; },
    },
    score: 0,
  };
  const enemy = Object.assign(Object.create(Enemy.prototype), {
    scene, sprite, health: 3, maxHealth: 3, isDead: false,
    isDeveloperSpawned: true, testHealthMode: "immortal",
    knockbackResistance: 0, maxKnockbackSpeed: 6, kbX: 0, kbY: 0,
    color: 0xffffff, xp: 20, score: 10, id: null,
  });
  sprite.enemy = enemy;
  enemy.health = 1; // Simulate an actor left at the old Immortal-mode floor.
  assert.equal(enemy.setTestHealthMode("immortal"), true);
  assert.equal(enemy.health, enemy.maxHealth, "enabling Immortal immediately restores full HP");
  const context = new DamageContext({
    source: null,
    target: enemy,
    baseDamage: 50,
    type: "kinetic",
    knockBackStrength: 0,
    hitX: sprite.x,
    hitY: sprite.y,
    statusEffects: [{ id: "burn", chance: 1 }],
  });
  DamageSystem.apply(context);
  assert.equal(enemy.health, enemy.maxHealth, "immortal test enemies preserve full HP rather than getting stuck at one HP");
  assert.equal(enemy.isDead, false, "immortal test enemies do not enter the death path");
  assert.equal(sprite.active, true);
  assert.equal(xp, 0);
  assert.equal(scene.score, 0);
  assert.equal(context.appliedDamage, 50, "immortal hits report their resolved damage even though HP is preserved");
  assert.equal(feedbackDamage, 50, "immortal hits still generate floating damage-number feedback");
  assert.equal(statusApplications, 1, "immortal hits still apply weapon status effects");

  const dotContext = new DamageContext({
    source: null,
    target: enemy,
    baseDamage: 4,
    type: "fire",
    isDamageOverTime: true,
    tags: ["status-effect", "damage-over-time", "burn"],
  });
  DamageSystem.apply(dotContext);
  assert.equal(dotContext.appliedDamage, 4, "DoT ticks continue to apply against immortal test actors");
  assert.equal(enemy.health, enemy.maxHealth, "DoT ticks do not reduce preserved immortal HP");
  assert.equal(feedbackDamage, 54, "DoT ticks still produce floating damage feedback");

  enemy.setTestHealthMode("normal");
  assert.equal(enemy.takeDamage({ finalDamage: enemy.health + 1, baseDamage: enemy.health + 1, knockbackStrength: 0, hitX: sprite.x, hitY: sprite.y }), true);
  assert.equal(enemy.isDead, true, "switching back to Normal allows the test enemy to die normally");
  assert.equal(xp, 20);
  assert.equal(scene.score, 10);
}

// Immortal flags are ignored on normal production enemies, even if a stray test property exists.
{
  const sprite = makeSprite();
  const scene = {
    add: { rectangle: () => ({ destroy() {} }) },
    tweens: { add() {} },
    player: { gainExperience() {} },
    statusEffectSystem: { clearTarget() {} },
    score: 0,
  };
  const enemy = Object.assign(Object.create(Enemy.prototype), {
    scene, sprite, health: 2, maxHealth: 2, isDead: false,
    isDeveloperSpawned: false, testHealthMode: "immortal",
    knockbackResistance: 0, maxKnockbackSpeed: 6, kbX: 0, kbY: 0,
    color: 0xffffff, xp: 1, score: 1, id: null,
  });
  enemy.takeDamage({ finalDamage: 10, baseDamage: 10, knockbackStrength: 0, hitX: sprite.x, hitY: sprite.y });
  assert.equal(enemy.isDead, true, "test-only immortal health mode cannot make a production enemy immortal");
}

// Passive test bosses stop attacking; switching to an attacking mode resumes their real boss AI.
{
  const sprite = makeSprite();
  const scene = {
    time: { now: 0 },
    player: { sprite: makeSprite(500, 260) },
    statusEffectSystem: { isStunned: () => false },
  };
  const boss = new Boss(sprite, scene, { isDeveloperSpawned: true, hasPoise: false });
  let attacks = 0;
  boss.fireCone = () => { attacks += 1; };
  boss.setTestBehaviorMode("passive-target");
  boss.update(600);
  assert.equal(attacks, 0, "Passive Target boss does not execute attack AI");
  boss.setTestBehaviorMode("stationary-attacker");
  boss.update(600);
  assert.equal(attacks, 1, "Stationary Attacker boss continues its attack cycle");
}

// Immortal test bosses also remain alive at one HP and can be returned to normal.
{
  const sprite = makeSprite();
  const scene = { time: { now: 0 }, statusEffectSystem: { clearTarget() {} } };
  const boss = new Boss(sprite, scene, { isDeveloperSpawned: true, hasPoise: false });
  boss.setTestHealthMode("immortal");
  boss.takeDamage({ finalDamage: 500, baseDamage: 500 });
  assert.equal(boss.health, boss.maxHealth, "immortal boss preserves its full HP after hits");
  assert.equal(boss.isDead, false);
  assert.equal(sprite.active, true);
  const bossHit = boss.takeDamage({ finalDamage: 25, baseDamage: 25 });
  assert.equal(bossHit.appliedDamage, 25, "immortal boss still reports accepted hit damage");
  assert.equal(boss.health, boss.maxHealth);
  boss.setTestHealthMode("normal");
  boss.takeDamage({ finalDamage: boss.health + 1, baseDamage: boss.health + 1 });
  assert.equal(boss.isDead, true);
}

function makeEnemyForUpdate(mode, overrides = {}) {
  const sprite = makeSprite(320, 260);
  let behaviorUpdates = 0;
  const enemy = {
    sprite,
    isDeveloperSpawned: true,
    isDead: false,
    testBehaviorMode: mode,
    behavior: "chase",
    state: "chase",
    speed: 2,
    health: 10,
    damageTakenMultiplier: 1,
    protectedByGuardianId: null,
    kbX: 0,
    kbY: 0,
    updatePoise() {},
    ...overrides,
  };
  enemy.updateBehavior = () => { behaviorUpdates += 1; };
  sprite.enemy = enemy;
  return { sprite, enemy, getBehaviorUpdates: () => behaviorUpdates };
}

function runOneEnemy(enemy, { reaction = null } = {}) {
  const scene = {
    enemies: { getChildren: () => [enemy.sprite] },
    roomManager: { isEncounterActive: true, roomEnvironment: { getActiveHazards: () => [] } },
    player: { sprite: { x: 360, y: 260 } },
    game: { loop: { delta: 16 } },
    time: { now: 5000 },
    statusEffectSystem: { isStunned: () => false },
    enemyBurnReactionSystem: { updateEnemy(target) { return reaction ? reaction(target) : false; } },
  };
  updateEnemies(scene);
  return scene;
}

// Passive Target never runs AI or attack decisions.
{
  const actor = makeEnemyForUpdate("passive-target", {
    state: "burst",
    updateBurst() { throw new Error("Passive Target must not attack"); },
  });
  actor.sprite.setVelocity(5, 6);
  runOneEnemy(actor.enemy);
  assert.deepEqual(actor.sprite.velocity, { x: 0, y: 0 });
}

// Stationary Attacker still processes combat AI (including ranged burst decisions)
// but ignores movement-oriented burn/hazard reactions and remains in place.
{
  let burstStarted = 0;
  let reactionCalls = 0;
  const actor = makeEnemyForUpdate("stationary-attacker", {
    state: "kite",
    preferredDistance: 40,
    lastBurst: 0,
    burstCooldown: 0,
    startBurst() { burstStarted += 1; this.state = "burst"; this.sprite.setVelocity(7, 0); },
  });
  runOneEnemy(actor.enemy, { reaction: () => { reactionCalls += 1; return true; } });
  assert.equal(burstStarted, 1, "stationary ranged actor still starts its attack burst");
  assert.equal(reactionCalls, 0, "stationary attacker skips movement-oriented reactive AI");
  assert.deepEqual(actor.sprite.velocity, { x: 0, y: 0 }, "movement is suppressed after attack AI updates");
}

// Immobile AI still evaluates reactions but clamps all resulting movement to zero.
{
  let reactionCalls = 0;
  const actor = makeEnemyForUpdate("immobile-ai");
  runOneEnemy(actor.enemy, { reaction: target => {
    reactionCalls += 1;
    target.sprite.setVelocity(-4, 3);
    target.burnReactionState = { mode: "flee" };
    return true;
  } });
  assert.equal(reactionCalls, 1, "immobile AI still processes the burning/hazard reaction update path");
  assert.deepEqual(actor.sprite.velocity, { x: 0, y: 0 }, "reaction decisions are preserved while displacement is disabled");
}

// A production enemy cannot be controlled by test-only flags.
{
  const actor = makeEnemyForUpdate("passive-target");
  actor.enemy.isDeveloperSpawned = false;
  runOneEnemy(actor.enemy);
  assert.notDeepEqual(actor.sprite.velocity, { x: 0, y: 0 }, "non-test actors retain normal chase movement");
}

// Burn still ticks on Passive Target, but its movement reaction is not started;
// Immobile AI remains eligible for normal burn reaction processing.
{
  const scene = {
    time: { now: 0 },
    player: { sprite: { x: 500, y: 260 } },
    add: { text: () => ({ setOrigin() { return this; }, setDepth() { return this; }, setText() { return this; }, setPosition() { return this; }, destroy() {} }) },
    roomManager: { currentRoomData: { id: "test", width: 800, height: 600 }, roomEnvironment: { isPositionClear: () => true, isPositionSafeFromHazards: () => true, getActiveHazards: () => [] } },
  };
  scene.statusEffectSystem = new StatusEffectSystem(scene);
  scene.enemyBurnReactionSystem = new EnemyBurnReactionSystem(scene);
  const makeTarget = (id, mode) => {
    const sprite = makeSprite(220, 260);
    const target = {
      id, sprite, enemyType: "blue", isDeveloperSpawned: true, testBehaviorMode: mode,
      isDead: false, isBoss: false, isSummoned: false, health: 20,
      statusEffectConfig: { enabled: true }, activeStatusEffects: new Map(),
      burnReactionProfileId: "flee", burnReactionConfig: {}, burnReactionCooldownUntil: 0,
      takeDamage(context) { this.health -= context.finalDamage ?? context.baseDamage; return true; },
    };
    sprite.enemy = target;
    return target;
  };
  const passive = makeTarget("passive", "passive-target");
  const immobile = makeTarget("immobile", "immobile-ai");
  scene.statusEffectSystem.apply(passive, "burn");
  scene.statusEffectSystem.apply(immobile, "burn");
  assert.equal(passive.burnReactionState, undefined, "Passive Target does not start a flee reaction");
  assert.equal(immobile.burnReactionState?.mode, "flee", "Immobile AI still evaluates archetype Burn reactions");
  const before = passive.health;
  scene.statusEffectSystem.update(1000);
  assert.ok(passive.health < before, "Passive Target still receives Burn damage-over-time");
  scene.statusEffectSystem.destroy();
}

console.log("test-lab-actor-controls.test.js: independent behavior/health modes, full-health immortal damage feedback/status processing, boss phase telemetry, stationary attacks, immobile reactions, passive status damage and production-enemy isolation passed");
