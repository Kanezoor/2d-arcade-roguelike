/**
 * Independent per-stat roll ranges for the current laser blueprints.
 * Multipliers are rolled separately for each weapon instance. Rarity is
 * applied after these rolls, in the beneficial direction declared per stat.
 */
export const LASER_STAT_ROLL_RANGES = Object.freeze({
  charged_laser_cannon: {
    damageMin: { min: 0.84, max: 1.16, direction: "higher" },
    damageMax: { min: 0.84, max: 1.18, direction: "higher" },
    range: { min: 0.94, max: 1.08, direction: "higher" },
    maxChargeMs: { min: 0.86, max: 1.16, direction: "lower" },
    minimumChargeMs: { min: 0.85, max: 1.15, direction: "lower" },
    overchargeWindowMs: { min: 0.88, max: 1.18, direction: "higher" },
    overchargeDamageMultiplier: { min: 0.88, max: 1.18, direction: "higher" },
    overchargeSelfDamage: { min: 0.86, max: 1.14, direction: "lower" },
    energyRechargeMs: { min: 0.86, max: 1.16, direction: "lower" },
    manualEnergyReloadMs: { min: 0.86, max: 1.16, direction: "lower" },
    fireCooldownMs: { min: 0.86, max: 1.16, direction: "lower" },
    knockbackMin: { min: 0.86, max: 1.18, direction: "higher" },
    knockbackMax: { min: 0.86, max: 1.18, direction: "higher" },
    beamWidth: { min: 0.88, max: 1.16, direction: "higher" },
  },
  continuous_laser_rifle: {
    damagePerTick: { min: 0.84, max: 1.18, direction: "higher" },
    damageIntervalMs: { min: 0.86, max: 1.16, direction: "lower" },
    range: { min: 0.94, max: 1.08, direction: "higher" },
    magazineSize: { min: 0.86, max: 1.18, direction: "higher" },
    energyRechargeMs: { min: 0.86, max: 1.16, direction: "lower" },
    manualEnergyReloadMs: { min: 0.86, max: 1.16, direction: "lower" },
    beamWidth: { min: 0.86, max: 1.18, direction: "higher" },
  },
  convergent_laser_cannon: {
    magazineSize: { min: 0.86, max: 1.18, direction: "higher" },
    range: { min: 0.94, max: 1.08, direction: "higher" },
    damageIntervalMs: { min: 0.86, max: 1.16, direction: "lower" },
    energyRechargeMs: { min: 0.86, max: 1.16, direction: "lower" },
    manualEnergyReloadMs: { min: 0.86, max: 1.16, direction: "lower" },
    innerSpreadAngleDeg: { min: 0.80, max: 1.22, direction: "neutral" },
    outerSpreadAngleDeg: { min: 0.80, max: 1.22, direction: "neutral" },
    innerConvergenceMs: { min: 0.84, max: 1.18, direction: "lower" },
    outerConvergenceMs: { min: 0.84, max: 1.18, direction: "lower" },
    assemblyRayDamage: { min: 0.84, max: 1.18, direction: "higher" },
    innerFocusedDamage: { min: 0.84, max: 1.18, direction: "higher" },
    focusedDamagePerTick: { min: 0.84, max: 1.18, direction: "higher" },
    ammoPowerBonus: { min: 0.84, max: 1.18, direction: "higher" },
    ammoWidthScaling: { min: 0.84, max: 1.18, direction: "higher" },
    assemblyBeamWidth: { min: 0.88, max: 1.14, direction: "higher" },
    innerFocusedBeamWidth: { min: 0.88, max: 1.16, direction: "higher" },
    finalBeamWidth: { min: 0.88, max: 1.16, direction: "higher" },
    maxVisualBeamWidth: { min: 0.90, max: 1.18, direction: "higher" },
    beamWidthMultiplier: { min: 0.90, max: 1.18, direction: "higher" },
    refractionDamageRetention: { min: 0.86, max: 1.16, direction: "higher" },
  },
});
