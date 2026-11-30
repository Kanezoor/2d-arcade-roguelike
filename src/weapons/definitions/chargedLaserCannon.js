const chargedLaserCannon = {
  id: "charged_laser_cannon",
  name: "Charged Laser Cannon",
  description: "Hold to charge a powerful laser pulse. Releasing fires; holding too long causes an unstable automatic discharge.",
  rarity: "Uncommon",
  weaponFamily: "laser",
  supportsManualEnergyCell: true,
  stats: {
    damageMin: 4,
    damageMax: 18,
    range: 1800,
    maxChargeMs: 1400,
    minimumChargeMs: 120,
    overchargeWindowMs: 800,
    overchargeDamageMultiplier: 1.35,
    overchargeSelfDamage: 10,
    energyRechargeMs: 4200,
    manualEnergyReloadMs: 900,
    fireCooldownMs: 350,
    knockbackMin: 120,
    knockbackMax: 850,
    beamWidth: 13,
  },
  slots: 2,
  fireMode: "chargedBeam",
  reloadMode: "none",
};

export default chargedLaserCannon;
