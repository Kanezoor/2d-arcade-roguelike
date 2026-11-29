import { isPointInsideRoom } from "./RoomGeometry.js";
import { getRoomInteriorEntrySpawnPosition } from "./RoomEntranceGeometry.js";

function isFinitePoint(point) {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y));
}

/**
 * Finds a deterministic, player-sized safe position for a room load that has no
 * doorway entry direction (for example, starting or reloading a generated floor).
 * Coordinates are room-local. The preferred position defaults to the geometric
 * room centre, not a fixed global coordinate such as (400, 300).
 */
export function resolveRoomPlayerSpawnPosition(room, {
  preferredPosition = room?.playerSpawnPoint ?? room?.playerSpawnPosition ?? null,
  environment = null,
  playerRadius = 18,
  wallClearance = 8,
  searchStep = 20,
  minDoorDistance = 112,
} = {}) {
  if (!room || !Number.isFinite(room.width) || !Number.isFinite(room.height) || room.width <= 0 || room.height <= 0) {
    throw new TypeError("resolveRoomPlayerSpawnPosition requires positive room dimensions.");
  }
  for (const [label, value] of Object.entries({ playerRadius, wallClearance, searchStep, minDoorDistance })) {
    if (!Number.isFinite(value) || value < 0) throw new TypeError(`${label} must be a non-negative finite number.`);
  }
  if (searchStep < 4) throw new RangeError("searchStep must be at least 4 pixels.");

  const preferred = isFinitePoint(preferredPosition)
    ? { x: preferredPosition.x, y: preferredPosition.y }
    : { x: room.width / 2, y: room.height / 2 };
  const padding = playerRadius + wallClearance;
  const doorPositions = (room.ports ?? []).map(port => {
    try {
      return getRoomInteriorEntrySpawnPosition(room, port);
    } catch {
      return null;
    }
  }).filter(isFinitePoint);

  const isEnvironmentSafe = (x, y) => {
    if (typeof environment?.isSafeSpawnPosition === "function") {
      return environment.isSafeSpawnPosition(x, y, playerRadius);
    }
    if (typeof environment?.isPositionClear === "function") {
      return environment.isPositionClear(x, y, playerRadius);
    }
    return true;
  };

  const isSafe = point => {
    if (!isPointInsideRoom(room, point.x, point.y, padding)) return false;
    if (!isEnvironmentSafe(point.x, point.y)) return false;
    if (doorPositions.some(door => Math.hypot(point.x - door.x, point.y - door.y) < minDoorDistance)) return false;
    return true;
  };

  if (isSafe(preferred)) {
    return {
      x: preferred.x,
      y: preferred.y,
      adjusted: preferred.x !== room.width / 2 || preferred.y !== room.height / 2,
      source: isFinitePoint(preferredPosition) ? "preferred" : "room-center",
    };
  }

  // Search the room on a stable grid, selecting the safe point closest to the
  // preferred anchor. This handles off-centre shapes and central cover/hazards.
  const candidates = [];
  for (let y = padding; y <= room.height - padding; y += searchStep) {
    for (let x = padding; x <= room.width - padding; x += searchStep) {
      const point = { x, y };
      if (!isSafe(point)) continue;
      const dx = x - preferred.x;
      const dy = y - preferred.y;
      candidates.push({ x, y, distanceSquared: dx * dx + dy * dy });
    }
  }

  candidates.sort((a, b) => (
    a.distanceSquared - b.distanceSquared ||
    a.y - b.y ||
    a.x - b.x
  ));
  const nearest = candidates[0];
  if (!nearest) return null;

  return {
    x: nearest.x,
    y: nearest.y,
    adjusted: true,
    source: "nearest-safe-interior",
  };
}

export default resolveRoomPlayerSpawnPosition;
