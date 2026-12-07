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
};
const eliteSprite = { active: true, x: 200, y: 300, width: 40, height: 40, enemy: elite };
const ordinary = { isDead: false, hasPoise: false, health: 3, maxHealth: 3 };
const ordinarySprite = { active: true, x: 280, y: 300, width: 30, height: 30, enemy: ordinary };
const enemyGraphics = createFakeGraphics();
const boss = {
  isDead: false,
  hasPoise: true,
  health: 65,
  maxHealth: 100,
  poise: 35,
  maxPoise: 100,
  isPoiseBroken: false,
  sprite: { active: true },
};
const gameScene = {
  player: { health: 80, maxHealth: 100, lastDamageTime: 0, damageCooldown: 250, activeWeapon: null },
  time: { now: 500 },
  score: 15,
  roomManager: { boss },
  enemies: { getChildren: () => [eliteSprite, ordinarySprite] },
  enemyHpGraphics: enemyGraphics,
};

drawUI(gameScene, hudScene);
assert.equal(hudScene.bossTitleText.visible, true);
assert.equal(hudScene.bossPoiseText.visible, true);
assert.equal(hudScene.bossTitleText.value, "BOSS");
assert.equal(hudScene.bossPoiseText.value, "POISE");
assert.ok(hudGraphics.commands.some(command => command.op === "fillRect" && command.args[1] === 20 && command.args[3] === 12),
  "boss health bar is rendered in screen space");
assert.ok(hudGraphics.commands.some(command => command.op === "fillRect" && command.args[1] === 48 && command.args[3] === 5),
  "boss Poise bar is separate from boss health and stays above the player HP row");
assert.ok(enemyGraphics.commands.some(command => command.op === "fillRect" && command.args[1] === 272 && command.args[3] === 3),
  "opted-in elite receives a small world-space Poise bar");
assert.equal(enemyGraphics.commands.some(command => command.op === "fillRect" && command.args[0] > 260 && command.args[1] === 272 && command.args[3] === 3), false,
  "ordinary enemy does not receive a Poise bar");

boss.isDead = true;
drawUI(gameScene, hudScene);
assert.equal(hudScene.bossTitleText.visible, false, "boss UI hides after boss defeat");
assert.equal(hudScene.bossPoiseText.visible, false, "boss Poise UI hides after boss defeat");

boss.isDead = false;
boss.hasPoise = false;
drawUI(gameScene, hudScene);
assert.equal(hudScene.bossTitleText.visible, true, "boss health UI remains available without Poise");
assert.equal(hudScene.bossPoiseText.visible, false, "Poise label hides when a boss explicitly opts out");

console.log("poise-hud.test.js: boss screen-space health/Poise bars, elite world-space bars, ordinary-enemy opt-out and defeat visibility passed");
