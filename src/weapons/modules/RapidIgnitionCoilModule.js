import WeaponModule from "./WeaponModule.js";

export default class RapidIgnitionCoilModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "rapidIgnitionCoil";
    this.name = "Rapid Ignition Coil";
    this.description = "Reduces Continuous Laser Rifle startup delay by 35%.";
  }

  isCompatibleWith(weapon) {
    return weapon?.id === "continuous_laser_rifle";
  }

  modifyContinuousStats(stats) {
    stats.startupDelayMs *= 0.65;
  }
}
