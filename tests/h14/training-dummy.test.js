import assert from "node:assert/strict";
import DamageContext from "../../src/combat/DamageContext.js";
import DamageSystem from "../../src/combat/DamageSystem.js";
import TrainingDummyManager from "../../src/testing/TrainingDummyManager.js";
import WeaponTestingLab from "../../src/weapons/testing/WeaponTestingLab.js";

function makeRunState() {
  const flags = {};
  return {
    getGlobalFlag(id, fallback = null) { return Object.hasOwn(flags, id) ? structuredClone(flags[id]) : fallback; },
    setGlobalFlag(id, value) { flags[id] = structuredClone(value); return true; },
  };
}

function makeGroup() {
  const children = [];
  return {
    add(child) { if (!children.includes(child)) children.push(child); return child; },
    remove(child) { const index = children.indexOf(child); if (index >= 0) children.splice(index, 1); return child; },
    getChildren() { return [...children]; },
  };
}

function makeScene() {
  const scene = {
    time: { now: 0 },
    input: { activePointer: { worldX: 320, worldY: 320 } },
    player: { sprite: { x: 100, y: 100 } },
    roomManager: {
      currentRoomData: { id: "test-room", width: 800, height: 800, shape: "square" },
      roomEnvironment: { isSafeSpawnPosition: () => true },
    },
    trainingDummies: makeGroup(),
    add: {
      circle(x, y, radius) {
        return {
          x, y, radius, active: true,
          setStrokeStyle() { return this; },
          setDepth() { return this; },
          getBounds() { return { x: this.x - radius, y: this.y - radius, width: radius * 2, height: radius * 2 }; },
          destroy() { this.active = false; },
        };
      },
      text(x, y, text) {
        return {
          x, y, text,
          setOrigin() { return this; },
          setDepth() { return this; },
          setText(value) { this.text = value; return this; },
          setPosition(px, py) { this.x = px; this.y = py; return this; },
          destroy() { this.destroyed = true; },
        };
      },
    },
    matter: { add: { gameObject(object, options) { object.body = { options }; return object; } } },
  };
  return scene;
}

const scene = makeScene();
const manager = new TrainingDummyManager(scene);
scene.trainingDummyManager = manager;
const spawned = manager.spawnAtPointer();
assert.equal(spawned.ok, true);
assert.equal(scene.trainingDummies.getChildren().length, 1);
const dummy = spawned.dummy;
assert.equal(dummy.healthMode, "infinite");
assert.equal(dummy.showDamageNumbers, true, "new dummies show floating damage numbers by default");
manager.setDamageNumbersEnabledAll(false);
assert.equal(dummy.showDamageNumbers, false, "manager toggle disables damage numbers on all existing dummies");
assert.equal(manager.defaultShowDamageNumbers, false, "manager remembers the default for newly spawned dummies");
manager.toggleDamageNumbersAll();
assert.equal(dummy.showDamageNumbers, true, "manager toggle re-enables damage numbers on existing dummies");
assert.equal(manager.defaultShowDamageNumbers, true);
assert.equal(dummy.getConfiguration().showDamageNumbers, true, "dummy configuration exposes the presentation setting");

// The dummy can be reconfigured without destroying or respawning it.
dummy.setDefenseConfig({ flatArmor: 5, resistances: { laser: 0.5 } });
const weapon = {
  id: "continuous_laser_rifle",
  instanceId: "dummy-test-weapon",
  displayName: "Continuous Laser Rifle · Rare",
  rarity: "Rare",
  stats: { damagePerTick: 10 },
  modules: [],
  scene,
  getEffectiveContinuousStats() { return { damagePerTick: 10 }; },
};
const runState = makeRunState();
const lab = new WeaponTestingLab(scene, runState);
scene.weaponTestingLab = lab;
assert.equal(lab.startRecording(weapon).ok, true);
scene.time.now = 100;
const context = new DamageContext({
  source: { weapon },
  weapon,
  target: dummy,
  baseDamage: 25,
  type: "laser",
  weaponPhase: "focused",
});
DamageSystem.apply(context);
assert.equal(context.finalDamage, 10);
assert.equal(dummy.totalDamage, 10);
assert.equal(dummy.hitCount, 1);
assert.equal(dummy.health, Infinity);
assert.equal(dummy.lastDamageResolution.finalDamage, 10);
assert.equal(lab.getLiveSummary().dummyDamage, 10);

// Swap to a different defense profile while the target remains in the room.
dummy.setDefenseConfig({ vulnerabilities: { laser: 0.5 } });
scene.time.now = 200;
DamageSystem.apply(new DamageContext({ source: { weapon }, weapon, target: dummy, baseDamage: 20, type: "laser" }));
assert.equal(dummy.totalDamage, 40, "new custom defense config must be effective immediately");
const report = lab.stopRecording().report;
assert.equal(report.metrics.dummyDamage, 40);
assert.equal(report.metrics.damageByType.laser, 40);
const dummyTargetReport = report.metrics.targets.find(target => target.id === dummy.id);
assert.ok(dummyTargetReport, "dummy target should appear in saved weapon-test report");
assert.equal(dummyTargetReport.kind, "trainingDummy");
assert.equal(dummyTargetReport.healthMode, "infinite");
assert.equal(dummyTargetReport.finalHealth, null);
assert.equal(dummyTargetReport.defenseProfileId, "custom");
assert.equal(dummyTargetReport.defenseSnapshots.length, 2, "reports should retain each different dummy defense configuration used during a test");
assert.equal(report.metrics.damageBreakdownEvents.length, 2);
assert.equal(report.metrics.damageBreakdownEvents[0].targetDefense.config.flatArmor, 5);
assert.equal(report.metrics.damageBreakdownEvents[1].targetDefense.config.vulnerabilities.laser, 0.5);
const restoredLab = new WeaponTestingLab(scene, runState);
const restoredReport = restoredLab.getReport(report.id);
assert.equal(restoredReport.metrics.targets[0].defenseSnapshots.length, 2, "dummy defense history must persist with the test report");

// Built-in profiles can be applied to all existing dummies, and finite/resetting modes are optional.
const profile = manager.setActiveProfile("energyResistant");
assert.equal(profile.label, "Energy Resistant");
assert.equal(dummy.profileId, "energyResistant");
assert.equal(dummy.damageDefense.resistances.energy, 0.65);
const familyDefenseResult = DamageSystem.calculate(new DamageContext({ target: dummy, baseDamage: 100, type: "laser" }));
assert.equal(familyDefenseResult.finalDamage, 34.65, "Energy profile should also defend against the laser family member after flat armor.");
const heavyArmorProfile = manager.setActiveProfile("heavyArmor");
assert.equal(heavyArmorProfile.label, "Heavy Armor");
const lowDamagePhysical = DamageSystem.calculate(new DamageContext({ target: dummy, baseDamage: 1.5, type: "kinetic" }));
const lowDamageLaser = DamageSystem.calculate(new DamageContext({ target: dummy, baseDamage: 1.5, type: "laser" }));
assert.equal(lowDamagePhysical.finalDamage, 0, "Heavy physical armor should stop an under-threshold physical hit.");
assert.equal(lowDamageLaser.finalDamage, 1.5, "Physical heavy armor should not block a laser beam.");
manager.setActiveProfile("energyResistant");
const resistantLowDamageLaser = DamageSystem.calculate(new DamageContext({ target: dummy, baseDamage: 1.5, type: "laser" }));
assert.ok(resistantLowDamageLaser.finalDamage > 0 && resistantLowDamageLaser.finalDamage < 1.5,
  "Energy armor and resistance should reduce a continuous laser tick without making it completely ineffective.");
manager.configureDummy(dummy.id, { healthMode: "resetting", maxHealth: 15, autoResetDelayMs: 200 });
const depleted = DamageSystem.apply(new DamageContext({ target: dummy, baseDamage: 100, type: "kinetic" }));
assert.equal(dummy.isDepleted, true);
scene.time.now = 500;
manager.update(300, scene.time.now);
assert.equal(dummy.isDepleted, false);
assert.equal(dummy.health, 15);

const customProfile = { flatArmor: 7, resistances: { "custom-plasma": 0.8 }, vulnerabilities: { laser: 0.2 } };
manager.setAllDefenses(customProfile, "custom-test");
assert.deepEqual(dummy.damageDefense, customProfile);

// The manager can expose finite health to existing dummies without respawning them.
manager.setAllDefenses({ enabled: true, flatArmor: 0 }, "unarmored");
assert.equal(manager.setMaxHealthAll(250), 250);
manager.setHealthModeAll("finite");
assert.equal(dummy.healthMode, "finite");
assert.equal(dummy.maxHealth, 250);
assert.equal(dummy.health, 250);
DamageSystem.apply(new DamageContext({ target: dummy, baseDamage: 25, type: "kinetic" }));
assert.equal(dummy.health, 225);
const damageHistoryBeforeRestore = dummy.totalDamage;
manager.resetAllHealth({ clearDamageHistory: false });
assert.equal(dummy.health, 250, "restore HP should refill the existing dummy");
assert.equal(dummy.totalDamage, damageHistoryBeforeRestore, "restore HP should preserve damage measurements");
manager.setMaxHealthAll(500);
assert.equal(dummy.maxHealth, 500);
assert.equal(dummy.health, 500, "raising max HP at full health should keep the dummy fully restored");
manager.setHealthModeAll("infinite");
assert.equal(dummy.health, Infinity);
assert.equal(manager.defaultHealthMode, "infinite");
assert.equal(manager.clearAll(), 1, "RoomManager clearAll hook must remove all room-local dummies.");
assert.equal(scene.trainingDummies.getChildren().length, 0);
manager.setDamageNumbersEnabledAll(false);
const disabledByDefault = manager.spawnAt(520, 520);
assert.equal(disabledByDefault.ok, true);
assert.equal(disabledByDefault.dummy.showDamageNumbers, false,
  "new dummies inherit the current manager-wide damage-number visibility setting");
assert.equal(manager.clearAll(), 1);

console.log("training-dummy.test.js: spawn, flexible defenses, damage-number visibility controls, non-lethal damage, lab reporting, profile updates, finite/resetting modes and cleanup passed");
