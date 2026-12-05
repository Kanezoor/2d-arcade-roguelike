export const DEVELOPER_HOTKEYS = Object.freeze({
  TOGGLE_WEAPON_TESTING_LAB: "Shift+L",
  SPAWN_TRAINING_DUMMY: "Shift+N",
  CLEAR_TRAINING_DUMMIES: "Shift+M",
});

/** Dispatch the developer shortcuts without taking over browser function keys. */
export function dispatchDeveloperHotkey(event, actions = {}) {
  if (!event?.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
  const code = typeof event.code === "string" ? event.code.toLowerCase() : "";
  const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
  const normalized = code || key;
  const action = normalized === "keyl" || normalized === "l"
    ? actions.toggleWeaponTestingLab
    : normalized === "keyn" || normalized === "n"
      ? actions.spawnTrainingDummy
      : normalized === "keym" || normalized === "m"
        ? actions.clearTrainingDummies
        : null;
  if (!action) return false;

  event.preventDefault?.();
  if (event.repeat) return true;
  action();
  return true;
}
