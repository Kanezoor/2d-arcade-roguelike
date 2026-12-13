export const DEVELOPER_HOTKEYS = Object.freeze({
  TOGGLE_WEAPON_TESTING_LAB: "Shift+L",
  SPAWN_TRAINING_DUMMY: "Shift+N",
  CLEAR_TRAINING_DUMMIES: "Shift+M",
  SPAWN_SELECTED_TEST_ENTITY: "Shift+B",
});

/** Dispatch the developer shortcuts without taking over browser function keys. */
export function dispatchDeveloperHotkey(event, actions = {}) {
  if (!event?.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
  const code = typeof event.code === "string" ? event.code.toLowerCase() : "";
  const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
  const normalized = code || key;
  let action = null;

  switch (normalized) {
    case "keyl":
    case "l":
      action = actions.toggleWeaponTestingLab;
      break;
    case "keyn":
    case "n":
      action = actions.spawnTrainingDummy;
      break;
    case "keym":
    case "m":
      action = actions.clearTrainingDummies;
      break;
    case "keyb":
    case "b":
      action = actions.spawnSelectedTestEntity;
      break;
    default:
      return false;
  }

  if (typeof action !== "function") return false;
  event.preventDefault?.();
  if (event.repeat) return true;
  action();
  return true;
}
