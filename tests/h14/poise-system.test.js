import assert from "node:assert/strict";
import Boss from "../../src/entities/Boss.js";
import Enemy from "../../src/entities/Enemy.js";
import DamageContext from "../../src/combat/DamageContext.js";
import DamageSystem from "../../src/combat/DamageSystem.js";
import PoiseComponent from "../../src/combat/PoiseComponent.js";
import RoomDefinition from "../../src/world/RoomDefinition.js";
import { spawnEnemy } from "../../src/managers/EnemyManager.js";
import Weapon from "../../src/weapons/Weapon.js";
import WeaponFactory from "../../src/weapons/WeaponFactory.js";
import { createFakeScene, createOwner, installPhaserStubs } from "./test-support.js";

installPhaserStubs();
Phaser.Math.FloatBetween = (min, max) => (min + max) / 2;

function makeSprite() {
  return {
    active: true,
    x: 100,
    y: 120,
    tint: null,
    velocity: { x: 0, y: 0 },
    setVelocity(x, y) { this.velocity = { x, y }; return this; },
    setTint(color) { this.tint = color; return this; },
    clearTint() { this.tint = null; return this; },
    destroy() { this.active = false; },
  };
}

const scene = {
  time: { now: 0 },
  roomManager: { bossDefeated() {} },
  add: {
    rectangle() {
      return { x: 0, y: 0, alpha: 1, destroy() { this.destroyed = true; } };
    },
  },
  tweens: { add() { return { stop() {} }; } },
};
const heavyWeapon = {
  getPoiseDamageForHit(baseDamage) { return baseDamage * 60; },
};

// Weapon Poise coefficients scale with actual attack strength (for example,
// the charged cannon's full-charge hit carries more Poise than its minimum pulse).
{
  const chargedWeapon = {
    stats: { poiseDamage: 5.5 },
    baseStats: { damageMin: 4 },
    getPoiseDamageForHit: Weapon.prototype.getPoiseDamageForHit,
    applyModuleStatModifiers(_hook, values) { return values; },
  };
  assert.equal(chargedWeapon.getPoiseDamageForHit(4), 5.5);
  assert.equal(chargedWeapon.getPoiseDamageForHit(18), 24.75);
  const fullCharge = new DamageContext({
    source: { weapon: chargedWeapon }, target: null, baseDamage: 18, type: "laser",
  });
  assert.equal(fullCharge.poiseDamage, 24.75);
  const suppressed = new DamageContext({
    source: { weapon: chargedWeapon }, target: null, baseDamage: 18, type: "laser", poiseDamage: 0,
  });
  assert.equal(suppressed.poiseDamage, 0, "an explicit zero suppresses weapon-derived Poise");
}

// Ordinary enemies remain outside the Poise system unless explicitly opted in.
{
  const ordinary = new Enemy(makeSprite(), {
    health: 100, speed: 1, damage: 1, score: 1,
  }, scene);
  assert.equal(ordinary.hasPoise, false);
  assert.equal(ordinary.poise, 0, "ordinary enemies expose no Poise resource");
  assert.equal(ordinary.maxPoise, 0);
  const context = new DamageContext({
    source: { weapon: heavyWeapon }, target: ordinary, baseDamage: 1, type: "kinetic",
  });
  assert.equal(context.poiseDamage, 60);
  DamageSystem.apply(context);
  assert.equal(ordinary.poiseState.current, 100, "disabled enemy Poise is never depleted");
}

// Default spawn profiles enable Poise only for the selected heavy archetypes;
// room-level spawn options can explicitly opt a different archetype in or out.
{
  const spawnScene = {
    time: { now: 0 },
    roomManager: { currentRoomData: { id: "poise-spawn-room", width: 600, height: 600, shape: "rectangle" } },
    matter: {
      add: {
        sprite(x, y) {
          const sprite = makeSprite();
          sprite.x = x;
          sprite.y = y;
          sprite.width = 32;
          sprite.height = 32;
          sprite.setFixedRotation = () => sprite;
          return sprite;
        },
      },
    },
    enemies: { add() {} },
  };
  const brute = spawnEnemy(spawnScene, "brute", { x: 100, y: 100 });
  const guardian = spawnEnemy(spawnScene, "guardian", { x: 160, y: 100 });
  const charger = spawnEnemy(spawnScene, "charger", { x: 190, y: 100 });
  const ordinary = spawnEnemy(spawnScene, "blue", { x: 220, y: 100 });
  const optedIn = spawnEnemy(spawnScene, "blue", {
    x: 280, y: 100, hasPoise: true, poiseConfig: { maxPoise: 32 },
  });
  const optedOut = spawnEnemy(spawnScene, "brute", { x: 340, y: 100, hasPoise: false });
  assert.equal(brute.hasPoise, true);
  assert.equal(brute.maxPoise, 4.5);
  assert.equal(guardian.hasPoise, true);
  assert.equal(guardian.maxPoise, 6.5);
  assert.equal(charger.hasPoise, true);
  assert.equal(charger.maxPoise, 12);
  assert.equal(ordinary.hasPoise, false);
  assert.equal(optedIn.hasPoise, true);
  assert.equal(optedIn.maxPoise, 32);
  assert.equal(optedOut.hasPoise, false);
}

// Poise remains an independent impact channel even when HP damage is fully
// blocked by a target's damage-type immunity.
{
  const immuneElite = new Enemy(makeSprite(), {
    health: 100, speed: 1, damage: 1, score: 1,
    hasPoise: true,
    poiseConfig: { maxPoise: 100 },
    damageDefense: { immunities: ["kinetic"] },
  }, scene);
  const context = new DamageContext({
    source: { weapon: heavyWeapon }, target: immuneElite, baseDamage: 1, type: "kinetic",
  });
  assert.equal(context.damageResolution, null);
  DamageSystem.apply(context);
  assert.equal(context.finalDamage, 0, "the damage-type immunity still protects health");
  assert.equal(context.appliedDamage, 0);
  assert.equal(immuneElite.health, 100);
  assert.equal(context.appliedPoiseDamage, 60, "the direct impact still applies its independent Poise channel");
  assert.equal(immuneElite.poise, 40);
  assert.equal(immuneElite.lastDamageResolution.appliedPoiseDamage, 60);
}

// Selected elite enemies can opt in and use their own tuning profile.
{
  const elite = new Enemy(makeSprite(), {
    health: 100, speed: 1, damage: 1, score: 1,
    hasPoise: true,
    poiseConfig: { maxPoise: 50, recoveryDelayMs: 1000, recoveryPerSecond: 15 },
  }, scene);
  assert.equal(elite.hasPoise, true);
  assert.equal(elite.maxPoise, 50);
  elite.applyPoiseDamage(10);
  assert.equal(elite.poise, 40);
  elite.updatePoise(1000);
  assert.equal(elite.poise, 40, "recovery starts only after the configured delay");
  elite.updatePoise(1000);
  assert.equal(elite.poise, 50, "Poise regenerates after the delay and caps at its configured maximum");
}

// A Poise break cancels an active Charger charge cycle and imposes its normal
// charge cooldown, instead of resuming the interrupted attack after the stagger.
{
  const sprite = makeSprite();
  const charger = new Enemy(sprite, {
    health: 15, speed: 2.5, damage: 10, score: 30,
    behavior: "charger", hasPoise: true,
    poiseConfig: { maxPoise: 12, breakDurationMs: 750 },
  }, scene);
  scene.time.now = 2500;
  charger.state = "charge";
  charger.chargeTimer = 120;
  charger.lastCharge = 0;
  charger.hasHitPlayerThisCharge = true;
  charger.isVulnerable = true;
  const result = charger.applyPoiseDamage(12);
  assert.equal(result.broken, true);
  assert.equal(charger.state, "chase");
  assert.equal(charger.chargeTimer, 0);
  assert.equal(charger.lastCharge, 2500);
  assert.equal(charger.hasHitPlayerThisCharge, false);
  assert.equal(charger.isVulnerable, false);
}

// Boss Poise is enabled by default, remains distinct from health, and breaks
// the current attack instead of resuming a partly completed burst.
{
  const sprite = makeSprite();
  const boss = new Boss(sprite, scene);
  assert.equal(boss.hasPoise, true);
  assert.equal(boss.maxPoise, 80);
  boss.attackState = "burst";
  boss.burstShotsRemaining = 4;
  boss.burstTimer = 125;

  const firstHit = new DamageContext({
    source: { weapon: heavyWeapon }, target: boss, baseDamage: 1, type: "kinetic",
  });
  DamageSystem.apply(firstHit);
  assert.equal(firstHit.appliedPoiseDamage, 60);
  assert.equal(boss.poise, 20);
  assert.equal(boss.health, 99, "Poise damage does not change the health damage amount");

  const breakingHit = new DamageContext({
    source: { weapon: heavyWeapon }, target: boss, baseDamage: 1, type: "kinetic",
  });
  DamageSystem.apply(breakingHit);
  assert.equal(breakingHit.poiseResult.broken, true);
  assert.equal(boss.isPoiseBroken, true);
  assert.equal(boss.attackState, "staggered");
  assert.equal(boss.burstShotsRemaining, 0);
  assert.deepEqual(sprite.velocity, { x: 0, y: 0 });
  assert.equal(sprite.tint, 0xffc15a);

  const duringBreak = new DamageContext({
    source: { weapon: heavyWeapon }, target: boss, baseDamage: 1, type: "kinetic",
  });
  DamageSystem.apply(duringBreak);
  assert.equal(duringBreak.appliedPoiseDamage, 0, "additional hits cannot extend the active stagger");
  assert.equal(boss.health, 97, "health damage continues independently during a Poise break");

  boss.update(850);
  assert.equal(boss.isPoiseBroken, false);
  assert.equal(boss.poise, 30.4, "the boss recovers to a partial Poise reserve");
  assert.equal(boss.attackState, "cooldown", "interrupted attacks restart from cooldown");
  assert.equal(sprite.tint, null);

  const protectedHit = new DamageContext({
    source: { weapon: heavyWeapon }, target: boss, baseDamage: 1, type: "kinetic",
  });
  DamageSystem.apply(protectedHit);
  assert.equal(protectedHit.poiseResult.antiStunlockMultiplier, 0.35);
  assert.equal(protectedHit.appliedPoiseDamage, 21, "temporary anti-stunlock resistance prevents rapid repeat breaks");
}

// Phase two applies a boss-specific Poise resistance, while DoT ticks never
// apply Poise even when their originating weapon has a Poise coefficient.
{
  const boss = new Boss(makeSprite(), scene);
  boss.health = 49;
  const phaseHit = new DamageContext({
    source: { weapon: heavyWeapon }, target: boss, baseDamage: 1, type: "kinetic",
  });
  DamageSystem.apply(phaseHit);
  assert.equal(boss.phase, 2);
  assert.equal(phaseHit.appliedPoiseDamage, 45, "phase-two Poise resistance is applied after the health hit changes phase");

  const before = boss.poise;
  const dot = new DamageContext({
    source: { weapon: heavyWeapon }, target: boss, baseDamage: 1, type: "fire", isDamageOverTime: true,
  });
  assert.equal(dot.poiseDamage, 0);
  DamageSystem.apply(dot);
  assert.equal(boss.poise, before, "damage-over-time does not deplete Poise");

  const shockChain = new DamageContext({
    source: { weapon: heavyWeapon }, weapon: heavyWeapon, target: boss,
    baseDamage: 1, type: "electric", tags: ["status-effect", "shock-chain"],
  });
  DamageSystem.apply(shockChain);
  assert.equal(boss.poise, before, "secondary status-effect chain damage does not double-count weapon Poise");
}

// A boss room may store a room-specific Poise tuning override.
{
  const room = new RoomDefinition({
    id: "poise-boss-room",
    gridPosition: { x: 0, y: 0 },
    type: "boss",
    bossPoiseConfig: { maxPoise: 140, phaseDamageMultipliers: { 1: 1, 2: 0.6 } },
    enemySpawnPlan: {
      version: 1,
      profileId: "test",
      poolId: "test-pool",
      seed: 1,
      entries: [{
        id: "custom-elite",
        enemyType: "blue",
        spawnPointId: "elite-slot",
        x: 120,
        y: 120,
        hasPoise: true,
        poiseConfig: { maxPoise: 75, recoveryPerSecond: 9 },
        healthBarMode: "always",
      }],
    },
  });
  const restored = new RoomDefinition(room.toJSON());
  assert.deepEqual(restored.bossPoiseConfig, {
    maxPoise: 140,
    phaseDamageMultipliers: { 1: 1, 2: 0.6 },
  });
  assert.equal(restored.enemySpawnPlan.entries[0].hasPoise, true);
  assert.equal(restored.enemySpawnPlan.entries[0].healthBarMode, "always",
    "authored spawn plans preserve explicit persistent health-bar visibility for future special enemies");
  assert.deepEqual(restored.enemySpawnPlan.entries[0].poiseConfig, {
    maxPoise: 75, recoveryPerSecond: 9,
  });
}

// The standalone component can be disabled or reset without leaking state.
{
  const component = new PoiseComponent({}, { enabled: true, maxPoise: 20 });
  component.applyDamage(20);
  assert.equal(component.isBroken, true);
  component.update(800);
  assert.equal(component.isBroken, false);
  component.reset();
  assert.equal(component.current, 20);
  assert.equal(component.antiStunlockRemainingMs, 0);
}

// H.14.4.10 schema-4 laser variants remain restorable after adding the
// non-rolled Poise coefficient in H.14.4.11. Existing combat rolls stay exact.
{
  const { scene: weaponScene } = createFakeScene();
  const owner = createOwner(weaponScene);
  const original = WeaponFactory.create("charged_laser_cannon", owner, { variantSeed: 4172 });
  const legacySnapshot = JSON.parse(JSON.stringify(original.variantSnapshot));
  const expectedDamageMin = legacySnapshot.generatedStats.damageMin;
  const expectedDamageMax = legacySnapshot.generatedStats.damageMax;
  delete legacySnapshot.generatedStats.poiseDamage;
  delete legacySnapshot.rolledStatsBeforeAffix.poiseDamage;

  const restored = WeaponFactory.create("charged_laser_cannon", owner, {
    variantSnapshot: legacySnapshot,
    instanceId: "h14410-saved-weapon",
  });
  assert.equal(restored.variantSnapshot.generatedStats.poiseDamage, restored.baseStats.poiseDamage);
  assert.equal(restored.variantSnapshot.rolledStatsBeforeAffix.poiseDamage, restored.baseStats.poiseDamage);
  assert.equal(restored.stats.damageMin, expectedDamageMin, "legacy generated damage rolls must remain unchanged");
  assert.equal(restored.stats.damageMax, expectedDamageMax, "legacy generated damage rolls must remain unchanged");
  assert.equal(restored.instanceId, "h14410-saved-weapon");
}

console.log("poise-system.test.js: opt-in profiles, independent hit channel, boss interruption, regeneration, anti-stunlock, phase resistance, room configuration and legacy laser snapshot restore passed");
