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
  add(children) {
    this.list.push(...(Array.isArray(children) ? children : [children]));
    return this;
  }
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

let testEntries = [];
let selectedActorState = null;
let actorBehaviorSet = null;
let actorHealthSet = null;
let actorBehaviorAllSet = null;
let actorHealthAllSet = null;
let spawnArgs = null;
const inputHandlers = new Map();
const hudScene = {
  input: {
    on(event, handler) { inputHandlers.set(event, handler); },
    off(event, handler) { if (inputHandlers.get(event) === handler) inputHandlers.delete(event); },
  },
  scale: { width: 1400, height: 900 },
  gameScene: {
    player: { activeWeapon: null },
    trainingDummyManager: {
      defaultHealthMode: "infinite",
      defaultMaxHealth: 1000,
      defaultShowDamageNumbers: true,
      currentProfile: { label: "Unarmored" },
      getDummies: () => [],
    },
    statusEffectSystem: { getActiveEffects: () => [] },
    testLabSpawnManager: {
      getEnemyTypes: () => [{ id: "blue", label: "Blue / Standard" }],
      getObstacleTypes: () => [{ id: "wooden_barricade", label: "Wooden Barricade" }],
      getEntries: () => testEntries,
      getActorControlState: id => {
        const entry = testEntries.find(candidate => candidate.id === id);
        return entry ? { ...entry } : (selectedActorState?.id === id ? selectedActorState : null);
      },
      setActorBehaviorMode: (id, mode) => { actorBehaviorSet = { id, mode }; const entry = testEntries.find(candidate => candidate.id === id); if (entry) entry.behaviorMode = mode; if (selectedActorState?.id === id) selectedActorState.behaviorMode = mode; return { ok: true }; },
      setActorHealthMode: (id, mode) => { actorHealthSet = { id, mode }; const entry = testEntries.find(candidate => candidate.id === id); if (entry) entry.healthMode = mode; if (selectedActorState?.id === id) selectedActorState.healthMode = mode; return { ok: true }; },
      setActorBehaviorModeAll: mode => { actorBehaviorAllSet = mode; testEntries.filter(entry => entry.kind === "enemy" || entry.kind === "boss").forEach(entry => { entry.behaviorMode = mode; }); return { ok: true, count: testEntries.filter(entry => entry.kind === "enemy" || entry.kind === "boss").length }; },
      setActorHealthModeAll: mode => { actorHealthAllSet = mode; testEntries.filter(entry => entry.kind === "enemy" || entry.kind === "boss").forEach(entry => { entry.healthMode = mode; }); return { ok: true, count: testEntries.filter(entry => entry.kind === "enemy" || entry.kind === "boss").length }; },
      spawn: (...args) => { spawnArgs = args; return { ok: false, reason: "test capture" }; },
      removeAllActors: () => 0,
    },
  },
  add: {
    container: (_x, _y, children = []) => new FakeDisplayObject(children),
    rectangle: () => new FakeDisplayObject(),
    text: (_x, _y, text = "") => {
      const object = new FakeDisplayObject();
      object.textValue = String(text);
      return object;
    },
  },
};

const lab = {
  getLiveSummary: () => null,
  getAlwaysOnLiveSummary: () => ({ liveDps: 0, hitsLastSecond: 0, weaponNames: [] }),
  getReports: () => [],
};

const panel = new WeaponTestingLabPanel(hudScene, lab);

assert.equal(panel.spawnContent.list.includes(panel.spawnButton), true,
  "spawn action belongs to the Spawn tab container instead of the HUD root");
assert.equal(panel.spawnContent.visible, false,
  "Spawn tab starts hidden while Weapons is the active tab");
assert.match(panel.spawnButton.list[1].textValue, /SHIFT\+B/,
  "spawn button advertises its keyboard shortcut");
assert.equal(panel.spawnBehaviorMode, "full-ai");
assert.equal(panel.spawnHealthMode, "normal");
panel.spawnBehaviorMode = "immobile-ai";
panel.spawnHealthMode = "immortal";
panel.spawnSelected();
assert.equal(spawnArgs[2].behaviorMode, "immobile-ai", "spawn action forwards preselected behavior mode");
assert.equal(spawnArgs[2].healthMode, "immortal", "spawn action forwards preselected health mode");

let spawnCalls = 0;
panel.spawnSelected = () => { spawnCalls += 1; };
assert.equal(panel.spawnSelectedFromHotkey(), false,
  "shortcut does nothing while the panel is closed");
assert.equal(spawnCalls, 0);

panel.open();
assert.equal(panel.container.visible, true);
assert.equal(panel.spawnSelectedFromHotkey(), false,
  "shortcut does nothing on the Weapons tab");
assert.equal(spawnCalls, 0);

panel.setActiveTab("spawn");
assert.equal(panel.spawnContent.visible, true,
  "Spawn tab becomes visible only after selecting it in the open panel");
assert.equal(panel.spawnSelectedFromHotkey(), true,
  "shortcut triggers the same selected-entity action while Spawn tab is open");
assert.equal(spawnCalls, 1);

// Exercise the real dropdown trigger: the Scene-level pointerdown may be
// delivered after the GameObject callback which opens the list. That same
// click must not immediately dismiss the newly opened dropdown.
const categoryTrigger = panel.spawnDropdownControls.category.button.list[0];
inputHandlers.get("pointerdown")?.({ x: panel.container.x + 32, y: panel.container.y + 130 });
categoryTrigger.handlers.pointerdown?.();
inputHandlers.get("pointerdown")?.({ x: panel.container.x + 32, y: panel.container.y + 130 });
assert.equal(panel.activeDropdownId, "category", "clicking a dropdown trigger opens and keeps its list open");
assert.ok(panel.dropdownOverlay.list.length > 0, "opening a dropdown creates its overlay");
inputHandlers.get("pointerdown")?.({ x: panel.container.x + 30, y: panel.container.y + 155 });
assert.ok(panel.dropdownOverlay.list.length > 0, "clicking within the dropdown does not close it");

// Opening a different dropdown replaces the old one and must survive the
// Scene-level pointerdown whether it is processed before or after the trigger.
const typeTrigger = panel.spawnDropdownControls.type.button.list[0];
inputHandlers.get("pointerdown")?.({ x: panel.container.x + 32, y: panel.container.y + 190 });
typeTrigger.handlers.pointerdown?.();
inputHandlers.get("pointerdown")?.({ x: panel.container.x + 32, y: panel.container.y + 190 });
assert.equal(panel.activeDropdownId, "type", "clicking another dropdown trigger opens the new list without dismissing it");
inputHandlers.get("pointerdown")?.({ x: panel.container.x + 500, y: panel.container.y + 500 });
assert.equal(panel.dropdownOverlay.list.length, 0, "clicking elsewhere closes the active dropdown");

panel.setActiveTab("weapons");
assert.equal(panel.spawnContent.visible, false,
  "Spawn action and controls hide when switching away from Spawn");
assert.equal(panel.spawnSelectedFromHotkey(), false);
assert.equal(spawnCalls, 1);

// Pre-spawn behavior/health choices are visible for enemies and hidden for obstacles.
panel.refreshSpawnTab();
assert.equal(panel.spawnDropdownControls.spawnBehavior.root.visible, true);
assert.equal(panel.spawnDropdownControls.spawnHealth.root.visible, true);

// Selected test actors expose behavior and health controls; obstacles do not.
testEntries = [
  { id: "test-enemy-1", kind: "enemy", label: "Blue / Standard", behaviorMode: "full-ai", healthMode: "normal" },
  { id: "test-enemy-2", kind: "enemy", label: "Ranged", behaviorMode: "stationary-attacker", healthMode: "immortal" },
];
selectedActorState = { id: "test-enemy-1", kind: "enemy", behaviorMode: "full-ai", healthMode: "normal" };
panel.selectedSpawnEntityId = "test-enemy-1";
panel.refreshSpawnTab();
assert.equal(panel.getActorBehaviorOptions().length, 4);
assert.equal(panel.getActorHealthOptions().length, 2);
panel.setSelectedActorBehavior("immobile-ai");
assert.deepEqual(actorBehaviorSet, { id: "test-enemy-1", mode: "immobile-ai" });
panel.setSelectedActorHealth("immortal");
assert.deepEqual(actorHealthSet, { id: "test-enemy-1", mode: "immortal" });
assert.match(panel.spawnDropdownControls.actorBehavior.button.list[1].textValue, /IMMOBILE AI/);
assert.match(panel.spawnDropdownControls.actorHealth.button.list[1].textValue, /IMMORTAL/);

const allOption = panel.getSelectableTestEntities()[0];
assert.match(allOption.label, /ALL ENEMIES/);
panel.selectedSpawnEntityId = allOption.value;
panel.refreshSpawnTab();
assert.equal(panel.getSelectedActorControlState().selectedCount, 2);
panel.setSelectedActorBehavior("passive-target");
assert.equal(actorBehaviorAllSet, "passive-target", "Select All applies behavior to every spawned actor");
panel.setSelectedActorHealth("immortal");
assert.equal(actorHealthAllSet, "immortal", "Select All applies health mode to every spawned actor");
assert.match(panel.spawnDropdownControls.selected.button.list[1].textValue, /ALL ENEMIES/);

testEntries = [{ id: "test-obstacle-1", kind: "obstacle", label: "Wooden Barricade" }];
panel.spawnCategory = "obstacle";
panel.selectedSpawnEntityId = "test-obstacle-1";
panel.refreshSpawnTab();
assert.equal(panel.getActorBehaviorOptions().length, 0, "actor controls are unavailable for environmental objects");
assert.equal(panel.getActorHealthOptions().length, 0, "health controls are unavailable for environmental objects");
assert.equal(panel.spawnDropdownControls.spawnBehavior.root.visible, false, "pre-spawn behavior selection is hidden for obstacle spawning");
assert.equal(panel.spawnDropdownControls.spawnHealth.root.visible, false, "pre-spawn health selection is hidden for obstacle spawning");

panel.close();
assert.equal(panel.container.visible, false,
  "the entire test-lab interface, including the spawn action, hides when closed");
assert.equal(panel.spawnSelectedFromHotkey(), false);
assert.equal(spawnCalls, 1);
panel.destroy();

console.log("test-lab-spawn-panel.test.js: pre-spawn behavior/health defaults, outside-click dropdown dismissal, all-enemy selection, group actor controls, Shift+B and scoped spawn-panel behavior passed");
