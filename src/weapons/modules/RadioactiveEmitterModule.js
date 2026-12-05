import WeaponModule from "./WeaponModule.js";

export default class RadioactiveEmitterModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "radioactiveEmitter";
    this.name = "Radioactive Emitter";
    this.description = "Adds a chance to irradiate targets with lingering radiation damage. Compatible with laser weapons.";
  }

  isCompatibleWith(weapon) {
    return weapon?.weaponFamily === "laser";
  }

  getStatusEffects() {
    return [{ id: "radiation", chance: 0.14, stacks: 1 }];
  }
}
