import assert from "node:assert/strict";
import EnemyBurnReactionSystem, {
  ENEMY_BURN_REACTION_PROFILES,
  resolveEnemyBurnReactionProfileId,
  resolveEnemyBurnReactionProfile,
} from "../../src/ai/EnemyBurnReactionSystem.js";
import StatusEffectSystem from "../../src/combat/statusEffects/StatusEffectSystem.js";
import { updateEnemies } from "../../src/managers/EnemyManager.js";

function makeTextObject() {
  return {
    setOrigin() { return this; },
    setDepth() { return this; },
    setText() { return this; },
    setPosition() { return this; },
    destroy() { this.destroyed = true; },
  };
}

function makeScene() {
  const scene = {
    time: { now: 0 },
    player: { sprite: { x: 360, y: 240 } },
    add: { text: () => makeTextObject() },
    roomManager: {
      isEncounterActive: true,
      currentRoomData: { id: "burn-test-room", width: 760, height: 560 },
      roomEnvironment: {
        isPositionClear: () => true,
        isPositionSafeFromHazards: () => true,
        getActiveHazards: () => [],
      },
    },
    game: { loop: { delta: 16 } },
    enemies: { getChildren: () => [] },
  };
  scene.statusEffectSystem = new StatusEffectSystem(scene);
  scene.enemyBurnReactionSystem = new EnemyBurnReactionSystem(scene);
  return scene;
}

function makeEnemy(scene, type, overrides = {}) {
  const sprite = {
    x: 120,
    y: 240,
    active: true,
    velocity: { x: 0, y: 0 },
    setVelocity(x, y) { this.velocity = { x, y }; },
  };
  const config = {
    id: `burn-${type}`,
    spawnPointId: `slot-${type}`,
    enemyType: type,
    burnReactionProfileId: resolveEnemyBurnReactionProfileId(type, null, Boolean(overrides.isSummoned)),
    burnReactionConfig: {},
    burnReactionCooldownUntil: 0,
    behavior: type === "blue" ? "chase" : type,
    state: "chase",
    speed: 2,
    health: 100,
    maxHealth: 100,
    isDead: false,
    isSummoned: false,
    statusEffectConfig: { enabled: true },
    activeStatusEffects: new Map(),
    takeDamage(context) {
      const damage = Number.isFinite(context.finalDamage) ? context.finalDamage : context.baseDamage;
      this.health = Math.max(0, this.health - damage);
      return true;
    },
    ...overrides,
  };
  const enemy = config;
  enemy.sprite = sprite;
  sprite.enemy = enemy;
  return enemy;
}

const mapping = {
  blue: "flee",
  ranged: "flee",
  summoner: "flee",
  skirmisher: "reposition",
  brute: "extinguish",
  guardian: "none",
  charger: "none",
};
for (const [type, expected] of Object.entries(mapping)) {
  assert.equal(resolveEnemyBurnReactionProfileId(type), expected, `${type} burn-reaction profile`);
}
assert.equal(resolveEnemyBurnReactionProfileId("blue", null, true), "none", "summoned minions do not perform separate burn reactions");
assert.equal(resolveEnemyBurnReactionProfileId("brute", "flee"), "flee", "explicit spawn override wins over the archetype default");
assert.equal(resolveEnemyBurnReactionProfile("unknown").mode, "none", "unknown profiles safely default to no reaction");
assert.ok(ENEMY_BURN_REACTION_PROFILES.flee.durationMs > 0);

// A fresh Burn application starts the role-specific response through the actual StatusEffectSystem hook.
{
  const scene = makeScene();
  const blue = makeEnemy(scene, "blue");
  scene.statusEffectSystem.apply(blue, { id: "burn" }, { source: "weapon" });
  assert.equal(blue.burnReactionState?.mode, "flee");
  assert.ok(blue.burnReactionState.target.x < blue.sprite.x, "basic organic enemy flees away from the player");
  const firstReaction = blue.burnReactionState;
  scene.statusEffectSystem.apply(blue, { id: "burn", stacks: 1 }, { source: "weapon" });
  assert.equal(blue.burnReactionState, firstReaction, "Burn reapplication stacks/refreshes without restarting the reaction");
  assert.equal(scene.enemyBurnReactionSystem.updateEnemy(blue), true);
  assert.ok(blue.sprite.velocity.x < 0, "fleeing reaction temporarily owns movement");
}

// Agile enemies sidestep rather than fleeing directly away from the player.
{
  const scene = makeScene();
  const skirmisher = makeEnemy(scene, "skirmisher");
  scene.statusEffectSystem.apply(skirmisher, "burn");
  assert.equal(skirmisher.burnReactionState?.mode, "reposition");
  assert.ok(Math.abs(skirmisher.burnReactionState.target.x - skirmisher.sprite.x) < 30,
    "with the player directly east, the agile reaction chooses a lateral reposition");
  assert.ok(Math.abs(skirmisher.burnReactionState.target.y - skirmisher.sprite.y) > 40);
}

// A Brute attempts to extinguish itself, continues taking Burn damage during the attempt,
// and removes one stack when the attempt completes rather than cleansing every stack.
{
  const scene = makeScene();
  const brute = makeEnemy(scene, "brute");
  scene.statusEffectSystem.apply(brute, { id: "burn" });
  // Model three legitimate intensity applications already accumulated before
  // the extinguish channel completes; this isolates the one-stack removal rule.
  brute.activeStatusEffects.get("burn").stacks = 3;
  assert.equal(brute.burnReactionState?.mode, "extinguish");
  assert.equal(brute.sprite.velocity.x, 0);
  const healthBefore = brute.health;
  scene.statusEffectSystem.update(1120);
  assert.ok(brute.health < healthBefore, "Burn DoT continues during the extinguish attempt");
  assert.equal(scene.enemyBurnReactionSystem.updateEnemy(brute), false);
  assert.equal(brute.activeStatusEffects.get("burn")?.stacks, 2,
    "successful extinguishing removes one stack while leaving two stacks active");
  assert.equal(brute.burnReactionState, null);
}

// The extinguish reaction has a cooldown and cannot be spammed by reapplying Burn.
{
  const scene = makeScene();
  const brute = makeEnemy(scene, "brute");
  scene.statusEffectSystem.apply(brute, "burn");
  scene.statusEffectSystem.remove(brute, "burn");
  brute.burnReactionState = null;
  scene.statusEffectSystem.apply(brute, "burn");
  assert.equal(brute.burnReactionState, null, "reaction cooldown prevents immediate re-trigger after a manual cleanse");
}

// Steadfast constructs, Chargers, bosses and summoned minions keep their normal behavior,
// while their existing Burn damage/status resistance rules remain in force.
{
  const scene = makeScene();
  const guardian = makeEnemy(scene, "guardian");
  const charger = makeEnemy(scene, "charger");
  const summoned = makeEnemy(scene, "blue", { isSummoned: true });
  const bossSprite = { x: 300, y: 240, active: true, boss: null, setVelocity() {} };
  const boss = makeEnemy(scene, "boss", { isBoss: true, sprite: bossSprite });
  bossSprite.boss = boss;
  for (const target of [guardian, charger, summoned, boss]) {
    scene.statusEffectSystem.apply(target, "burn");
    assert.ok(!target.burnReactionState);
    assert.ok(target.activeStatusEffects.has("burn"), "no behavioral reaction does not imply Burn immunity");
  }
}

// Committed attack windows are preserved rather than cancelled by the burning response.
{
  const scene = makeScene();
  const charger = makeEnemy(scene, "charger", { state: "charge" });
  const skirmisher = makeEnemy(scene, "skirmisher", { skirmisherAI: { phase: "lunge" } });
  const summoner = makeEnemy(scene, "summoner", { summonerAI: { phase: "windup" } });
  for (const enemy of [charger, skirmisher, summoner]) {
    scene.statusEffectSystem.apply(enemy, "burn");
    assert.ok(!enemy.burnReactionState, "committed attack suppresses the initial burn reaction");
  }
}

// Room/enemy manager runs the burning reaction before normal movement controllers.
{
  const scene = makeScene();
  const blue = makeEnemy(scene, "blue");
  scene.enemies.getChildren = () => [blue.sprite];
  updateEnemies(scene);
  // No reaction exists before Burn; applying Burn then running the actual manager takes ownership of movement.
  scene.statusEffectSystem.apply(blue, "burn");
  updateEnemies(scene);
  assert.ok(blue.sprite.velocity.x < 0, "EnemyManager integrates the burning flee response");
}

console.log("enemy-burning-reactions.test.js: archetype profiles, flee/reposition/extinguish reactions, one-stack extinguish, Burn DoT continuity, cooldowns, committed attacks, boss/construct/summon steadfast behavior and EnemyManager integration passed");
