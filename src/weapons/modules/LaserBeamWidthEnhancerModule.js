import WeaponModule from "./WeaponModule.js";

export default class LaserBeamWidthEnhancerModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "laserBeamWidthEnhancer";
    this.name = "Beam Width Enhancer";
    this.description = "Increases the visual and collision width of laser beams by 25%.";
  }

  isCompatibleWith(weapon) {
    return weapon?.weaponFamily === "laser";
  }

  modifyLaserBeamStats(stats) {
    stats.beamWidthMultiplier *= 1.25;
  }
}
