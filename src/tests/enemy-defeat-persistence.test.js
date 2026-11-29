import assert from "node:assert/strict";
import Enemy from "../entities/Enemy.js";

const defeated = [];
const roomState = { recordDefeatedEnemy(id) { defeated.push(id); } };
const sprite = {
  x: 120, y: 140, active: true,
  setVelocity() {},
  destroy() { this.active = false; },
};
const scene = {
  add: { rectangle() { return { destroy() {} }; } },
  tweens: { add() {} },
  player: { gainExperience() {} },
  score: 0,
  roomManager: {
    currentRoomId: "room-persist",
    floor: { getRoomState(id) { assert.equal(id, "room-persist"); return roomState; } },
  },
};
globalThis.Phaser = { Math: { FloatBetween: (min, max) => (min + max) / 2 } };
const enemy = new Enemy(sprite, {
  id: "room-persist:enemy-01", health: 1, speed: 1, damage: 1, score: 5,
  xp: 1, color: 0xffffff, knockbackResistance: 0,
}, scene);
enemy.takeDamage({ baseDamage: 2, knockbackStrength: 0, hitX: 120, hitY: 140 });
assert.deepEqual(defeated, ["room-persist:enemy-01"], "enemy death must persist its stable room enemy id");
assert.equal(scene.score, 5);
assert.equal(enemy.isDead, true);
// Duplicate collision callbacks must not award another defeat record.
enemy.takeDamage({ baseDamage: 2, knockbackStrength: 0 });
assert.deepEqual(defeated, ["room-persist:enemy-01"]);
console.log("Enemy defeat persistence tests passed (stable id recorded once on death).");
