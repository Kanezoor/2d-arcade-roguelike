import assert from "node:assert/strict";
import { DEVELOPER_HOTKEYS, dispatchDeveloperHotkey } from "../../src/input/DeveloperHotkeys.js";

let prevented = 0;
const calls = [];
const actions = {
  toggleWeaponTestingLab: () => calls.push("lab"),
  spawnTrainingDummy: () => calls.push("spawn"),
  clearTrainingDummies: () => calls.push("clear"),
  spawnSelectedTestEntity: () => calls.push("spawn-selected"),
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
assert.equal(dispatchDeveloperHotkey(event("KeyB"), actions), true);
assert.deepEqual(calls, ["lab", "spawn", "clear", "spawn-selected"]);
assert.equal(prevented, 4);

assert.equal(dispatchDeveloperHotkey(event("F3", { shiftKey: false }), actions), false);
assert.equal(dispatchDeveloperHotkey(event("F5", { shiftKey: false }), actions), false);
assert.equal(dispatchDeveloperHotkey(event("KeyN", { repeat: true }), actions), true);
assert.equal(dispatchDeveloperHotkey(event("KeyB", { repeat: true }), actions), true);
assert.deepEqual(calls, ["lab", "spawn", "clear", "spawn-selected"], "key repeat must not spawn extra entities");
assert.equal(dispatchDeveloperHotkey(event("KeyP"), actions), false, "the former Shift+P binding is no longer active");
assert.deepEqual(DEVELOPER_HOTKEYS, {
  TOGGLE_WEAPON_TESTING_LAB: "Shift+L",
  SPAWN_TRAINING_DUMMY: "Shift+N",
  CLEAR_TRAINING_DUMMIES: "Shift+M",
  SPAWN_SELECTED_TEST_ENTITY: "Shift+B",
});

console.log("developer-hotkeys.test.js: Shift+L/N/M/B dispatch, default browser keys untouched and key-repeat suppression passed");
