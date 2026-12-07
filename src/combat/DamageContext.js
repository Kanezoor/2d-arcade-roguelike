import DamageType from "./DamageType.js";

function resolveWeapon(source, explicitWeapon) {
  return explicitWeapon ?? source?.weapon ?? source?.projectile?.weapon ??
    source?.projectile?.owner?.activeWeapon ?? source?.owner?.activeWeapon ?? null;
}

function normalizeComponents(definitions, totalDamage, fallbackType) {
  if (!Array.isArray(definitions) || definitions.length === 0) return null;
  const entries = definitions.filter(item => item && typeof item === "object" && typeof item.type === "string");
  if (!entries.length) return null;

  const explicit = entries.map(item => {
    const value = Number.isFinite(item.baseDamage) ? item.baseDamage
      : Number.isFinite(item.amount) ? item.amount
        : Number.isFinite(item.damage) ? item.damage
          : null;
    return value === null ? null : Math.max(0, value);
  });
  const fixedTotal = explicit.reduce((sum, value) => sum + (value ?? 0), 0);
  const remaining = Math.max(0, totalDamage - fixedTotal);
  const weights = entries.map((item, index) => explicit[index] === null
    ? Math.max(0, Number.isFinite(item.ratio) ? item.ratio
      : Number.isFinite(item.weight) ? item.weight
        : Number.isFinite(item.fraction) ? item.fraction : 1)
    : 0);
  const totalWeight = weights.reduce((sum, value) => sum + value, 0);

  return entries.map((item, index) => {
    let baseDamage = explicit[index];
    if (baseDamage === null) {
      if (totalWeight > 0) baseDamage = remaining * weights[index] / totalWeight;
      else baseDamage = 0;
    }
    const normalized = {
      type: item.type.trim().toLowerCase(),
      baseDamage: Math.max(0, baseDamage),
    };
    for (const key of ["damageMultiplier", "criticalMultiplier", "armorPenetration", "armorPenetrationPercent"]) {
      if (Number.isFinite(item[key])) normalized[key] = item[key];
    }
    if (typeof item.critical === "boolean") normalized.critical = item.critical;
    if (Array.isArray(item.tags)) normalized.tags = [...item.tags];
    return normalized;
  });
}

/** One hit description. A weapon can supply a damageComponents ratio profile. */
export default class DamageContext {
  constructor({
    source,
    target,
    baseDamage,
    type = DamageType.PHYSICAL,
    damageComponents = null,
    critical = false,
    criticalMultiplier = 1.5,
    damageMultiplier = 1,
    armorPenetration = 0,
    armorPenetrationPercent = 0,
    hitX = null,
    hitY = null,
    knockBackStrength = 0,
    poiseDamage = null,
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
    statusEffects = null,
    tags = [],
    weapon = null,
    weaponPhase = null,
    metadata = null,
  }) {
    this.source = source ?? null;
    this.target = target ?? null;
    this.baseDamage = Number.isFinite(baseDamage) ? Math.max(0, baseDamage) : 0;
    this.type = typeof type === "string" && type.trim() ? type.trim().toLowerCase() : DamageType.PHYSICAL;
    this.weapon = resolveWeapon(this.source, weapon);
    const weaponComponents = typeof this.weapon?.getDamageComponentsForHit === "function"
      ? this.weapon.getDamageComponentsForHit(this.baseDamage)
      : this.weapon?.damageComponents;
    this.damageComponents = normalizeComponents(damageComponents ?? weaponComponents, this.baseDamage, this.type);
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
    this.isDamageOverTime = Boolean(isDamageOverTime);
    const resolvedPoiseDamage = Number.isFinite(poiseDamage)
      ? poiseDamage
      : (this.isDamageOverTime ? 0 : (this.weapon?.getPoiseDamageForHit?.(this.baseDamage) ?? this.weapon?.stats?.poiseDamage ?? 0));
    this.poiseDamage = Math.max(0, Number.isFinite(resolvedPoiseDamage) ? resolvedPoiseDamage : 0);
    this.hitReactionDistance = Number.isFinite(hitReactionDistance) ? Math.max(0, hitReactionDistance) : 0;
    this.hitStunDuration = Number.isFinite(hitStunDuration) ? Math.max(0, hitStunDuration) : 0;
    this.hitPushDuration = Number.isFinite(hitPushDuration) ? Math.max(0, hitPushDuration) : 0;
    this.weaponPhase = weaponPhase ?? null;
    this.bypassDamageCooldown = Boolean(bypassDamageCooldown);
    this.bypassDefense = Boolean(bypassDefense);
    this.bypassArmor = Boolean(bypassArmor);
    this.bypassResistance = Boolean(bypassResistance);
    this.statusEffectId = typeof statusEffectId === "string" ? statusEffectId : null;
    this.statusEffectPayload = statusEffectPayload && typeof statusEffectPayload === "object"
      ? structuredClone(statusEffectPayload)
      : null;
    const inheritedStatusEffects = statusEffects ??
      this.weapon?.getEffectiveStatusEffects?.() ?? this.weapon?.statusEffects ??
      this.source?.projectile?.statusEffects ?? this.source?.statusEffects ?? [];
    this.statusEffects = Array.isArray(inheritedStatusEffects)
      ? structuredClone(inheritedStatusEffects)
      : inheritedStatusEffects ? [structuredClone(inheritedStatusEffects)] : [];
    if (this.statusEffectId && !this.statusEffects.some(effect =>
      (typeof effect === "string" ? effect : effect?.id) === this.statusEffectId
    )) {
      this.statusEffects.push({ ...(this.statusEffectPayload ?? {}), id: this.statusEffectId });
    }
    this.tags = Array.isArray(tags) ? [...tags] : [];
    this.metadata = metadata && typeof metadata === "object" ? structuredClone(metadata) : null;
    this.finalDamage = null;
    this.damageResolution = null;
    this.appliedDamage = 0;
  }
}
