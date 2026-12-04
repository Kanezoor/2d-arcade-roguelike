const BUILT_IN_TYPES = [
  { id: "physical", label: "Physical", family: "physical" },
  { id: "kinetic", label: "Kinetic", family: "physical" },
  { id: "energy", label: "Energy", family: "energy" },
  { id: "laser", label: "Laser", family: "energy" },
  { id: "thermal", label: "Thermal", family: "elemental" },
  { id: "fire", label: "Fire", family: "elemental" },
  { id: "ice", label: "Ice", family: "elemental" },
  { id: "poison", label: "Poison", family: "elemental" },
  { id: "corrosive", label: "Corrosive", family: "elemental" },
  { id: "corrosion", label: "Corrosion", family: "elemental" },
  { id: "electric", label: "Electric", family: "elemental" },
  { id: "explosive", label: "Explosive", family: "physical" },
  { id: "environmental", label: "Environmental", family: "environmental" },
];

function normalizeId(value) {
  if (typeof value !== "string") throw new TypeError("Damage type ID must be a non-empty string.");
  const id = value.trim().toLowerCase().replace(/\s+/g, "-");
  if (!id) throw new TypeError("Damage type ID must be a non-empty string.");
  return id;
}

/** Extensible registry. Unknown string IDs remain valid damage categories. */
export default class DamageTypeRegistry {
  constructor(definitions = BUILT_IN_TYPES) {
    this.definitions = new Map();
    definitions.forEach(definition => this.register(definition));
  }

  register(definition) {
    if (!definition || typeof definition !== "object") {
      throw new TypeError("A damage type definition is required.");
    }
    const id = normalizeId(definition.id);
    const label = typeof definition.label === "string" && definition.label.trim()
      ? definition.label.trim()
      : id.replace(/-/g, " ").replace(/\b\w/g, letter => letter.toUpperCase());
    const normalized = {
      ...definition,
      id,
      label,
      family: typeof definition.family === "string" ? definition.family : "custom",
    };
    this.definitions.set(id, normalized);
    return { ...normalized };
  }

  has(id) {
    try { return this.definitions.has(normalizeId(id)); } catch { return false; }
  }

  get(id) {
    const normalizedId = normalizeId(id);
    const definition = this.definitions.get(normalizedId);
    return definition ? { ...definition } : {
      id: normalizedId,
      label: normalizedId.replace(/-/g, " ").replace(/\b\w/g, letter => letter.toUpperCase()),
      family: "custom",
      custom: true,
    };
  }

  normalize(id) {
    return normalizeId(id);
  }

  list() {
    return [...this.definitions.values()].map(definition => ({ ...definition }));
  }

  clone() {
    return new DamageTypeRegistry(this.list());
  }
}

export const damageTypeRegistry = new DamageTypeRegistry();
