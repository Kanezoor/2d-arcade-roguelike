import { validateRoomLayout } from "./RoomLayoutValidator.js";

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function assertId(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${label} must be a non-empty string.`);
  }
}

const ROOM_DENSITIES = new Set(["open", "light", "medium", "dense"]);

function inferDensity(placementCount) {
  if (placementCount === 0) return "open";
  if (placementCount <= 3) return "light";
  if (placementCount <= 6) return "medium";
  return "dense";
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
  const density = input.density ?? inferDensity(variants.find(variant => variant.weight > 0).placements.length);
  if (!ROOM_DENSITIES.has(density)) throw new TypeError(`Pattern "${input.id}" has unsupported density "${density}".`);
  for (const variant of variants) {
    const variantDensity = inferDensity(variant.placements.length);
    if (variantDensity !== density) {
      throw new Error(`Pattern "${input.id}" variant "${variant.id}" has ${variant.placements.length} placements (${variantDensity}), but the pattern is tagged ${density}.`);
    }
  }
  return {
    id: input.id,
    name: String(input.name ?? input.id),
    description: String(input.description ?? ""),
    poolWeights: clone(poolWeights),
    allowedRoomTypes: [...allowedRoomTypes],
    allowedTemplateIds: allowedTemplateIds ? [...allowedTemplateIds] : null,
    minimumSizeTier,
    minimumFootprint: clone(minimumFootprint),
    density,
    variants,
    metadata: clone(input.metadata ?? {}),
  };
}


function normalizeCompositeComponent(input, compositeId, variantId, index) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError(`Composite "${compositeId}" variant "${variantId}" component ${index} must be an object.`);
  }
  assertId(input.patternId, `Composite "${compositeId}" component patternId`);
  const region = input.region ?? { x: 0, y: 0, width: 1, height: 1 };
  const scale = input.scale ?? { width: 1, height: 1 };
  for (const [label, value] of [["region", region], ["scale", scale]]) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new TypeError(`Composite "${compositeId}" component ${label} must be an object.`);
    }
  }
  for (const key of ["x", "y", "width", "height"]) {
    if (!Number.isFinite(region[key])) {
      throw new TypeError(`Composite "${compositeId}" component region.${key} must be finite.`);
    }
  }
  for (const key of ["width", "height"]) {
    if (!Number.isFinite(scale[key]) || scale[key] <= 0 || scale[key] > 2) {
      throw new RangeError(`Composite "${compositeId}" component scale.${key} must be in (0, 2].`);
    }
  }
  if (region.x < 0 || region.y < 0 || region.width <= 0 || region.height <= 0 ||
      region.x + region.width > 1 || region.y + region.height > 1) {
    throw new RangeError(`Composite "${compositeId}" component region must fit inside normalized room bounds.`);
  }
  const rotationOffset = input.rotationOffset ?? 0;
  if (!Number.isFinite(rotationOffset)) {
    throw new TypeError(`Composite "${compositeId}" component rotationOffset must be finite.`);
  }
  const idPrefix = input.idPrefix ?? `${input.patternId}-${index + 1}`;
  assertId(idPrefix, `Composite "${compositeId}" component idPrefix`);
  return {
    patternId: input.patternId,
    idPrefix,
    region: { x: region.x, y: region.y, width: region.width, height: region.height },
    scale: { width: scale.width, height: scale.height },
    rotationOffset,
  };
}

function normalizeComposite(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Multi-motif compositions must be objects.");
  }
  assertId(input.id, "Multi-motif composition id");
  const poolWeights = input.poolWeights ?? {};
  if (!poolWeights || typeof poolWeights !== "object" || Array.isArray(poolWeights)) {
    throw new TypeError(`Multi-motif composition "${input.id}" poolWeights must be an object.`);
  }
  for (const [poolId, weight] of Object.entries(poolWeights)) {
    assertId(poolId, `Multi-motif composition "${input.id}" pool id`);
    if (!Number.isFinite(weight) || weight < 0) {
      throw new TypeError(`Multi-motif composition "${input.id}" has an invalid weight for "${poolId}".`);
    }
  }
  if (!Object.values(poolWeights).some(weight => weight > 0)) {
    throw new RangeError(`Multi-motif composition "${input.id}" must have a positive pool weight.`);
  }
  const allowedRoomTypes = input.allowedRoomTypes ?? ["combat"];
  const allowedTemplateIds = input.allowedTemplateIds ?? null;
  for (const [label, values] of [["allowedRoomTypes", allowedRoomTypes], ["allowedTemplateIds", allowedTemplateIds]]) {
    if (values !== null && (!Array.isArray(values) || values.some(value => typeof value !== "string" || !value.trim()))) {
      throw new TypeError(`Multi-motif composition "${input.id}" ${label} must be null or an array of non-empty ids.`);
    }
  }
  const minimumSizeTier = input.minimumSizeTier ?? "medium";
  if (!["small", "medium", "large"].includes(minimumSizeTier)) {
    throw new TypeError(`Multi-motif composition "${input.id}" has an invalid minimumSizeTier.`);
  }
  const minimumFootprint = input.minimumFootprint ?? { width: 1, height: 1 };
  if (!Number.isInteger(minimumFootprint.width) || !Number.isInteger(minimumFootprint.height) ||
      minimumFootprint.width < 1 || minimumFootprint.height < 1) {
    throw new TypeError(`Multi-motif composition "${input.id}" minimumFootprint must contain positive integer dimensions.`);
  }
  if (!ROOM_DENSITIES.has(input.density) || !["medium", "dense"].includes(input.density)) {
    throw new TypeError(`Multi-motif composition "${input.id}" must use medium or dense density.`);
  }
  if (!Array.isArray(input.variants) || input.variants.length === 0) {
    throw new TypeError(`Multi-motif composition "${input.id}" must define at least one variant.`);
  }
  const variants = input.variants.map((variantInput, variantIndex) => {
    const variantId = variantInput.id ?? `variant-${variantIndex + 1}`;
    assertId(variantId, `Multi-motif composition "${input.id}" variant id`);
    const weight = variantInput.weight ?? 1;
    if (!Number.isFinite(weight) || weight < 0) {
      throw new TypeError(`Multi-motif composition "${input.id}" variant "${variantId}" weight must be non-negative.`);
    }
    if (!Array.isArray(variantInput.components) || variantInput.components.length < 2) {
      throw new TypeError(`Multi-motif composition "${input.id}" variant "${variantId}" requires at least two components.`);
    }
    const components = variantInput.components.map((component, index) => (
      normalizeCompositeComponent(component, input.id, variantId, index)
    ));
    const prefixes = components.map(component => component.idPrefix);
    if (new Set(prefixes).size !== prefixes.length) {
      throw new Error(`Multi-motif composition "${input.id}" variant "${variantId}" has duplicate component id prefixes.`);
    }
    return { id: variantId, weight, components };
  });
  if (!variants.some(variant => variant.weight > 0)) {
    throw new RangeError(`Multi-motif composition "${input.id}" must have a positive-weight variant.`);
  }
  return {
    id: input.id,
    name: String(input.name ?? input.id),
    description: String(input.description ?? ""),
    poolWeights: clone(poolWeights),
    allowedRoomTypes: [...allowedRoomTypes],
    allowedTemplateIds: allowedTemplateIds ? [...allowedTemplateIds] : null,
    minimumSizeTier,
    minimumFootprint: clone(minimumFootprint),
    density: input.density,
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

function transformComponentPlacements(placements, component) {
  return placements.map(placement => ({
    ...placement,
    id: `${component.idPrefix}-${placement.id}`,
    x: component.region.x + placement.x * component.region.width,
    y: component.region.y + placement.y * component.region.height,
    width: placement.width * component.scale.width,
    height: placement.height * component.scale.height,
    rotation: (placement.rotation ?? 0) + component.rotationOffset,
    metadata: {
      ...clone(placement.metadata ?? {}),
      sourcePatternId: component.patternId,
      sourcePlacementId: placement.id,
      componentIdPrefix: component.idPrefix,
    },
  }));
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
  constructor({ patterns = [], compositions = [] } = {}) {
    if (!Array.isArray(patterns)) throw new TypeError("ProceduralRoomPatternRegistry patterns must be an array.");
    if (!Array.isArray(compositions)) throw new TypeError("ProceduralRoomPatternRegistry compositions must be an array.");
    this.patterns = new Map();
    this.compositions = new Map();
    for (const pattern of patterns) this.register(pattern);
    for (const composition of compositions) this.registerComposition(composition);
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

  registerComposition(input) {
    const composition = normalizeComposite(input);
    if (this.compositions.has(composition.id) || this.patterns.has(composition.id)) {
      throw new Error(`Duplicate procedural pattern or composition "${composition.id}".`);
    }
    for (const variant of composition.variants) {
      for (const component of variant.components) {
        if (!this.patterns.has(component.patternId)) {
          throw new Error(`Multi-motif composition "${composition.id}" references unknown pattern "${component.patternId}".`);
        }
      }
    }
    this.compositions.set(composition.id, composition);
    return this.getComposition(composition.id);
  }

  getComposition(id) {
    const composition = this.compositions.get(id);
    return composition ? clone(composition) : null;
  }

  listPool(poolId) {
    return [...this.patterns.values()]
      .filter(pattern => (pattern.poolWeights[poolId] ?? 0) > 0)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(clone);
  }

  listCompositions(poolId) {
    return [...this.compositions.values()]
      .filter(composition => (composition.poolWeights[poolId] ?? 0) > 0)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(clone);
  }

  _generateComposite(composition, room, {
    poolId, obstaclePoolId, seed, validationOptions, maxAttemptsPerVariant,
  }, random) {
    const sizeRank = { small: 0, medium: 1, large: 2 };
    if (composition.allowedRoomTypes && !composition.allowedRoomTypes.includes(room.type)) return null;
    if (composition.allowedTemplateIds && !composition.allowedTemplateIds.includes(room.templateId ?? room.shape)) return null;
    if (sizeRank[room.sizeTier ?? "medium"] < sizeRank[composition.minimumSizeTier]) return null;
    if (room.footprint.width < composition.minimumFootprint.width ||
        room.footprint.height < composition.minimumFootprint.height) return null;

    const variants = weightedOrder(composition.variants.filter(variant => variant.weight > 0), random);
    for (const variant of variants) {
      for (let attempt = 0; attempt < maxAttemptsPerVariant; attempt++) {
        const placements = [];
        const componentMotifs = [];
        let compatible = true;

        for (const component of variant.components) {
          const sourcePattern = this.patterns.get(component.patternId);
          if (!sourcePattern || (sourcePattern.poolWeights[poolId] ?? 0) <= 0 || !supportsRoom(sourcePattern, room)) {
            compatible = false;
            break;
          }
          const eligibleVariants = sourcePattern.variants.filter(sourceVariant => (
            sourceVariant.weight > 0 && supportsObstaclePool(sourceVariant, obstaclePoolId)
          ));
          const sourceVariant = chooseWeighted(eligibleVariants, random);
          if (!sourceVariant) {
            compatible = false;
            break;
          }
          const generated = buildAttempt(sourceVariant, random);
          const transformed = transformComponentPlacements(generated, component);
          placements.push(...transformed);
          componentMotifs.push({
            patternId: sourcePattern.id,
            patternName: sourcePattern.name,
            variantId: sourceVariant.id,
            idPrefix: component.idPrefix,
            placementIds: transformed.map(placement => placement.id),
            region: clone(component.region),
            scale: clone(component.scale),
          });
        }

        if (!compatible || inferDensity(placements.length) !== composition.density) continue;
        const report = validateRoomLayout(room, placements, validationOptions);
        if (!report.valid) continue;

        return {
          version: 1,
          layoutId: `procedural_composite_${composition.id}`,
          poolId,
          variantId: `${variant.id}-attempt-${attempt + 1}`,
          seed,
          density: composition.density,
          obstacleCount: placements.length,
          fallbackUsed: false,
          compositionType: "procedural",
          compositionMode: "multi-motif",
          compositionId: composition.id,
          componentMotifs,
          placements: resolvePlacements(room, placements),
          validationWarnings: clone(report.warnings),
          validationSummary: clone(report.quality ?? null),
          metadata: {
            ...clone(composition.metadata),
            compositionName: composition.name,
            compositionDescription: composition.description,
            componentMotifIds: componentMotifs.map(component => component.patternId),
            generationAttempt: attempt + 1,
          },
        };
      }
    }
    return null;
  }

  generateForRoom(room, {
    poolId = "starter",
    obstaclePoolId = null,
    seed = 0,
    density = null,
    validationOptions = {},
    maxAttemptsPerVariant = 8,
  } = {}) {
    if (!room || typeof room.id !== "string") throw new TypeError("generateForRoom requires a room definition.");
    assertId(poolId, "Procedural pattern poolId");
    if (obstaclePoolId !== null) assertId(obstaclePoolId, "Obstacle pool id");
    if (density !== null && !ROOM_DENSITIES.has(density)) throw new TypeError(`Unsupported procedural obstacle density "${density}".`);
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new TypeError("Procedural pattern seed must be an unsigned 32-bit integer.");
    if (!Number.isInteger(maxAttemptsPerVariant) || maxAttemptsPerVariant < 1 || maxAttemptsPerVariant > 32) {
      throw new RangeError("maxAttemptsPerVariant must be an integer between 1 and 32.");
    }

    const random = createRandom(seed);
    const patternCandidates = [...this.patterns.values()]
      .filter(pattern => (pattern.poolWeights[poolId] ?? 0) > 0 && supportsRoom(pattern, room) &&
        (density === null || pattern.density === density))
      .map(pattern => ({ kind: "pattern", definition: pattern, weight: pattern.poolWeights[poolId] }));
    const compositeCandidates = [...this.compositions.values()]
      .filter(composition => (composition.poolWeights[poolId] ?? 0) > 0 &&
        (density === null || composition.density === density))
      .map(composition => ({ kind: "composite", definition: composition, weight: composition.poolWeights[poolId] }));
    const candidates = [...patternCandidates, ...compositeCandidates]
      .sort((a, b) => a.definition.id.localeCompare(b.definition.id));

    for (const candidate of weightedOrder(candidates, random)) {
      if (candidate.kind === "composite") {
        const assignment = this._generateComposite(candidate.definition, room, {
          poolId,
          obstaclePoolId,
          seed,
          validationOptions,
          maxAttemptsPerVariant,
        }, random);
        if (assignment) return { ...assignment, poolId };
        continue;
      }

      const pattern = candidate.definition;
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
            density: pattern.density,
            obstacleCount: generated.length,
            fallbackUsed: false,
            compositionType: "procedural",
            compositionMode: "single-motif",
            compositionId: pattern.id,
            placements: resolvePlacements(room, generated),
            validationWarnings: clone(report.warnings),
            validationSummary: clone(report.quality ?? null),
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
    // Preserve the original pattern-array serialization contract.
    return [...this.patterns.values()].map(clone);
  }

  toDefinitionJSON() {
    return {
      patterns: [...this.patterns.values()].map(clone),
      compositions: [...this.compositions.values()].map(clone),
    };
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
        density: "light",
        minimumSizeTier: "small",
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
        id: "four_pillar_cross",
        name: "Four Pillar Crossfire",
        description: "Four pillars form broad firing lanes while leaving the center open.",
        poolWeights: { starter: 2, intermediate: 2, complex: 1 },
        density: "medium",
        minimumSizeTier: "medium",
        variants: [
          {
            id: "corner-cover",
            weight: 1,
            placements: [
              { id: "pillar-nw", definitionId: "stone_pillar", x: 0.30, y: 0.30, width: 0.072, height: 0.072, jitter: 0.008, obstaclePools: ["minimal", "mixed", "dangerous"] },
              { id: "pillar-ne", definitionId: "stone_pillar", x: 0.70, y: 0.30, width: 0.072, height: 0.072, jitter: 0.008, obstaclePools: ["minimal", "mixed", "dangerous"] },
              { id: "pillar-sw", definitionId: "stone_pillar", x: 0.30, y: 0.70, width: 0.072, height: 0.072, jitter: 0.008, obstaclePools: ["minimal", "mixed", "dangerous"] },
              { id: "pillar-se", definitionId: "stone_pillar", x: 0.70, y: 0.70, width: 0.072, height: 0.072, jitter: 0.008, obstaclePools: ["minimal", "mixed", "dangerous"] },
            ],
          },
        ],
        metadata: { intent: "medium-four-way-cover", minimumObstacleCount: 4 },
      },
      {
        id: "staggered_barricades",
        name: "Procedural Staggered Barricades",
        description: "Four barricades receive small seeded offsets and orientation changes.",
        poolWeights: { starter: 0, intermediate: 3, complex: 3 },
        density: "medium",
        minimumSizeTier: "medium",
        variants: [
          {
            id: "rising",
            weight: 1,
            placements: [
              { id: "barricade-nw", definitionId: "wooden_barricade", x: 0.26, y: 0.31, width: 0.13, height: 0.04, rotation: -0.12, jitter: 0.012, obstaclePools: ["mixed", "dangerous"] },
              { id: "barricade-ne", definitionId: "wooden_barricade", x: 0.74, y: 0.31, width: 0.13, height: 0.04, rotation: 0.12, jitter: 0.012, obstaclePools: ["mixed", "dangerous"] },
              { id: "barricade-sw", definitionId: "wooden_barricade", x: 0.26, y: 0.69, width: 0.13, height: 0.04, rotation: 0.12, jitter: 0.012, obstaclePools: ["mixed", "dangerous"] },
              { id: "barricade-se", definitionId: "wooden_barricade", x: 0.74, y: 0.69, width: 0.13, height: 0.04, rotation: -0.12, jitter: 0.012, obstaclePools: ["mixed", "dangerous"] },
            ],
          },
          {
            id: "falling",
            weight: 1,
            mirrorX: true,
            placements: [
              { id: "barricade-nw", definitionId: "wooden_barricade", x: 0.26, y: 0.31, width: 0.13, height: 0.04, rotation: 0.12, jitter: 0.012, obstaclePools: ["mixed", "dangerous"] },
              { id: "barricade-ne", definitionId: "wooden_barricade", x: 0.74, y: 0.31, width: 0.13, height: 0.04, rotation: -0.12, jitter: 0.012, obstaclePools: ["mixed", "dangerous"] },
              { id: "barricade-sw", definitionId: "wooden_barricade", x: 0.26, y: 0.69, width: 0.13, height: 0.04, rotation: -0.12, jitter: 0.012, obstaclePools: ["mixed", "dangerous"] },
              { id: "barricade-se", definitionId: "wooden_barricade", x: 0.74, y: 0.69, width: 0.13, height: 0.04, rotation: 0.12, jitter: 0.012, obstaclePools: ["mixed", "dangerous"] },
            ],
          },
        ],
        metadata: { intent: "variable-cover", source: "procedural-motif" },
      },
      {
        id: "six_pillar_lanes",
        name: "Six Pillar Lanes",
        description: "Six seeded pillar positions create several possible cover routes in a large room.",
        poolWeights: { starter: 0, intermediate: 0.8, complex: 1 },
        density: "medium",
        minimumSizeTier: "large",
        variants: [
          {
            id: "outer-lanes",
            weight: 1,
            placements: [
              { id: "pillar-nw", definitionId: "stone_pillar", x: 0.27, y: 0.27, width: 0.068, height: 0.068, jitter: 0.006, obstaclePools: ["mixed", "dangerous"] },
              { id: "pillar-ne", definitionId: "stone_pillar", x: 0.73, y: 0.27, width: 0.068, height: 0.068, jitter: 0.006, obstaclePools: ["mixed", "dangerous"] },
              { id: "pillar-left", definitionId: "stone_pillar", x: 0.20, y: 0.40, width: 0.068, height: 0.068, jitter: 0.006, obstaclePools: ["mixed", "dangerous"] },
              { id: "pillar-right", definitionId: "stone_pillar", x: 0.80, y: 0.60, width: 0.068, height: 0.068, jitter: 0.006, obstaclePools: ["mixed", "dangerous"] },
              { id: "pillar-sw", definitionId: "stone_pillar", x: 0.27, y: 0.73, width: 0.068, height: 0.068, jitter: 0.006, obstaclePools: ["mixed", "dangerous"] },
              { id: "pillar-se", definitionId: "stone_pillar", x: 0.73, y: 0.73, width: 0.068, height: 0.068, jitter: 0.006, obstaclePools: ["mixed", "dangerous"] },
            ],
          },
        ],
        metadata: { intent: "six-position-cover", minimumObstacleCount: 4 },
      },
      {
        id: "mixed_cover_field",
        name: "Mixed Cover Field",
        description: "Four pillars and four short stone walls form a more involved late-game cover arrangement.",
        poolWeights: { starter: 0, intermediate: 0.8, complex: 3 },
        density: "dense",
        minimumSizeTier: "medium",
        variants: [
          {
            id: "offset-field",
            weight: 1,
            placements: [
              { id: "pillar-nw", definitionId: "stone_pillar", x: 0.30, y: 0.28, width: 0.065, height: 0.065, jitter: 0.008, obstaclePools: ["mixed", "dangerous"] },
              { id: "pillar-ne", definitionId: "stone_pillar", x: 0.70, y: 0.28, width: 0.065, height: 0.065, jitter: 0.008, obstaclePools: ["mixed", "dangerous"] },
              { id: "pillar-sw", definitionId: "stone_pillar", x: 0.30, y: 0.72, width: 0.065, height: 0.065, jitter: 0.008, obstaclePools: ["mixed", "dangerous"] },
              { id: "pillar-se", definitionId: "stone_pillar", x: 0.70, y: 0.72, width: 0.065, height: 0.065, jitter: 0.008, obstaclePools: ["mixed", "dangerous"] },
              { id: "wall-nw", definitionId: "stone_wall_segment", x: 0.20, y: 0.38, width: 0.13, height: 0.035, rotation: 0.30, jitter: 0.006, obstaclePools: ["mixed", "dangerous"] },
              { id: "wall-ne", definitionId: "stone_wall_segment", x: 0.80, y: 0.38, width: 0.13, height: 0.035, rotation: -0.30, jitter: 0.006, obstaclePools: ["mixed", "dangerous"] },
              { id: "wall-sw", definitionId: "stone_wall_segment", x: 0.20, y: 0.62, width: 0.13, height: 0.035, rotation: -0.30, jitter: 0.006, obstaclePools: ["mixed", "dangerous"] },
              { id: "wall-se", definitionId: "stone_wall_segment", x: 0.80, y: 0.62, width: 0.13, height: 0.035, rotation: 0.30, jitter: 0.006, obstaclePools: ["mixed", "dangerous"] },
            ],
          },
        ],
        metadata: { intent: "advanced-cover-and-lanes", source: "procedural-motif", minimumObstacleCount: 7 },
      },
      {
        id: "hazard_edges",
        name: "Hazardous Edges",
        description: "Four pit or spike patches are placed away from the center and entrance approach lanes.",
        poolWeights: { starter: 0, intermediate: 0.5, complex: 2 },
        density: "medium",
        minimumSizeTier: "medium",
        variants: [
          {
            id: "pit-pair",
            weight: 2,
            placements: [
              { id: "pit-nw", definitionId: "pit", x: 0.30, y: 0.30, width: 0.085, height: 0.085, jitter: 0.008, obstaclePools: ["dangerous"] },
              { id: "pit-ne", definitionId: "pit", x: 0.70, y: 0.30, width: 0.085, height: 0.085, jitter: 0.008, obstaclePools: ["dangerous"] },
              { id: "pit-sw", definitionId: "pit", x: 0.30, y: 0.70, width: 0.085, height: 0.085, jitter: 0.008, obstaclePools: ["dangerous"] },
              { id: "pit-se", definitionId: "pit", x: 0.70, y: 0.70, width: 0.085, height: 0.085, jitter: 0.008, obstaclePools: ["dangerous"] },
            ],
          },
          {
            id: "spike-pair",
            weight: 1,
            mirrorX: true,
            placements: [
              { id: "spikes-nw", definitionId: "spike_trap", x: 0.30, y: 0.30, width: 0.08, height: 0.08, jitter: 0.008, obstaclePools: ["dangerous"] },
              { id: "spikes-ne", definitionId: "spike_trap", x: 0.70, y: 0.30, width: 0.08, height: 0.08, jitter: 0.008, obstaclePools: ["dangerous"] },
              { id: "spikes-sw", definitionId: "spike_trap", x: 0.30, y: 0.70, width: 0.08, height: 0.08, jitter: 0.008, obstaclePools: ["dangerous"] },
              { id: "spikes-se", definitionId: "spike_trap", x: 0.70, y: 0.70, width: 0.08, height: 0.08, jitter: 0.008, obstaclePools: ["dangerous"] },
            ],
          },
        ],
        metadata: { intent: "environmental-hazard", source: "procedural-motif" },
      },
    ],
    compositions: [
      {
        id: "pillar_barricade_skirmish",
        name: "Pillar and Barricade Skirmish",
        description: "Combines a small pillar motif with a separate staggered barricade motif.",
        poolWeights: { starter: 0, intermediate: 5, complex: 4 },
        density: "medium",
        minimumSizeTier: "medium",
        allowedTemplateIds: ["square", "rectangle"],
        variants: [
          {
            id: "pillars-left-barricades-right",
            weight: 2,
            components: [
              {
                patternId: "pillar_scatter",
                idPrefix: "pillar-group",
                region: { x: 0.04, y: 0.10, width: 0.44, height: 0.80 },
              },
              {
                patternId: "staggered_barricades",
                idPrefix: "barricade-group",
                region: { x: 0.52, y: 0.10, width: 0.44, height: 0.80 },
              },
            ],
          },
          {
            id: "barricades-left-pillars-right",
            weight: 1,
            components: [
              {
                patternId: "staggered_barricades",
                idPrefix: "barricade-group",
                region: { x: 0.04, y: 0.10, width: 0.44, height: 0.80 },
              },
              {
                patternId: "pillar_scatter",
                idPrefix: "pillar-group",
                region: { x: 0.52, y: 0.10, width: 0.44, height: 0.80 },
              },
            ],
          },
        ],
        metadata: { intent: "medium-mixed-cover", source: "composite-pattern", designVersion: 1 },
      },
      {
        id: "pillar_barricade_crossfire",
        name: "Pillar and Barricade Crossfire",
        description: "Combines two pillar lanes with a separate set of staggered wooden barricades.",
        poolWeights: { starter: 0, intermediate: 5, complex: 6 },
        density: "dense",
        minimumSizeTier: "medium",
        allowedTemplateIds: ["square", "rectangle"],
        variants: [
          {
            id: "pillars-left-barricades-right",
            weight: 2,
            components: [
              {
                patternId: "four_pillar_cross",
                idPrefix: "pillar-group",
                region: { x: 0.04, y: 0.10, width: 0.44, height: 0.80 },
              },
              {
                patternId: "staggered_barricades",
                idPrefix: "barricade-group",
                region: { x: 0.52, y: 0.10, width: 0.44, height: 0.80 },
              },
            ],
          },
          {
            id: "barricades-left-pillars-right",
            weight: 1,
            components: [
              {
                patternId: "staggered_barricades",
                idPrefix: "barricade-group",
                region: { x: 0.04, y: 0.10, width: 0.44, height: 0.80 },
              },
              {
                patternId: "four_pillar_cross",
                idPrefix: "pillar-group",
                region: { x: 0.52, y: 0.10, width: 0.44, height: 0.80 },
              },
            ],
          },
        ],
        metadata: { intent: "multi-motif-cover", source: "composite-pattern", designVersion: 1 },
      },
      {
        id: "pillar_hazard_crossfire",
        name: "Pillars and Hazard Fields",
        description: "Pairs a pillar formation with a separated set of floor hazards.",
        poolWeights: { starter: 0, intermediate: 0, complex: 4 },
        density: "dense",
        minimumSizeTier: "medium",
        allowedTemplateIds: ["square", "rectangle"],
        variants: [
          {
            id: "cover-left-hazards-right",
            weight: 1,
            components: [
              {
                patternId: "four_pillar_cross",
                idPrefix: "pillar-group",
                region: { x: 0.04, y: 0.10, width: 0.44, height: 0.80 },
              },
              {
                patternId: "hazard_edges",
                idPrefix: "hazard-group",
                region: { x: 0.52, y: 0.10, width: 0.44, height: 0.80 },
              },
            ],
          },
          {
            id: "hazards-left-cover-right",
            weight: 1,
            components: [
              {
                patternId: "hazard_edges",
                idPrefix: "hazard-group",
                region: { x: 0.04, y: 0.10, width: 0.44, height: 0.80 },
              },
              {
                patternId: "four_pillar_cross",
                idPrefix: "pillar-group",
                region: { x: 0.52, y: 0.10, width: 0.44, height: 0.80 },
              },
            ],
          },
        ],
        metadata: { intent: "mixed-cover-and-hazards", source: "composite-pattern", designVersion: 1 },
      },
      {
        id: "large_pillar_barricade_field",
        name: "Large Pillar and Barricade Field",
        description: "Combines six pillar positions with four compact barricades in a large room.",
        poolWeights: { starter: 0, intermediate: 0, complex: 3 },
        density: "dense",
        minimumSizeTier: "large",
        allowedTemplateIds: ["square", "rectangle"],
        variants: [
          {
            id: "outer-pillars-inner-barricades",
            weight: 1,
            components: [
              {
                patternId: "six_pillar_lanes",
                idPrefix: "pillar-group",
                region: { x: 0, y: 0, width: 1, height: 1 },
              },
              {
                patternId: "staggered_barricades",
                idPrefix: "barricade-group",
                region: { x: 0.40, y: 0.16, width: 0.20, height: 0.68 },
                scale: { width: 0.58, height: 0.80 },
              },
            ],
          },
        ],
        metadata: { intent: "large-ten-object-cover-field", source: "composite-pattern", designVersion: 1 },
      },
    ],
  });
}
