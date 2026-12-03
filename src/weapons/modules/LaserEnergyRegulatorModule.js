import WeaponModule from "./WeaponModule.js";

/** General laser-family module: improves automatic recovery and manual cell swaps. */
export default class LaserEnergyRegulatorModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "laserEnergyRegulator";
    this.name = "Laser Energy Regulator";
    this.description = "Reduces automatic energy recovery time by 15% and manual cell-swap time by 12%.";
  }

  isCompatibleWith(weapon) {
    return weapon?.weaponFamily === "laser";
  }

  modifyLaserFamilyStats(stats) {
    if (Number.isFinite(stats.energyRechargeMs)) stats.energyRechargeMs *= 0.85;
    if (Number.isFinite(stats.manualEnergyReloadMs)) stats.manualEnergyReloadMs *= 0.88;
  }
}
