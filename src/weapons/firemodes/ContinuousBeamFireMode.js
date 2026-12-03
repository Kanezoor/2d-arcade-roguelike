import FireMode from "./FireMode.js";
import Beam from "../../entities/Beam.js";

/** Time-based sustained beam with a configurable ignition delay. */
export default class ContinuousBeamFireMode extends FireMode {
  constructor(weapon) {
    super(weapon);
    this.beam = new Beam(
      this.scene,
      this.owner,
      weapon.stats.damagePerTick,
      weapon.stats.range,
    );
    this.beam.weapon = weapon;
    this.beam.damageInterval = weapon.stats.damageIntervalMs;
    this.beam.beamWidth = weapon.stats.beamWidth;
    this.beam.beamColor = weapon.stats.beamColor;
    this.isTriggerHeld = false;
    this.isStarting = false;
    this.startupStartedAt = 0;
    this.isFiring = false;
    this.lockedUntilRelease = false;
    this.nextDamageTickAt = 0;
    this.lastPointer = null;
    this.currentAimAngle = null;
  }

  get isMovementRestricted() {
    return this.isStarting || this.isFiring;
  }

  onWeaponStatsChanged() {
    this.beam.range = this.weapon.stats.range;
    this.beam.damage = this.weapon.stats.damagePerTick;
    this.beam.damageInterval = this.weapon.stats.damageIntervalMs;
    this.beam.beamWidth = this.weapon.stats.beamWidth;
    this.beam.beamColor = this.weapon.stats.beamColor;
  }

  shoot(pointer) {
    this.lastPointer = pointer ?? this.lastPointer;
    this.isTriggerHeld = true;

    if (this.lockedUntilRelease || this.isFiring || this.isStarting || this.weapon.isEnergyReloading) {
      return;
    }

    if (this.weapon.currentAmmo <= 0) {
      this.lockedUntilRelease = true;
      return;
    }

    this.isStarting = true;
    this.startupStartedAt = this.scene.time.now;
    this.currentAimAngle = this.weapon.beginAimTracking(this.lastPointer);
    this.weapon.resetEnergyRecoveryClock?.();
  }

  update(pointer) {
    this.lastPointer = pointer ?? this.lastPointer;
    if (!this.isTriggerHeld || (!this.isStarting && !this.isFiring) || !this.lastPointer) return;

    const now = this.scene.time.now;
    const effectiveStats = this.weapon.getEffectiveContinuousStats();
    this.beam.range = effectiveStats.range;
    this.beam.damageInterval = effectiveStats.damageIntervalMs;
    this.beam.beamWidth = effectiveStats.beamWidth;
    this.beam.beamColor = effectiveStats.beamColor;
    this.currentAimAngle = this.weapon.getTrackedAimAngle(this.lastPointer);

    if (this.isStarting) {
      const elapsed = Math.max(0, now - this.startupStartedAt);
      const progress = Math.min(1, elapsed / effectiveStats.startupDelayMs);
      this.beam.drawStartup(this.currentAimAngle, progress);
      if (elapsed < effectiveStats.startupDelayMs) return;

      this.isStarting = false;
      this.isFiring = true;
      this.beam.start();
      // The first energy/damage tick occurs exactly when ignition completes.
      this.nextDamageTickAt = now;
    }

    if (!this.isFiring || !this.beam.active) return;
    if (this.weapon.currentAmmo <= 0) {
      this.stopBeamAndRequireRelease();
      return;
    }

    const damageEnabled = now >= this.nextDamageTickAt;
    if (damageEnabled) {
      if (!this.weapon.consumeAmmo(1)) {
        this.stopBeamAndRequireRelease();
        return;
      }
      this.beam.damage = effectiveStats.damagePerTick;
      this.nextDamageTickAt = now + effectiveStats.damageIntervalMs;
    }

    const beamWidth = this.weapon.getDamageScaledBeamWidth(
      this.weapon.stats.beamWidth,
      effectiveStats.damagePerTick,
      this.weapon.baseStats?.damagePerTick ?? 1.5,
    );
    this.beam.update(this.lastPointer, {
      damageEnabled,
      aimAngle: this.currentAimAngle,
      beamWidth,
    });
  }

  stopBeamAndRequireRelease() {
    this.isStarting = false;
    this.isFiring = false;
    this.lockedUntilRelease = true;
    this.beam.stop();
    this.currentAimAngle = null;
    this.weapon.endAimTracking?.();
    this.weapon.resetEnergyRecoveryClock?.();
  }

  lockForReload() {
    const triggerWasHeld = this.isTriggerHeld;
    this.isStarting = false;
    this.isFiring = false;
    this.lockedUntilRelease = triggerWasHeld;
    if (!triggerWasHeld) this.isTriggerHeld = false;
    this.beam.stop();
    this.currentAimAngle = null;
    this.weapon.endAimTracking?.();
    this.weapon.resetEnergyRecoveryClock?.();
  }

  release() {
    this.isTriggerHeld = false;
    this.isStarting = false;
    this.isFiring = false;
    this.lockedUntilRelease = false;
    this.currentAimAngle = null;
    this.weapon.endAimTracking?.();
    this.beam.stop();
    this.weapon.resetEnergyRecoveryClock?.();
  }

  stop() {
    this.isTriggerHeld = false;
    this.isStarting = false;
    this.isFiring = false;
    this.lockedUntilRelease = false;
    this.currentAimAngle = null;
    this.weapon.endAimTracking?.();
    this.beam.stop();
  }

  destroy() {
    this.stop();
    this.beam.graphics?.destroy?.();
  }
}
