const DEFAULTS = Object.freeze({
  maxPoise: 100,
  recoveryDelayMs: 2000,
  recoveryPerSecond: 14,
  breakDurationMs: 800,
  postBreakRecoveryRatio: 0.35,
  postBreakRecoveryDelayMs: 900,
  antiStunlockDurationMs: 1800,
  antiStunlockDamageMultiplier: 0.4,
});

const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));

/**
 * Reusable posture/Poise state for bosses and explicitly opted-in elite enemies.
 * Poise is a separate combat resource: it never changes health or damage defense.
 */
export default class PoiseComponent {
  constructor(owner, config = {}) {
    this.owner = owner;
    this.enabled = config.enabled === true;
    this.maxPoise = Math.max(1, finite(config.maxPoise, DEFAULTS.maxPoise));
    this.current = this.maxPoise;
    this.recoveryDelayMs = Math.max(0, finite(config.recoveryDelayMs, DEFAULTS.recoveryDelayMs));
    this.recoveryPerSecond = Math.max(0, finite(config.recoveryPerSecond, DEFAULTS.recoveryPerSecond));
    this.breakDurationMs = Math.max(0, finite(config.breakDurationMs, DEFAULTS.breakDurationMs));
    this.postBreakRecoveryRatio = clamp(
      finite(config.postBreakRecoveryRatio, DEFAULTS.postBreakRecoveryRatio), 0.05, 1,
    );
    this.postBreakRecoveryDelayMs = Math.max(0, finite(
      config.postBreakRecoveryDelayMs, DEFAULTS.postBreakRecoveryDelayMs,
    ));
    this.antiStunlockDurationMs = Math.max(0, finite(
      config.antiStunlockDurationMs, DEFAULTS.antiStunlockDurationMs,
    ));
    this.antiStunlockDamageMultiplier = clamp(finite(
      config.antiStunlockDamageMultiplier, DEFAULTS.antiStunlockDamageMultiplier,
    ), 0, 1);
    this.phaseDamageMultipliers = config.phaseDamageMultipliers && typeof config.phaseDamageMultipliers === "object"
      ? { ...config.phaseDamageMultipliers }
      : {};

    this.isBroken = false;
    this.breakRemainingMs = 0;
    this.recoveryDelayRemainingMs = 0;
    this.antiStunlockRemainingMs = 0;
  }

  get ratio() {
    return this.enabled ? clamp(this.current / this.maxPoise, 0, 1) : 0;
  }

  getDamageMultiplier() {
    if (!this.enabled || this.isBroken || this.antiStunlockRemainingMs <= 0) return 1;
    return this.antiStunlockDamageMultiplier;
  }

  applyDamage(amount, now = 0) {
    const requestedDamage = Math.max(0, finite(amount, 0));
    if (!this.enabled || requestedDamage <= 0 || this.isBroken) {
      return {
        enabled: this.enabled,
        appliedDamage: 0,
        broken: this.isBroken,
        ignored: !this.enabled ? "disabled" : (this.isBroken ? "already-broken" : "zero-damage"),
      };
    }

    const phase = this.owner?.phase;
    const phaseMultiplier = Math.max(0, finite(
      this.phaseDamageMultipliers[String(phase)],
      finite(this.phaseDamageMultipliers[phase], 1),
    ));
    const antiStunlockMultiplier = this.getDamageMultiplier();
    const appliedDamage = requestedDamage * phaseMultiplier * antiStunlockMultiplier;
    if (appliedDamage <= 0) {
      return { enabled: true, appliedDamage: 0, broken: false, ignored: "resisted" };
    }

    this.current = Math.max(0, this.current - appliedDamage);
    this.recoveryDelayRemainingMs = this.recoveryDelayMs;
    const result = {
      enabled: true,
      requestedDamage,
      appliedDamage,
      phaseMultiplier,
      antiStunlockMultiplier,
      current: this.current,
      max: this.maxPoise,
      broken: false,
    };

    if (this.current <= 0) {
      this.current = 0;
      this.isBroken = true;
      this.breakRemainingMs = this.breakDurationMs;
      result.broken = true;
      result.current = 0;
      this.owner?.onPoiseBreak?.({
        poise: this,
        appliedDamage,
        breakDurationMs: this.breakDurationMs,
        timestamp: finite(now, 0),
      });
    }

    return result;
  }

  update(deltaMs) {
    if (!this.enabled) return;
    const delta = Math.max(0, finite(deltaMs, 0));
    if (delta <= 0) return;

    if (this.isBroken) {
      this.breakRemainingMs = Math.max(0, this.breakRemainingMs - delta);
      if (this.breakRemainingMs <= 0) {
        this.isBroken = false;
        this.current = Math.max(1, this.maxPoise * this.postBreakRecoveryRatio);
        this.recoveryDelayRemainingMs = this.postBreakRecoveryDelayMs;
        this.antiStunlockRemainingMs = this.antiStunlockDurationMs;
        this.owner?.onPoiseRecovered?.({ poise: this });
      }
      return;
    }

    this.antiStunlockRemainingMs = Math.max(0, this.antiStunlockRemainingMs - delta);
    if (this.current >= this.maxPoise) {
      this.current = this.maxPoise;
      return;
    }

    if (this.recoveryDelayRemainingMs > 0) {
      const recoveryDelayConsumed = Math.min(delta, this.recoveryDelayRemainingMs);
      this.recoveryDelayRemainingMs -= recoveryDelayConsumed;
      const recoveryDelta = delta - recoveryDelayConsumed;
      if (recoveryDelta > 0) {
        this.current = Math.min(this.maxPoise, this.current + this.recoveryPerSecond * recoveryDelta / 1000);
      }
      return;
    }

    this.current = Math.min(this.maxPoise, this.current + this.recoveryPerSecond * delta / 1000);
  }

  reset() {
    this.current = this.maxPoise;
    this.isBroken = false;
    this.breakRemainingMs = 0;
    this.recoveryDelayRemainingMs = 0;
    this.antiStunlockRemainingMs = 0;
  }
}

export const DEFAULT_POISE_CONFIG = { ...DEFAULTS };
