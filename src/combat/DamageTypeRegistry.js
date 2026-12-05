const BUILT_IN_TYPES = [
  // `family` remains the broad compatibility/reporting group used by existing
  // resistance configurations. `defenseFamily` is deliberately more precise
  // and selects the flat-armor channel for each damage type.
  { id: "physical", label: "Physical", family: "physical", defenseFamily: "physical" },
  { id: "kinetic", label: "Kinetic", family: "physical", defenseFamily: "physical" },
  { id: "energy", label: "Energy", family: "energy", defenseFamily: "energy" },
  { id: "laser", label: "Laser", family: "energy", defenseFamily: "energy" },
  { id: "thermal", label: "Thermal", family: "elemental", defenseFamily: "thermal" },
  { id: "fire", label: "Fire", family: "elemental", defenseFamily: "thermal" },
  { id: "ice", label: "Ice", family: "elemental", defenseFamily: "cryogenic" },
  { id: "poison", label: "Poison", family: "elemental", defenseFamily: "chemical" },
  { id: "corrosive", label: "Corrosive", family: "elemental", defenseFamily: "chemical" },
  { id: "corrosion", label: "Corrosion", family: "elemental", defenseFamily: "chemical" },
  { id: "electric", label: "Electric", family: "elemental", defenseFamily: "electrical" },
  { id: "radiation", label: "Radiation", family: "elemental", defenseFamily: "radiation" },
  { id: "explosive", label: "Explosive", family: "physical", defenseFamily: "explosive" },
  { id: "environmental", label: "Environmental", family: "environmental", defenseFamily: "environmental" },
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
    const family = typeof definition.family === "string" && definition.family.trim()
      ? definition.family.trim().toLowerCase()
      : "custom";
    const defenseFamily = typeof definition.defenseFamily === "string" && definition.defenseFamily.trim()
      ? definition.defenseFamily.trim().toLowerCase()
      : family;
    const normalized = { ...definition, id, label, family, defenseFamily };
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
      defenseFamily: "custom",
      custom: true,
    };
  }

  normalize(id) { return normalizeId(id); }
  list() { return [...this.definitions.values()].map(definition => ({ ...definition })); }
  clone() { return new DamageTypeRegistry(this.list()); }
}

export const damageTypeRegistry = new DamageTypeRegistry();
