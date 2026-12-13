import { damageTypeRegistry } from "./DamageTypeRegistry.js";

const EPSILON = 1e-9;
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));

function resolveWeapon(context) {
  return context?.weapon ?? context?.source?.weapon ?? context?.source?.projectile?.weapon ??
    context?.source?.projectile?.owner?.activeWeapon ?? context?.source?.owner?.activeWeapon ?? null;
}

function getDefenseProfile(target) {
  const profile = target?.damageDefense ?? target?.defenseProfile ?? target?.defenses;
  return profile && typeof profile === "object" && !Array.isArray(profile) ? profile : {};
}

function getTypeValue(map, type, family, defenseFamily = family, fallback = 0) {
  if (!map || typeof map !== "object") return fallback;
  const exact = map[type];
  if (Number.isFinite(exact)) return exact;
  const defenseFamilyValue = map[defenseFamily];
  if (Number.isFinite(defenseFamilyValue)) return defenseFamilyValue;
  const familyValue = map[family];
  return Number.isFinite(familyValue) ? familyValue : fallback;
}

function getFamilyArmorValue(map, type, defenseFamily, broadFamily) {
  if (!map || typeof map !== "object") return 0;
  const defenseValue = map[defenseFamily];
  if (Number.isFinite(defenseValue)) return Math.max(0, defenseValue);
  const legacyFamilyValue = map[broadFamily];
  if (Number.isFinite(legacyFamilyValue)) return Math.max(0, legacyFamilyValue);
  const exactTypeValue = map[type];
  return Number.isFinite(exactTypeValue) ? Math.max(0, exactTypeValue) : 0;
}

function includesType(list, type, family, defenseFamily) {
  if (Array.isArray(list)) {
    return list.some(item => {
      const normalized = String(item).toLowerCase();
      return normalized === type || normalized === family || normalized === defenseFamily;
    });
  }
  if (list && typeof list === "object") {
    return Boolean(list[type] ?? list[defenseFamily] ?? list[family]);
  }
  return false;
}

/**
 * Central, data-driven damage calculation.
 * Resistance values are fractions prevented (0.25 = 25% reduction).
 * Vulnerability values are extra damage fractions (0.5 = 50% more damage).
 *
 * `flatArmor` is universal. `flatArmorByFamily` is selected by the precise
 * defense family in DamageTypeRegistry (laser -> energy, fire -> thermal),
 * and `flatArmorByType` adds an optional exact-type layer. Applicable layers
 * are additive before armor penetration is applied.
 */
export default class DamageSystem {
  static calculate(context) {
    const components = Array.isArray(context?.damageComponents) ? context.damageComponents : null;
    if (!components?.length) return this.calculateSingle(context);

    const results = components.map(component => {
      const componentContext = {
        ...context,
        type: component.type,
        baseDamage: Math.max(0, finite(component.baseDamage)),
        damageMultiplier: Number.isFinite(component.damageMultiplier)
          ? component.damageMultiplier : context.damageMultiplier,
        critical: typeof component.critical === "boolean" ? component.critical : context.critical,
        criticalMultiplier: Number.isFinite(component.criticalMultiplier)
          ? component.criticalMultiplier : context.criticalMultiplier,
        armorPenetration: Number.isFinite(component.armorPenetration)
          ? component.armorPenetration : context.armorPenetration,
        armorPenetrationPercent: Number.isFinite(component.armorPenetrationPercent)
          ? component.armorPenetrationPercent : context.armorPenetrationPercent,
        damageComponents: null,
      };
      return this.calculateSingle(componentContext);
    });

    const sum = key => results.reduce((total, result) => {
      const value = key.split(".").reduce((current, part) => current?.[part], result);
      return total + finite(value);
    }, 0);
    if (results.length === 1) {
      return { ...results[0], components: [{ ...results[0], componentIndex: 0, componentType: results[0].damageType }] };
    }
    const uniqueFamilies = [...new Set(results.map(result => result.damageFamily))];
    const uniqueDefenseFamilies = [...new Set(results.map(result => result.defenseFamily))];
    const isHybrid = results.length > 1;
    const finalDamage = sum("finalDamage");
    return {
      damageType: isHybrid ? "hybrid" : results[0].damageType,
      damageFamily: uniqueFamilies.length === 1 ? uniqueFamilies[0] : "hybrid",
      defenseFamily: uniqueDefenseFamilies.length === 1 ? uniqueDefenseFamilies[0] : null,
      isHybrid,
      rawDamage: sum("rawDamage"),
      preDefenseDamage: sum("preDefenseDamage"),
      flatArmor: sum("flatArmor"),
      flatArmorBreakdown: {
        universal: sum("flatArmorBreakdown.universal"),
        family: sum("flatArmorBreakdown.family"),
        type: sum("flatArmorBreakdown.type"),
        statusReduction: sum("flatArmorBreakdown.statusReduction"),
      },
      statusArmorReduction: sum("statusArmorReduction"),
      armorPenetration: sum("armorPenetration"),
      effectiveFlatArmor: sum("effectiveFlatArmor"),
      damageAfterArmor: sum("damageAfterArmor"),
      resistance: isHybrid ? null : results[0].resistance,
      resistanceMultiplier: isHybrid ? null : results[0].resistanceMultiplier,
      vulnerability: null,
      vulnerabilityMultiplier: null,
      typeMultiplier: null,
      globalDefenseMultiplier: results.every(result => result.globalDefenseMultiplier === results[0].globalDefenseMultiplier)
        ? results[0].globalDefenseMultiplier : null,
      targetProtectionMultiplier: results.every(result => result.targetProtectionMultiplier === results[0].targetProtectionMultiplier)
        ? results[0].targetProtectionMultiplier : null,
      immune: results.every(result => result.immune),
      isDamageOverTime: Boolean(context?.isDamageOverTime),
      dotFlatArmorMode: results.every(result => result.dotFlatArmorMode === "apply") ? "apply" : "ignore",
      mitigatedDamage: sum("mitigatedDamage"),
      finalDamage: finalDamage < EPSILON ? 0 : finalDamage,
      components: results.map((result, index) => ({
        ...result,
        componentIndex: index,
        componentType: result.damageType,
      })),
    };
  }

  static calculateSingle(context) {
    const target = context?.target ?? null;
    const damageType = damageTypeRegistry.normalize(context?.type ?? "physical");
    const typeDefinition = damageTypeRegistry.get(damageType);
    const damageFamily = typeDefinition.family;
    const defenseFamily = typeDefinition.defenseFamily ?? damageFamily;
    const rawDamage = Math.max(0, finite(context?.baseDamage));
    const offensiveMultiplier = Math.max(0, finite(context?.damageMultiplier, 1));
    const criticalMultiplier = context?.critical
      ? Math.max(0, finite(context?.criticalMultiplier, 1.5))
      : 1;
    const preDefenseDamage = rawDamage * offensiveMultiplier * criticalMultiplier;

    const profile = context?.bypassDefense ? {} : getDefenseProfile(target);
    const defenseEnabled = profile.enabled !== false && !context?.bypassDefense;
    const dotFlatArmorMode = profile.dotFlatArmorMode === "apply" ? "apply" : "ignore";
    const canApplyArmor = defenseEnabled && !context?.bypassArmor &&
      (!context?.isDamageOverTime || dotFlatArmorMode === "apply");
    const universalFlatArmor = canApplyArmor ? Math.max(0, finite(profile.flatArmor)) : 0;
    const familyFlatArmor = canApplyArmor
      ? getFamilyArmorValue(profile.flatArmorByFamily, damageType, defenseFamily, damageFamily)
      : 0;
    const typeFlatArmor = canApplyArmor
      ? Math.max(0, finite(profile.flatArmorByType?.[damageType]))
      : 0;
    const profileFlatArmor = universalFlatArmor + familyFlatArmor + typeFlatArmor;
    const statusDefenseModifiers = target?.scene?.statusEffectSystem?.getDefenseModifiers?.(target) ?? {};
    const familyReductionMap = statusDefenseModifiers.flatArmorReductionByFamily ?? {};
    const requestedFamilyReduction = canApplyArmor
      ? Math.max(0, finite(familyReductionMap[defenseFamily], finite(familyReductionMap[damageFamily])))
      : 0;
    // Corrosion shreds only the matching family layer. It does not silently
    // eat universal armor or exact-type armor from unrelated defense layers.
    const statusFlatArmorReduction = Math.min(familyFlatArmor, requestedFamilyReduction);
    const familyArmorAfterStatus = Math.max(0, familyFlatArmor - statusFlatArmorReduction);
    const armorAfterStatusReduction = universalFlatArmor + familyArmorAfterStatus + typeFlatArmor;
    const armorAfterPercentPenetration = armorAfterStatusReduction * (1 - clamp(finite(context?.armorPenetrationPercent), 0, 1));
    const effectiveFlatArmor = Math.max(0, armorAfterPercentPenetration - Math.max(0, finite(context?.armorPenetration)));
    const damageAfterArmor = Math.max(0, preDefenseDamage - effectiveFlatArmor);

    const immune = defenseEnabled && !context?.bypassResistance &&
      includesType(profile.immunities, damageType, damageFamily, defenseFamily);
    const resistance = defenseEnabled && !context?.bypassResistance
      ? clamp(getTypeValue(profile.resistances, damageType, damageFamily, defenseFamily, 0), 0, 1)
      : 0;
    const vulnerability = defenseEnabled && !context?.bypassResistance
      ? Math.max(0, getTypeValue(profile.vulnerabilities, damageType, damageFamily, defenseFamily, 0))
      : 0;
    const typeMultiplier = defenseEnabled && !context?.bypassResistance
      ? Math.max(0, getTypeValue(profile.typeMultipliers, damageType, damageFamily, defenseFamily, 1))
      : 1;
    const globalDefenseMultiplier = defenseEnabled
      ? Math.max(0, finite(profile.globalMultiplier, 1))
      : 1;
    const targetProtectionMultiplier = defenseEnabled
      ? Math.max(0, finite(target?.damageTakenMultiplier, 1))
      : 1;

    const afterResistance = immune ? 0 : damageAfterArmor * (1 - resistance);
    const afterVulnerability = afterResistance * (1 + vulnerability);
    const finalDamage = Math.max(0, immune ? 0 : afterVulnerability * typeMultiplier * globalDefenseMultiplier * targetProtectionMultiplier);

    return {
      damageType,
      damageFamily,
      defenseFamily,
      isHybrid: false,
      rawDamage,
      offensiveMultiplier,
      criticalMultiplier,
      preDefenseDamage,
      flatArmor: profileFlatArmor,
      flatArmorBreakdown: {
        universal: universalFlatArmor,
        family: familyArmorAfterStatus,
        type: typeFlatArmor,
        statusReduction: statusFlatArmorReduction,
      },
      statusArmorReduction: statusFlatArmorReduction,
      armorPenetration: Math.max(0, armorAfterStatusReduction - effectiveFlatArmor),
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
      components: null,
    };
  }

  static applyPoiseImpact(context, target) {
    context.appliedPoiseDamage = 0;
    context.poiseResult = null;
    const isStatusEffectDamage = Array.isArray(context.tags) && context.tags.includes("status-effect");
    if (context.isDamageOverTime || isStatusEffectDamage || context.poiseDamage <= 0 ||
        typeof target.applyPoiseDamage !== "function" || target.isDead || target.sprite?.active === false) {
      return 0;
    }
    context.poiseResult = target.applyPoiseDamage(context.poiseDamage, context);
    context.appliedPoiseDamage = Math.max(0, finite(context.poiseResult?.appliedDamage));
    return context.appliedPoiseDamage;
  }

  static apply(context) {
    if (!context?.target || typeof context.target.takeDamage !== "function") return false;

    const weapon = resolveWeapon(context);
    const target = context.target;
    const beforeHealth = Number.isFinite(target.health) ? target.health : null;
    // Enemy/Boss.takeDamage() may destroy the Phaser sprite immediately on a
    // lethal hit. Capture its presentation transform before that can happen so
    // the floating damage number never has to query a destroyed Game Object.
    const feedbackAnchor = this.captureFeedbackAnchor(target);
    const resolution = this.calculate(context);
    context.damageResolution = resolution;
    context.finalDamage = resolution.finalDamage;
    context.appliedDamage = 0;
    context.appliedPoiseDamage = 0;
    context.poiseResult = null;

    // Poise is an independent impact channel. A direct weapon hit can stagger
    // an opted-in target even when its HP damage is completely absorbed by
    // armor/resistance or negated by a damage-type immunity. DoT ticks remain
    // excluded so status effects cannot repeatedly trigger Poise breaks.
    if (resolution.finalDamage <= 0) {
      this.applyPoiseImpact(context, target);
      target.lastDamageResolution = {
        ...resolution,
        appliedDamage: 0,
        appliedPoiseDamage: context.appliedPoiseDamage,
      };
      return false;
    }

    const targetResult = target.takeDamage(context);
    const afterHealth = Number.isFinite(target.health) ? target.health : beforeHealth;
    const healthDelta = beforeHealth !== null && afterHealth !== null
      ? Math.max(0, beforeHealth - afterHealth)
      : 0;
    const hasReportedDamage = Number.isFinite(targetResult?.appliedDamage);
    const reportedDamage = hasReportedDamage ? Math.max(0, targetResult.appliedDamage) : 0;
    // Some developer test targets (Immortal mode) deliberately preserve HP
    // while still accepting hits. Their explicit appliedDamage value must
    // take precedence over a zero before/after health delta.
    const appliedDamage = hasReportedDamage
      ? reportedDamage
      : (beforeHealth !== null ? healthDelta : reportedDamage);
    context.appliedDamage = appliedDamage;
    // The target must still have accepted the direct hit. Poise is deliberately
    // independent of the HP damage amount, but stale/destroyed targets and
    // lethal hits do not receive a posthumous stagger.
    if (targetResult !== false && !target.isDead) {
      this.applyPoiseImpact(context, target);
    }
    target.lastDamageResolution = { ...resolution, appliedDamage, appliedPoiseDamage: context.appliedPoiseDamage };

    const scene = weapon?.scene ?? target.scene ?? context.source?.scene ?? context.source?.projectile?.scene ?? null;
    if (appliedDamage > 0 && target?.sprite?.enemy === target && target.healthBarMode !== "hidden") {
      const now = finite(scene?.time?.now, 0);
      target.healthBarVisibleUntil = Math.max(finite(target.healthBarVisibleUntil), now + 1650);
    }
    if (appliedDamage > 0) {
      scene?.combatFeedbackSystem?.showDamage?.(context, resolution, appliedDamage, feedbackAnchor);
    }

    if (weapon && appliedDamage > 0 && this.isWeaponDamageTarget(target)) {
      scene?.weaponTestingLab?.recordDamage?.(weapon, target, {
        requestedDamage: context.baseDamage,
        appliedDamage,
        timestamp: scene?.time?.now ?? 0,
        phase: context.weaponPhase,
        damageType: resolution.damageType,
        damageResolution: resolution,
      });
    }

    // Status effects are attached only after a successful direct hit. DoT ticks
    // cannot recursively re-apply the same weapon's on-hit effects.
    if (appliedDamage > 0 && !context.isDamageOverTime && context.statusEffects?.length) {
      scene?.statusEffectSystem?.applyFromHit?.(target, context.statusEffects, {
        source: context.source,
        weapon,
        appliedDamage,
        baseDamage: context.baseDamage,
        metadata: context.metadata,
      });
    }

    return targetResult;
  }

  static captureFeedbackAnchor(target) {
    const sprite = target?.sprite;
    if (!sprite || sprite.active === false) return null;
    const x = Number(sprite.x);
    const y = Number(sprite.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const displayWidth = Number(sprite.displayWidth);
    const displayHeight = Number(sprite.displayHeight);
    const width = Number.isFinite(displayWidth) && displayWidth > 0
      ? displayWidth
      : (Number.isFinite(Number(sprite.width)) && Number(sprite.width) > 0 ? Number(sprite.width) : 32);
    const height = Number.isFinite(displayHeight) && displayHeight > 0
      ? displayHeight
      : (Number.isFinite(Number(sprite.height)) && Number(sprite.height) > 0 ? Number(sprite.height) : width);
    return { x, y, width, height };
  }

  static isWeaponDamageTarget(target) {
    return Boolean(target && (
      target.isTrainingDummy === true ||
      (target.health !== undefined && (
        target.sprite?.enemy === target || target.sprite?.boss === target || target.isBoss === true
      ))
    ));
  }
}
