import WeaponModule from "./WeaponModule.js";

export default class OuterFocusingLensModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "outerFocusingLens";
    this.name = "Outer Focusing Lens";
    this.description = "Reduces the time required for the two outer rays to complete the second convergence stage.";
  }

  isCompatibleWith(weapon) {
    return weapon?.id === "convergent_laser_cannon";
  }

  modifyConvergentStats(stats) {
    stats.outerConvergenceMs *= 0.78;
  }
}
