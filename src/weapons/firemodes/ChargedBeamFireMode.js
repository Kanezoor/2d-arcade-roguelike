import FireMode from "./FireMode.js";
import ChargedLaserBeam from "../../entities/ChargedLaserBeam.js";

export default class ChargedBeamFireMode extends FireMode {
  constructor(weapon) {
    super(weapon);
    this.beam = new ChargedLaserBeam(this.scene, this.owner, weapon.stats);
    this.isCharging = false;
    this.chargeStartedAt = 0;
    this.lastPointer = null;
    this.triggerLocked = false;
  }

  shoot(pointer, triggerStarted = false) {
    this.lastPointer = pointer ?? this.lastPointer;
    if (triggerStarted && !this.isCharging && !this.triggerLocked && this.weapon.canBeginCharge()) {
      this.isCharging = true;
      this.chargeStartedAt = this.scene.time.now;
      this.beam.beginCharge();
    }
  }

  getChargeElapsed() {
    return this.isCharging ? Math.max(0, this.scene.time.now - this.chargeStartedAt) : 0;
  }

  getChargeRatio() {
    const elapsed = this.getChargeElapsed();
    const max = this.weapon.stats.maxChargeMs;
    const overchargeWindow = this.weapon.stats.overchargeWindowMs;
    return elapsed <= max
      ? elapsed / max
      : 1 + Math.min(1, (elapsed - max) / overchargeWindow) * 0.5;
  }

  update(pointer) {
    this.lastPointer = pointer ?? this.lastPointer;
    if (!this.isCharging) return;

    const elapsed = this.getChargeElapsed();
    this.beam.updateCharge(this.lastPointer, this.getChargeRatio());

    const autoDischargeAt = this.weapon.stats.maxChargeMs + this.weapon.stats.overchargeWindowMs;
    if (elapsed >= autoDischargeAt) {
      this.discharge(true);
    }
  }

  release() {
    if (this.isCharging) {
      const elapsed = this.getChargeElapsed();
      if (elapsed >= this.weapon.stats.minimumChargeMs) {
        this.discharge(false);
      } else {
        this.cancelCharge();
      }
    }
    this.triggerLocked = false;
  }

  discharge(automaticOvercharge) {
    if (!this.isCharging || !this.weapon.consumeEnergyCell()) {
      this.cancelCharge();
      return false;
    }

    const elapsed = this.getChargeElapsed();
    const maxCharge = this.weapon.stats.maxChargeMs;
    const overchargeWindow = this.weapon.stats.overchargeWindowMs;
    const normalRatio = Math.min(1, elapsed / maxCharge);
    const overchargeRatio = elapsed > maxCharge
      ? Math.min(1, (elapsed - maxCharge) / overchargeWindow)
      : 0;

    const baseDamage = this.weapon.stats.damageMin +
      (this.weapon.stats.damageMax - this.weapon.stats.damageMin) * normalRatio;
    const damage = baseDamage * (1 + overchargeRatio * (this.weapon.stats.overchargeDamageMultiplier - 1));
    const knockbackRatio = Math.min(1, normalRatio + overchargeRatio * 0.5);
    const knockback = this.weapon.stats.knockbackMin +
      (this.weapon.stats.knockbackMax - this.weapon.stats.knockbackMin) * knockbackRatio;
    const angle = this.weapon.getAimAngle(this.lastPointer);

    this.isCharging = false;
    this.triggerLocked = true;
    this.beam.stopChargeVisual();
    this.beam.fire(angle, damage, knockback);
    this.weapon.nextFire = this.scene.time.now + this.weapon.stats.fireCooldownMs;

    if (automaticOvercharge) {
      this.weapon.owner.takeDamage?.(this.beam.createSelfDamageContext(
        this.weapon.stats.overchargeSelfDamage,
        angle,
      ));
    }
    return true;
  }

  cancelCharge() {
    this.isCharging = false;
    this.beam.stopChargeVisual();
  }

  stop() {
    this.cancelCharge();
    this.triggerLocked = false;
  }

  destroy() {
    this.stop();
    this.beam.destroy();
  }
}
