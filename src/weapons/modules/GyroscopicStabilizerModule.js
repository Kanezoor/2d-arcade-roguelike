import WeaponModule from "./WeaponModule.js";

export default class GyroscopicStabilizerModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "gyroscopicStabilizer";
    this.name = "Gyroscopic Stabilizer";
    this.description = "Increases laser barrel rotation speed by 35% while firing.";
  }

  isCompatibleWith(weapon) {
    return weapon?.weaponFamily === "laser";
  }

  modifyLaserHandlingStats(stats) {
    stats.aimRotationDegPerSecond *= 1.35;
  }
}
