import WeaponModule from "./WeaponModule.js";

const DAMAGE_FIELDS = [
  "damage", "damageMin", "damageMax", "damagePerTick",
  "assemblyRayDamage", "innerFocusedDamage", "focusedDamagePerTick",
];

/** General laser-family module: improves every damage phase, not just the final beam. */
export default class LaserDamageAmplifierModule extends WeaponModule {
  constructor(weapon) {
    super(weapon);
    this.id = "laserDamageAmplifier";
    this.name = "Laser Damage Amplifier";
    this.description = "Increases damage across every laser firing stage by 12%.";
  }

  isCompatibleWith(weapon) {
    return weapon?.weaponFamily === "laser";
  }

  modifyLaserFamilyStats(stats) {
    for (const field of DAMAGE_FIELDS) {
      if (Number.isFinite(stats[field])) stats[field] *= 1.12;
    }
  }
}
