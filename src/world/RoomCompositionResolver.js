import { validateRoomLayout } from "./RoomLayoutValidator.js";
function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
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

const DENSITY_KEYS = ["light", "medium", "dense"];

function normalizeDensityWeights(input) {
  if (input == null) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("obstacleDensityWeights must be an object or null.");
  }
  const normalized = {};
  for (const key of DENSITY_KEYS) {
    const value = input[key] ?? 0;
    if (!Number.isFinite(value) || value < 0) {
      throw new TypeError(`obstacleDensityWeights.${key} must be a finite non-negative number.`);
    }
    normalized[key] = value;
  }
  const unknown = Object.keys(input).filter(key => !DENSITY_KEYS.includes(key));
  if (unknown.length) throw new TypeError(`Unknown obstacle density key(s): ${unknown.join(", ")}.`);
  if (Object.values(normalized).every(value => value === 0)) {
    throw new RangeError("obstacleDensityWeights must contain at least one positive weight.");
  }
  return normalized;
}

function weightedOrder(entries, random) {
  const remaining = [...entries];
  const result = [];
  while (remaining.length) {
    const total = remaining.reduce((sum, entry) => sum + entry.weight, 0);
    if (total <= 0) break;
    let value = random() * total;
    let selected = remaining[remaining.length - 1];
    for (const entry of remaining) {
      value -= entry.weight;
      if (value < 0) { selected = entry; break; }
    }
    result.push(selected);
    remaining.splice(remaining.indexOf(selected), 1);
  }
  return result;
}

function normalizeWeights(input) {
  const weights = input ?? { open: 35, authored: 40, procedural: 25 };
  if (!weights || typeof weights !== "object" || Array.isArray(weights)) {
    throw new TypeError("roomCompositionWeights must be an object.");
  }
  const normalized = {};
  for (const key of ["open", "authored", "procedural"]) {
    const value = weights[key] ?? 0;
    if (!Number.isFinite(value) || value < 0) {
      throw new TypeError(`roomCompositionWeights.${key} must be a finite non-negative number.`);
    }
    normalized[key] = value;
  }
  const unknown = Object.keys(weights).filter(key => !["open", "authored", "procedural"].includes(key));
  if (unknown.length) throw new TypeError(`Unknown room composition type(s): ${unknown.join(", ")}.`);
  if (Object.values(normalized).every(value => value === 0)) {
    throw new RangeError("roomCompositionWeights must contain at least one positive weight.");
  }
  return normalized;
}

function chooseStrategy(weights, random) {
  const entries = Object.entries(weights).filter(([, weight]) => weight > 0);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let value = random() * total;
  for (const [strategy, weight] of entries) {
    value -= weight;
    if (value < 0) return strategy;
  }
  return entries[entries.length - 1][0];
}

/**
 * Resolves the filling strategy for one room. Authored layouts and generated
 * procedural motifs return the same persisted roomLayout shape consumed by
 * RoomDefinition and RoomEnvironmentRuntime.
 */
export default class RoomCompositionResolver {
  constructor({ authoredLayoutRegistry, proceduralPatternRegistry } = {}) {
    if (!authoredLayoutRegistry || typeof authoredLayoutRegistry.selectForRoom !== "function" ||
        typeof authoredLayoutRegistry.get !== "function") {
      throw new TypeError("RoomCompositionResolver requires an authored layout registry.");
    }
    if (!proceduralPatternRegistry || typeof proceduralPatternRegistry.generateForRoom !== "function") {
      throw new TypeError("RoomCompositionResolver requires a procedural pattern registry.");
    }
    this.authoredLayoutRegistry = authoredLayoutRegistry;
    this.proceduralPatternRegistry = proceduralPatternRegistry;
  }

  createOpenAssignment(room, { poolId, seed, fallbackUsed = false, fallbackReason = null, validationOptions = {} } = {}) {
    const fallback = this.authoredLayoutRegistry.get("open_basic");
    if (!fallback) throw new Error('RoomCompositionResolver requires the "open_basic" authored layout.');
    const emptyVariant = fallback.variants.find(variant => variant.weight > 0 && variant.placements.length === 0);
    if (!emptyVariant) throw new Error('The "open_basic" layout must contain a positive-weight empty variant.');
    const validationReport = validateRoomLayout(room, [], validationOptions);
    return {
      version: 1,
      layoutId: "open_basic",
      poolId,
      variantId: emptyVariant.id,
      seed,
      fallbackUsed,
      ...(fallbackReason ? { fallbackReason } : {}),
      compositionType: "open",
      compositionId: "open_basic",
      density: "open",
      obstacleCount: 0,
      placements: [],
      validationWarnings: clone(validationReport.warnings),
      validationSummary: clone(validationReport.quality ?? null),
      metadata: clone(fallback.metadata),
    };
  }

  resolveForRoom(room, {
    poolId = "starter",
    obstaclePoolId = null,
    seed = 0,
    roomCompositionWeights = null,
    obstacleDensityWeights = null,
    validationOptions = {},
  } = {}) {
    if (!room || typeof room.id !== "string") throw new TypeError("resolveForRoom requires a room definition.");
    if (typeof poolId !== "string" || !poolId.trim()) throw new TypeError("Room composition poolId must be a non-empty string.");
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new TypeError("Room composition seed must be an unsigned 32-bit integer.");

    const weights = normalizeWeights(roomCompositionWeights);
    const densityWeights = normalizeDensityWeights(obstacleDensityWeights);
    // Shops and treasure rooms stay intentionally readable in this first
    // composition pass. Their dedicated arrangements can be added later.
    if (room.type !== "combat") {
      return this.createOpenAssignment(room, { poolId, seed, validationOptions });
    }

    const random = createRandom(seed);
    const strategy = chooseStrategy(weights, random);
    if (strategy === "open") return this.createOpenAssignment(room, { poolId, seed, validationOptions });

    // Give each strategy an independent sub-seed so internal registry changes
    // cannot alter strategy selection or a different room's generated content.
    const selectionSeed = Math.floor(random() * 0x100000000) >>> 0;
    const densityOrder = densityWeights
      ? weightedOrder(DENSITY_KEYS
        .filter(key => densityWeights[key] > 0)
        .map(key => ({ density: key, weight: densityWeights[key] })), createRandom(selectionSeed))
      : [{ density: null, weight: 1 }];
    const requestedDensity = densityOrder[0]?.density ?? null;
    let lastFailure = null;

    for (let densityIndex = 0; densityIndex < densityOrder.length; densityIndex++) {
      const density = densityOrder[densityIndex].density;
      if (strategy === "authored") {
        const assignment = this.authoredLayoutRegistry.selectForRoom(room, {
          poolId,
          obstaclePoolId,
          seed: (selectionSeed + densityIndex) >>> 0,
          density,
          validationOptions,
          excludeLayoutIds: ["open_basic"],
        });
        if (!assignment.fallbackUsed && assignment.placements.length > 0) {
          return {
            ...assignment,
            compositionType: "authored",
            compositionId: assignment.layoutId,
            ...(densityWeights ? { requestedDensity, densityFallbackUsed: densityIndex > 0 } : {}),
          };
        }
        lastFailure = assignment.fallbackReason ?? "no-valid-authored-layout";
        continue;
      }

      const assignment = this.proceduralPatternRegistry.generateForRoom(room, {
        poolId,
        obstaclePoolId,
        seed: (selectionSeed + densityIndex) >>> 0,
        density,
        validationOptions,
      });
      if (assignment) {
        return {
          ...assignment,
          selectionSeed,
          ...(densityWeights ? { requestedDensity, densityFallbackUsed: densityIndex > 0 } : {}),
        };
      }
      lastFailure = "no-valid-procedural-pattern";
    }

    return this.createOpenAssignment(room, {
      poolId,
      seed,
      fallbackUsed: true,
      fallbackReason: lastFailure ?? `no-valid-${strategy}-layout`,
      validationOptions,
    });
  }
}

export function createDefaultRoomCompositionResolver({ authoredLayoutRegistry, proceduralPatternRegistry } = {}) {
  return new RoomCompositionResolver({ authoredLayoutRegistry, proceduralPatternRegistry });
}
