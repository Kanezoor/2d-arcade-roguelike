import { isPointInsideRoom } from "./RoomGeometry.js";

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

function shuffle(values, random) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

function normalizeSlot(slot, profileId) {
  if (!slot || typeof slot !== "object" || Array.isArray(slot)) {
    throw new TypeError(`Spawn profile "${profileId}" slots must be objects.`);
  }
  if (typeof slot.id !== "string" || !slot.id.trim()) {
    throw new TypeError(`Spawn profile "${profileId}" contains a slot without an id.`);
  }
  if (![slot.x, slot.y].every(Number.isFinite) || slot.x <= 0 || slot.x >= 1 || slot.y <= 0 || slot.y >= 1) {
    throw new RangeError(`Spawn profile "${profileId}" slot "${slot.id}" requires normalized x/y values between 0 and 1.`);
  }
  const allowedRoles = slot.allowedRoles ?? ["melee", "ranged", "heavy", "charger", "support"];
  if (!Array.isArray(allowedRoles) || !allowedRoles.length || allowedRoles.some(role => typeof role !== "string" || !role.trim())) {
    throw new TypeError(`Spawn profile "${profileId}" slot "${slot.id}" requires allowedRoles.`);
  }
  return {
    id: slot.id,
    x: slot.x,
    y: slot.y,
    allowedRoles: [...new Set(allowedRoles)],
    clearance: Number.isFinite(slot.clearance) ? Math.max(0, slot.clearance) : 42,
  };
}

function normalizeProfile(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Room spawn profiles must be objects.");
  }
  if (typeof input.id !== "string" || !input.id.trim()) {
    throw new TypeError("Room spawn profiles require a non-empty id.");
  }
  if (!Array.isArray(input.poolIds) || !input.poolIds.length || input.poolIds.some(id => typeof id !== "string" || !id.trim())) {
    throw new TypeError(`Spawn profile "${input.id}" requires poolIds.`);
  }
  if (!Array.isArray(input.slots) || input.slots.length < 1) {
    throw new TypeError(`Spawn profile "${input.id}" requires at least one slot.`);
  }
  const slots = input.slots.map(slot => normalizeSlot(slot, input.id));
  if (new Set(slots.map(slot => slot.id)).size !== slots.length) {
    throw new Error(`Spawn profile "${input.id}" contains duplicate slot ids.`);
  }
  const minSlots = input.minSlots ?? Math.min(2, slots.length);
  if (!Number.isInteger(minSlots) || minSlots < 1 || minSlots > slots.length) {
    throw new RangeError(`Spawn profile "${input.id}" minSlots must be between 1 and its slot count.`);
  }
  const weight = input.weight ?? 1;
  const minWidth = input.minWidth ?? 0;
  const minHeight = input.minHeight ?? 0;
  if (!Number.isFinite(weight) || weight <= 0) {
    throw new TypeError(`Spawn profile "${input.id}" weight must be a positive finite number.`);
  }
  if (!Number.isFinite(minWidth) || minWidth < 0 || !Number.isFinite(minHeight) || minHeight < 0) {
    throw new TypeError(`Spawn profile "${input.id}" minimum dimensions must be non-negative finite numbers.`);
  }
  const allowedShapes = input.allowedShapes ?? ["square", "rectangle", "diamond", "circle", "octagon"];
  if (!Array.isArray(allowedShapes) || !allowedShapes.length || allowedShapes.some(shape => typeof shape !== "string")) {
    throw new TypeError(`Spawn profile "${input.id}" allowedShapes must be a non-empty array.`);
  }
  return {
    id: input.id,
    poolIds: [...new Set(input.poolIds)],
    allowedShapes: [...new Set(allowedShapes)],
    minWidth,
    minHeight,
    weight,
    minSlots,
    minPlayerDistance: Number.isFinite(input.minPlayerDistance) ? Math.max(0, input.minPlayerDistance) : 145,
    minEntryDistance: Number.isFinite(input.minEntryDistance) ? Math.max(0, input.minEntryDistance) : 112,
    minSpacing: Number.isFinite(input.minSpacing) ? Math.max(0, input.minSpacing) : 96,
    wallClearance: Number.isFinite(input.wallClearance) ? Math.max(0, input.wallClearance) : 48,
    slots,
  };
}

/**
 * Authored room-local spawn layouts. Slots are stable normalized anchors, not
 * random samples around the player. Runtime checks remove anchors blocked by
 * the room outline, cover, entry lanes or the current player position.
 */
export default class RoomSpawnProfileRegistry {
  constructor(profiles = []) {
    if (!Array.isArray(profiles)) throw new TypeError("RoomSpawnProfileRegistry profiles must be an array.");
    this.profiles = new Map();
    for (const profile of profiles) this.register(profile);
  }

  register(input) {
    const profile = normalizeProfile(input);
    if (this.profiles.has(profile.id)) throw new Error(`Duplicate room spawn profile "${profile.id}".`);
    this.profiles.set(profile.id, profile);
    return clone(profile);
  }

  get(id) {
    const profile = this.profiles.get(id);
    return profile ? clone(profile) : null;
  }

  list() {
    return [...this.profiles.values()].map(clone);
  }

  getCandidates(room, poolId) {
    if (!room || typeof room !== "object") throw new TypeError("getCandidates requires a room definition.");
    if (typeof poolId !== "string" || !poolId.trim()) throw new TypeError("Spawn pool id must be a non-empty string.");
    return [...this.profiles.values()].filter(profile =>
      profile.poolIds.includes(poolId) &&
      profile.allowedShapes.includes(room.shape ?? room.templateId ?? "rectangle") &&
      room.width >= profile.minWidth && room.height >= profile.minHeight
    );
  }

  selectForRoom(room, {
    poolId = "basic",
    seed = 0,
    environment = null,
    playerPosition = null,
    entryPositions = [],
    maxSlots = Infinity,
  } = {}) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
      throw new TypeError("Room spawn profile seed must be an unsigned 32-bit integer.");
    }
    if (!Array.isArray(entryPositions)) throw new TypeError("entryPositions must be an array.");
    const random = createRandom(seed);
    const candidates = shuffle(this.getCandidates(room, poolId), random);

    for (const profile of candidates) {
      const accepted = [];
      const orderedSlots = shuffle(profile.slots, random);
      for (const slot of orderedSlots) {
        if (accepted.length >= maxSlots) break;
        const point = {
          x: Math.round(slot.x * room.width),
          y: Math.round(slot.y * room.height),
        };
        if (!isPointInsideRoom(room, point.x, point.y, profile.wallClearance)) continue;
        if (typeof environment?.isPositionClear === "function" &&
            !environment.isPositionClear(point.x, point.y, slot.clearance)) continue;
        if (playerPosition && Number.isFinite(playerPosition.x) && Number.isFinite(playerPosition.y) &&
            Math.hypot(point.x - playerPosition.x, point.y - playerPosition.y) < profile.minPlayerDistance) continue;
        if (entryPositions.some(entry => entry && Number.isFinite(entry.x) && Number.isFinite(entry.y) &&
            Math.hypot(point.x - entry.x, point.y - entry.y) < profile.minEntryDistance)) continue;
        if (accepted.some(existing => Math.hypot(point.x - existing.x, point.y - existing.y) < profile.minSpacing)) continue;
        accepted.push({
          id: slot.id,
          x: point.x,
          y: point.y,
          role: slot.allowedRoles[0] === "melee" ? "melee" : slot.allowedRoles[0],
          allowedRoles: [...slot.allowedRoles],
        });
      }
      if (accepted.length >= profile.minSlots) {
        return {
          profileId: profile.id,
          poolId,
          seed,
          slots: accepted,
          requestedSlotCount: Math.min(profile.slots.length, maxSlots),
        };
      }
    }

    // Geometry-aware deterministic fallback anchors. These are still authored
    // room-relative points; no radius-based random spawning is reintroduced.
    const fallbackSlots = [
      { id: "fallback-nw", x: 0.28, y: 0.28, allowedRoles: ["melee", "heavy", "charger", "support"] },
      { id: "fallback-ne", x: 0.72, y: 0.28, allowedRoles: ["ranged", "heavy", "support"] },
      { id: "fallback-sw", x: 0.28, y: 0.72, allowedRoles: ["melee", "charger", "support"] },
      { id: "fallback-se", x: 0.72, y: 0.72, allowedRoles: ["melee", "ranged", "heavy", "charger", "support"] },
      { id: "fallback-n", x: 0.5, y: 0.2, allowedRoles: ["ranged", "heavy", "support"] },
      { id: "fallback-s", x: 0.5, y: 0.8, allowedRoles: ["melee", "charger", "support"] },
    ];
    const accepted = [];
    const fallbackRandom = createRandom((seed ^ 0x9e3779b9) >>> 0);
    for (const slot of shuffle(fallbackSlots, fallbackRandom)) {
      if (accepted.length >= maxSlots) break;
      const point = { x: Math.round(slot.x * room.width), y: Math.round(slot.y * room.height) };
      if (!isPointInsideRoom(room, point.x, point.y, 48)) continue;
      if (typeof environment?.isPositionClear === "function" && !environment.isPositionClear(point.x, point.y, 40)) continue;
      if (playerPosition && Math.hypot(point.x - playerPosition.x, point.y - playerPosition.y) < 125) continue;
      if (entryPositions.some(entry => entry && Math.hypot(point.x - entry.x, point.y - entry.y) < 95)) continue;
      if (accepted.some(existing => Math.hypot(point.x - existing.x, point.y - existing.y) < 88)) continue;
      accepted.push({ id: slot.id, x: point.x, y: point.y, role: slot.allowedRoles[0], allowedRoles: [...slot.allowedRoles] });
    }
    if (accepted.length === 0) {
      const center = { x: room.width / 2, y: room.height / 2 };
      const playerDistance = playerPosition
        ? Math.hypot(center.x - playerPosition.x, center.y - playerPosition.y)
        : Infinity;
      const nearEntry = entryPositions.some(entry => entry && Math.hypot(center.x - entry.x, center.y - entry.y) < 70);
      if (isPointInsideRoom(room, center.x, center.y, 36) &&
          playerDistance >= 70 && !nearEntry &&
          (typeof environment?.isPositionClear !== "function" || environment.isPositionClear(center.x, center.y, 34))) {
        accepted.push({
          id: "fallback-center",
          x: center.x,
          y: center.y,
          role: "melee",
          allowedRoles: ["melee", "ranged", "heavy", "charger", "support"],
        });
      }
    }
    return {
      profileId: "adaptive-authored-fallback",
      poolId,
      seed,
      slots: accepted,
      requestedSlotCount: Math.min(fallbackSlots.length, maxSlots),
      fallbackUsed: true,
    };
  }
}

export function createDefaultRoomSpawnProfileRegistry() {
  const allShapes = ["square", "rectangle", "diamond", "circle", "octagon"];
  const flexible = ["melee", "ranged", "heavy", "charger", "support"];
  return new RoomSpawnProfileRegistry([
    {
      id: "basic-opposed-pair",
      poolIds: ["basic", "expanded", "advanced"],
      allowedShapes: allShapes,
      minSlots: 2,
      weight: 1,
      slots: [
        { id: "northwest", x: 0.28, y: 0.30, allowedRoles: ["melee", "heavy", "charger"] },
        { id: "southeast", x: 0.72, y: 0.70, allowedRoles: flexible },
        { id: "northeast", x: 0.72, y: 0.30, allowedRoles: ["ranged", "heavy"] },
      ],
    },
    {
      id: "standard-quadrants",
      poolIds: ["basic", "expanded", "advanced"],
      allowedShapes: allShapes,
      minWidth: 650,
      minHeight: 650,
      minSlots: 3,
      weight: 3,
      slots: [
        { id: "northwest", x: 0.27, y: 0.27, allowedRoles: flexible },
        { id: "northeast", x: 0.73, y: 0.27, allowedRoles: ["ranged", "heavy", "charger"] },
        { id: "southwest", x: 0.27, y: 0.73, allowedRoles: ["melee", "heavy", "charger"] },
        { id: "southeast", x: 0.73, y: 0.73, allowedRoles: flexible },
      ],
    },
    {
      id: "irregular-inset-cross",
      poolIds: ["basic", "expanded", "advanced"],
      allowedShapes: ["diamond", "circle", "octagon"],
      minSlots: 2,
      weight: 3,
      slots: [
        { id: "north-inset", x: 0.5, y: 0.27, allowedRoles: ["ranged", "heavy"] },
        { id: "east-inset", x: 0.73, y: 0.5, allowedRoles: ["melee", "ranged", "charger"] },
        { id: "south-inset", x: 0.5, y: 0.73, allowedRoles: ["melee", "charger"] },
        { id: "west-inset", x: 0.27, y: 0.5, allowedRoles: ["melee", "heavy"] },
      ],
    },
    {
      id: "expanded-six-points",
      poolIds: ["expanded", "advanced"],
      allowedShapes: allShapes,
      minWidth: 760,
      minHeight: 760,
      minSlots: 4,
      weight: 2,
      slots: [
        { id: "northwest", x: 0.23, y: 0.25, allowedRoles: flexible },
        { id: "north", x: 0.5, y: 0.20, allowedRoles: ["ranged", "heavy"] },
        { id: "northeast", x: 0.77, y: 0.25, allowedRoles: flexible },
        { id: "southwest", x: 0.23, y: 0.75, allowedRoles: flexible },
        { id: "south", x: 0.5, y: 0.80, allowedRoles: ["melee", "charger"] },
        { id: "southeast", x: 0.77, y: 0.75, allowedRoles: flexible },
      ],
    },
    {
      id: "advanced-eight-points",
      poolIds: ["advanced"],
      allowedShapes: allShapes,
      minWidth: 900,
      minHeight: 900,
      minSlots: 5,
      weight: 2,
      slots: [
        { id: "northwest", x: 0.2, y: 0.24, allowedRoles: flexible },
        { id: "north", x: 0.5, y: 0.18, allowedRoles: ["ranged", "heavy"] },
        { id: "northeast", x: 0.8, y: 0.24, allowedRoles: flexible },
        { id: "west", x: 0.18, y: 0.5, allowedRoles: flexible },
        { id: "east", x: 0.82, y: 0.5, allowedRoles: flexible },
        { id: "southwest", x: 0.2, y: 0.76, allowedRoles: flexible },
        { id: "south", x: 0.5, y: 0.82, allowedRoles: ["melee", "charger"] },
        { id: "southeast", x: 0.8, y: 0.76, allowedRoles: flexible },
      ],
    },
  ]);
}
