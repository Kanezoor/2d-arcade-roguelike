import WeaponModule from "./WeaponModule.js";

export default class InnerFocusingLensModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "innerFocusingLens";
    this.name = "Inner Focusing Lens";
    this.description = "Reduces the time required for the two inner rays to converge.";
  }

  isCompatibleWith(weapon) {
    return weapon?.id === "convergent_laser_cannon";
  }

  modifyConvergentStats(stats) {
    stats.innerConvergenceMs *= 0.72;
  }
}
