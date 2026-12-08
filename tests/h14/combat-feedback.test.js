import assert from "node:assert/strict";
import DamageContext from "../../src/combat/DamageContext.js";
import DamageSystem from "../../src/combat/DamageSystem.js";
import FloatingDamageNumberSystem from "../../src/combat/feedback/FloatingDamageNumberSystem.js";

function createFakeText(x, y, value, style) {
  return {
    x, y, value, style, visible: true, active: true, alpha: 1, scaleX: 1, scaleY: 1,
    setText(next) { this.value = next; return this; },
    setFontSize(next) { this.fontSize = next; return this; },
    setColor(next) { this.color = next; return this; },
    setOrigin(xValue, yValue) { this.origin = [xValue, yValue]; return this; },
    setPosition(nextX, nextY) { this.x = nextX; this.y = nextY; return this; },
    setAlpha(next) { this.alpha = next; return this; },
    setScale(nextX, nextY = nextX) { this.scaleX = nextX; this.scaleY = nextY; return this; },
    setVisible(next) { this.visible = next; return this; },
    setActive(next) { this.active = next; return this; },
    setDepth(next) { this.depth = next; return this; },
    setStyle(next) { this.style = { ...this.style, ...next }; return this; },
    destroy() { this.destroyed = true; this.active = false; this.visible = false; },
  };
}

const tweenConfigs = [];
const delayedCalls = [];
const scene = {
  time: {
    now: 100,
    delayedCall(delay, callback) {
      const event = { delay, callback, removed: false, remove() { this.removed = true; } };
      delayedCalls.push(event);
      return event;
    },
  },
  add: { text: (x, y, value, style) => createFakeText(x, y, value, style) },
  tweens: {
    add(config) { tweenConfigs.push(config); return config; },
    killTweensOf() {},
  },
};
const feedback = new FloatingDamageNumberSystem(scene, { random: () => 0.5 });
scene.combatFeedbackSystem = feedback;

const target = {
  health: 100,
  maxHealth: 100,
  damageDefense: { resistances: { fire: 0.5 } },
  isDead: false,
  scene,
  healthBarMode: "on-damage",
  sprite: { x: 220, y: 180, width: 48, height: 52, displayWidth: 48, displayHeight: 52, active: true },
  takeDamage(context) {
    this.health = Math.max(0, this.health - context.finalDamage);
    if (this.health <= 0) this.isDead = true;
    return true;
  },
};
target.sprite.enemy = target;

const weapon = { scene, stats: {} };
const directHybrid = new DamageContext({
  source: { team: "player" },
  weapon,
  target,
  baseDamage: 40,
  damageComponents: [
    { type: "kinetic", baseDamage: 20 },
    { type: "fire", baseDamage: 20 },
  ],
  hitX: 225,
  hitY: 183,
});
DamageSystem.apply(directHybrid);
assert.equal(directHybrid.appliedDamage, 30, "hybrid damage reports actual post-resistance HP change");
assert.equal(target.health, 70);
assert.equal(target.healthBarVisibleUntil, 1750, "an accepted hit briefly reveals the ordinary enemy health bar");
assert.equal(feedback.active.size, 2, "hybrid damage creates a separate number for each resolved damage component");
const directEntries = [...feedback.active.values()];
assert.deepEqual(directEntries.map(entry => entry.text.value), ["20", "10"]);
assert.deepEqual(directEntries.map(entry => entry.side), [-1, -1], "direct weapon components appear on the left side");
assert.deepEqual(directEntries.map(entry => entry.targetColor), ["#ffffff", "#ff8738"]);
assert.ok(directEntries.every(entry => entry.text.x < target.sprite.x), "direct damage numbers are positioned to the enemy's left");
assert.ok(Math.abs(directEntries[0].text.x - directEntries[1].text.x) >= 12, "hybrid component numbers are spatially separated");
assert.ok(directEntries.every(entry => entry.text.alpha < 1 && entry.text.scaleX < 1), "numbers start small and translucent");
assert.ok(directEntries[0].text.fontSize >= 14 && directEntries[0].text.fontSize <= 30, "font size is scaled to target size");

const largeTarget = {
  health: 100, maxHealth: 100, isDead: false, scene,
  sprite: { x: 420, y: 180, width: 180, height: 150, displayWidth: 180, displayHeight: 150, active: true },
  takeDamage(context) { this.health -= context.finalDamage; return true; },
};
largeTarget.sprite.enemy = largeTarget;
feedback.showDamage(new DamageContext({ target: largeTarget, baseDamage: 10, type: "electric", isDamageOverTime: true }),
  { damageType: "electric", components: null }, 10);
const largeEntry = [...feedback.active.values()].at(-1);
assert.ok(largeEntry.text.fontSize > directEntries[0].text.fontSize, "large enemies receive proportionally larger damage numbers");
assert.ok(largeEntry.text.x > largeTarget.sprite.x, "secondary damage numbers are positioned to the enemy's right");

// Two quick shotgun pellet hits remain two distinct events; they are not aggregated.
const pelletOne = new DamageContext({ source: { team: "player" }, weapon, target, baseDamage: 4, type: "kinetic" });
const pelletTwo = new DamageContext({ source: { team: "player" }, weapon, target, baseDamage: 5, type: "kinetic" });
DamageSystem.apply(pelletOne);
DamageSystem.apply(pelletTwo);
assert.equal(feedback.active.size, 5, "rapid/shotgun hits create an individual floating number per hit");
assert.equal([...feedback.active.values()].filter(entry => entry.text.value === "4").length, 1);
assert.equal([...feedback.active.values()].filter(entry => entry.text.value === "5").length, 1);
const pelletEntries = [...feedback.active.values()].filter(entry => ["4", "5"].includes(entry.text.value));
assert.notEqual(pelletEntries[0].text.x, pelletEntries[1].text.x,
  "consecutive shotgun pellets are deliberately fanned to different positions even when random jitter matches");

const dot = new DamageContext({
  source: { team: "player" },
  weapon,
  target,
  baseDamage: 2.4,
  type: "corrosion",
  isDamageOverTime: true,
  tags: ["status-effect", "damage-over-time", "corrosion"],
});
DamageSystem.apply(dot);
const dotEntry = [...feedback.active.values()].at(-1);
assert.equal(dotEntry.text.value, "2");
assert.equal(dotEntry.side, 1, "DoT/secondary damage appears to the enemy's right");
assert.equal(dotEntry.targetColor, "#83e16b", "corrosion uses the elemental damage color");

const activeBeforeImmuneHit = feedback.active.size;
const immuneTarget = {
  health: 100,
  maxHealth: 100,
  damageDefense: { immunities: ["electric"] },
  scene,
  sprite: { active: true, x: 100, y: 100, width: 30, height: 30 },
  takeDamage(context) { this.health -= context.finalDamage; return true; },
};
immuneTarget.sprite.enemy = immuneTarget;
DamageSystem.apply(new DamageContext({ target: immuneTarget, baseDamage: 12, type: "electric", weapon }));
assert.equal(feedback.active.size, activeBeforeImmuneHit, "fully mitigated hits do not create damage numbers");


// A lethal enemy hit destroys its Phaser sprite synchronously inside takeDamage.
// Damage feedback must use the transform captured before that destruction.
const deathTarget = {
  health: 5,
  maxHealth: 5,
  isDead: false,
  scene,
  takeDamage(context) {
    this.health = Math.max(0, this.health - context.finalDamage);
    if (this.health <= 0) {
      this.isDead = true;
      this.sprite.destroy();
    }
    return true;
  },
};
const deathSprite = {
  active: true,
  x: 640,
  y: 240,
  width: 62,
  height: 54,
  destroyed: false,
  enemy: deathTarget,
  destroy() { this.active = false; this.destroyed = true; },
};
Object.defineProperties(deathSprite, {
  displayWidth: { get() { if (this.destroyed) throw new Error("destroyed sprite displayWidth was queried"); return 62; } },
  displayHeight: { get() { if (this.destroyed) throw new Error("destroyed sprite displayHeight was queried"); return 54; } },
  x: { get() { if (this.destroyed) throw new Error("destroyed sprite x was queried"); return this._x; }, set(value) { this._x = value; } },
  y: { get() { if (this.destroyed) throw new Error("destroyed sprite y was queried"); return this._y; }, set(value) { this._y = value; } },
});
deathSprite.x = 640;
deathSprite.y = 240;
deathTarget.sprite = deathSprite;
const deathNumberCount = feedback.active.size;
const lethalResult = DamageSystem.apply(new DamageContext({ source: { team: "player" }, weapon, target: deathTarget, baseDamage: 20, type: "kinetic" }));
assert.equal(lethalResult, true);
assert.equal(deathTarget.isDead, true);
assert.equal(feedback.active.size, deathNumberCount + 1, "the lethal hit still creates a number at the pre-destruction position");
const lethalNumber = [...feedback.active.values()].at(-1);
assert.ok(Number.isFinite(lethalNumber.text.x) && Number.isFinite(lethalNumber.text.y), "lethal-hit number has a valid world position");

// Training dummies can opt into the same floating feedback and be toggled off.
const dummyTarget = {
  isTrainingDummy: true,
  showDamageNumbers: true,
  health: Infinity,
  scene,
  takeDamage(context) { return { applied: true, appliedDamage: context.finalDamage }; },
  sprite: { active: true, x: 520, y: 330, width: 54, height: 54, displayWidth: 54, displayHeight: 54 },
};
dummyTarget.sprite.trainingDummy = dummyTarget;
const beforeDummyHit = feedback.active.size;
DamageSystem.apply(new DamageContext({ target: dummyTarget, weapon, baseDamage: 17, type: "kinetic" }));
assert.equal(feedback.active.size, beforeDummyHit + 1, "enabled training dummies display floating damage numbers");
assert.ok([...feedback.active.values()].at(-1).text.y < dummyTarget.sprite.y - 60,
  "dummy damage numbers appear above its own name/health label");
dummyTarget.showDamageNumbers = false;
const afterDisabledDummy = feedback.active.size;
DamageSystem.apply(new DamageContext({ target: dummyTarget, weapon, baseDamage: 9, type: "electric" }));
assert.equal(feedback.active.size, afterDisabledDummy, "disabled dummy damage numbers stay hidden");

// Complete the staged animation to verify it fades/recycles cleanly.
const activeBeforeAnimation = feedback.active.size;
const firstPop = tweenConfigs[0];
firstPop.onUpdate({ progress: 1 });
firstPop.onComplete();
const settleTween = tweenConfigs.at(-1);
settleTween.onComplete();
const delayed = delayedCalls.at(-1);
assert.equal(delayed.delay, 135);
delayed.callback();
const fadeTween = tweenConfigs.at(-1);
fadeTween.onUpdate({ progress: 1 });
fadeTween.onComplete();
assert.equal(feedback.active.size, activeBeforeAnimation - 1, "completed animation recycles its text object");
assert.ok(feedback.pool.length >= 1, "recycled numbers are retained in the object pool");

feedback.destroy();
console.log("combat-feedback.test.js: hybrid component colors, individual rapid/pellet numbers, direct/secondary positioning, target-scaled animation, zero-damage filtering and object pooling passed");
