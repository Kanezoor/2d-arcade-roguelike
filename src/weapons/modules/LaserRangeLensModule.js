import WeaponModule from "./WeaponModule.js";

/** Deprecated legacy module. Retained only so existing weapon snapshots can be restored. */
export default class LaserRangeLensModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "laserRangeLens";
    this.name = "Laser Range Lens";
    this.description = "Increases effective laser range by 12%.";
  }

  isCompatibleWith(weapon) {
    return weapon?.weaponFamily === "laser";
  }

  modifyLaserFamilyStats(stats) {
    if (Number.isFinite(stats.range)) stats.range *= 1.12;
  }
}
