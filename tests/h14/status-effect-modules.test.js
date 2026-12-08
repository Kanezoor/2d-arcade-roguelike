import assert from "node:assert/strict";
import DamageContext from "../../src/combat/DamageContext.js";
import DamageSystem from "../../src/combat/DamageSystem.js";
import StatusEffectSystem from "../../src/combat/statusEffects/StatusEffectSystem.js";
import WeaponFactory from "../../src/weapons/WeaponFactory.js";
import WeaponModuleFactory from "../../src/weapons/modules/WeaponModuleFactory.js";
import { ITEM_DEFINITIONS } from "../../src/inventory/ItemDefinitions.js";
import InventoryItem from "../../src/inventory/InventoryItem.js";
import Inventory from "../../src/inventory/Inventory.js";
import WeaponTestingLab from "../../src/weapons/testing/WeaponTestingLab.js";
import { createFakeScene, createOwner, installPhaserStubs } from "./test-support.js";

installPhaserStubs();

// Verify the four temporary H.14.4.9 status modules fit in the existing
// 8x4 starter inventory alongside the previous H.14.4.8 test items.
{
  const inventory = new Inventory(8, 4);
  const starterItems = [
    ["precision", 0, 0], ["medkit", 2, 0], ["salvagePart", 4, 0], ["manualEnergyCell", 6, 0],
    ["laserDamageAmplifier", 0, 1], ["laserEnergyRegulator", 2, 1],
    ["incendiaryRounds", 1, 1], ["corrosivePayload", 3, 1],
    ["radioactiveEmitter", 5, 1], ["chainLightningCoil", 6, 1],
    ["divergentEmitters", 0, 2], ["refractionArray", 2, 2],
    ["innerFocusingLens", 4, 2], ["convergentEnergyAmplifier", 6, 2],
    ["outerFocusingLens", 0, 3], ["laserBeamWidthEnhancer", 1, 3],
    ["gyroscopicStabilizer", 3, 3], ["stabilizedWeaponMount", 5, 3],
    ["rapidIgnitionCoil", 7, 3],
  ];
  for (const [id, x, y] of starterItems) {
    assert.ok(ITEM_DEFINITIONS[id], `missing starter item definition: ${id}`);
    assert.equal(inventory.addItem(new InventoryItem(ITEM_DEFINITIONS[id]), x, y), true,
      `${id} must fit in the planned starter inventory position`);
  }
}

const install = (weapon, moduleId, slot) => {
  const module = WeaponModuleFactory.create(moduleId, weapon);
  assert.ok(module, `${moduleId} should be registered in WeaponModuleFactory`);
  assert.ok(ITEM_DEFINITIONS[moduleId], `${moduleId} should have an inventory item definition`);
  assert.equal(new InventoryItem(ITEM_DEFINITIONS[moduleId]).definition.moduleId, moduleId);
  assert.equal(weapon.installModule(module, slot), true, `${moduleId} should install in ${weapon.id}`);
  return module;
};

const { scene } = createFakeScene();
const owner = createOwner(scene);
const ballistic = WeaponFactory.create("basic_gun", owner);
const laser = WeaponFactory.create("continuous_laser_rifle", owner, { variantSeed: "h1449-status-laser" });

// Status payload modules are family-specific; incompatible combinations are rejected.
assert.equal(WeaponModuleFactory.create("incendiaryRounds", laser).isCompatibleWith(laser), false);
assert.equal(WeaponModuleFactory.create("radioactiveEmitter", ballistic).isCompatibleWith(ballistic), false);

install(ballistic, "incendiaryRounds", 0);
const burnOnly = ballistic.getEffectiveStatusEffects();
assert.equal(burnOnly.length, 1);
assert.equal(burnOnly[0].id, "burn");
assert.equal(burnOnly[0].chance, 0.22);

install(ballistic, "corrosivePayload", 1);
const thermochemical = ballistic.getEffectiveStatusEffects();
assert.deepEqual(thermochemical.map(effect => effect.id).sort(), ["burn", "corrosion"]);
assert.ok(thermochemical.every(effect => effect.chance > (effect.id === "burn" ? 0.22 : 0.16)),
  "Thermochemical Breach should improve both status proc chances");
assert.ok(ballistic.getActiveModuleSynergies().some(item => item.id === "thermochemicalPayload"));

install(laser, "radioactiveEmitter", 0);
const radiationOnly = laser.getEffectiveStatusEffects();
assert.equal(radiationOnly[0].id, "radiation");
assert.equal(radiationOnly[0].chance, 0.14);
install(laser, "chainLightningCoil", 1);
const ionized = laser.getEffectiveStatusEffects();
assert.deepEqual(ionized.map(effect => effect.id).sort(), ["radiation", "shock"]);
assert.ok(ionized.every(effect => effect.chance > (effect.id === "radiation" ? 0.14 : 0.08)),
  "Ion Cascade should improve Radiation and Shock proc chances");
const ionizedShock = ionized.find(effect => effect.id === "shock");
assert.ok(ionizedShock.environmentalChance > 0.30,
  "Ion Cascade should also improve the separate environmental electrification chance");
assert.ok(ionizedShock.environmentalPowerRatio > 0.35,
  "Ion Cascade should strengthen electrical power transferred into conductive objects");
assert.ok(laser.getActiveModuleSynergies().some(item => item.id === "ionCascade"));

// Duplicate same-effect sources combine independent proc chances rather than
// issuing multiple status applications for one direct hit.
ballistic.addModuleSlots(1);
const duplicateBurn = WeaponModuleFactory.create("incendiaryRounds", ballistic);
assert.equal(ballistic.installModule(duplicateBurn, 2), true);
const burnAfterDuplicate = ballistic.getEffectiveStatusEffects().find(effect => effect.id === "burn");
assert.ok(Math.abs(burnAfterDuplicate.chance - (1 - (1 - 0.22) ** 2) * 1.15) < 1e-10);

// On-hit status metadata is inherited into DamageContext and applied only after
// a positive direct hit through the existing central damage pipeline.
const procScene = createFakeScene().scene;
procScene.statusEffectSystem = new StatusEffectSystem(procScene, { random: () => 0 });
const procOwner = createOwner(procScene);
const procWeapon = WeaponFactory.create("basic_gun", procOwner);
install(procWeapon, "incendiaryRounds", 0);
const target = {
  id: "module-proc-target",
  health: 50,
  maxHealth: 50,
  activeStatusEffects: new Map(),
  takeDamage(context) {
    const appliedDamage = Math.max(0, context.finalDamage ?? 0);
    this.health -= appliedDamage;
    return { applied: appliedDamage > 0, appliedDamage };
  },
};
const hitContext = new DamageContext({
  source: procOwner,
  weapon: procWeapon,
  target,
  baseDamage: 10,
  type: "kinetic",
});
assert.equal(hitContext.statusEffects[0].id, "burn");
DamageSystem.apply(hitContext);
assert.equal(procScene.statusEffectSystem.getActiveEffects(target).some(effect => effect.id === "burn"), true);

// A ballistic weapon carrying both payloads activates Thermal Decomposition
// from one successful hit; corrosion is installed before Burn ticks begin.
{
  const thermalWeapon = WeaponFactory.create("basic_gun", procOwner);
  install(thermalWeapon, "incendiaryRounds", 0);
  install(thermalWeapon, "corrosivePayload", 1);
  const thermalTarget = {
    id: "thermochemical-target", health: 100, maxHealth: 100, activeStatusEffects: new Map(),
    takeDamage(context) {
      const appliedDamage = Math.max(0, context.finalDamage ?? 0);
      this.health -= appliedDamage;
      return { applied: appliedDamage > 0, appliedDamage };
    },
  };
  DamageSystem.apply(new DamageContext({
    source: procOwner, weapon: thermalWeapon, target: thermalTarget,
    baseDamage: 10, type: "kinetic",
  }));
  assert.ok(procScene.statusEffectSystem.getActiveInteractions(thermalTarget)
    .some(item => item.id === "thermalDecomposition"));
  const afterDirectHit = thermalTarget.health;
  procScene.statusEffectSystem.update(1000);
  assert.ok(Math.abs((afterDirectHit - thermalTarget.health) - 2.49) < 1e-8,
    "Burn + Corrosion should produce 1.84 Burn plus 0.65 Corrosion tick damage");
  thermalWeapon.destroy?.();
}

// A laser carrying both modules sends its on-hit specs in module-ID order
// (Shock before Radiation). The interaction registry reorders prerequisites
// so the first Shock chain already benefits from Ionized Conduction.
{
  const ionScene = createFakeScene().scene;
  ionScene.statusEffectSystem = new StatusEffectSystem(ionScene, { random: () => 0 });
  const ionOwner = createOwner(ionScene);
  const ionWeapon = WeaponFactory.create("continuous_laser_rifle", ionOwner, { variantSeed: "ion-combo" });
  install(ionWeapon, "radioactiveEmitter", 0);
  install(ionWeapon, "chainLightningCoil", 1);

  const makeEnemy = (id, x) => {
    const enemy = {
      id, x, y: 0, health: 100, maxHealth: 100, isDead: false,
      activeStatusEffects: new Map(),
      takeDamage(context) {
        const appliedDamage = Math.max(0, context.finalDamage ?? context.baseDamage ?? 0);
        this.health -= appliedDamage;
        return { applied: appliedDamage > 0, appliedDamage };
      },
    };
    enemy.sprite = { enemy, active: true, x, y: 0 };
    return enemy;
  };
  const primary = makeEnemy("ion-primary", 0);
  const neighbor = makeEnemy("ion-neighbor", 200);
  ionScene.enemySprites = [{ enemy: primary, active: true }, { enemy: neighbor, active: true }];
  const ionContext = new DamageContext({
    source: ionOwner, weapon: ionWeapon, target: primary,
    baseDamage: 20, type: "laser",
  });
  assert.equal(ionContext.statusEffects[0].id, "shock",
    "Module-ID sorting should make this a meaningful order-independence regression test");
  DamageSystem.apply(ionContext);
  assert.ok(ionScene.statusEffectSystem.getActiveInteractions(primary)
    .some(item => item.id === "ionizedConduction"));
  assert.ok(Math.abs(neighbor.health - 91.6) < 1e-8,
    "The first chain should use the interaction's increased radius and damage");
  ionWeapon.destroy?.();
}

// Module IDs are the persistence source; restored weapons reconstruct the same
// proc list and derived synergies from their installed slots.
const savedBallistic = JSON.parse(JSON.stringify(ballistic.toJSON()));
const restoredBallistic = WeaponFactory.restore(savedBallistic, owner);
assert.deepEqual(restoredBallistic.getEffectiveStatusEffects(), ballistic.getEffectiveStatusEffects());
assert.ok(restoredBallistic.getActiveModuleSynergies().some(item => item.id === "thermochemicalPayload"));

const snapshot = {
  ...laser.toJSON(),
};
const restoredLaser = WeaponFactory.restore(snapshot, owner);
assert.deepEqual(restoredLaser.getEffectiveStatusEffects(), laser.getEffectiveStatusEffects());
assert.ok(restoredLaser.getActiveModuleSynergies().some(item => item.id === "ionCascade"));

// Weapon-testing report snapshots preserve the effective module-granted procs
// and the active module synergy, rather than only the base weapon definition.
{
  const flags = {};
  const runState = {
    getGlobalFlag(id, fallback = null) { return Object.hasOwn(flags, id) ? structuredClone(flags[id]) : fallback; },
    setGlobalFlag(id, value) { flags[id] = structuredClone(value); return true; },
  };
  const lab = new WeaponTestingLab(scene, runState);
  assert.equal(lab.startRecording(ballistic).ok, true);
  const snapshot = lab.activeSession.weapon;
  assert.deepEqual(snapshot.statusEffects, ballistic.getEffectiveStatusEffects());
  assert.ok(snapshot.activeSynergies.includes("thermochemicalPayload"));
}

restoredBallistic.destroy?.();
restoredLaser.destroy?.();
ballistic.destroy?.();
laser.destroy?.();
procWeapon.destroy?.();

console.log("status-effect-modules.test.js: module compatibility, proc inheritance, synergies and weapon restoration passed");
