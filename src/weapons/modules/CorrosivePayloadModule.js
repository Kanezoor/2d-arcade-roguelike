import WeaponModule from "./WeaponModule.js";

export default class CorrosivePayloadModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "corrosivePayload";
    this.name = "Corrosive Payload";
    this.description = "Adds a chance to corrode enemies, dealing damage over time and weakening physical/explosive family armor. Compatible with ballistic weapons.";
  }

  isCompatibleWith(weapon) {
    return weapon?.weaponFamily === "ballistic";
  }

  getStatusEffects() {
    return [{ id: "corrosion", chance: 0.16, stacks: 1 }];
  }
}
