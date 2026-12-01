import WeaponModule from "./WeaponModule.js";

export default class RefractionArrayModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "refractionArray";
    this.name = "Prismatic Refraction Array";
    this.description = "Allows convergent laser rays to reflect from solid surfaces up to two times, retaining some damage after each bounce.";
  }

  isCompatibleWith(weapon) {
    return weapon?.id === "convergent_laser_cannon";
  }

  modifyConvergentStats(stats) {
    stats.maxReflections = Math.max(stats.maxReflections, 2);
    stats.refractionDamageRetention = Math.max(stats.refractionDamageRetention, 0.72);
  }
}
