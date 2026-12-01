import WeaponModule from "./WeaponModule.js";

export default class EnergyAmplifierModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "convergentEnergyAmplifier";
    this.name = "Convergent Energy Amplifier";
    this.description = "Increases assembly-ray and focused-beam damage by 20%, and increases beam thickness by 12%.";
  }

  isCompatibleWith(weapon) {
    return weapon?.id === "convergent_laser_cannon";
  }

  modifyConvergentStats(stats) {
    stats.assemblyRayDamage *= 1.2;
    stats.innerFocusedDamage *= 1.2;
    stats.focusedDamagePerTick *= 1.2;
    stats.beamWidthMultiplier *= 1.12;
  }
}
