import { damageTypeRegistry } from "./DamageTypeRegistry.js";

const EPSILON = 1e-9;
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));

function resolveWeapon(context) {
  return context?.weapon ??
    context?.source?.weapon ??
    context?.source?.projectile?.weapon ??
    context?.source?.projectile?.owner?.activeWeapon ??
    context?.source?.owner?.activeWeapon ??
    null;
}

function getDefenseProfile(target) {
  const profile = target?.damageDefense ?? target?.defenseProfile ?? target?.defenses;
  return profile && typeof profile === "object" && !Array.isArray(profile) ? profile : {};
}

function getTypeValue(map, type, family, fallback = 0) {
  if (!map || typeof map !== "object") return fallback;
  // An exact damage-type rule takes precedence. A family rule provides a
  // convenient default (for example energy resistance also covers laser).
  const exact = map[type];
  if (Number.isFinite(exact)) return exact;
  const familyValue = map[family];
  return Number.isFinite(familyValue) ? familyValue : fallback;
}

function includesType(list, type, family) {
  if (Array.isArray(list)) {
    return list.some(item => {
      const normalized = String(item).toLowerCase();
      return normalized === type || normalized === family;
    });
  }
  if (list && typeof list === "object") return Boolean(list[type] ?? list[family]);
  return false;
}

/**
 * Central, data-driven damage calculation.
 * Resistance values are fractions prevented (0.25 = 25% reduction).
 * Vulnerability values are extra damage fractions (0.5 = 50% more damage).
 * typeMultipliers are direct multipliers and are applied after resistance/vulnerability.
 */
export default class DamageSystem {
  static calculate(context) {
    const target = context?.target ?? null;
    const damageType = damageTypeRegistry.normalize(context?.type ?? "physical");
    const damageFamily = damageTypeRegistry.get(damageType).family;
    const rawDamage = Math.max(0, finite(context?.baseDamage));
    const offensiveMultiplier = Math.max(0, finite(context?.damageMultiplier, 1));
    const criticalMultiplier = context?.critical
      ? Math.max(0, finite(context?.criticalMultiplier, 1.5))
      : 1;
    const preDefenseDamage = rawDamage * offensiveMultiplier * criticalMultiplier;

    const profile = context?.bypassDefense ? {} : getDefenseProfile(target);
    const defenseEnabled = profile.enabled !== false && !context?.bypassDefense;
    const dotFlatArmorMode = profile.dotFlatArmorMode === "apply" ? "apply" : "ignore";
    const rawFlatArmor = defenseEnabled && !context?.bypassArmor &&
      (!context?.isDamageOverTime || dotFlatArmorMode === "apply")
      ? Math.max(0, finite(profile.flatArmor))
      : 0;
    const armorAfterPercentPenetration = rawFlatArmor * (1 - clamp(finite(context?.armorPenetrationPercent), 0, 1));
    const effectiveFlatArmor = Math.max(0, armorAfterPercentPenetration - Math.max(0, finite(context?.armorPenetration)));
    const damageAfterArmor = Math.max(0, preDefenseDamage - effectiveFlatArmor);

    const immune = defenseEnabled && !context?.bypassResistance && includesType(profile.immunities, damageType, damageFamily);
    const resistance = defenseEnabled && !context?.bypassResistance
      ? clamp(getTypeValue(profile.resistances, damageType, damageFamily, 0), 0, 1)
      : 0;
    const vulnerability = defenseEnabled && !context?.bypassResistance
      ? Math.max(0, getTypeValue(profile.vulnerabilities, damageType, damageFamily, 0))
      : 0;
    const typeMultiplier = defenseEnabled && !context?.bypassResistance
      ? Math.max(0, getTypeValue(profile.typeMultipliers, damageType, damageFamily, 1))
      : 1;
    const globalDefenseMultiplier = defenseEnabled
      ? Math.max(0, finite(profile.globalMultiplier, 1))
      : 1;
    // Guardian aura and similar temporary target-side protection now live in
    // the same resolution pipeline rather than being applied inside Enemy.
    const targetProtectionMultiplier = defenseEnabled
      ? Math.max(0, finite(target?.damageTakenMultiplier, 1))
      : 1;

    const afterResistance = immune ? 0 : damageAfterArmor * (1 - resistance);
    const afterVulnerability = afterResistance * (1 + vulnerability);
    const finalDamage = Math.max(0, immune ? 0 : afterVulnerability * typeMultiplier * globalDefenseMultiplier * targetProtectionMultiplier);

    return {
      damageType,
      damageFamily,
      rawDamage,
      offensiveMultiplier,
      criticalMultiplier,
      preDefenseDamage,
      flatArmor: rawFlatArmor,
      armorPenetration: Math.max(0, rawFlatArmor - effectiveFlatArmor),
      effectiveFlatArmor,
      damageAfterArmor,
      resistance,
      resistanceMultiplier: 1 - resistance,
      vulnerability,
      vulnerabilityMultiplier: 1 + vulnerability,
      typeMultiplier,
      globalDefenseMultiplier,
      targetProtectionMultiplier,
      immune,
      isDamageOverTime: Boolean(context?.isDamageOverTime),
      dotFlatArmorMode,
      finalDamage: finalDamage < EPSILON ? 0 : finalDamage,
      mitigatedDamage: Math.max(0, rawDamage - finalDamage),
    };
  }

  static apply(context) {
    if (!context?.target || typeof context.target.takeDamage !== "function") {
      return false;
    }

    const weapon = resolveWeapon(context);
    const target = context.target;
    const beforeHealth = Number.isFinite(target.health) ? target.health : null;
    const resolution = this.calculate(context);
    context.damageResolution = resolution;
    context.finalDamage = resolution.finalDamage;
    context.appliedDamage = 0;

    if (resolution.finalDamage <= 0) {
      target.lastDamageResolution = resolution;
      return false;
    }

    const targetResult = target.takeDamage(context);
    const afterHealth = Number.isFinite(target.health) ? target.health : beforeHealth;
    const healthDelta = beforeHealth !== null && afterHealth !== null
      ? Math.max(0, beforeHealth - afterHealth)
      : 0;
    const reportedDamage = Number.isFinite(targetResult?.appliedDamage)
      ? Math.max(0, targetResult.appliedDamage)
      : 0;
    const appliedDamage = beforeHealth !== null ? healthDelta : reportedDamage;
    context.appliedDamage = appliedDamage;
    target.lastDamageResolution = {
      ...resolution,
      appliedDamage,
    };

    if (weapon && appliedDamage > 0 && this.isWeaponDamageTarget(target)) {
      const scene = weapon.scene ?? target.scene ?? context.source?.scene ?? null;
      scene?.weaponTestingLab?.recordDamage?.(weapon, target, {
        requestedDamage: context.baseDamage,
        appliedDamage,
        timestamp: scene?.time?.now ?? 0,
        phase: context.weaponPhase,
        damageType: resolution.damageType,
        damageResolution: resolution,
      });
    }

    return targetResult;
  }

  static isWeaponDamageTarget(target) {
    return Boolean(
      target && (
        target.isTrainingDummy === true ||
        (target.health !== undefined && (
          target.sprite?.enemy === target ||
          target.sprite?.boss === target ||
          target.isBoss === true
        ))
      )
    );
  }
}
