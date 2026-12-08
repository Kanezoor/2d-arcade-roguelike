const ELEMENT_DAMAGE_TYPES = Object.freeze({
  electric: new Set(["electric"]),
  shock: new Set(["electric"]),
  fire: new Set(["fire", "thermal"]),
  corrosion: new Set(["corrosive", "corrosion"]),
});

const STATUS_BY_ELEMENT = Object.freeze({
  electric: "shock",
  shock: "shock",
  fire: "burn",
  corrosion: "corrosion",
});

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;

function getStatusEffects(context = {}) {
  const weapon = context.weapon ?? context.source?.weapon ?? context.source?.projectile?.weapon ??
    context.source?.owner?.activeWeapon ?? context.source?.projectile?.owner?.activeWeapon ?? null;
  const values = context.statusEffects ?? context.source?.statusEffects ??
    context.source?.projectile?.statusEffects ?? weapon?.getEffectiveStatusEffects?.() ?? weapon?.statusEffects ?? [];
  return Array.isArray(values) ? values : values ? [values] : [];
}

function findStatusSpec(effects, id) {
  return effects.find(effect =>
    (typeof effect === "string" ? effect : effect?.id)?.toLowerCase() === id
  ) ?? null;
}

function normalizeContribution(value, element) {
  if (Number.isFinite(value)) return { power: Math.max(0, value), multiplier: 1, transferMultiplier: 1 };
  if (!value || typeof value !== "object") return null;
  if (value.element && String(value.element).toLowerCase() !== element) return null;
  if (Array.isArray(value.elements) && !value.elements.map(item => String(item).toLowerCase()).includes(element)) return null;
  return {
    power: Math.max(0, finite(value.power, finite(value.flatPower, 0))),
    multiplier: Math.max(0, finite(value.powerMultiplier, finite(value.multiplier, 1))),
    transferMultiplier: Math.max(0, finite(value.transferMultiplier, 1)),
  };
}

/**
 * Resolves attack and passive-source power for environmental reactions.
 *
 * Damage components are read after the normal combat damage calculation, so a
 * hybrid attack contributes only the requested elemental component. Status
 * effects can provide an explicit environmentalPowerRatio when the weapon
 * deals another damage type (for example a laser that can proc Shock).
 *
 * Future passive equipment can contribute through context.environmentalPowerSources
 * or getEnvironmentalPowerContribution(element, context) on its provider.
 */
export default class EnvironmentalPowerSystem {
  static resolve(element, context = {}) {
    const normalizedElement = String(element ?? "").trim().toLowerCase();
    const acceptedTypes = ELEMENT_DAMAGE_TYPES[normalizedElement] ?? new Set([normalizedElement]);
    const statusId = STATUS_BY_ELEMENT[normalizedElement] ?? normalizedElement;
    const resolution = context.damageResolution ?? null;
    const components = Array.isArray(resolution?.components) ? resolution.components : [];

    let directDamagePower = 0;
    let hasDirectElementComponent = false;
    for (const component of components) {
      const type = String(component?.damageType ?? component?.componentType ?? component?.type ?? "").toLowerCase();
      if (!acceptedTypes.has(type)) continue;
      hasDirectElementComponent = true;
      directDamagePower += Math.max(0, finite(component.finalDamage, finite(component.preDefenseDamage, 0)));
    }

    // Before DamageSystem has resolved the hit (the projectile/beam broad-phase
    // check), use the weapon's normalized component profile to identify a
    // potentially reactive target. The actual impact is resolved again before
    // its stored charge is calculated.
    if (!resolution && !components.length && Array.isArray(context.damageComponents)) {
      for (const component of context.damageComponents) {
        const type = String(component?.type ?? component?.damageType ?? component?.componentType ?? "").toLowerCase();
        if (!acceptedTypes.has(type)) continue;
        hasDirectElementComponent = true;
        const componentDamage = Math.max(0, finite(component.baseDamage, finite(component.amount, finite(component.damage, 0))));
        const multiplier = Math.max(0, finite(component.damageMultiplier, finite(context.damageMultiplier, 1)));
        const criticalMultiplier = component.critical === true || (!Object.prototype.hasOwnProperty.call(component, "critical") && context.critical)
          ? Math.max(0, finite(component.criticalMultiplier, finite(context.criticalMultiplier, 1.5))) : 1;
        directDamagePower += componentDamage * multiplier * criticalMultiplier;
      }
    }

    if (resolution && !components.length) {
      const resolvedType = String(resolution.damageType ?? context.type ?? "").toLowerCase();
      if (acceptedTypes.has(resolvedType)) {
        hasDirectElementComponent = true;
        directDamagePower = Math.max(0, finite(resolution.finalDamage, finite(context.baseDamage, 0)));
      }
    }
    if (!resolution && !components.length && !Array.isArray(context.damageComponents)) {
      const contextType = String(context.type ?? "").toLowerCase();
      if (acceptedTypes.has(contextType)) {
        hasDirectElementComponent = true;
        directDamagePower = Math.max(0, finite(context.baseDamage, 0));
      }
    }

    const effects = getStatusEffects(context);
    const statusSpec = findStatusSpec(effects, statusId);
    let statusDamagePower = 0;
    if (!hasDirectElementComponent && statusSpec) {
      const resolvedHitPower = Math.max(0, finite(resolution?.finalDamage, finite(context.baseDamage, 0)));
      const configuredRatio = typeof statusSpec === "object" && Number.isFinite(statusSpec.environmentalPowerRatio)
        ? statusSpec.environmentalPowerRatio
        : (normalizedElement === "electric" || normalizedElement === "shock" ? 0.35 : 0);
      const ratio = Math.max(0, configuredRatio);
      statusDamagePower = resolvedHitPower * ratio;
    }

    let flatPower = Math.max(0, finite(context.environmentalPower, 0));
    let powerMultiplier = Math.max(0, finite(context.environmentalPowerMultiplier, 1));
    let transferMultiplier = Math.max(0, finite(context.environmentalTransferMultiplier, 1));
    const contributions = [];

    const explicitSources = Array.isArray(context.environmentalPowerSources)
      ? context.environmentalPowerSources : [];
    for (const source of explicitSources) {
      if (!source || String(source.element ?? "").toLowerCase() !== normalizedElement) continue;
      const contribution = normalizeContribution(source, normalizedElement);
      if (!contribution) continue;
      flatPower += contribution.power;
      powerMultiplier *= contribution.multiplier;
      transferMultiplier *= contribution.transferMultiplier;
      contributions.push({ sourceId: source.sourceId ?? source.id ?? "environmental-source", ...contribution });
    }

    const weapon = context.weapon ?? context.source?.weapon ?? context.source?.projectile?.weapon ??
      context.source?.owner?.activeWeapon ?? context.source?.projectile?.owner?.activeWeapon ?? null;
    const providers = [...new Set([
      context.environmentalPowerProvider,
      context.source,
      weapon,
      weapon?.owner,
      context.source?.owner,
    ].filter(provider => provider && typeof provider.getEnvironmentalPowerContribution === "function"))];

    for (const provider of providers) {
      const contribution = normalizeContribution(
        provider.getEnvironmentalPowerContribution(normalizedElement, { ...context, statusSpec }),
        normalizedElement,
      );
      if (!contribution) continue;
      flatPower += contribution.power;
      powerMultiplier *= contribution.multiplier;
      transferMultiplier *= contribution.transferMultiplier;
      contributions.push({ sourceId: provider.id ?? provider.constructor?.name ?? "power-provider", ...contribution });
    }

    const basePower = directDamagePower > 0 ? directDamagePower : statusDamagePower;
    const resolvedPower = Math.max(0, (basePower + flatPower) * powerMultiplier);
    return {
      element: normalizedElement,
      statusId,
      statusSpec,
      directDamagePower,
      statusDamagePower,
      passivePower: flatPower,
      powerMultiplier,
      transferMultiplier,
      power: resolvedPower,
      contributions,
      sourceKind: directDamagePower > 0 ? "damage-component" : statusDamagePower > 0 ? "status-effect" : flatPower > 0 ? "passive-source" : "none",
    };
  }

  static getMaterialTransferEfficiency(material, element = "electric", multiplier = 1) {
    const traits = material?.traits ?? {};
    if (element === "electric" || element === "shock") {
      const conductivity = Math.max(0, Math.min(1, finite(traits.conductivity, 0)));
      const electricalResistance = Math.max(0, Math.min(1, finite(traits.electricalResistance, 1)));
      return conductivity * (1 - electricalResistance) * Math.max(0, multiplier);
    }
    return Math.max(0, multiplier);
  }

  static decayPower(power, elapsedMs, halfLifeMs) {
    const safePower = Math.max(0, finite(power, 0));
    const elapsed = Math.max(0, finite(elapsedMs, 0));
    const halfLife = Math.max(1, finite(halfLifeMs, 1));
    return safePower * Math.pow(0.5, elapsed / halfLife);
  }

  static calculateHazardDamage(baseDamage, chargePower, damagePerPower = 0.2) {
    return Math.max(0, finite(baseDamage, 0)) +
      Math.max(0, finite(chargePower, 0)) * Math.max(0, finite(damagePerPower, 0));
  }
}

export { ELEMENT_DAMAGE_TYPES, STATUS_BY_ELEMENT };
