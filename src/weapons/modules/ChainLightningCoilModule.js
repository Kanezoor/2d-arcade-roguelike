import WeaponModule from "./WeaponModule.js";

export default class ChainLightningCoilModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "chainLightningCoil";
    this.name = "Chain Lightning Coil";
    this.description = "Adds a chance to shock a target, briefly interrupting it and arcing electricity to nearby hostiles. Compatible with laser weapons.";
  }

  isCompatibleWith(weapon) {
    return weapon?.weaponFamily === "laser";
  }

  getStatusEffects() {
    return [{ id: "shock", chance: 0.08, stacks: 1 }];
  }
}
