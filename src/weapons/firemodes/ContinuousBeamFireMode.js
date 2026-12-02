import FireMode from "./FireMode.js";
import Beam from "../../entities/Beam.js";

/** Time-based sustained beam. One magazine charge funds one damage tick. */
export default class ContinuousBeamFireMode extends FireMode {
  constructor(weapon) {
    super(weapon);
    this.beam = new Beam(
      this.scene,
      this.owner,
      weapon.stats.damagePerTick,
      weapon.stats.range,
    );
    this.beam.damageInterval = weapon.stats.damageIntervalMs;
    this.beam.beamWidth = weapon.stats.beamWidth;
    this.beam.beamColor = weapon.stats.beamColor;
    this.isTriggerHeld = false;
    this.isFiring = false;
    this.lockedUntilRelease = false;
    this.nextDamageTickAt = 0;
    this.lastPointer = null;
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

    if (this.lockedUntilRelease || this.isFiring || this.weapon.isEnergyReloading) {
      return;
    }

    if (this.weapon.currentAmmo <= 0) {
      this.lockedUntilRelease = true;
      return;
    }

    this.isFiring = true;
    this.beam.start();
    // Preserve the per-target tick cadence across very short trigger releases.
    // This prevents a tap/re-tap from bypassing the weapon's damage interval.
    this.nextDamageTickAt = Math.max(this.scene.time.now, this.nextDamageTickAt);
    this.weapon.resetEnergyRecoveryClock?.();
  }

  update(pointer) {
    this.lastPointer = pointer ?? this.lastPointer;
    if (!this.isFiring || !this.isTriggerHeld || !this.beam.active) return;

    const now = this.scene.time.now;
    if (this.weapon.currentAmmo <= 0) {
      this.stopBeamAndRequireRelease();
      return;
    }

    if (now >= this.nextDamageTickAt) {
      if (!this.weapon.consumeAmmo(1)) {
        this.stopBeamAndRequireRelease();
        return;
      }

      this.beam.damage = this.weapon.stats.damagePerTick;
      this.beam.update(this.lastPointer, { damageEnabled: true });
      this.nextDamageTickAt = now + this.weapon.stats.damageIntervalMs;
      return;
    }

    // Keep the visual beam tracking the cursor every frame, but only apply damage
    // on energy ticks. This keeps ammo use independent of rendering frame rate.
    this.beam.update(this.lastPointer, { damageEnabled: false });
  }

  stopBeamAndRequireRelease() {
    this.isFiring = false;
    this.lockedUntilRelease = true;
    this.beam.stop();
    this.weapon.resetEnergyRecoveryClock?.();
  }

  lockForReload() {
    const triggerWasHeld = this.isTriggerHeld;
    this.isFiring = false;
    this.lockedUntilRelease = triggerWasHeld;
    if (!triggerWasHeld) this.isTriggerHeld = false;
    this.beam.stop();
    this.weapon.resetEnergyRecoveryClock?.();
  }

  release() {
    this.isTriggerHeld = false;
    this.isFiring = false;
    this.lockedUntilRelease = false;
    this.beam.stop();
    this.weapon.resetEnergyRecoveryClock?.();
  }

  stop() {
    this.isTriggerHeld = false;
    this.isFiring = false;
    this.lockedUntilRelease = false;
    this.beam.stop();
  }

  destroy() {
    this.stop();
    this.beam.graphics?.destroy?.();
  }
}
