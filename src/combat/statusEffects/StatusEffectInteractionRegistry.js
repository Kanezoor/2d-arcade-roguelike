const DEFAULT_INTERACTIONS = Object.freeze([
  {
    id: "thermalDecomposition",
    label: "Thermal Decomposition",
    description: "Burn is 15% stronger while the target is Corroded.",
    requires: ["burn", "corrosion"],
    triggerEffect: "burn",
    damageMultipliers: { burn: 1.15 },
  },
  {
    id: "ionizedConduction",
    label: "Ionized Conduction",
    description: "Shock arcs farther and hits harder while the target is Irradiated.",
    requires: ["radiation", "shock"],
    triggerEffect: "shock",
    shockChainRadiusMultiplier: 1.25,
    shockChainDamageMultiplier: 1.20,
  },
]);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export class StatusEffectInteractionRegistry {
  constructor(definitions = DEFAULT_INTERACTIONS) {
    this.definitions = new Map();
    for (const definition of definitions) this.register(definition);
  }

  register(definition, { replace = false } = {}) {
    if (!definition || typeof definition !== "object" || !definition.id) {
      throw new TypeError("Status-effect interaction requires an id.");
    }
    const id = String(definition.id).trim();
    if (!id) throw new TypeError("Status-effect interaction id cannot be empty.");
    if (this.definitions.has(id) && !replace) {
      throw new Error(`Status-effect interaction '${id}' is already registered.`);
    }
    const requires = Array.isArray(definition.requires)
      ? [...new Set(definition.requires.map(value => String(value).trim().toLowerCase()).filter(Boolean))]
      : [];
    if (requires.length < 2) throw new TypeError(`Interaction '${id}' requires at least two status effects.`);
    const normalized = {
      label: id,
      description: "",
      ...clone(definition),
      id,
      requires,
    };
    this.definitions.set(id, normalized);
    return this.get(id);
  }

  get(id) {
    const definition = this.definitions.get(String(id ?? ""));
    return definition ? clone(definition) : null;
  }

  list() {
    return [...this.definitions.values()].map(clone);
  }

  getActive(effects, now = 0) {
    if (!(effects instanceof Map)) return [];
    return [...this.definitions.values()]
      .filter(definition => definition.requires.every(id => {
        const entry = effects.get(id);
        return Boolean(entry && (!Number.isFinite(entry.expiresAt) || entry.expiresAt > now));
      }))
      .map(clone);
  }

  /**
   * Apply prerequisites before an interaction's trigger effect when several
   * procs come from the same hit. Stable sorting preserves module/source order
   * for unrelated effects while ensuring, for example, Radiation is present
   * before Shock performs its initial chain calculation.
   */
  getApplicationOrder(specs) {
    const triggerIds = new Set(
      [...this.definitions.values()]
        .map(definition => definition.triggerEffect)
        .filter(Boolean),
    );
    return [...specs].sort((left, right) => {
      const leftId = String(left?.id ?? "").toLowerCase();
      const rightId = String(right?.id ?? "").toLowerCase();
      return Number(triggerIds.has(leftId)) - Number(triggerIds.has(rightId));
    });
  }

  getDamageMultiplier(effects, effectId, now = 0) {
    return this.getActive(effects, now).reduce((multiplier, interaction) => {
      const value = interaction.damageMultipliers?.[effectId];
      return Number.isFinite(value) && value >= 0 ? multiplier * value : multiplier;
    }, 1);
  }

  getShockChainModifiers(effects, now = 0) {
    return this.getActive(effects, now).reduce((modifiers, interaction) => ({
      radiusMultiplier: modifiers.radiusMultiplier * (Number.isFinite(interaction.shockChainRadiusMultiplier)
        ? Math.max(0, interaction.shockChainRadiusMultiplier) : 1),
      damageMultiplier: modifiers.damageMultiplier * (Number.isFinite(interaction.shockChainDamageMultiplier)
        ? Math.max(0, interaction.shockChainDamageMultiplier) : 1),
    }), { radiusMultiplier: 1, damageMultiplier: 1 });
  }
}

export const statusEffectInteractionRegistry = new StatusEffectInteractionRegistry();
export default statusEffectInteractionRegistry;
