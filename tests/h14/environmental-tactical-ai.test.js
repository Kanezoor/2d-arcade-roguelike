import assert from "node:assert/strict";
import RoomEnvironmentRuntime from "../../src/world/RoomEnvironmentRuntime.js";
import {
  ENVIRONMENTAL_TACTICAL_PROFILES,
  resolveEnvironmentalTacticalProfile,
  updateEnvironmentalTacticalAI,
} from "../../src/ai/EnvironmentalTacticalAI.js";

function makeEnvironment({ x = 420, y = 340, width = 126, height = 82, damage = 3, affects = ["enemy"] } = {}) {
  const instance = {
    placement: { id: "test-water", x, y, width, height, rotation: 0 },
    definition: { id: "water_pool", collision: { shape: "ellipse" } },
    gameObject: { active: true },
    runtimeData: { hazard: { kind: "contact", damage, cooldownMs: 850, affects } },
    isDestroyed: false,
  };
  const environment = Object.assign(Object.create(RoomEnvironmentRuntime.prototype), {
    objects: [instance],
    isPositionClear: () => true,
  });
  return { environment, instance };
}

function makeEnemy({ profile = "standard", x = 420, y = 340, behavior = "chase", state = "chase" } = {}) {
  const sprite = {
    x,
    y,
    active: true,
    velocity: { x: 0, y: 0 },
    setVelocity(vx, vy) { this.velocity = { x: vx, y: vy }; },
  };
  return {
    id: `test-${profile}`,
    spawnPointId: "slot-a",
    sprite,
    speed: 2,
    isDead: false,
    behavior,
    state,
    environmentalTacticsProfileId: profile,
    environmentalTacticsConfig: {},
  };
}

const room = { id: "test-room", templateId: "rectangle", width: 900, height: 700 };

// Profiles are role-sensitive without relabeling current archetypes as elites.
assert.equal(resolveEnvironmentalTacticalProfile("ranged"), "ranged");
assert.equal(resolveEnvironmentalTacticalProfile("summoner"), "support");
assert.equal(resolveEnvironmentalTacticalProfile("guardian"), "support");
assert.equal(resolveEnvironmentalTacticalProfile("skirmisher"), "agile");
assert.equal(resolveEnvironmentalTacticalProfile("charger"), "charger");
assert.equal(resolveEnvironmentalTacticalProfile("brute"), "low-sensitivity");
assert.equal(resolveEnvironmentalTacticalProfile("blue"), "standard");
assert.equal(resolveEnvironmentalTacticalProfile("blue", true), "standard");
assert.ok(ENVIRONMENTAL_TACTICAL_PROFILES.ranged.detectionRadius > ENVIRONMENTAL_TACTICAL_PROFILES.standard.detectionRadius,
  "ranged enemies should identify hazards earlier than standard melee enemies");

// Room runtime exposes only hazards that currently affect the requested actor kind.
const { environment, instance } = makeEnvironment();
assert.equal(environment.getActiveHazards("enemy").length, 1);
assert.equal(environment.getActiveHazards("player").length, 0);
const insideClearance = environment.getHazardClearanceAt(instance.placement.x, instance.placement.y, 15, "enemy");
assert.ok(insideClearance < 0, "an actor at the centre of electrified water should be inside its hazard boundary");
assert.ok(environment.getHazardRiskAt(instance.placement.x, instance.placement.y, 15, "enemy") > 0);
assert.equal(environment.isSafeSpawnPosition(instance.placement.x, instance.placement.y, 15, "enemy"), false,
  "enemy spawn checks must reject active enemy-affecting hazards");
assert.equal(environment.isSafeSpawnPosition(instance.placement.x, instance.placement.y, 15, "player"), true,
  "player-only spawn checks should not be changed by enemy hazard targeting");

// Standard enemies escape when they are actually in an active electrified puddle.
const standardEnemy = makeEnemy();
const scene = { time: { now: 100 }, roomManager: { currentRoomData: room, roomEnvironment: environment } };
assert.equal(updateEnvironmentalTacticalAI(standardEnemy, scene), true);
assert.ok(standardEnemy.environmentalTacticalState?.target, "an enemy inside a hazard should receive an escape destination");
assert.ok(Math.hypot(standardEnemy.sprite.velocity.x, standardEnemy.sprite.velocity.y) > 0,
  "the enemy should move away rather than remain in damaging water");

// Ranged enemies avoid the same hazard before contact, while melee enemies remain aggressive at a moderate distance.
const rangedEnemy = makeEnemy({ profile: "ranged", x: 535, y: 340 });
assert.equal(updateEnvironmentalTacticalAI(rangedEnemy, scene), true,
  "ranged enemies should give nearby electrified water a wider berth");
const meleeEnemy = makeEnemy({ profile: "standard", x: 535, y: 340 });
assert.equal(updateEnvironmentalTacticalAI(meleeEnemy, scene), false,
  "standard melee enemies should not abandon pursuit for a distant hazard");

// A hazard that only affects the player is not treated as an enemy threat.
const playerOnly = makeEnvironment({ affects: ["player"] });
const unaffectedEnemy = makeEnemy();
const playerOnlyScene = { ...scene, roomManager: { currentRoomData: room, roomEnvironment: playerOnly.environment } };
assert.equal(updateEnvironmentalTacticalAI(unaffectedEnemy, playerOnlyScene), false);

// Enemies preserve committed attack windows rather than cancelling charges or lunges.
const charger = makeEnemy({ profile: "charger", behavior: "charger", state: "charge" });
assert.equal(updateEnvironmentalTacticalAI(charger, scene), false);
const skirmisher = makeEnemy({ profile: "agile", behavior: "skirmisher" });
skirmisher.skirmisherAI = { phase: "lunge" };
assert.equal(updateEnvironmentalTacticalAI(skirmisher, scene), false);
const burstEnemy = makeEnemy({ profile: "ranged", state: "burst" });
assert.equal(updateEnvironmentalTacticalAI(burstEnemy, scene), false);

// Expired hazards release the AI back to its normal behaviour.
instance.runtimeData.hazard = null;
const recoveredEnemy = makeEnemy();
recoveredEnemy.environmentalTacticalState = { target: { x: 600, y: 340 }, replanAt: 9999 };
assert.equal(updateEnvironmentalTacticalAI(recoveredEnemy, scene), false);
assert.equal(recoveredEnemy.environmentalTacticalState, null);

// Explicit disable overrides a role profile and leaves legacy movement untouched.
const disabledEnemy = makeEnemy({ profile: "ranged" });
disabledEnemy.environmentalTacticsConfig = { enabled: false };
instance.runtimeData.hazard = { kind: "contact", damage: 3, cooldownMs: 850, affects: ["enemy"] };
assert.equal(updateEnvironmentalTacticalAI(disabledEnemy, scene), false);

// The actual EnemyManager update loop invokes environmental awareness before
// each archetype's ordinary movement/attack controller.
const { updateEnemies } = await import("../../src/managers/EnemyManager.js");
const managedEnemy = makeEnemy();
managedEnemy.sprite.enemy = managedEnemy;
const managerEnvironment = makeEnvironment();
const managerScene = {
  game: { loop: { delta: 16.67 } },
  time: { now: 250 },
  enemies: { getChildren: () => [managedEnemy.sprite] },
  roomManager: {
    isEncounterActive: true,
    currentRoomData: room,
    roomEnvironment: managerEnvironment.environment,
  },
};
updateEnemies(managerScene);
assert.ok(managedEnemy.environmentalTacticalState?.target,
  "EnemyManager should route living enemy movement through Environmental Tactical AI when a hazard is nearby");

console.log("environmental-tactical-ai.test.js: hazard discovery, role-sensitive avoidance, safe spawn checks, committed attacks, expired hazards, opt-out configuration and EnemyManager integration passed");
