/**
 * Legacy H.14.4.1 profile data retained only to deserialize older weapon
 * snapshots created by the first profile-based prototype. New weapon drops do
 * not select or display these profiles; they use LaserStatRollRanges instead.
 */
export const LASER_FAMILY_PROFILES = [
  {
    id: "balanced_output",
    name: "Balanced Output",
    weight: 34,
    modifiers: {
      damageMultiplier: 1,
      beamWidthMultiplier: 1,
      rangeMultiplier: 1,
      energyCapacityMultiplier: 1,
      energyRecoveryRateMultiplier: 1,
      manualReloadSpeedMultiplier: 1,
    },
  },
  {
    id: "high_output",
    name: "High Output",
    weight: 17,
    modifiers: {
      damageMultiplier: 1.1,
      beamWidthMultiplier: 1.08,
      rangeMultiplier: 0.98,
      energyCapacityMultiplier: 0.94,
      energyRecoveryRateMultiplier: 0.9,
      manualReloadSpeedMultiplier: 0.96,
    },
  },
  {
    id: "efficient_emitter",
    name: "Efficient Emitter",
    weight: 19,
    modifiers: {
      damageMultiplier: 0.95,
      beamWidthMultiplier: 0.96,
      rangeMultiplier: 1,
      energyCapacityMultiplier: 1.12,
      energyRecoveryRateMultiplier: 1.16,
      manualReloadSpeedMultiplier: 1.12,
    },
  },
  {
    id: "precision_aperture",
    name: "Precision Aperture",
    weight: 15,
    modifiers: {
      damageMultiplier: 1.05,
      beamWidthMultiplier: 0.9,
      rangeMultiplier: 1.12,
      energyCapacityMultiplier: 1,
      energyRecoveryRateMultiplier: 1,
      manualReloadSpeedMultiplier: 1,
    },
  },
  {
    id: "wide_aperture",
    name: "Wide Aperture",
    weight: 15,
    modifiers: {
      damageMultiplier: 0.97,
      beamWidthMultiplier: 1.2,
      rangeMultiplier: 0.95,
      energyCapacityMultiplier: 1,
      energyRecoveryRateMultiplier: 0.94,
      manualReloadSpeedMultiplier: 0.96,
    },
  },
];

/** Blueprint-specific stat profiles layered on top of the shared family roll. */
export const LASER_BLUEPRINT_PROFILES = {
  charged_laser_cannon: [
    {
      id: "balanced_capacitor",
      name: "Balanced Capacitor",
      weight: 30,
      modifiers: {},
    },
    {
      id: "rapid_capacitor",
      name: "Rapid Capacitor",
      weight: 25,
      modifiers: {
        maxChargeMsMultiplier: 0.88,
        fireCooldownMsMultiplier: 0.92,
        knockbackMultiplier: 0.9,
      },
    },
    {
      id: "heavy_pulse",
      name: "Heavy Pulse",
      weight: 22,
      modifiers: {
        maxChargeMsMultiplier: 1.12,
        overchargeDamageMultiplierMultiplier: 1.06,
        knockbackMultiplier: 1.16,
      },
    },
    {
      id: "stable_overcharge",
      name: "Stable Overcharge",
      weight: 23,
      modifiers: {
        overchargeWindowMsMultiplier: 1.25,
        overchargeSelfDamageMultiplier: 0.8,
        fireCooldownMsMultiplier: 1.04,
      },
    },
  ],
  continuous_laser_rifle: [
    {
      id: "balanced_oscillator",
      name: "Balanced Oscillator",
      weight: 30,
      modifiers: {},
    },
    {
      id: "high_cadence",
      name: "High Cadence",
      weight: 25,
      modifiers: {
        damageIntervalMsMultiplier: 0.86,
        magazineSizeMultiplier: 0.94,
      },
    },
    {
      id: "deep_cell",
      name: "Deep Cell",
      weight: 25,
      modifiers: {
        magazineSizeMultiplier: 1.14,
        damageIntervalMsMultiplier: 1.05,
      },
    },
    {
      id: "stable_emitter",
      name: "Stable Emitter",
      weight: 20,
      modifiers: {
        damageIntervalMsMultiplier: 1.08,
        beamWidthMultiplier: 1.06,
      },
    },
  ],
  convergent_laser_cannon: [
    {
      id: "balanced_lens",
      name: "Balanced Lens",
      weight: 30,
      modifiers: {},
    },
    {
      id: "rapid_focus",
      name: "Rapid Focus",
      weight: 25,
      modifiers: {
        innerConvergenceMsMultiplier: 0.86,
        outerConvergenceMsMultiplier: 0.9,
        innerSpreadAngleDegMultiplier: 0.94,
        outerSpreadAngleDegMultiplier: 0.94,
      },
    },
    {
      id: "divergent_array",
      name: "Divergent Array",
      weight: 22,
      modifiers: {
        innerConvergenceMsMultiplier: 1.15,
        outerConvergenceMsMultiplier: 1.2,
        innerSpreadAngleDegMultiplier: 1.18,
        outerSpreadAngleDegMultiplier: 1.2,
      },
    },
    {
      id: "prismatic_core",
      name: "Prismatic Core",
      weight: 23,
      modifiers: {
        refractionDamageRetentionMultiplier: 1.12,
        ammoPowerBonusMultiplier: 1.1,
        ammoWidthScalingMultiplier: 1.1,
      },
    },
  ],
};
