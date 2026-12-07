import { damageTypeRegistry } from "../combat/DamageTypeRegistry.js";

const DEFAULT_PENETRATION_MULTIPLIERS = Object.freeze({
  physical: 1,
  kinetic: 1,
  explosive: 2.2,
  laser: 0.12,
  energy: 0.12,
  thermal: 0.18,
  fire: 0.18,
  ice: 0.12,
  corrosive: 0.65,
  corrosion: 0.65,
  poison: 0.08,
  electric: 0.08,
  radiation: 0.04,
  environmental: 0.5,
});

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));

function getWeapon(context) {
  return context?.weapon ?? context?.source?.weapon ?? context?.source?.projectile?.weapon ??
    context?.source?.projectile?.owner?.activeWeapon ?? context?.source?.owner?.activeWeapon ?? null;
}

function getDamageComponents(context = {}) {
  const resolution = context.damageResolution;
  if (Array.isArray(resolution?.components) && resolution.components.length) {
    return resolution.components.map(component => ({
      type: component.damageType ?? component.componentType ?? resolution.damageType ?? context.type,
      damage: Math.max(0, finite(component.finalDamage)),
    }));
  }
  const type = resolution?.damageType && resolution.damageType !== "hybrid"
    ? resolution.damageType
    : context.type;
  const damage = Number.isFinite(resolution?.finalDamage)
    ? Math.max(0, resolution.finalDamage)
    : Math.max(0, finite(context.baseDamage));
  return [{ type: typeof type === "string" ? type : "physical", damage }];
}

function resolveMultiplier(material, type, legacyOverrides, legacyDefault) {
  const normalizedType = String(type ?? "physical").toLowerCase();
  const definition = damageTypeRegistry.get(normalizedType);
  const mapValue = map => {
    if (!map || typeof map !== "object") return null;
    for (const key of [normalizedType, definition.defenseFamily, definition.family]) {
      if (Number.isFinite(map[key])) return Math.max(0, map[key]);
    }
    return null;
  };
  return mapValue(legacyOverrides) ?? mapValue(material.damageMultipliers) ??
    (Number.isFinite(legacyDefault) ? Math.max(0, legacyDefault) : material.defaultDamageMultiplier);
}

/** Resolves the structural effect of a typed attack against one exposed material layer. */
export default class EnvironmentalDamageSystem {
  constructor({ materialRegistry } = {}) {
    if (!materialRegistry || typeof materialRegistry.get !== "function") {
      throw new TypeError("EnvironmentalDamageSystem requires a material profile registry.");
    }
    this.materialRegistry = materialRegistry;
  }

  calculate(context = {}, materialOrId, layer = {}, legacyConfig = {}) {
    const material = typeof materialOrId === "string"
      ? this.materialRegistry.get(materialOrId)
      : materialOrId;
    if (!material) {
      return { applied: false, damage: 0, reason: "unknown-material", materialId: null, components: [] };
    }

    const weapon = getWeapon(context);
    const weaponPenetration = Number.isFinite(context.structuralPenetrationMultiplier)
      ? Math.max(0, context.structuralPenetrationMultiplier)
      : Number.isFinite(weapon?.stats?.structuralPenetrationMultiplier)
        ? Math.max(0, weapon.stats.structuralPenetrationMultiplier)
        : null;
    const components = getDamageComponents(context);
    const resolvedComponents = components.map(component => {
      const type = String(component.type ?? "physical").toLowerCase();
      const damage = Math.max(0, component.damage);
      const hardness = Number.isFinite(layer.hardness) ? layer.hardness : material.hardness;

      // Environmental DoT ticks have already been resolved against the exposed
      // material's flammability/corrosion susceptibility by the reaction system.
      // Applying ordinary impact resistance and penetration again would double-
      // mitigate those ticks (for example, wood's fire multiplier nearly erased
      // the very fire damage its flammability had just calculated).
      if (context.preResolvedStructuralDamage === true) {
        return {
          damageType: type,
          sourceDamage: damage,
          damageMultiplier: 1,
          penetrationMultiplier: 1,
          penetrationPower: damage,
          hardness,
          penetrationFactor: 1,
          structuralDamage: damage,
          preResolved: true,
        };
      }

      const multiplier = resolveMultiplier(
        material,
        type,
        { ...(legacyConfig.damageMultipliers ?? {}), ...(context.environmentalDamageMultipliers ?? {}), ...(layer.damageMultipliers ?? {}) },
        Number.isFinite(legacyConfig.defaultDamageMultiplier) ? legacyConfig.defaultDamageMultiplier : null,
      );
      const typeDefinition = damageTypeRegistry.get(type);
      const penetrationMultiplier = weaponPenetration ??
        DEFAULT_PENETRATION_MULTIPLIERS[type] ??
        DEFAULT_PENETRATION_MULTIPLIERS[typeDefinition.defenseFamily] ?? 1;
      const penetrationPower = damage * penetrationMultiplier;
      const penetrationFactor = hardness <= 0
        ? 1
        : clamp(penetrationPower / hardness, material.minimumPenetrationFactor, 1);
      const structuralDamage = damage * multiplier * penetrationFactor;
      return {
        damageType: type,
        sourceDamage: damage,
        damageMultiplier: multiplier,
        penetrationMultiplier,
        penetrationPower,
        hardness,
        penetrationFactor,
        structuralDamage: Number.isFinite(structuralDamage) ? Math.max(0, structuralDamage) : 0,
        preResolved: false,
      };
    });
    const totalDamage = resolvedComponents.reduce((sum, component) => sum + component.structuralDamage, 0);
    return {
      applied: totalDamage > 1e-9,
      damage: totalDamage,
      materialId: material.id,
      materialName: material.name,
      hardness: Number.isFinite(layer.hardness) ? layer.hardness : material.hardness,
      components: resolvedComponents,
      reason: totalDamage > 1e-9 ? null : "material-immune-or-insufficient-damage",
    };
  }
}

export { DEFAULT_PENETRATION_MULTIPLIERS };
