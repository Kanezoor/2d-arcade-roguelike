import Weapon from "./Weapon.js";
import chargedLaserCannon from "./definitions/chargedLaserCannon.js";

/** A one-cell laser weapon with hold-to-charge firing and optional manual cell swapping. */
export default class ChargedLaserCannon extends Weapon {
  constructor(owner) {
    super(owner);
    this.loadDefinition(chargedLaserCannon);
    this.weaponFamily = "laser";
    this.supportsManualEnergyCell = true;
    this.energy = 1;
    this.energySpentAt = null;
    this.energyReloadEndTime = 0;
    this.isEnergyReloading = false;
    this.manualEnergyReload = false;
  }

  get energyReady() {
    return this.energy >= 0.999 && !this.isEnergyReloading;
  }

  getEffectiveChargedStats() {
    const effective = this.getEffectiveLaserFamilyStats();
    this.applyModuleStatModifiers("modifyChargedStats", effective);
    effective.minimumChargeMs = Math.max(30, Math.min(effective.minimumChargeMs, effective.maxChargeMs));
    effective.maxChargeMs = Math.max(100, effective.maxChargeMs);
    effective.overchargeWindowMs = Math.max(100, effective.overchargeWindowMs);
    effective.energyRechargeMs = Math.max(500, effective.energyRechargeMs);
    effective.manualEnergyReloadMs = Math.max(250, effective.manualEnergyReloadMs);
    return effective;
  }

  setManualEnergyReload(enabled) {
    const next = Boolean(enabled);
    if (next === this.manualEnergyReload) return;

    this.manualEnergyReload = next;
    if (!next && this.energy < 1 && this.energySpentAt !== null) {
      // Preserve current partial energy when returning to automatic recovery.
      this.energySpentAt = this.scene.time.now - this.energy * this.getEffectiveChargedStats().energyRechargeMs;
      this.isReloading = false;
      this.isEnergyReloading = false;
      this.energyReloadEndTime = 0;
    }
  }

  canBeginCharge() {
    return this.energyReady && this.scene.time.now >= this.nextFire;
  }

  consumeEnergyCell() {
    if (!this.energyReady) return false;
    this.energy = 0;
    this.energySpentAt = this.scene.time.now;
    this.scene?.weaponTestingLab?.recordAmmoConsumption?.(this, 1, "energyCell", this.scene?.time?.now ?? 0);
    return true;
  }

  reload() {
    if (!this.manualEnergyReload || this.energy >= 1 || this.isEnergyReloading) {
      return false;
    }

    this.fireMode?.cancelCharge?.();
    this.isEnergyReloading = true;
    this.isReloading = true;
    this.energyReloadEndTime = this.scene.time.now + this.getEffectiveChargedStats().manualEnergyReloadMs;
    return true;
  }

  updateEnergyRecovery() {
    const now = this.scene.time.now;

    if (this.isEnergyReloading) {
      if (now >= this.energyReloadEndTime) {
        this.energy = 1;
        this.energySpentAt = null;
        this.energyReloadEndTime = 0;
        this.isEnergyReloading = false;
        this.isReloading = false;
      }
      return;
    }

    if (this.manualEnergyReload || this.energy >= 1 || this.energySpentAt === null) {
      return;
    }

    const elapsed = Math.max(0, now - this.energySpentAt);
    this.energy = Math.min(1, elapsed / this.getEffectiveChargedStats().energyRechargeMs);
    if (this.energy >= 1) this.energySpentAt = null;
  }

  update(pointer) {
    this.updateEnergyRecovery();
    this.fireMode?.update(pointer);
  }

  getHudState() {
    if (this.isEnergyReloading) {
      const remaining = Math.max(0, this.energyReloadEndTime - this.scene.time.now);
      return {
        primary: "CELL: SWAPPING",
        secondary: `READY IN ${(remaining / 1000).toFixed(1)}s`,
      };
    }

    if (this.fireMode?.isCharging) {
      const charge = this.fireMode.getChargeRatio();
      const percent = Math.round(charge * 100);
      const state = charge > 1 ? "OVERCHARGING" : "CHARGING";
      return {
        primary: `CHARGE: ${percent}%`,
        secondary: state + (this.manualEnergyReload ? " · R: SWAP" : ""),
        warning: charge > 1,
      };
    }

    if (this.energy < 1) {
      if (this.manualEnergyReload) {
        return {
          primary: "CELL: EMPTY",
          secondary: "R: SWAP ENERGY CELL",
        };
      }
      return {
        primary: `CELL: ${Math.round(this.energy * 100)}%`,
        secondary: "AUTO RECOVERY",
      };
    }

    return {
      primary: "CELL: READY",
      secondary: "HOLD FIRE TO CHARGE",
    };
  }
}
