import DamageType from "./DamageType.js";

/** Immutable-in-intent description of one damage event; resolution is attached by DamageSystem. */
export default class DamageContext {
  constructor({
    source,
    target,
    baseDamage,
    type = DamageType.PHYSICAL,
    critical = false,
    criticalMultiplier = 1.5,
    damageMultiplier = 1,
    armorPenetration = 0,
    armorPenetrationPercent = 0,
    hitX = null,
    hitY = null,
    knockBackStrength = 0,
    hitReactionDistance = 0,
    hitPushDuration = 0,
    hitStunDuration = 0,
    bypassDamageCooldown = false,
    bypassDefense = false,
    bypassArmor = false,
    bypassResistance = false,
    isDamageOverTime = false,
    statusEffectId = null,
    statusEffectPayload = null,
    tags = [],
    weapon = null,
    weaponPhase = null,
    metadata = null,
  }) {
    this.source = source ?? null;
    this.target = target ?? null;
    this.baseDamage = Number.isFinite(baseDamage) ? Math.max(0, baseDamage) : 0;
    this.type = typeof type === "string" && type.trim() ? type.trim().toLowerCase() : DamageType.PHYSICAL;
    this.critical = Boolean(critical);
    this.criticalMultiplier = Number.isFinite(criticalMultiplier) ? Math.max(0, criticalMultiplier) : 1.5;
    this.damageMultiplier = Number.isFinite(damageMultiplier) ? Math.max(0, damageMultiplier) : 1;
    this.armorPenetration = Number.isFinite(armorPenetration) ? Math.max(0, armorPenetration) : 0;
    this.armorPenetrationPercent = Number.isFinite(armorPenetrationPercent)
      ? Math.max(0, Math.min(1, armorPenetrationPercent))
      : 0;
    this.hitX = hitX;
    this.hitY = hitY;
    this.knockbackStrength = Number.isFinite(knockBackStrength) ? Math.max(0, knockBackStrength) : 0;
    this.hitReactionDistance = Number.isFinite(hitReactionDistance) ? Math.max(0, hitReactionDistance) : 0;
    this.hitStunDuration = Number.isFinite(hitStunDuration) ? Math.max(0, hitStunDuration) : 0;
    this.hitPushDuration = Number.isFinite(hitPushDuration) ? Math.max(0, hitPushDuration) : 0;
    this.weapon = weapon ?? null;
    this.weaponPhase = weaponPhase ?? null;
    this.bypassDamageCooldown = Boolean(bypassDamageCooldown);
    this.bypassDefense = Boolean(bypassDefense);
    this.bypassArmor = Boolean(bypassArmor);
    this.bypassResistance = Boolean(bypassResistance);
    this.isDamageOverTime = Boolean(isDamageOverTime);
    this.statusEffectId = typeof statusEffectId === "string" ? statusEffectId : null;
    this.statusEffectPayload = statusEffectPayload && typeof statusEffectPayload === "object"
      ? structuredClone(statusEffectPayload)
      : null;
    this.tags = Array.isArray(tags) ? [...tags] : [];
    this.metadata = metadata && typeof metadata === "object" ? structuredClone(metadata) : null;
    this.finalDamage = null;
    this.damageResolution = null;
    this.appliedDamage = 0;
  }
}
