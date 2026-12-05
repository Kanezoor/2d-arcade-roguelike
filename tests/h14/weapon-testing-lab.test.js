import assert from "node:assert/strict";
import DamageContext from "../../src/combat/DamageContext.js";
import DamageSystem from "../../src/combat/DamageSystem.js";
import WeaponTestingLab from "../../src/weapons/testing/WeaponTestingLab.js";

function makeRunState() {
  const flags = {};
  return {
    getGlobalFlag(id, fallback = undefined) {
      return Object.prototype.hasOwnProperty.call(flags, id)
        ? structuredClone(flags[id])
        : fallback;
    },
    setGlobalFlag(id, value) { flags[id] = structuredClone(value); return true; },
    toJSON() { return structuredClone(flags); },
  };
}

function makeWeapon(id = "continuous_laser_rifle", instanceId = "laser-test-1") {
  return {
    id,
    instanceId,
    name: "Continuous Laser Rifle",
    displayName: "Continuous Laser Rifle · Rare",
    rarity: "Rare",
    enhancementLevel: 1,
    affix: { id: "efficient", name: "of Efficiency", placement: "suffix" },
    stats: { damagePerTick: 2.4, damageIntervalMs: 180, magazineSize: 100 },
    modules: [{ id: "laserDamageAmplifier" }],
    scene: null,
    getEffectiveContinuousStats() { return { ...this.stats, startupDelayMs: 1250 }; },
    getVariantSummary() { return { instanceId, rarity: this.rarity, generatedStats: { damagePerTick: 2.4 } }; },
    getActiveModuleSynergies() { return [{ id: "overpressureAperture" }]; },
  };
}

function makeEnemy(scene, id = "enemy-1", health = 100, damageTakenMultiplier = 0.5) {
  const enemy = {
    id,
    health,
    maxHealth: health,
    isDead: false,
    damageTakenMultiplier,
    scene,
    takeDamage(context) {
      this.health = Math.max(0, this.health - context.finalDamage);
      if (this.health <= 0) this.isDead = true;
      return true;
    },
  };
  enemy.sprite = { enemy };
  return enemy;
}

const runState = makeRunState();
const scene = { time: { now: 0 } };
const lab = new WeaponTestingLab(scene, runState);
scene.weaponTestingLab = lab;
const weapon = makeWeapon();
weapon.scene = scene;
weapon.statusEffects = [{ id: "burn", chance: 0.25, stacks: 1 }];

assert.equal(lab.startRecording(weapon).ok, true);
assert.equal(lab.activeSession.weapon.statusEffects[0].id, "burn",
  "saved weapon snapshots should retain configured on-hit status effects");
assert.equal(lab.activeSession.weapon.statusEffects[0].chance, 0.25);
assert.equal(lab.startRecording(weapon).ok, false, "only one test can record at a time");

const enemy = makeEnemy(scene);
scene.time.now = 1000;
DamageSystem.apply(new DamageContext({
  source: { weapon },
  target: enemy,
  baseDamage: 20,
  type: "laser",
}));
assert.equal(enemy.health, 90, "target mitigation should affect actual health loss");
assert.equal(lab.getLiveSummary().totalDamage, 10, "lab records actual applied damage, not requested damage");

scene.time.now = 2000;
DamageSystem.apply(new DamageContext({
  source: { weapon },
  target: enemy,
  baseDamage: 18,
  type: "laser",
  weaponPhase: "focused",
}));
assert.equal(lab.getLiveSummary().totalDamage, 19);
assert.equal(lab.getLiveSummary().liveDps, 19, "both hits are in the trailing one-second window at 2,000 ms");
scene.time.now = 2001;
assert.equal(lab.getLiveSummary().liveDps, 9, "the older hit should leave the live DPS window");
scene.time.now = 3001;
assert.equal(lab.getLiveSummary().liveDps, 0, "live DPS should return to zero after one second without damage");
assert.equal(lab.getLiveSummary().sustainedDps, 19 / 3.001);

lab.recordAmmoConsumption(weapon, 7, "ammo", 2100);
lab.recordEnvironmentDamage(weapon, { applied: true, damage: 4 }, 2200);
scene.time.now = 3000;
const result = lab.stopRecording();
assert.equal(result.ok, true);
assert.equal(result.report.metrics.totalDamage, 19);
assert.equal(result.report.metrics.enemyDamage, 19);
assert.equal(result.report.metrics.environmentDamage, 4);
assert.equal(result.report.metrics.ammoConsumed, 7);
assert.equal(result.report.metrics.damageEvents, 2);
assert.equal(result.report.metrics.averageHitDamage, 9.5);
assert.equal(result.report.metrics.sustainedDps, 19 / 3);
assert.equal(result.report.weapon.moduleIds[0], "laserDamageAmplifier");
assert.equal(result.report.weapon.variantSnapshot.instanceId, "laser-test-1");
assert.equal(result.report.weapon.statusEffects[0].id, "burn",
  "saved reports should retain the on-hit effect profile used during testing");

// Reports survive reconstruction from the RunState global flag.
const restoredLab = new WeaponTestingLab(scene, runState);
scene.weaponTestingLab = restoredLab;
assert.equal(restoredLab.getReports(1)[0].id, result.report.id);
assert.equal(restoredLab.getReports(1)[0].metrics.totalDamage, 19);

// Damage from a different weapon instance must not leak into the active test.
const secondWeapon = makeWeapon("convergent_laser_cannon", "laser-test-2");
secondWeapon.scene = scene;
restoredLab.startRecording(secondWeapon);
scene.time.now = 4000;
DamageSystem.apply(new DamageContext({
  source: { weapon },
  target: makeEnemy(scene, "enemy-2", 100, 1),
  baseDamage: 30,
  type: "laser",
}));
assert.equal(restoredLab.getLiveSummary().totalDamage, 0);

// A boss is classified and measured through the same actual-health-delta path.
const boss = {
  id: "boss-1",
  health: 80,
  maxHealth: 80,
  isDead: false,
  takeDamage(context) { this.health = Math.max(0, this.health - context.baseDamage); },
};
boss.sprite = { boss };
scene.time.now = 4500;
DamageSystem.apply(new DamageContext({ source: { weapon: secondWeapon }, target: boss, baseDamage: 12, type: "laser" }));
const secondResult = restoredLab.stopRecording();
assert.equal(secondResult.report.metrics.bossDamage, 12);
assert.equal(secondResult.report.metrics.totalDamage, 12);

assert.equal(restoredLab.clearReports(), true);
assert.equal(restoredLab.getReports().length, 0);

// Passive live DPS must work continuously without starting a saved recording.
const passivePlayer = {};
const passiveScene = { player: passivePlayer, time: { now: 100 } };
const passiveLab = new WeaponTestingLab(passiveScene, makeRunState());
passiveScene.weaponTestingLab = passiveLab;
const passiveWeaponA = makeWeapon("basic_gun", "passive-a");
passiveWeaponA.owner = passivePlayer;
passiveWeaponA.scene = passiveScene;
const passiveWeaponB = makeWeapon("shotgun", "passive-b");
passiveWeaponB.owner = passivePlayer;
passiveWeaponB.scene = passiveScene;

assert.equal(passiveLab.getLiveSummary(), null, "saved-test summary remains absent when recording is off");
DamageSystem.apply(new DamageContext({
  source: { weapon: passiveWeaponA },
  target: makeEnemy(passiveScene, "passive-target-a", 100, 1),
  baseDamage: 15,
  type: "physical",
}));
assert.equal(passiveLab.getAlwaysOnLiveSummary().liveDps, 15,
  "passive LIVE DPS should measure player damage even without recording");

passiveScene.time.now = 600;
DamageSystem.apply(new DamageContext({
  source: { weapon: passiveWeaponB },
  target: makeEnemy(passiveScene, "passive-target-b", 100, 1),
  baseDamage: 7,
  type: "physical",
}));
assert.equal(passiveLab.getAlwaysOnLiveSummary().liveDps, 22,
  "passive LIVE DPS aggregates damage from all player weapons in the one-second window");
assert.equal(passiveLab.getAlwaysOnLiveSummary().hitsLastSecond, 2);

passiveScene.time.now = 1101;
assert.equal(passiveLab.getAlwaysOnLiveSummary().liveDps, 7,
  "the first weapon hit leaves the passive window after one second");
passiveScene.time.now = 1601;
assert.equal(passiveLab.getAlwaysOnLiveSummary().liveDps, 0,
  "passive LIVE DPS returns to zero after one second without damage");
assert.equal(passiveLab.isRecording, false,
  "passive damage measurement must not implicitly start a saved recording");

console.log("weapon-testing-lab.test.js: saved reports, passive all-weapon live DPS, actual damage, resources and persistence passed");
