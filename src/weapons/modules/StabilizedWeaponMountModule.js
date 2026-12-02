import WeaponModule from "./WeaponModule.js";

export default class StabilizedWeaponMountModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "stabilizedWeaponMount";
    this.name = "Stabilized Weapon Mount";
    this.description = "Reduces the movement penalty while actively using a laser.";
  }

  isCompatibleWith(weapon) {
    return weapon?.weaponFamily === "laser";
  }

  modifyLaserHandlingStats(stats) {
    stats.firingMovementMultiplier = Math.min(1, stats.firingMovementMultiplier + 0.08);
  }
}
