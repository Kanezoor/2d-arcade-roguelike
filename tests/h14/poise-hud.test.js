import assert from "node:assert/strict";
import { createUI, drawUI } from "../../src/ui.js";
import { installPhaserStubs } from "./test-support.js";

installPhaserStubs();

function createFakeGraphics() {
  return {
    commands: [],
    clear() { this.commands.length = 0; return this; },
    setScrollFactor() { return this; },
    setDepth() { return this; },
    fillStyle(...args) { this.commands.push({ op: "fillStyle", args }); return this; },
    fillRect(...args) { this.commands.push({ op: "fillRect", args }); return this; },
    lineStyle(...args) { this.commands.push({ op: "lineStyle", args }); return this; },
    strokeRect(...args) { this.commands.push({ op: "strokeRect", args }); return this; },
  };
}

function createFakeText(x, y, value, style) {
  return {
    x, y, value, style, visible: true,
    setPosition(nextX, nextY) { this.x = nextX; this.y = nextY; return this; },
    setText(nextValue) { this.value = nextValue; return this; },
    setColor(color) { this.color = color; return this; },
    setOrigin() { return this; },
    setScrollFactor() { return this; },
    setDepth() { return this; },
    setVisible(value) { this.visible = value; return this; },
  };
}

const hudGraphics = createFakeGraphics();
const hudScene = {
  scale: { width: 1280, height: 720 },
  add: {
    graphics: () => hudGraphics,
    text: (x, y, value, style) => createFakeText(x, y, value, style),
  },
};
createUI(hudScene);

const elite = {
  isDead: false,
  hasPoise: true,
  health: 11,
  maxHealth: 11,
  poise: 3,
  maxPoise: 7,
  isPoiseBroken: false,
  healthBarMode: "on-damage",
  healthBarVisibleUntil: 2000,
};
const eliteSprite = { active: true, x: 200, y: 300, width: 40, height: 40, enemy: elite };
const ordinary = { isDead: false, hasPoise: false, health: 3, maxHealth: 3, healthBarMode: "on-damage", healthBarVisibleUntil: 0 };
const ordinarySprite = { active: true, x: 280, y: 300, width: 30, height: 30, enemy: ordinary };
const persistentHealthBarEnemy = {
  isDead: false, hasPoise: false, health: 6, maxHealth: 12,
  healthBarMode: "always", healthBarVisibleUntil: 0,
};
const persistentHealthBarSprite = {
  active: true, x: 360, y: 320, width: 50, height: 50, enemy: persistentHealthBarEnemy,
};
const enemyGraphics = createFakeGraphics();
const boss = {
  isDead: false,
  hasPoise: true,
  health: 65,
  maxHealth: 100,
  poise: 35,
  maxPoise: 100,
  isPoiseBroken: false,
  displayName: "Test Warden",
  sprite: { active: true },
};
const gameScene = {
  player: { health: 80, maxHealth: 100, lastDamageTime: 0, damageCooldown: 250, activeWeapon: null },
  time: { now: 500 },
  score: 15,
  roomManager: { boss },
  enemies: { getChildren: () => [eliteSprite, ordinarySprite, persistentHealthBarSprite] },
  enemyHpGraphics: enemyGraphics,
};

drawUI(gameScene, hudScene);
assert.equal(hudScene.bossTitleText.visible, true);
assert.equal(hudScene.bossPoiseText.visible, true);
assert.equal(hudScene.bossPoiseText.value, "POISE");
assert.equal(hudScene.bossTitleText.value, "Test Warden");
assert.equal(hudScene.bossHealthText.value, "65 / 100");
assert.ok(hudGraphics.commands.some(command => command.op === "fillRect" && command.args[1] === 22 && command.args[3] === 14),
  "boss health bar is rendered in screen space at the top of the display");
assert.ok(hudGraphics.commands.some(command => command.op === "fillRect" && command.args[1] === 47 && command.args[3] === 5),
  "boss Poise bar is separate from boss health");
assert.ok(enemyGraphics.commands.some(command => command.op === "fillRect" && command.args[1] === 272 && command.args[3] === 4),
  "recently damaged elite shows its temporary world-space health bar");
assert.ok(enemyGraphics.commands.some(command => command.op === "fillRect" && command.args[1] === 278 && command.args[3] === 3),
  "elite Poise bar is positioned below its temporary health bar");
assert.equal(enemyGraphics.commands.some(command => command.op === "fillRect" && command.args[0] > 260 && command.args[0] < 300 && command.args[3] === 4), false,
  "untouched ordinary enemy has no persistent health bar");
assert.ok(enemyGraphics.commands.some(command => command.op === "fillRect" && command.args[1] === 287 && command.args[3] === 5),
  "an explicitly configured serious enemy can retain a persistent health bar");

// The current health fill must reflect the actual enemy object health ratio.
elite.health = 5;
drawUI(gameScene, hudScene);
const eliteHealthFill = enemyGraphics.commands.find(command => command.op === "fillRect" && Math.abs(command.args[0] - (200 - 40 * 0.88 / 2)) < 0.01 && command.args[1] === 272 && command.args[3] === 4 && command.args[2] < 35.2);
assert.ok(eliteHealthFill, "enemy health fill decreases with the enemy's current HP");

// After its brief damage-feedback window, an ordinary enemy bar hides again.
gameScene.time.now = 2100;
drawUI(gameScene, hudScene);
assert.equal(enemyGraphics.commands.some(command => command.op === "fillRect" && command.args[1] === 272 && command.args[3] === 4), false,
  "temporary enemy health bars hide after the feedback window expires");

boss.isDead = true;
drawUI(gameScene, hudScene);
assert.equal(hudScene.bossTitleText.visible, false, "boss UI hides after boss defeat");
assert.equal(hudScene.bossPoiseText.visible, false, "boss Poise UI hides after boss defeat");
assert.equal(hudScene.bossHealthText.visible, false, "boss numeric health label hides after boss defeat");

boss.isDead = false;
boss.hasPoise = false;
drawUI(gameScene, hudScene);
assert.equal(hudScene.bossTitleText.visible, true, "boss health UI remains available without Poise");
assert.equal(hudScene.bossPoiseText.visible, false, "Poise label hides when a boss explicitly opts out");

console.log("poise-hud.test.js: boss screen-space health/Poise bars, elite world-space bars, ordinary-enemy opt-out and defeat visibility passed");
