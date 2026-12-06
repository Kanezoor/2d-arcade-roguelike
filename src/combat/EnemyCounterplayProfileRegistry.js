const DEFAULT_PROFILES = Object.freeze([
  {
    id: "standard",
    label: "Standard",
    description: "No special status-effect or damage-type counterplay.",
    damageDefense: {},
    statusEffects: {},
  },
  {
    id: "armored",
    label: "Armored",
    description: "Brutes withstand physical impacts and briefly resist electrical interruption, but corrosion remains effective.",
    damageDefense: {
      resistances: { physical: 0.10 },
      vulnerabilities: { corrosive: 0.15 },
    },
    statusEffects: {
      resistances: { shock: 0.35 },
    },
  },
  {
    id: "construct",
    label: "Construct",
    description: "Constructs are immune to poison, resist burn and shock, and are vulnerable to corrosion.",
    damageDefense: {
      vulnerabilities: { corrosive: 0.25 },
    },
    statusEffects: {
      immunities: ["poison"],
      resistances: { burn: 0.20, shock: 0.35 },
    },
  },
  {
    id: "organic",
    label: "Organic",
    description: "Organic enemies resist corrosion but are vulnerable to radiation.",
    damageDefense: {
      resistances: { corrosive: 0.25 },
      vulnerabilities: { radiation: 0.25 },
    },
    statusEffects: {
      resistances: { corrosion: 0.25 },
    },
  },
  {
    id: "agile",
    label: "Agile",
    description: "Agile enemies partially resist burn and short electrical interruptions.",
    damageDefense: {},
    statusEffects: {
      resistances: { burn: 0.15, shock: 0.20 },
    },
  },
  {
    id: "crystalline",
    label: "Crystalline",
    description: "A reusable counterplay profile for crystal enemies: laser resistance and kinetic vulnerability.",
    damageDefense: {
      resistances: { laser: 0.40 },
      vulnerabilities: { kinetic: 0.25 },
    },
    statusEffects: {},
  },
  {
    id: "shock-resistant",
    label: "Shock Resistant",
    description: "A reusable profile for electrical creatures that resist electric damage and cannot be stunned by Shock.",
    damageDefense: {
      resistances: { electric: 0.75 },
    },
    statusEffects: {
      immunities: ["shock"],
    },
  },
]);

const ENEMY_ARCHETYPE_PROFILES = Object.freeze({
  brute: "armored",
  guardian: "construct",
  summoner: "organic",
  skirmisher: "agile",
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clone(value) {
  if (Array.isArray(value)) return value.map(clone);
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, clone(child)]));
  }
  return value;
}

function deepMerge(base, patch) {
  const result = clone(base ?? {});
  for (const [key, value] of Object.entries(patch ?? {})) {
    result[key] = isPlainObject(value) && isPlainObject(result[key])
      ? deepMerge(result[key], value)
      : clone(value);
  }
  return result;
}

export class EnemyCounterplayProfileRegistry {
  constructor(definitions = DEFAULT_PROFILES) {
    this.definitions = new Map();
    for (const definition of definitions) this.register(definition);
  }

  register(definition, { replace = false } = {}) {
    if (!definition || typeof definition !== "object" || typeof definition.id !== "string") {
      throw new TypeError("Counterplay profile requires a string id.");
    }
    const id = definition.id.trim().toLowerCase();
    if (!id) throw new TypeError("Counterplay profile id cannot be empty.");
    if (this.definitions.has(id) && !replace) {
      throw new Error(`Counterplay profile '${id}' is already registered.`);
    }
    const normalized = {
      label: id,
      description: "",
      damageDefense: {},
      statusEffects: {},
      ...clone(definition),
      id,
    };
    this.definitions.set(id, normalized);
    return this.get(id);
  }

  has(id) {
    return this.definitions.has(String(id ?? "standard").trim().toLowerCase());
  }

  get(id = "standard") {
    const normalizedId = String(id ?? "standard").trim().toLowerCase();
    const definition = this.definitions.get(normalizedId);
    if (!definition) throw new Error(`Unknown counterplay profile '${normalizedId}'.`);
    return clone(definition);
  }

  resolve(id = "standard", overrides = {}) {
    const profile = this.get(id);
    return {
      ...profile,
      damageDefense: deepMerge(profile.damageDefense, overrides.damageDefense),
      statusEffects: deepMerge(profile.statusEffects, overrides.statusEffects),
    };
  }

  list() {
    return [...this.definitions.values()].map(clone);
  }
}

export function resolveEnemyCounterplayProfileId(enemyType, explicitId = null, isSummoned = false) {
  if (typeof explicitId === "string" && explicitId.trim()) return explicitId.trim().toLowerCase();
  if (isSummoned) return "standard";
  return ENEMY_ARCHETYPE_PROFILES[String(enemyType ?? "blue").toLowerCase()] ?? "standard";
}

export const enemyCounterplayProfileRegistry = new EnemyCounterplayProfileRegistry();
export default enemyCounterplayProfileRegistry;
