import assert from "node:assert/strict";
import { installPhaserStubs, createFakeScene, createOwner, createEnemySprite } from "./test-support.js";
import ConvergentLaserBeam, {
  lineIntersectsExpandedBounds,
} from "../../src/entities/ConvergentLaserBeam.js";

installPhaserStubs();
// Use a real segment/AABB expectation here. The old test Phaser stub returned
// true for every LineToRectangle query, which masked the production bug.
assert.equal(lineIntersectsExpandedBounds(
  { x1: 0, y1: 5, x2: 100, y2: 5 },
  { x: 40, y: 0, width: 10, height: 10 },
  0,
), true, "A beam crossing an enemy's bounds must register a hit.");
assert.equal(lineIntersectsExpandedBounds(
  { x1: 0, y1: 30, x2: 100, y2: 30 },
  { x: 40, y: 0, width: 10, height: 10 },
  0,
), false, "A beam outside the enemy bounds must not register a hit.");
assert.equal(lineIntersectsExpandedBounds(
  { x1: 0, y1: 12, x2: 100, y2: 12 },
  { x: 40, y: 0, width: 10, height: 10 },
  3,
), true, "Beam thickness must be included in the hit test.");

const { scene } = createFakeScene();
const owner = createOwner(scene);
const makeEnemy = (x, y) => {
  const hits = [];
  const enemy = { isDead: false, takeDamage(context) { hits.push(context); return true; } };
  const sprite = {
    active: true,
    x,
    y,
    enemy,
    getBounds: () => ({ x: sprite.x - 10, y: sprite.y - 10, width: 20, height: 20 }),
  };
  return { sprite, enemy, hits };
};
// At the initial stage, one inner assembly ray crosses this target.
const assemblyTarget = makeEnemy(300, 64);
scene.enemySprites.push(assemblyTarget.sprite);
scene.roomManager.damageEnvironmentalObject = (object, context) => {
  scene.environmentHits.push({ object, context });
};
scene.environmentHits = [];
const beamWeapon = {
  baseStats: {},
  getDamageScaledBeamWidth(baseWidth, damage, referenceDamage, extraMultiplier = 1) {
    const scale = Math.sqrt(Math.max(0, damage) / Math.max(0.001, referenceDamage));
    return Math.max(baseWidth * 0.45, Math.min(baseWidth * 3, baseWidth * scale * extraMultiplier));
  },
};
const beam = new ConvergentLaserBeam(scene, owner, beamWeapon);
beam.start();
const stats = {
  muzzleOffset: 25,
  emitterOffset: 5,
  innerSpreadAngleDeg: 11,
  outerSpreadAngleDeg: 34,
  innerConvergenceMs: 720,
  outerConvergenceMs: 2450,
  assemblyRayDamage: 0.65,
  innerFocusedDamage: 1.65,
  focusedDamagePerTick: 4.8,
  assemblyBeamWidth: 2,
  innerFocusedBeamWidth: 5,
  finalBeamWidth: 9,
  maxVisualBeamWidth: 24,
  beamWidthMultiplier: 1,
  ammoWidthScaling: 0.65,
  beamColor: 0x55dfff,
  range: 500,
  maxReflections: 0,
  refractionDamageRetention: 0.68,
};
beam.update({ worldX: 500, worldY: 100 }, 0, stats, { damageEnabled: true, powerMultiplier: 1.5 });
assert.equal(assemblyTarget.hits.length, 1, "An enemy intersected by an assembly ray must take damage before full convergence.");
assert.ok(assemblyTarget.hits[0].baseDamage > 0, "Assembly ray damage should be positive.");
assert.equal(assemblyTarget.hits[0].type, "laser");

// Once fully converged, the focused beam must damage an enemy on the aim line.
const focusedTarget = makeEnemy(300, 100);
scene.enemySprites.push(focusedTarget.sprite);
beam.update({ worldX: 500, worldY: 100 }, 2450, stats, { damageEnabled: true, powerMultiplier: 1.5 });
assert.equal(focusedTarget.hits.length, 1, "The fully converged beam must damage an enemy on its path.");
assert.ok(focusedTarget.hits[0].baseDamage > stats.focusedDamagePerTick, "Low-ammo power must amplify focused damage.");

// Focused beam thickness grows with the low-ammunition power multiplier.
beam.graphics.commands.length = 0;
beam.update({ worldX: 500, worldY: 100 }, 2450, stats, { damageEnabled: false, powerMultiplier: 1 });
const normalWidths = beam.graphics.commands
  .filter(command => command[0] === "lineStyle")
  .map(command => command[1]);
beam.graphics.commands.length = 0;
beam.update({ worldX: 500, worldY: 100 }, 2450, stats, { damageEnabled: false, powerMultiplier: 1.9 });
const boostedWidths = beam.graphics.commands
  .filter(command => command[0] === "lineStyle")
  .map(command => command[1]);
assert.ok(Math.max(...boostedWidths) > Math.max(...normalWidths), "Lower magazine charge should produce a thicker focused beam.");


// A fully converged beam must also use the shared damage interface for the
// configurable infinite-health training dummy.
const dummy = {
  id: "convergent-test-dummy",
  isTrainingDummy: true,
  active: true,
  totalDamage: 0,
  hits: 0,
  takeDamage(context) {
    this.totalDamage += context.finalDamage;
    this.hits += 1;
    return { applied: true, appliedDamage: context.finalDamage };
  },
};
const dummySprite = {
  x: 300,
  y: 100,
  active: true,
  trainingDummy: dummy,
  getBounds() { return { x: this.x - 12, y: this.y - 12, width: 24, height: 24 }; },
};
dummy.sprite = dummySprite;
scene.trainingDummies = { getChildren: () => [dummySprite] };
scene.roomManager.roomEnvironment.objects = [];
beam.update({ worldX: 500, worldY: 100 }, 2450, stats, { damageEnabled: true, powerMultiplier: 1.4 });
assert.equal(dummy.hits, 1, "Convergent focused beam must damage an infinite-health dummy.");
assert.ok(dummy.totalDamage > 0, "Convergent dummy damage must be recorded.");

// A solid destructible object clips a ray and receives damage instead of allowing hits behind it.
const obstacle = {
  placement: { x: 200, y: 100, width: 30, height: 60, rotation: 0 },
  definition: { collision: { shape: "rectangle" }, destructible: { maxHealth: 10 } },
  runtimeData: { blocksProjectiles: true, collisionMode: "solid" },
  gameObject: { active: true, x: 200, y: 100 },
};
scene.roomManager.roomEnvironment.objects = [obstacle];
beam.update({ worldX: 500, worldY: 100 }, 2450, stats, { damageEnabled: true, powerMultiplier: 1.2 });
assert.ok(scene.environmentHits.length > 0, "Destructible cover should receive focused laser damage.");

beam.destroy();
console.log("H.14.3 convergent laser damage tests passed");
