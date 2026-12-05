import WeaponModule from "./WeaponModule.js";

export default class IncendiaryRoundsModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "incendiaryRounds";
    this.name = "Incendiary Rounds";
    this.description = "Adds a chance to ignite enemies with recurring Burn damage. Compatible with ballistic weapons.";
  }

  isCompatibleWith(weapon) {
    return weapon?.weaponFamily === "ballistic";
  }

  getStatusEffects() {
    return [{ id: "burn", chance: 0.22, stacks: 1 }];
  }
}
