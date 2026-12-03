import Weapon from "./Weapon.js";
import continuousLaserRifle from "./definitions/continuousLaserRifle.js";

/** Sustained laser with a finite energy magazine and optional manual cell swapping. */
export default class ContinuousLaserRifle extends Weapon {
  constructor(owner) {
    super(owner);
    this.loadDefinition(continuousLaserRifle);
    this.weaponFamily = "laser";
    this.supportsManualEnergyCell = true;
    this.manualEnergyReload = false;
    this.isEnergyReloading = false;
    this.energyReloadEndTime = 0;
    this.energyRecoveryAccumulatorMs = 0;
    this.lastEnergyRecoveryUpdate = this.scene.time.now;
  }

  getEffectiveContinuousStats() {
    const effective = this.getEffectiveLaserFamilyStats();
    this.applyModuleStatModifiers("modifyContinuousStats", effective);
    effective.startupDelayMs = Phaser.Math.Clamp(effective.startupDelayMs ?? 1500, 100, 4000);
    effective.damageIntervalMs = Math.max(40, effective.damageIntervalMs);
    effective.energyRechargeMs = Math.max(500, effective.energyRechargeMs);
    effective.manualEnergyReloadMs = Math.max(250, effective.manualEnergyReloadMs);
    effective.range = Math.max(100, effective.range);
    return effective;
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
    const effectiveStats = this.getEffectiveContinuousStats();
    if (!this.manualEnergyReload || this.currentAmmo >= effectiveStats.magazineSize || this.isEnergyReloading) {
      return false;
    }

    // A manual cell swap interrupts the beam, even when the magazine is only partly empty.
    this.fireMode?.lockForReload?.();
    this.isEnergyReloading = true;
    this.isReloading = true;
    this.energyReloadEndTime = this.scene.time.now + effectiveStats.manualEnergyReloadMs;
    this.resetEnergyRecoveryClock();
    return true;
  }

  updateEnergyState() {
    const now = this.scene.time.now;
    const effectiveStats = this.getEffectiveContinuousStats();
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

  update(pointer) {
    this.updateEnergyState();
    this.fireMode?.update(pointer);
  }

  getHudState() {
    const effectiveStats = this.getEffectiveContinuousStats();
    const ammo = Math.max(0, Math.floor(this.currentAmmo));
    const capacity = effectiveStats.magazineSize;

    if (this.isEnergyReloading) {
      const remaining = Math.max(0, this.energyReloadEndTime - this.scene.time.now);
      return {
        primary: `ENERGY CELL: ${ammo} / ${capacity}`,
        secondary: `SWAPPING · ${(remaining / 1000).toFixed(1)}s`,
        warning: true,
      };
    }

    if (this.fireMode?.isStarting) {
      const startup = this.getEffectiveContinuousStats().startupDelayMs;
      const elapsed = Math.max(0, this.scene.time.now - this.fireMode.startupStartedAt);
      const percent = Math.min(100, Math.round((elapsed / startup) * 100));
      return {
        primary: `ENERGY: ${ammo} / ${capacity}`,
        secondary: `IGNITION · ${percent}%`,
        warning: true,
      };
    }

    if (this.fireMode?.isFiring) {
      const damagePerTick = Number.isFinite(effectiveStats.damagePerTick)
        ? Number(effectiveStats.damagePerTick.toFixed(2)).toString()
        : "—";
      return {
        primary: `ENERGY: ${ammo} / ${capacity}`,
        secondary: `BEAM ACTIVE · ${damagePerTick} / TICK`,
      };
    }

    if (ammo <= 0) {
      return {
        primary: `ENERGY: 0 / ${capacity}`,
        secondary: this.manualEnergyReload ? "R: SWAP ENERGY CELL" : "AUTO RECOVERING",
        warning: true,
      };
    }

    if (this.manualEnergyReload) {
      return {
        primary: `ENERGY: ${ammo} / ${capacity}`,
        secondary: ammo < capacity ? "R: SWAP ENERGY CELL" : "HOLD FIRE TO BEAM",
      };
    }

    if (ammo < capacity) {
      return {
        primary: `ENERGY: ${ammo} / ${capacity}`,
        secondary: "AUTO RECOVERING",
      };
    }

    return {
      primary: `ENERGY: ${ammo} / ${capacity}`,
      secondary: "HOLD FIRE TO BEAM",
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
