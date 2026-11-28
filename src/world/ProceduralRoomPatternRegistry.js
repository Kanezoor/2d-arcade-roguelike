import { validateRoomLayout } from "./RoomLayoutValidator.js";

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function assertId(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${label} must be a non-empty string.`);
  }
}

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
}

function chooseWeighted(entries, random) {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (total <= 0) return null;
  let value = random() * total;
  for (const entry of entries) {
    value -= entry.weight;
    if (value < 0) return entry;
  }
  return entries[entries.length - 1] ?? null;
}

function weightedOrder(entries, random) {
  const remaining = [...entries];
  const result = [];
  while (remaining.length) {
    const selected = chooseWeighted(remaining, random);
    if (!selected) break;
    result.push(selected);
    remaining.splice(remaining.indexOf(selected), 1);
  }
  return result;
}

function normalizePlacement(input, patternId, variantId, index) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError(`Pattern "${patternId}" variant "${variantId}" placement ${index} must be an object.`);
  }
  const placement = {
    id: input.id ?? `${patternId}-${variantId}-${String(index + 1).padStart(2, "0")}`,
    definitionId: input.definitionId,
    category: input.category ?? "obstacle",
    x: input.x,
    y: input.y,
    width: input.width,
    height: input.height,
    rotation: input.rotation ?? 0,
    jitter: input.jitter ?? 0.012,
    obstaclePools: input.obstaclePools ?? [],
    metadata: clone(input.metadata ?? {}),
  };
  assertId(placement.id, `Pattern "${patternId}" placement id`);
  assertId(placement.definitionId, `Pattern "${patternId}" placement definitionId`);
  assertId(placement.category, `Pattern "${patternId}" placement category`);
  for (const key of ["x", "y", "width", "height", "rotation", "jitter"]) {
    if (!Number.isFinite(placement[key])) {
      throw new TypeError(`Pattern "${patternId}" placement "${placement.id}" ${key} must be finite.`);
    }
  }
  if (placement.x < 0 || placement.x > 1 || placement.y < 0 || placement.y > 1 ||
      placement.width <= 0 || placement.width > 1 || placement.height <= 0 || placement.height > 1 ||
      placement.jitter < 0 || placement.jitter > 0.08) {
    throw new RangeError(`Pattern "${patternId}" placement "${placement.id}" has invalid normalized dimensions or jitter.`);
  }
  if (!Array.isArray(placement.obstaclePools) || placement.obstaclePools.some(id => typeof id !== "string" || !id.trim())) {
    throw new TypeError(`Pattern "${patternId}" placement "${placement.id}" obstaclePools must contain non-empty ids.`);
  }
  return placement;
}

function normalizePattern(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Procedural room patterns must be objects.");
  }
  assertId(input.id, "Procedural room pattern id");
  const poolWeights = input.poolWeights ?? {};
  if (!poolWeights || typeof poolWeights !== "object" || Array.isArray(poolWeights)) {
    throw new TypeError(`Pattern "${input.id}" poolWeights must be an object.`);
  }
  for (const [poolId, weight] of Object.entries(poolWeights)) {
    assertId(poolId, `Pattern "${input.id}" pool id`);
    if (!Number.isFinite(weight) || weight < 0) throw new TypeError(`Pattern "${input.id}" has an invalid weight for "${poolId}".`);
  }
  if (!Object.values(poolWeights).some(weight => weight > 0)) {
    throw new RangeError(`Pattern "${input.id}" must have a positive weight in at least one pool.`);
  }
  const allowedRoomTypes = input.allowedRoomTypes ?? ["combat"];
  const allowedTemplateIds = input.allowedTemplateIds ?? null;
  for (const [label, values] of [["allowedRoomTypes", allowedRoomTypes], ["allowedTemplateIds", allowedTemplateIds]]) {
    if (values !== null && (!Array.isArray(values) || values.some(value => typeof value !== "string" || !value.trim()))) {
      throw new TypeError(`Pattern "${input.id}" ${label} must be null or an array of non-empty ids.`);
    }
  }
  const minimumSizeTier = input.minimumSizeTier ?? "medium";
  if (!["small", "medium", "large"].includes(minimumSizeTier)) {
    throw new TypeError(`Pattern "${input.id}" has an invalid minimumSizeTier.`);
  }
  const minimumFootprint = input.minimumFootprint ?? { width: 1, height: 1 };
  if (!Number.isInteger(minimumFootprint.width) || !Number.isInteger(minimumFootprint.height) ||
      minimumFootprint.width < 1 || minimumFootprint.height < 1) {
    throw new TypeError(`Pattern "${input.id}" minimumFootprint must contain positive integer dimensions.`);
  }
  if (!Array.isArray(input.variants) || input.variants.length === 0) {
    throw new TypeError(`Pattern "${input.id}" must define at least one variant.`);
  }
  const variants = input.variants.map((variantInput, variantIndex) => {
    const variantId = variantInput.id ?? `variant-${variantIndex + 1}`;
    assertId(variantId, `Pattern "${input.id}" variant id`);
    const weight = variantInput.weight ?? 1;
    if (!Number.isFinite(weight) || weight < 0) throw new TypeError(`Pattern "${input.id}" variant "${variantId}" weight must be non-negative.`);
    if (!Array.isArray(variantInput.placements)) throw new TypeError(`Pattern "${input.id}" variant "${variantId}" placements must be an array.`);
    const placements = variantInput.placements.map((placement, index) => normalizePlacement(placement, input.id, variantId, index));
    const ids = new Set();
    for (const placement of placements) {
      if (ids.has(placement.id)) throw new Error(`Pattern "${input.id}" variant "${variantId}" has duplicate placement id "${placement.id}".`);
      ids.add(placement.id);
    }
    return {
      id: variantId,
      weight,
      mirrorX: Boolean(variantInput.mirrorX),
      mirrorY: Boolean(variantInput.mirrorY),
      placements,
    };
  });
  if (!variants.some(variant => variant.weight > 0)) throw new RangeError(`Pattern "${input.id}" must have a positive-weight variant.`);
  return {
    id: input.id,
    name: String(input.name ?? input.id),
    description: String(input.description ?? ""),
    poolWeights: clone(poolWeights),
    allowedRoomTypes: [...allowedRoomTypes],
    allowedTemplateIds: allowedTemplateIds ? [...allowedTemplateIds] : null,
    minimumSizeTier,
    minimumFootprint: clone(minimumFootprint),
    variants,
    metadata: clone(input.metadata ?? {}),
  };
}

function supportsRoom(pattern, room) {
  if (pattern.allowedRoomTypes && !pattern.allowedRoomTypes.includes(room.type)) return false;
  if (pattern.allowedTemplateIds && !pattern.allowedTemplateIds.includes(room.templateId ?? room.shape)) return false;
  const sizeRank = { small: 0, medium: 1, large: 2 };
  if (sizeRank[room.sizeTier ?? "medium"] < sizeRank[pattern.minimumSizeTier]) return false;
  return room.footprint.width >= pattern.minimumFootprint.width && room.footprint.height >= pattern.minimumFootprint.height;
}

function supportsObstaclePool(variant, obstaclePoolId) {
  if (!obstaclePoolId) return true;
  return variant.placements.every(placement => placement.obstaclePools.length === 0 || placement.obstaclePools.includes(obstaclePoolId));
}

function resolvePlacements(room, placements) {
  return placements.map(placement => ({
    id: placement.id,
    definitionId: placement.definitionId,
    category: placement.category,
    x: placement.x * room.width,
    y: placement.y * room.height,
    width: placement.width * room.width,
    height: placement.height * room.height,
    rotation: placement.rotation,
    normalized: {
      id: placement.id,
      definitionId: placement.definitionId,
      x: placement.x,
      y: placement.y,
      width: placement.width,
      height: placement.height,
      rotation: placement.rotation,
    },
    metadata: clone(placement.metadata),
  }));
}

function buildAttempt(variant, random) {
  return variant.placements.map(placement => {
    const x = variant.mirrorX ? 1 - placement.x : placement.x;
    const y = variant.mirrorY ? 1 - placement.y : placement.y;
    const rotation = variant.mirrorX !== variant.mirrorY ? -placement.rotation : placement.rotation;
    const jitterX = (random() * 2 - 1) * placement.jitter;
    const jitterY = (random() * 2 - 1) * placement.jitter;
    return {
      ...clone(placement),
      x: Math.max(0.06, Math.min(0.94, x + jitterX)),
      y: Math.max(0.06, Math.min(0.94, y + jitterY)),
      rotation,
    };
  });
}

/**
 * A deterministic procedural motif library. Patterns define obstacle roles and
 * candidate arrangements; each room seed introduces small bounded placement
 * variations, then the shared room-layout validator accepts or rejects them.
 */
export default class ProceduralRoomPatternRegistry {
  constructor({ patterns = [] } = {}) {
    if (!Array.isArray(patterns)) throw new TypeError("ProceduralRoomPatternRegistry patterns must be an array.");
    this.patterns = new Map();
    for (const pattern of patterns) this.register(pattern);
  }

  register(input) {
    const pattern = normalizePattern(input);
    if (this.patterns.has(pattern.id)) throw new Error(`Duplicate procedural room pattern "${pattern.id}".`);
    this.patterns.set(pattern.id, pattern);
    return this.get(pattern.id);
  }

  get(id) {
    const pattern = this.patterns.get(id);
    return pattern ? clone(pattern) : null;
  }

  listPool(poolId) {
    return [...this.patterns.values()]
      .filter(pattern => (pattern.poolWeights[poolId] ?? 0) > 0)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(clone);
  }

  generateForRoom(room, {
    poolId = "starter",
    obstaclePoolId = null,
    seed = 0,
    validationOptions = {},
    maxAttemptsPerVariant = 8,
  } = {}) {
    if (!room || typeof room.id !== "string") throw new TypeError("generateForRoom requires a room definition.");
    assertId(poolId, "Procedural pattern poolId");
    if (obstaclePoolId !== null) assertId(obstaclePoolId, "Obstacle pool id");
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new TypeError("Procedural pattern seed must be an unsigned 32-bit integer.");
    if (!Number.isInteger(maxAttemptsPerVariant) || maxAttemptsPerVariant < 1 || maxAttemptsPerVariant > 32) {
      throw new RangeError("maxAttemptsPerVariant must be an integer between 1 and 32.");
    }

    const random = createRandom(seed);
    const candidates = [...this.patterns.values()]
      .filter(pattern => (pattern.poolWeights[poolId] ?? 0) > 0 && supportsRoom(pattern, room))
      .map(pattern => ({ ...pattern, weight: pattern.poolWeights[poolId] }))
      .sort((a, b) => a.id.localeCompare(b.id));

    for (const pattern of weightedOrder(candidates, random)) {
      const variants = weightedOrder(pattern.variants
        .filter(variant => variant.weight > 0 && supportsObstaclePool(variant, obstaclePoolId)), random);
      for (const variant of variants) {
        for (let attempt = 0; attempt < maxAttemptsPerVariant; attempt++) {
          const generated = buildAttempt(variant, random);
          const report = validateRoomLayout(room, generated, validationOptions);
          if (!report.valid) continue;
          return {
            version: 1,
            layoutId: `procedural_${pattern.id}`,
            poolId,
            variantId: `${variant.id}-attempt-${attempt + 1}`,
            seed,
            fallbackUsed: false,
            compositionType: "procedural",
            compositionId: pattern.id,
            placements: resolvePlacements(room, generated),
            validationWarnings: clone(report.warnings),
            metadata: {
              ...clone(pattern.metadata),
              patternName: pattern.name,
              generationAttempt: attempt + 1,
            },
          };
        }
      }
    }
    return null;
  }

  toJSON() {
    return [...this.patterns.values()].map(clone);
  }
}

export function createDefaultProceduralRoomPatternRegistry() {
  return new ProceduralRoomPatternRegistry({
    patterns: [
      {
        id: "pillar_scatter",
        name: "Scattered Pillars",
        description: "A small set of pillars with seeded positional variation.",
        poolWeights: { starter: 4, intermediate: 2, complex: 1 },
        minimumSizeTier: "medium",
        variants: [
          {
            id: "diagonal",
            weight: 2,
            placements: [
              { id: "pillar-a", definitionId: "stone_pillar", x: 0.31, y: 0.34, width: 0.072, height: 0.072, jitter: 0.025, obstaclePools: ["minimal", "mixed", "dangerous"] },
              { id: "pillar-b", definitionId: "stone_pillar", x: 0.69, y: 0.66, width: 0.072, height: 0.072, jitter: 0.025, obstaclePools: ["minimal", "mixed", "dangerous"] },
            ],
          },
          {
            id: "crossed",
            weight: 1,
            mirrorX: true,
            placements: [
              { id: "pillar-a", definitionId: "stone_pillar", x: 0.31, y: 0.34, width: 0.072, height: 0.072, jitter: 0.025, obstaclePools: ["minimal", "mixed", "dangerous"] },
              { id: "pillar-b", definitionId: "stone_pillar", x: 0.69, y: 0.66, width: 0.072, height: 0.072, jitter: 0.025, obstaclePools: ["minimal", "mixed", "dangerous"] },
            ],
          },
        ],
        metadata: { intent: "light-random-cover", source: "procedural-motif" },
      },
      {
        id: "staggered_barricades",
        name: "Procedural Staggered Barricades",
        description: "Two barricades receive small seeded offsets and orientation changes.",
        poolWeights: { starter: 0, intermediate: 3, complex: 3 },
        minimumSizeTier: "medium",
        variants: [
          {
            id: "rising",
            weight: 1,
            placements: [
              { id: "barricade-a", definitionId: "wooden_barricade", x: 0.29, y: 0.36, width: 0.16, height: 0.042, rotation: -0.12, jitter: 0.018, obstaclePools: ["mixed", "dangerous"] },
              { id: "barricade-b", definitionId: "wooden_barricade", x: 0.71, y: 0.64, width: 0.16, height: 0.042, rotation: -0.12, jitter: 0.018, obstaclePools: ["mixed", "dangerous"] },
            ],
          },
          {
            id: "falling",
            weight: 1,
            mirrorX: true,
            placements: [
              { id: "barricade-a", definitionId: "wooden_barricade", x: 0.29, y: 0.36, width: 0.16, height: 0.042, rotation: 0.12, jitter: 0.018, obstaclePools: ["mixed", "dangerous"] },
              { id: "barricade-b", definitionId: "wooden_barricade", x: 0.71, y: 0.64, width: 0.16, height: 0.042, rotation: 0.12, jitter: 0.018, obstaclePools: ["mixed", "dangerous"] },
            ],
          },
        ],
        metadata: { intent: "variable-cover", source: "procedural-motif" },
      },
      {
        id: "mixed_cover_field",
        name: "Mixed Cover Field",
        description: "Pillars and short stone walls form a more involved late-game cover arrangement.",
        poolWeights: { starter: 0, intermediate: 0, complex: 3 },
        minimumSizeTier: "large",
        variants: [
          {
            id: "offset-field",
            weight: 1,
            placements: [
              { id: "pillar-a", definitionId: "stone_pillar", x: 0.27, y: 0.31, width: 0.075, height: 0.075, jitter: 0.012, obstaclePools: ["dangerous"] },
              { id: "pillar-b", definitionId: "stone_pillar", x: 0.73, y: 0.69, width: 0.075, height: 0.075, jitter: 0.012, obstaclePools: ["dangerous"] },
              { id: "wall-a", definitionId: "stone_wall_segment", x: 0.70, y: 0.30, width: 0.17, height: 0.04, rotation: 0.28, jitter: 0.012, obstaclePools: ["dangerous"] },
              { id: "wall-b", definitionId: "stone_wall_segment", x: 0.30, y: 0.70, width: 0.17, height: 0.04, rotation: -0.28, jitter: 0.012, obstaclePools: ["dangerous"] },
            ],
          },
        ],
        metadata: { intent: "advanced-cover-and-lanes", source: "procedural-motif" },
      },
      {
        id: "hazard_edges",
        name: "Hazardous Edges",
        description: "Pit or spike patches are placed away from the center and entrance approach lanes.",
        poolWeights: { starter: 0, intermediate: 0, complex: 2 },
        minimumSizeTier: "medium",
        variants: [
          {
            id: "pit-pair",
            weight: 2,
            placements: [
              { id: "pit-a", definitionId: "pit", x: 0.30, y: 0.34, width: 0.10, height: 0.10, jitter: 0.014, obstaclePools: ["dangerous"] },
              { id: "pit-b", definitionId: "pit", x: 0.70, y: 0.66, width: 0.10, height: 0.10, jitter: 0.014, obstaclePools: ["dangerous"] },
            ],
          },
          {
            id: "spike-pair",
            weight: 1,
            mirrorX: true,
            placements: [
              { id: "spikes-a", definitionId: "spike_trap", x: 0.30, y: 0.34, width: 0.095, height: 0.095, jitter: 0.014, obstaclePools: ["dangerous"] },
              { id: "spikes-b", definitionId: "spike_trap", x: 0.70, y: 0.66, width: 0.095, height: 0.095, jitter: 0.014, obstaclePools: ["dangerous"] },
            ],
          },
        ],
        metadata: { intent: "environmental-hazard", source: "procedural-motif" },
      },
    ],
  });
}
