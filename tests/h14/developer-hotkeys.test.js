import assert from "node:assert/strict";
import { DEVELOPER_HOTKEYS, dispatchDeveloperHotkey } from "../../src/input/DeveloperHotkeys.js";

let prevented = 0;
const calls = [];
const actions = {
  toggleWeaponTestingLab: () => calls.push("lab"),
  spawnTrainingDummy: () => calls.push("spawn"),
  clearTrainingDummies: () => calls.push("clear"),
};
const event = (code, options = {}) => ({
  code,
  key: code.replace("Key", "").toLowerCase(),
  shiftKey: true,
  repeat: false,
  preventDefault() { prevented += 1; },
  ...options,
});

assert.equal(dispatchDeveloperHotkey(event("KeyL"), actions), true);
assert.equal(dispatchDeveloperHotkey(event("KeyN"), actions), true);
assert.equal(dispatchDeveloperHotkey(event("KeyM"), actions), true);
assert.deepEqual(calls, ["lab", "spawn", "clear"]);
assert.equal(prevented, 3);

assert.equal(dispatchDeveloperHotkey(event("F3", { shiftKey: false }), actions), false);
assert.equal(dispatchDeveloperHotkey(event("F5", { shiftKey: false }), actions), false);
assert.equal(dispatchDeveloperHotkey(event("KeyN", { repeat: true }), actions), true);
assert.deepEqual(calls, ["lab", "spawn", "clear"], "key repeat must not spawn extra dummies");
assert.deepEqual(DEVELOPER_HOTKEYS, {
  TOGGLE_WEAPON_TESTING_LAB: "Shift+L",
  SPAWN_TRAINING_DUMMY: "Shift+N",
  CLEAR_TRAINING_DUMMIES: "Shift+M",
});

console.log("developer-hotkeys.test.js: Shift+L/N/M dispatch, default browser keys untouched and key-repeat suppression passed");
