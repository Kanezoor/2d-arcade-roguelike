const DEFAULT_DEFINITIONS = [
  {
    id: "burn",
    label: "Burn",
    category: "damage-over-time",
    damageType: "fire",
    durationMs: 5000,
    tickIntervalMs: 1000,
    damagePerTick: 1.6,
    maxStacks: 3,
    reapplyCooldownMs: 750,
    stacking: "intensity",
    refreshDuration: true,
    description: "Deals recurring thermal damage. Reapplication increases burn intensity up to the stack limit.",
  },
  {
    id: "radiation",
    label: "Radiation",
    category: "damage-over-time",
    damageType: "radiation",
    durationMs: 7000,
    tickIntervalMs: 1000,
    damagePerTick: 1.1,
    maxStacks: 5,
    reapplyCooldownMs: 1000,
    stacking: "intensity",
    refreshDuration: true,
    description: "Causes recurring radiation damage. The initial runtime supports intensity stacking; mutation hooks remain an extension point.",
  },
  {
    id: "corrosion",
    label: "Corrosion",
    category: "damage-over-time-and-debuff",
    damageType: "corrosive",
    durationMs: 6000,
    tickIntervalMs: 1000,
    damagePerTick: 0.65,
    maxStacks: 4,
    reapplyCooldownMs: 1000,
    stacking: "intensity",
    refreshDuration: true,
    armorReductionByFamily: Object.freeze({ physical: 1.25, explosive: 0.5 }),
    description: "Deals recurring corrosive damage and temporarily shreds physical and explosive flat armor.",
  },
  {
    id: "shock",
    label: "Shock",
    category: "crowd-control-and-chain",
    damageType: "electric",
    durationMs: 900,
    tickIntervalMs: 0,
    damagePerTick: 0,
    maxStacks: 1,
    reapplyCooldownMs: 850,
    stacking: "refresh",
    refreshDuration: true,
    stunDurationMs: 700,
    secondaryStunDurationMs: 350,
    chainRadius: 180,
    maxChainTargets: 2,
    chainDamageRatio: 0.35,
    minimumChainDamage: 1,
    description: "Interrupts the target and can arc a reduced electric hit to nearby hostile targets.",
  },
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export class StatusEffectRegistry {
  constructor(definitions = DEFAULT_DEFINITIONS) {
    this.definitions = new Map();
    definitions.forEach(definition => this.register(definition));
  }

  register(definition, { replace = false } = {}) {
    if (!definition || typeof definition !== "object") {
      throw new TypeError("Status-effect definition must be an object.");
    }
    const id = typeof definition.id === "string" ? definition.id.trim().toLowerCase() : "";
    if (!id) throw new TypeError("Status-effect definition requires a non-empty id.");
    if (this.definitions.has(id) && !replace) {
      throw new Error(`Status effect '${id}' is already registered.`);
    }
    const normalized = {
      label: id,
      category: "utility",
      damageType: null,
      durationMs: 0,
      tickIntervalMs: 0,
      damagePerTick: 0,
      maxStacks: 1,
      reapplyCooldownMs: 0,
      stacking: "refresh",
      refreshDuration: true,
      ...clone(definition),
      id,
    };
    normalized.durationMs = Math.max(0, Number(normalized.durationMs) || 0);
    normalized.tickIntervalMs = Math.max(0, Number(normalized.tickIntervalMs) || 0);
    normalized.damagePerTick = Math.max(0, Number(normalized.damagePerTick) || 0);
    normalized.maxStacks = Math.max(1, Math.floor(Number(normalized.maxStacks) || 1));
    this.definitions.set(id, normalized);
    return this.get(id);
  }

  get(id) {
    const key = typeof id === "string" ? id.trim().toLowerCase() : "";
    const definition = this.definitions.get(key);
    return definition ? clone(definition) : null;
  }

  has(id) {
    return this.definitions.has(String(id ?? "").trim().toLowerCase());
  }

  list() {
    return [...this.definitions.values()].map(clone);
  }
}

export const statusEffectRegistry = new StatusEffectRegistry();
export default statusEffectRegistry;
