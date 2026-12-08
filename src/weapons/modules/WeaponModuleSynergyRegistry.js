const DAMAGE_FIELDS = [
  "damage", "damageMin", "damageMax", "damagePerTick",
  "assemblyRayDamage", "innerFocusedDamage", "focusedDamagePerTick",
];

function multiplyFinite(stats, fields, multiplier) {
  for (const field of fields) {
    if (Number.isFinite(stats[field])) stats[field] *= multiplier;
  }
}

const SYNERGIES = Object.freeze([
  {
    id: "overpressureAperture",
    name: "Overpressure Aperture",
    description: "Laser Damage Amplifier + Beam Width Enhancer: increases damage and beam width beyond their individual bonuses.",
    requiredModules: ["laserDamageAmplifier", "laserBeamWidthEnhancer"],
    weaponFamilies: ["laser"],
    effects: {
      modifyLaserFamilyStats(stats) {
        multiplyFinite(stats, DAMAGE_FIELDS, 1.08);
      },
      modifyLaserBeamStats(stats) {
        stats.beamWidthMultiplier = (stats.beamWidthMultiplier ?? 1) * 1.08;
      },
    },
  },
  {
    id: "rapidCellCircuit",
    name: "Rapid Cell Circuit",
    description: "Laser Energy Regulator + Manual Energy Cell: further reduces energy recovery and manual cell-swap time.",
    requiredModules: ["laserEnergyRegulator", "manualEnergyCell"],
    weaponFamilies: ["laser"],
    effects: {
      modifyLaserFamilyStats(stats) {
        if (Number.isFinite(stats.energyRechargeMs)) stats.energyRechargeMs *= 0.90;
        if (Number.isFinite(stats.manualEnergyReloadMs)) stats.manualEnergyReloadMs *= 0.82;
      },
    },
  },
  {
    id: "dualStageHarmonics",
    name: "Dual-Stage Harmonics",
    description: "Inner + Outer Focusing Lenses: synchronizes both convergence stages and strengthens the focused beam.",
    requiredModules: ["innerFocusingLens", "outerFocusingLens"],
    weaponIds: ["convergent_laser_cannon"],
    effects: {
      modifyConvergentStats(stats) {
        stats.innerConvergenceMs *= 0.92;
        stats.outerConvergenceMs *= 0.92;
        if (Number.isFinite(stats.innerFocusedDamage)) stats.innerFocusedDamage *= 1.08;
        if (Number.isFinite(stats.focusedDamagePerTick)) stats.focusedDamagePerTick *= 1.08;
      },
    },
  },
  {
    id: "prismaticCascade",
    name: "Prismatic Cascade",
    description: "Divergent Emitters + Prismatic Refraction Array: unlocks one additional reflection and improves retained damage.",
    requiredModules: ["divergentEmitters", "refractionArray"],
    weaponIds: ["convergent_laser_cannon"],
    effects: {
      modifyConvergentStats(stats) {
        stats.maxReflections = Math.min(5, Math.max(0, Math.floor(stats.maxReflections ?? 0)) + 1);
        stats.refractionDamageRetention = Math.min(0.92, (stats.refractionDamageRetention ?? 0) + 0.08);
      },
    },
  },
  {
    id: "thermochemicalPayload",
    name: "Thermochemical Payload",
    description: "Incendiary Rounds + Corrosive Payload: improves the chance to establish both Burn and Corrosion on ballistic hits.",
    requiredModules: ["incendiaryRounds", "corrosivePayload"],
    weaponFamilies: ["ballistic"],
    effects: {
      modifyStatusEffects(statusEffects) {
        for (const effect of statusEffects) {
          if (["burn", "corrosion"].includes(effect?.id) && Number.isFinite(effect.chance)) {
            effect.chance = Math.min(1, effect.chance * 1.15);
          }
        }
      },
    },
  },
  {
    id: "ionCascade",
    name: "Ion Cascade",
    description: "Radioactive Emitter + Chain Lightning Coil: improves Radiation and Shock application on laser hits.",
    requiredModules: ["radioactiveEmitter", "chainLightningCoil"],
    weaponFamilies: ["laser"],
    effects: {
      modifyStatusEffects(statusEffects) {
        for (const effect of statusEffects) {
          if (["radiation", "shock"].includes(effect?.id)) {
            if (Number.isFinite(effect.chance)) effect.chance = Math.min(1, effect.chance * 1.15);
            if (effect.id === "shock" && Number.isFinite(effect.environmentalChance)) {
              effect.environmentalChance = Math.min(1, effect.environmentalChance * 1.15);
            }
            if (effect.id === "shock" && Number.isFinite(effect.environmentalPowerRatio)) {
              effect.environmentalPowerRatio *= 1.15;
            }
          }
        }
      },
    },
  },
  {
    id: "rapidAcquisition",
    name: "Rapid Acquisition",
    description: "Rapid Ignition Coil + Gyroscopic Stabilizer: shortens startup and improves barrel tracking.",
    requiredModules: ["rapidIgnitionCoil", "gyroscopicStabilizer"],
    weaponIds: ["continuous_laser_rifle"],
    effects: {
      modifyContinuousStats(stats) {
        if (Number.isFinite(stats.startupDelayMs)) stats.startupDelayMs *= 0.90;
      },
      modifyLaserHandlingStats(stats) {
        if (Number.isFinite(stats.aimRotationDegPerSecond)) stats.aimRotationDegPerSecond *= 1.15;
      },
    },
  },
]);

/**
 * Derived module combinations. Synergies are never serialized: they are
 * resolved from the weapon's installed module IDs, so restored weapons regain
 * exactly the same active combinations. Each synergy activates once even if
 * one of its component modules is installed more than once.
 */
export default class WeaponModuleSynergyRegistry {
  static getDefinitions() {
    return SYNERGIES.map(({ effects, ...definition }) => ({
      ...definition,
      requiredModules: [...definition.requiredModules],
      weaponFamilies: definition.weaponFamilies ? [...definition.weaponFamilies] : undefined,
      weaponIds: definition.weaponIds ? [...definition.weaponIds] : undefined,
    }));
  }

  static getActive(weapon) {
    if (!weapon) return [];
    const installed = new Set((weapon.modules ?? []).map(module => module?.id).filter(Boolean));
    return SYNERGIES.filter(definition => {
      if (!definition.requiredModules.every(id => installed.has(id))) return false;
      if (definition.weaponFamilies && !definition.weaponFamilies.includes(weapon.weaponFamily)) return false;
      if (definition.weaponIds && !definition.weaponIds.includes(weapon.id)) return false;
      return true;
    });
  }

  static apply(weapon, hook, stats) {
    if (!weapon || !stats || typeof stats !== "object") return stats;
    for (const synergy of this.getActive(weapon)) {
      const effect = synergy.effects?.[hook];
      if (typeof effect === "function") effect(stats, weapon);
    }
    return stats;
  }
}
