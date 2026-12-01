import WeaponModule from "./WeaponModule.js";

export default class DivergentEmitterModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "divergentEmitters";
    this.name = "Divergent Emitters";
    this.description = "Widens the four initial rays for broader room coverage, but takes longer to fully converge.";
  }

  isCompatibleWith(weapon) {
    return weapon?.id === "convergent_laser_cannon";
  }

  modifyConvergentStats(stats) {
    stats.innerSpreadAngleDeg += 3;
    stats.outerSpreadAngleDeg += 9;
    stats.innerConvergenceMs += 180;
    stats.outerConvergenceMs += 520;
  }
}
