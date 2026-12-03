import FireMode from "./FireMode.js";
import Beam from "../../entities/Beam.js";

/** Legacy prototype laser, now consuming the same shared laser-family modifiers. */
export default class BeamFireMode extends FireMode {
  constructor(weapon) {
    super(weapon);
    const effectiveStats = weapon.getEffectiveLaserFamilyStats?.() ?? weapon.stats;
    this.beam = new Beam(
      this.scene,
      this.owner,
      effectiveStats.damage,
      effectiveStats.range,
    );
    this.beam.weapon = weapon;
    this.beam.damageInterval = effectiveStats.damageIntervalMs ?? 200;
    this.beam.beamWidth = effectiveStats.beamWidth ?? 8;
    this.beam.beamColor = effectiveStats.beamColor ?? 0x38d9ff;
  }

  shoot() {
    if (!this.beam.active) this.beam.start();
  }

  update(pointer) {
    if (!this.beam.active) return;
    const stats = this.weapon.getEffectiveLaserFamilyStats?.() ?? this.weapon.stats;
    this.beam.range = stats.range;
    this.beam.damage = stats.damage;
    this.beam.damageInterval = stats.damageIntervalMs ?? this.beam.damageInterval;
    this.beam.beamColor = stats.beamColor ?? this.beam.beamColor;
    const width = this.weapon.getDamageScaledBeamWidth?.(
      stats.beamWidth ?? this.beam.beamWidth,
      stats.damage,
      this.weapon.baseStats?.damage ?? stats.damage,
    ) ?? stats.beamWidth ?? this.beam.beamWidth;
    this.beam.update(pointer, { beamWidth: width });
  }

  stop() {
    this.beam.stop();
  }

  destroy() {
    this.beam.destroy();
  }
}
