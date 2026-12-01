const continuousLaserRifle = {
  id: "continuous_laser_rifle",
  name: "Continuous Laser Rifle",
  description: "Hold to emit a sustained beam. Each energy charge produces one consistent damage tick.",
  rarity: "Uncommon",
  weaponFamily: "laser",
  supportsManualEnergyCell: true,
  stats: {
    damagePerTick: 1.5,
    damageIntervalMs: 180,
    range: 1800,
    magazineSize: 100,
    energyRechargeMs: 24000,
    manualEnergyReloadMs: 1100,
    beamWidth: 9,
    beamColor: 0x38d9ff,
    accuracy: 1,
  },
  slots: 2,
  fireMode: "continuousBeam",
  reloadMode: "none",
};

export default continuousLaserRifle;
