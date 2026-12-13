import assert from "node:assert/strict";
import WeaponTestingLabPanel from "../../src/weapons/testing/WeaponTestingLabPanel.js";

class FakeDisplayObject {
  constructor(children = []) {
    this.list = [...children];
    this.visible = true;
    this.alpha = 1;
    this.textValue = "";
    this.handlers = {};
  }
  add(children) { this.list.push(...(Array.isArray(children) ? children : [children])); return this; }
  setScrollFactor() { return this; }
  setDepth() { return this; }
  setOrigin() { return this; }
  setStrokeStyle() { return this; }
  setInteractive() { return this; }
  setAlpha(value) { this.alpha = value; return this; }
  setVisible(value) { this.visible = Boolean(value); return this; }
  setPosition(x, y) { this.x = x; this.y = y; return this; }
  setScale(x, y = x) { this.scaleX = x; this.scaleY = y; return this; }
  setFillStyle() { return this; }
  setText(value) { this.textValue = String(value); return this; }
  on(name, callback) { this.handlers[name] = callback; return this; }
  removeAll() { this.list.length = 0; return this; }
  destroy() { this.destroyed = true; return this; }
}

const inputHandlers = new Map();
const actors = [
  { id: "test-blue", kind: "enemy", label: "Blue", behaviorMode: "full-ai", healthMode: "normal", entity: { id: "blue" } },
  { id: "test-ranged", kind: "enemy", label: "Ranged", behaviorMode: "stationary-attacker", healthMode: "immortal", entity: { id: "ranged" } },
  { id: "test-boss", kind: "boss", label: "Boss", behaviorMode: "full-ai", healthMode: "normal", entity: { id: "boss" } },
  { id: "test-wood", kind: "obstacle", label: "Wooden Barricade", destroyed: false },
];
const applied = [];
const cleared = [];
const actorModes = [];
const statusSystem = {
  registry: { list: () => [
    { id: "burn", label: "Burn" },
    { id: "radiation", label: "Radiation" },
    { id: "corrosion", label: "Corrosion" },
    { id: "shock", label: "Shock" },
  ] },
  apply(target, effectId, context) {
    applied.push({ target, effectId, context });
    return { applied: true };
  },
  getActiveEffects(target) { return target.activeEffects ?? []; },
  clearTarget(target) { cleared.push(target); target.activeEffects = []; },
};

const hudScene = {
  input: {
    on(event, handler) { inputHandlers.set(event, handler); },
    off(event, handler) { if (inputHandlers.get(event) === handler) inputHandlers.delete(event); },
  },
  scale: { width: 1400, height: 1100 },
  gameScene: {
    player: { activeWeapon: null },
    trainingDummyManager: { getDummies: () => [], defaultHealthMode: "infinite", defaultMaxHealth: 1000, defaultShowDamageNumbers: true },
    statusEffectSystem: statusSystem,
    testLabSpawnManager: {
      getEnemyTypes: () => [{ id: "blue", label: "Blue" }],
      getObstacleTypes: () => [{ id: "wood", label: "Wooden Barricade" }],
      getEntries: () => actors,
      getActorControlState: id => actors.find(entry => entry.id === id) ?? null,
      setActorBehaviorMode(id, mode) { actorModes.push({ id, mode }); const entry = actors.find(item => item.id === id); if (entry) entry.behaviorMode = mode; return { ok: true }; },
      setActorHealthMode(id, mode) { const entry = actors.find(item => item.id === id); if (entry) entry.healthMode = mode; return { ok: true }; },
      setActorBehaviorModeAll(mode) { actors.filter(entry => entry.kind === "enemy" || entry.kind === "boss").forEach(entry => { entry.behaviorMode = mode; }); return { ok: true, count: 3 }; },
      setActorHealthModeAll(mode) { actors.filter(entry => entry.kind === "enemy" || entry.kind === "boss").forEach(entry => { entry.healthMode = mode; }); return { ok: true, count: 3 }; },
      getEntriesForTesting: () => actors,
      remove(id) { const index = actors.findIndex(entry => entry.id === id); if (index < 0) return false; actors.splice(index, 1); return true; },
      removeAll() { const count = actors.length; actors.splice(0, actors.length); return count; },
      spawn() { return { ok: false, reason: "not used" }; },
    },
  },
  add: {
    container: (_x, _y, children = []) => new FakeDisplayObject(children),
    rectangle: () => new FakeDisplayObject(),
    text: (_x, _y, text = "") => { const object = new FakeDisplayObject(); object.textValue = String(text); return object; },
  },
};
const lab = { getLiveSummary: () => null, getAlwaysOnLiveSummary: () => ({ liveDps: 0, hitsLastSecond: 0, weaponNames: [] }), getReports: () => [] };
const panel = new WeaponTestingLabPanel(hudScene, lab);
panel.open();
panel.setActiveTab("spawn");

// Turn on multi-selection: the current single selection carries forward.
panel.selectedSpawnEntityId = "test-blue";
panel.toggleMultiSelection();
assert.equal(panel.multiSelectEnabled, true);
assert.deepEqual([...panel.selectedSpawnEntityIds], ["test-blue"]);

// Add another enemy and an obstacle to the multi-selection.
assert.equal(panel.selectTestEntityOption("test-ranged"), true);
assert.equal(panel.selectTestEntityOption("test-wood"), true);
assert.deepEqual(new Set(panel.getSelectedTestEntityEntries().map(entry => entry.id)), new Set(["test-blue", "test-ranged", "test-wood"]));
assert.equal(panel.getSelectedActorEntries().length, 2, "batch actor operations exclude selected obstacles");

// ALL ENEMIES / BOSSES adds the remaining boss without removing the obstacle selection.
assert.equal(panel.selectTestEntityOption("__all_test_enemies__"), true);
assert.equal(panel.getSelectedActorEntries().length, 3);
assert.equal(panel.getSelectedTestEntityEntries().length, 4);

// The multi-select dropdown remains open after each toggle and reflects selected entries.
const selectedTrigger = panel.spawnDropdownControls.selected.button.list[0];
selectedTrigger.handlers.pointerdown?.();
assert.equal(panel.activeDropdownId, "selected");
assert.ok(panel.dropdownOverlay.list.length > 0);
const obstacleOption = panel.dropdownOverlay.list[6];
obstacleOption?.list?.[0]?.handlers?.pointerdown?.();
assert.equal(panel.activeDropdownId, "selected", "multi-select selection keeps the dropdown open");
assert.ok(panel.dropdownOverlay.list.length > 0, "dropdown is rebuilt with updated check marks");

// Applying a status affects all selected actors, not obstacles, and suppresses implicit Shock chaining.
panel.batchStatusEffectId = "shock";
panel.applyStatusToSelected();
assert.equal(applied.length, 3);
assert.ok(applied.every(entry => entry.effectId === "shock"));
assert.ok(applied.every(entry => entry.context.allowChain === false));
assert.ok(applied.every(entry => entry.context.metadata.origin === "combat-test-lab-batch"));
assert.match(panel.batchStatusResultText.textValue, /applied to 3\/3/);

// Clearing removes every active effect from each selected actor and leaves obstacle objects alone.
for (const entry of actors.filter(item => item.kind === "enemy" || item.kind === "boss")) entry.entity.activeEffects = [{ id: "burn" }, { id: "corrosion" }];
panel.clearStatusesFromSelected();
assert.equal(cleared.length, 3);
assert.ok(cleared.every(target => target.activeEffects.length === 0));
assert.match(panel.batchStatusResultText.textValue, /Cleared 6 active status effect/);

// Actor behavior/health controls can also be batch-applied to the selected actor subset.
panel.setSelectedActorBehavior("immobile-ai");
assert.equal(actorModes.length, 3);
assert.ok(actorModes.every(entry => entry.mode === "immobile-ai"));
panel.setSelectedActorHealth("immortal");
assert.ok(actors.filter(entry => entry.kind === "enemy" || entry.kind === "boss").every(entry => entry.healthMode === "immortal"));

// Disabling multi-selection preserves a usable single selection; cleanup clears group state.
panel.toggleMultiSelection();
assert.equal(panel.multiSelectEnabled, false);
panel.toggleMultiSelection();
assert.equal(panel.multiSelectEnabled, true);
assert.equal(panel.getSelectedTestEntityEntries().length, 3);
for (const entry of [...panel.getSelectedTestEntityEntries()]) hudScene.gameScene.testLabSpawnManager.remove(entry.id);
panel.refreshSpawnTab();
assert.equal(panel.getSelectedTestEntityEntries().length, 0);
panel.destroy();

console.log("test-lab-batch-tools.test.js: multi-selection, keep-open selector, all-enemy group toggle, batch status apply/clear, obstacle exclusion and group actor controls passed");
