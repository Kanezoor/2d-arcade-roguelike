function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function assertId(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${label} must be a non-empty string.`);
  }
}

function normalizeProfile(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Material profiles must be objects.");
  }
  assertId(input.id, "Material profile id");
  const hardness = input.hardness ?? 1;
  const defaultDamageMultiplier = input.defaultDamageMultiplier ?? 0;
  const minimumPenetrationFactor = input.minimumPenetrationFactor ?? 0.04;
  if (!Number.isFinite(hardness) || hardness < 0 ||
      !Number.isFinite(defaultDamageMultiplier) || defaultDamageMultiplier < 0 ||
      !Number.isFinite(minimumPenetrationFactor) || minimumPenetrationFactor < 0 || minimumPenetrationFactor > 1) {
    throw new TypeError(`Material profile "${input.id}" has invalid hardness or damage settings.`);
  }

  const damageMultipliers = input.damageMultipliers ?? {};
  if (!damageMultipliers || typeof damageMultipliers !== "object" || Array.isArray(damageMultipliers)) {
    throw new TypeError(`Material profile "${input.id}" damageMultipliers must be an object.`);
  }
  for (const [type, multiplier] of Object.entries(damageMultipliers)) {
    if (!type.trim() || !Number.isFinite(multiplier) || multiplier < 0) {
      throw new TypeError(`Material profile "${input.id}" has an invalid multiplier for "${type}".`);
    }
  }

  const traitsInput = input.traits ?? {};
  if (!traitsInput || typeof traitsInput !== "object" || Array.isArray(traitsInput)) {
    throw new TypeError(`Material profile "${input.id}" traits must be an object.`);
  }
  const traits = {
    flammability: traitsInput.flammability ?? 0,
    conductivity: traitsInput.conductivity ?? 0,
    corrosionResistance: traitsInput.corrosionResistance ?? 1,
    thermalResistance: traitsInput.thermalResistance ?? 1,
    electricalResistance: traitsInput.electricalResistance ?? 1,
    radiationResistance: traitsInput.radiationResistance ?? 1,
  };
  for (const [key, value] of Object.entries(traits)) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new TypeError(`Material profile "${input.id}" trait "${key}" must be between 0 and 1.`);
    }
  }

  return {
    id: input.id.trim().toLowerCase(),
    name: String(input.name ?? input.id),
    description: String(input.description ?? ""),
    hardness,
    defaultDamageMultiplier,
    minimumPenetrationFactor,
    damageMultipliers: clone(damageMultipliers),
    traits,
    tags: Array.isArray(input.tags) ? [...new Set(input.tags.map(tag => String(tag).trim().toLowerCase()).filter(Boolean))] : [],
    metadata: clone(input.metadata ?? {}),
  };
}

/** Data-only profiles describing material durability, vulnerabilities and physical traits. */
export default class MaterialProfileRegistry {
  constructor({ profiles = [] } = {}) {
    if (!Array.isArray(profiles)) throw new TypeError("MaterialProfileRegistry profiles must be an array.");
    this.profiles = new Map();
    for (const profile of profiles) this.register(profile);
  }

  register(input) {
    const profile = normalizeProfile(input);
    if (this.profiles.has(profile.id)) throw new Error(`Duplicate material profile "${profile.id}".`);
    this.profiles.set(profile.id, profile);
    return this.get(profile.id);
  }

  get(id) {
    if (typeof id !== "string" || !id.trim()) return null;
    const profile = this.profiles.get(id.trim().toLowerCase());
    return profile ? clone(profile) : null;
  }

  has(id) {
    return typeof id === "string" && this.profiles.has(id.trim().toLowerCase());
  }

  list() {
    return [...this.profiles.values()].map(clone);
  }

  toJSON() {
    return this.list();
  }
}

export function createDefaultMaterialProfileRegistry() {
  return new MaterialProfileRegistry({
    profiles: [
      {
        id: "wood",
        name: "Wood",
        description: "Light structural material; vulnerable to physical damage and highly flammable.",
        hardness: 0.7,
        minimumPenetrationFactor: 0.12,
        damageMultipliers: {
          physical: 0.8, kinetic: 0.8, explosive: 1.35,
          laser: 0.12, energy: 0.1, thermal: 0.08, fire: 0.08,
          corrosive: 0.2, corrosion: 0.2, electric: 0, radiation: 0,
          poison: 0, environmental: 0.1,
        },
        traits: { flammability: 0.95, conductivity: 0.12, corrosionResistance: 0.45, thermalResistance: 0.18, electricalResistance: 0.9, radiationResistance: 0.9 },
        tags: ["organic", "flammable", "non-conductive"],
      },
      {
        id: "stone",
        name: "Stone",
        description: "Dense mineral material that resists ordinary projectiles and energy beams.",
        hardness: 4.2,
        minimumPenetrationFactor: 0.035,
        damageMultipliers: {
          physical: 0.55, kinetic: 0.55, explosive: 1.45,
          laser: 0, energy: 0, thermal: 0, fire: 0,
          corrosive: 0.12, corrosion: 0.12, electric: 0, radiation: 0,
          poison: 0, environmental: 0.05,
        },
        traits: { flammability: 0, conductivity: 0.03, corrosionResistance: 0.9, thermalResistance: 0.95, electricalResistance: 0.98, radiationResistance: 0.98 },
        tags: ["mineral", "brittle"],
      },
      {
        id: "concrete",
        name: "Concrete",
        description: "Very hard construction material; ordinary ballistic impacts deal little structural damage.",
        hardness: 6,
        minimumPenetrationFactor: 0.025,
        damageMultipliers: {
          physical: 0.38, kinetic: 0.38, explosive: 1.65,
          laser: 0, energy: 0, thermal: 0, fire: 0,
          corrosive: 0.16, corrosion: 0.16, electric: 0, radiation: 0,
          poison: 0, environmental: 0.04,
        },
        traits: { flammability: 0, conductivity: 0.08, corrosionResistance: 0.82, thermalResistance: 0.96, electricalResistance: 0.92, radiationResistance: 0.98 },
        tags: ["mineral", "construction", "hard"],
      },
      {
        id: "steel",
        name: "Steel",
        description: "Tough conductive metal with strong resistance to ordinary physical impacts.",
        hardness: 5.2,
        minimumPenetrationFactor: 0.03,
        damageMultipliers: {
          physical: 0.3, kinetic: 0.32, explosive: 0.95,
          laser: 0.08, energy: 0.08, thermal: 0.08, fire: 0.05,
          corrosive: 0.72, corrosion: 0.72, electric: 0.02, radiation: 0,
          poison: 0, environmental: 0.04,
        },
        traits: { flammability: 0, conductivity: 0.98, corrosionResistance: 0.42, thermalResistance: 0.78, electricalResistance: 0.02, radiationResistance: 0.95 },
        tags: ["metal", "conductive", "hard"],
      },
      {
        id: "glass",
        name: "Glass",
        description: "Brittle, easily fractured material with low resistance to impacts and explosives.",
        hardness: 0.55,
        minimumPenetrationFactor: 0.18,
        damageMultipliers: {
          physical: 1.25, kinetic: 1.25, explosive: 1.6,
          laser: 0.06, energy: 0.05, thermal: 0, fire: 0,
          corrosive: 0.04, corrosion: 0.04, electric: 0, radiation: 0,
          poison: 0, environmental: 0.1,
        },
        traits: { flammability: 0, conductivity: 0, corrosionResistance: 0.98, thermalResistance: 0.86, electricalResistance: 1, radiationResistance: 0.9 },
        tags: ["brittle", "transparent", "non-conductive"],
      },
      {
        id: "metal",
        name: "Metal",
        description: "Generic metal profile for obstacles that are not assigned a more specific alloy.",
        hardness: 4.8,
        minimumPenetrationFactor: 0.04,
        damageMultipliers: {
          physical: 0.34, kinetic: 0.36, explosive: 1.05,
          laser: 0.08, energy: 0.08, thermal: 0.1, fire: 0.08,
          corrosive: 0.68, corrosion: 0.68, electric: 0.02, radiation: 0,
          poison: 0, environmental: 0.04,
        },
        traits: { flammability: 0, conductivity: 0.92, corrosionResistance: 0.48, thermalResistance: 0.72, electricalResistance: 0.04, radiationResistance: 0.94 },
        tags: ["metal", "conductive"],
      },
      {
        id: "water",
        name: "Water",
        description: "A conductive liquid surface that can carry electrical arcs while remaining non-structural.",
        hardness: 0,
        minimumPenetrationFactor: 0,
        defaultDamageMultiplier: 0,
        damageMultipliers: {},
        traits: { flammability: 0, conductivity: 0.96, corrosionResistance: 0.98, thermalResistance: 0.05, electricalResistance: 0.03, radiationResistance: 0.2 },
        tags: ["liquid", "conductive", "non-structural"],
      },
      {
        id: "void",
        name: "Void / Empty Space",
        description: "A non-physical environmental region; not a structural material.",
        hardness: 0,
        minimumPenetrationFactor: 0,
        defaultDamageMultiplier: 0,
        damageMultipliers: {},
        traits: { flammability: 0, conductivity: 0, corrosionResistance: 1, thermalResistance: 1, electricalResistance: 1, radiationResistance: 1 },
        tags: ["non-physical", "hazard-volume"],
      },
      {
        id: "unknown",
        name: "Unclassified Material",
        description: "Compatibility profile for legacy objects without a registered material.",
        hardness: 1,
        minimumPenetrationFactor: 1,
        defaultDamageMultiplier: 1,
        damageMultipliers: {},
        traits: { flammability: 0, conductivity: 0, corrosionResistance: 1, thermalResistance: 1, electricalResistance: 1, radiationResistance: 1 },
        tags: ["legacy"],
      },
    ],
  });
}
