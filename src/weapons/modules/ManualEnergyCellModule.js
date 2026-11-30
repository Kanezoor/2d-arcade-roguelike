import WeaponModule from "./WeaponModule.js";

/** Replaces automatic energy recovery with a faster player-triggered cell swap. */
export default class ManualEnergyCellModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "manualEnergyCell";
    this.name = "Manual Energy Cell";
    this.description = "Laser weapons no longer recover energy automatically. Press R to swap an energy cell much faster.";
  }

  isCompatibleWith(weapon) {
    return Boolean(
      weapon?.weaponFamily === "laser" &&
      weapon?.supportsManualEnergyCell &&
      typeof weapon.setManualEnergyReload === "function"
    );
  }

  install() {
    this.weapon.setManualEnergyReload(true);
  }

  uninstall() {
    this.weapon.setManualEnergyReload(false);
  }
}
