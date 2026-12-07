const convergentLaserCannon = {
  id: "convergent_laser_cannon",
  name: "Convergent Laser Cannon",
  description: "Four independently damaging rays progressively converge through a fixed weapon lens into one powerful focused beam.",
  rarity: "Rare",
  weaponFamily: "laser",
  supportsManualEnergyCell: true,
  stats: {
    magazineSize: 100,
    range: 1800,
    damageIntervalMs: 180,
    energyRechargeMs: 27000,
    manualEnergyReloadMs: 1250,

    // Four emitters are close together on the muzzle. Angles are half-spread
    // offsets from the player's aim direction, not a cursor convergence point.
    emitterOffset: 5,
    muzzleOffset: 25,
    innerSpreadAngleDeg: 11,
    outerSpreadAngleDeg: 34,
    innerConvergenceMs: 720,
    outerConvergenceMs: 2450,

    // Each ray can hit targets during assembly. Damage rises as the cell empties.
    assemblyRayDamage: 0.65,
    innerFocusedDamage: 1.65,
    focusedDamagePerTick: 4.8,
    poiseDamage: 5.0,
    ammoPowerBonus: 0.9,
    ammoWidthScaling: 0.65,

    assemblyBeamWidth: 2.2,
    innerFocusedBeamWidth: 5.5,
    finalBeamWidth: 9,
    maxVisualBeamWidth: 24,
    beamWidthMultiplier: 1,
    beamColor: 0x55dfff,

    // The refraction module raises these limits. Without it, rays stop at cover.
    maxReflections: 0,
    refractionDamageRetention: 0.68,
    firingMovementMultiplier: 0.60,
    aimRotationDegPerSecond: 90,
  },
  slots: 6,
  fireMode: "convergentBeam",
  reloadMode: "none",
};

export default convergentLaserCannon;
