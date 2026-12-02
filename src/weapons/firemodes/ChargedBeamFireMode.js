import FireMode from "./FireMode.js";
import ChargedLaserBeam from "../../entities/ChargedLaserBeam.js";

export default class ChargedBeamFireMode extends FireMode {
  constructor(weapon) {
    super(weapon);
    this.beam = new ChargedLaserBeam(this.scene, this.owner, weapon.stats, weapon);
    this.isCharging = false;
    this.chargeStartedAt = 0;
    this.lastPointer = null;
    this.triggerLocked = false;
    this.currentAimAngle = null;
  }

  get isMovementRestricted() {
    return this.isCharging;
  }

  shoot(pointer, triggerStarted = false) {
    this.lastPointer = pointer ?? this.lastPointer;
    if (triggerStarted && !this.isCharging && !this.triggerLocked && this.weapon.canBeginCharge()) {
      this.isCharging = true;
      this.chargeStartedAt = this.scene.time.now;
      this.currentAimAngle = this.weapon.beginAimTracking(pointer);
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
    this.currentAimAngle = this.weapon.getTrackedAimAngle(this.lastPointer);
    this.beam.updateCharge(this.lastPointer, this.getChargeRatio(), this.currentAimAngle);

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
    const angle = Number.isFinite(this.currentAimAngle)
      ? this.currentAimAngle
      : this.weapon.getAimAngle(this.lastPointer);
    const beamWidth = this.weapon.getDamageScaledBeamWidth(
      this.weapon.stats.beamWidth,
      damage,
      this.weapon.baseStats?.damageMax ?? this.weapon.stats.damageMax,
    );

    this.isCharging = false;
    this.triggerLocked = true;
    this.beam.stopChargeVisual();
    this.beam.fire(angle, damage, knockback, beamWidth);
    this.currentAimAngle = null;
    this.weapon.endAimTracking?.();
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
    this.currentAimAngle = null;
    this.weapon.endAimTracking?.();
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
