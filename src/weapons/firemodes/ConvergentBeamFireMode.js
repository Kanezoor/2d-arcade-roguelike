import FireMode from "./FireMode.js";
import ConvergentLaserBeam from "../../entities/ConvergentLaserBeam.js";

/** Sustained four-ray assembly that progressively converges into one focused beam. */
export default class ConvergentBeamFireMode extends FireMode {
  constructor(weapon) {
    super(weapon);
    this.beam = new ConvergentLaserBeam(this.scene, this.owner, weapon);
    this.isTriggerHeld = false;
    this.isFiring = false;
    this.lockedUntilRelease = false;
    this.assemblyStartedAt = null;
    this.nextDamageTickAt = 0;
    this.lastPointer = null;
    this.currentAimAngle = null;
  }

  get isMovementRestricted() {
    return this.isFiring;
  }

  shoot(pointer) {
    this.lastPointer = pointer ?? this.lastPointer;
    this.isTriggerHeld = true;
    if (this.lockedUntilRelease || this.isFiring || this.weapon.isEnergyReloading) return;
    if (this.weapon.currentAmmo <= 0) {
      this.lockedUntilRelease = true;
      return;
    }

    this.isFiring = true;
    this.currentAimAngle = this.weapon.beginAimTracking(this.lastPointer);
    this.assemblyStartedAt = this.scene.time.now;
    this.nextDamageTickAt = this.scene.time.now;
    this.beam.start();
    this.weapon.resetEnergyRecoveryClock();
  }

  getElapsedMs() {
    return this.assemblyStartedAt === null
      ? 0
      : Math.max(0, this.scene.time.now - this.assemblyStartedAt);
  }

  update(pointer) {
    this.lastPointer = pointer ?? this.lastPointer;
    if (!this.isFiring || !this.isTriggerHeld || !this.beam.active || !this.lastPointer) return;

    if (this.weapon.isEnergyReloading) {
      this.stopBeamAndRequireRelease();
      return;
    }
    if (this.weapon.currentAmmo <= 0) {
      this.stopBeamAndRequireRelease();
      return;
    }

    const now = this.scene.time.now;
    const effectiveStats = this.weapon.getEffectiveConvergentStats();
    this.currentAimAngle = this.weapon.getTrackedAimAngle(this.lastPointer);
    const damageEnabled = now >= this.nextDamageTickAt;
    if (damageEnabled) {
      if (!this.weapon.consumeAmmo(1)) {
        this.stopBeamAndRequireRelease();
        return;
      }
      this.nextDamageTickAt = now + effectiveStats.damageIntervalMs;
    }

    this.beam.update(this.lastPointer, this.getElapsedMs(), effectiveStats, {
      damageEnabled,
      powerMultiplier: this.weapon.getAmmoPowerMultiplier(),
      aimAngle: this.currentAimAngle,
    });
  }

  getAssemblyState() {
    if (!this.isFiring || this.assemblyStartedAt === null) return "READY";
    const stats = this.weapon.getEffectiveConvergentStats();
    const elapsed = this.getElapsedMs();
    if (elapsed < stats.innerConvergenceMs) return "FOUR RAYS ASSEMBLING";
    if (elapsed < stats.outerConvergenceMs) return "INNER PAIR FOCUSED";
    return "FULL CONVERGENCE";
  }

  stopBeamAndRequireRelease() {
    this.isFiring = false;
    this.lockedUntilRelease = true;
    this.assemblyStartedAt = null;
    this.currentAimAngle = null;
    this.weapon.endAimTracking?.();
    this.beam.stop();
    this.weapon.resetEnergyRecoveryClock();
  }

  lockForReload() {
    const wasHeld = this.isTriggerHeld;
    this.isFiring = false;
    this.lockedUntilRelease = wasHeld;
    this.assemblyStartedAt = null;
    this.currentAimAngle = null;
    this.weapon.endAimTracking?.();
    if (!wasHeld) this.isTriggerHeld = false;
    this.beam.stop();
    this.weapon.resetEnergyRecoveryClock();
  }

  release() {
    this.isTriggerHeld = false;
    this.isFiring = false;
    this.lockedUntilRelease = false;
    this.assemblyStartedAt = null;
    this.currentAimAngle = null;
    this.weapon.endAimTracking?.();
    this.beam.stop();
    this.weapon.resetEnergyRecoveryClock();
  }

  stop() {
    this.isTriggerHeld = false;
    this.isFiring = false;
    this.lockedUntilRelease = false;
    this.assemblyStartedAt = null;
    this.currentAimAngle = null;
    this.weapon.endAimTracking?.();
    this.beam.stop();
  }

  destroy() {
    this.stop();
    this.beam.destroy();
  }
}
