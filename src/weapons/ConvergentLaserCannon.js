import Weapon from "./Weapon.js";
import convergentLaserCannon from "./definitions/convergentLaserCannon.js";

/** Four-ray laser whose broad rays progressively converge into one focused beam. */
export default class ConvergentLaserCannon extends Weapon {
  constructor(owner) {
    super(owner);
    this.loadDefinition(convergentLaserCannon);
    this.weaponFamily = "laser";
    this.supportsManualEnergyCell = true;
    this.manualEnergyReload = false;
    this.isEnergyReloading = false;
    this.energyReloadEndTime = 0;
    this.energyRecoveryAccumulatorMs = 0;
    this.lastEnergyRecoveryUpdate = this.scene.time.now;
  }

  getEffectiveConvergentStats() {
    const effective = this.getEffectiveLaserFamilyStats();
    this.applyModuleStatModifiers("modifyConvergentStats", effective);
    effective.innerSpreadAngleDeg = Phaser.Math.Clamp(effective.innerSpreadAngleDeg, 1, 45);
    effective.outerSpreadAngleDeg = Phaser.Math.Clamp(
      Math.max(effective.innerSpreadAngleDeg + 1, effective.outerSpreadAngleDeg),
      2,
      65,
    );
    effective.innerConvergenceMs = Math.max(100, effective.innerConvergenceMs);
    effective.outerConvergenceMs = Math.max(effective.innerConvergenceMs + 100, effective.outerConvergenceMs);
    effective.maxReflections = Phaser.Math.Clamp(Math.floor(effective.maxReflections), 0, 5);
    effective.refractionDamageRetention = Phaser.Math.Clamp(effective.refractionDamageRetention, 0.1, 1);
    effective.beamWidthMultiplier = Phaser.Math.Clamp(effective.beamWidthMultiplier, 0.5, 3);
    return effective;
  }

  getAmmoPowerMultiplier() {
    const effectiveStats = this.getEffectiveConvergentStats();
    const capacity = Math.max(1, effectiveStats.magazineSize);
    const remaining = Phaser.Math.Clamp(this.currentAmmo / capacity, 0, 1);
    return 1 + (1 - remaining) * effectiveStats.ammoPowerBonus;
  }

  setManualEnergyReload(enabled) {
    const next = Boolean(enabled);
    if (next === this.manualEnergyReload) return;
    this.manualEnergyReload = next;
    this.energyRecoveryAccumulatorMs = 0;
    this.lastEnergyRecoveryUpdate = this.scene.time.now;
  }

  resetEnergyRecoveryClock() {
    this.energyRecoveryAccumulatorMs = 0;
    this.lastEnergyRecoveryUpdate = this.scene.time.now;
  }

  reload() {
    const effectiveStats = this.getEffectiveConvergentStats();
    if (!this.manualEnergyReload || this.currentAmmo >= effectiveStats.magazineSize || this.isEnergyReloading) {
      return false;
    }
    this.fireMode?.lockForReload?.();
    this.isEnergyReloading = true;
    this.isReloading = true;
    this.energyReloadEndTime = this.scene.time.now + effectiveStats.manualEnergyReloadMs;
    this.resetEnergyRecoveryClock();
    return true;
  }

  updateEnergyState() {
    const now = this.scene.time.now;
    const effectiveStats = this.getEffectiveConvergentStats();
    const elapsed = Math.max(0, now - this.lastEnergyRecoveryUpdate);
    this.lastEnergyRecoveryUpdate = now;

    if (this.isEnergyReloading) {
      if (now >= this.energyReloadEndTime) {
        this.currentAmmo = effectiveStats.magazineSize;
        this.energyReloadEndTime = 0;
        this.isEnergyReloading = false;
        this.isReloading = false;
        this.energyRecoveryAccumulatorMs = 0;
      }
      return;
    }

    if (
      this.manualEnergyReload ||
      this.currentAmmo >= effectiveStats.magazineSize ||
      this.fireMode?.isTriggerHeld
    ) {
      this.energyRecoveryAccumulatorMs = 0;
      return;
    }

    const millisecondsPerCharge = effectiveStats.energyRechargeMs / effectiveStats.magazineSize;
    this.energyRecoveryAccumulatorMs += elapsed;
    while (
      this.energyRecoveryAccumulatorMs >= millisecondsPerCharge &&
      this.currentAmmo < effectiveStats.magazineSize
    ) {
      this.currentAmmo += 1;
      this.energyRecoveryAccumulatorMs -= millisecondsPerCharge;
    }
    if (this.currentAmmo >= effectiveStats.magazineSize) {
      this.currentAmmo = effectiveStats.magazineSize;
      this.energyRecoveryAccumulatorMs = 0;
    }
  }

  consumeAmmo(amount = 1) {
    if (!Number.isFinite(amount) || amount <= 0 || this.currentAmmo < amount) return false;
    this.currentAmmo = Math.max(0, this.currentAmmo - amount);
    this.scene?.weaponTestingLab?.recordAmmoConsumption?.(this, amount, "ammo", this.scene?.time?.now ?? 0);
    return true;
  }

  update(pointer) {
    this.updateEnergyState();
    this.fireMode?.update(pointer);
  }

  getHudState() {
    const effectiveStats = this.getEffectiveConvergentStats();
    const ammo = Math.max(0, Math.floor(this.currentAmmo));
    const capacity = effectiveStats.magazineSize;
    const power = this.getAmmoPowerMultiplier();
    if (this.isEnergyReloading) {
      const remaining = Math.max(0, this.energyReloadEndTime - this.scene.time.now);
      return {
        primary: `ENERGY: ${ammo} / ${capacity}`,
        secondary: `CELL SWAP · ${(remaining / 1000).toFixed(1)}s`,
        warning: true,
      };
    }
    if (this.fireMode?.isFiring) {
      const effectiveStats = this.getEffectiveConvergentStats();
      return {
        primary: `ENERGY: ${ammo} / ${capacity}`,
        secondary: `${this.fireMode.getAssemblyState()} · POWER ${power.toFixed(2)}x`,
        warning: this.fireMode.getElapsedMs() >= effectiveStats.innerConvergenceMs,
      };
    }
    if (ammo <= 0) {
      return {
        primary: `ENERGY: 0 / ${capacity}`,
        secondary: this.manualEnergyReload ? "R: SWAP ENERGY CELL" : "AUTO RECOVERING",
        warning: true,
      };
    }
    return {
      primary: `ENERGY: ${ammo} / ${capacity}`,
      secondary: this.manualEnergyReload
        ? "HOLD FIRE · R: SWAP CELL"
        : `HOLD FIRE · AUTO RECOVERY · ${power.toFixed(2)}x POWER`,
    };
  }

  stop() {
    this.fireMode?.stop?.();
    this.resetEnergyRecoveryClock();
  }

  destroy() {
    this.fireMode?.destroy?.();
  }
}
