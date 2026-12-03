import WeaponModule from "./WeaponModule.js";

/** General laser-family module: extends the effective reach of all laser beams. */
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
