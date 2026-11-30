import { getRoomOutlinePoints } from "./RoomGeometry.js";
import { resolveRoomPortFrame } from "./RoomEntranceGeometry.js";
import { createDefaultEnvironmentalObjectRegistry } from "./EnvironmentalObjectRegistry.js";

const DEFAULT_ENVIRONMENT_REGISTRY = createDefaultEnvironmentalObjectRegistry();
const CARDINAL_OFFSETS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointToRotatedRectangleDistance(point, placement, clearance = 0) {
  const dx = point.x - placement.x;
  const dy = point.y - placement.y;
  const rotation = Number.isFinite(placement.rotation) ? placement.rotation : 0;
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  const localX = dx * cosine + dy * sine;
  const localY = -dx * sine + dy * cosine;
  const outsideX = Math.max(0, Math.abs(localX) - placement.width / 2);
  const outsideY = Math.max(0, Math.abs(localY) - placement.height / 2);
  return Math.hypot(outsideX, outsideY) - clearance;
}

function pointBlockedByPlacement(point, placement, definition, playerRadius) {
  const collision = definition?.collision ?? {
    mode: "solid",
    shape: "rectangle",
    blocksMovement: true,
  };
  if (collision.mode === "none" || !collision.blocksMovement) return false;

  if (collision.shape === "circle") {
    const radius = Math.min(placement.width, placement.height) / 2;
    return distance(point, placement) < radius + playerRadius;
  }
  if (collision.shape === "ellipse") {
    const rotation = Number.isFinite(placement.rotation) ? placement.rotation : 0;
    const dx = point.x - placement.x;
    const dy = point.y - placement.y;
    const localX = dx * Math.cos(rotation) + dy * Math.sin(rotation);
    const localY = -dx * Math.sin(rotation) + dy * Math.cos(rotation);
    const radiusX = placement.width / 2 + playerRadius;
    const radiusY = placement.height / 2 + playerRadius;
    return (localX / Math.max(1e-8, radiusX)) ** 2 +
      (localY / Math.max(1e-8, radiusY)) ** 2 < 1;
  }
  return pointToRotatedRectangleDistance(point, placement, playerRadius) < 0;
}

function nearestWalkableIndex(point, grid, searchRadius, maxDistance) {
  const { columns, rows, stepX, stepY, walkable } = grid;
  const targetColumn = Math.max(0, Math.min(columns - 1, Math.floor(point.x / stepX)));
  const targetRow = Math.max(0, Math.min(rows - 1, Math.floor(point.y / stepY)));
  let best = null;
  let bestDistance = Infinity;

  for (let row = Math.max(0, targetRow - searchRadius); row <= Math.min(rows - 1, targetRow + searchRadius); row++) {
    for (let column = Math.max(0, targetColumn - searchRadius); column <= Math.min(columns - 1, targetColumn + searchRadius); column++) {
      const index = row * columns + column;
      if (!walkable[index]) continue;
      const x = (column + 0.5) * stepX;
      const y = (row + 0.5) * stepY;
      const candidateDistance = Math.hypot(x - point.x, y - point.y);
      if (candidateDistance < bestDistance) {
        bestDistance = candidateDistance;
        best = index;
      }
    }
  }
  return best !== null && bestDistance <= maxDistance ? best : null;
}

function pointIsWalkable(point, grid, settings) {
  if (!pointInsideInsetOutline(
    point,
    grid.outline,
    settings.playerRadius + settings.wallClearance,
  )) return false;
  return !grid.resolved.some(({ placement, definition }) => (
    pointBlockedByPlacement(point, placement, definition, settings.playerRadius)
  ));
}

function pointToSegmentDistance(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= 1e-10) return distance(point, start);
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return distance(point, { x: start.x + t * dx, y: start.y + t * dy });
}

function pointInsideInsetOutline(point, outline, padding) {
  let inside = false;
  let minimumEdgeDistance = Infinity;
  for (let index = 0, previous = outline.length - 1; index < outline.length; previous = index++) {
    const a = outline[index];
    const b = outline[previous];
    if ((a.y > point.y) !== (b.y > point.y) &&
        point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    minimumEdgeDistance = Math.min(minimumEdgeDistance, pointToSegmentDistance(point, a, b));
  }
  return inside && minimumEdgeDistance >= padding;
}

function buildWalkabilityGrid(room, placements, settings, environmentRegistry) {
  const baseColumns = Math.max(8, Math.ceil(room.width / settings.cellSize));
  const baseRows = Math.max(8, Math.ceil(room.height / settings.cellSize));
  const scale = Math.min(1, settings.maxGridDimension / Math.max(baseColumns, baseRows));
  const columns = Math.max(8, Math.floor(baseColumns * scale));
  const rows = Math.max(8, Math.floor(baseRows * scale));
  const stepX = room.width / columns;
  const stepY = room.height / rows;
  const outline = getRoomOutlinePoints(room);
  const interior = new Uint8Array(columns * rows);
  const walkable = new Uint8Array(columns * rows);
  // The public layout-validator contract uses normalized placements. Convert once
  // here so navigation checks use the same world-local measurements as Matter.
  const resolved = placements.map(placement => {
    const usesNormalizedCoordinates = Math.abs(placement.x) <= 1 && Math.abs(placement.y) <= 1 &&
      Math.abs(placement.width) <= 1 && Math.abs(placement.height) <= 1;
    const worldPlacement = usesNormalizedCoordinates ? {
      ...placement,
      x: placement.x * room.width,
      y: placement.y * room.height,
      width: placement.width * room.width,
      height: placement.height * room.height,
    } : { ...placement };
    return {
      placement: worldPlacement,
      definition: environmentRegistry.get?.(placement.definitionId) ?? null,
    };
  });
  let interiorCellCount = 0;
  let walkableCellCount = 0;

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const index = row * columns + column;
      const point = { x: (column + 0.5) * stepX, y: (row + 0.5) * stepY };
      if (!pointInsideInsetOutline(point, outline, settings.playerRadius + settings.wallClearance)) continue;
      interior[index] = 1;
      interiorCellCount++;
      const blocked = resolved.some(({ placement, definition }) => (
        pointBlockedByPlacement(point, placement, definition, settings.playerRadius)
      ));
      if (!blocked) {
        walkable[index] = 1;
        walkableCellCount++;
      }
    }
  }

  const componentIds = new Int32Array(columns * rows);
  componentIds.fill(-1);
  const components = [];
  for (let index = 0; index < walkable.length; index++) {
    if (!walkable[index] || componentIds[index] !== -1) continue;
    const componentId = components.length;
    const queue = [index];
    componentIds[index] = componentId;
    let cursor = 0;
    while (cursor < queue.length) {
      const current = queue[cursor++];
      const column = current % columns;
      const row = Math.floor(current / columns);
      for (const [offsetX, offsetY] of CARDINAL_OFFSETS) {
        const nextColumn = column + offsetX;
        const nextRow = row + offsetY;
        if (nextColumn < 0 || nextColumn >= columns || nextRow < 0 || nextRow >= rows) continue;
        const next = nextRow * columns + nextColumn;
        if (!walkable[next] || componentIds[next] !== -1) continue;
        componentIds[next] = componentId;
        queue.push(next);
      }
    }
    components.push({ id: componentId, size: queue.length });
  }

  const largestComponentSize = components.reduce((maximum, component) => Math.max(maximum, component.size), 0);
  return {
    columns,
    rows,
    stepX,
    stepY,
    interior,
    walkable,
    componentIds,
    components,
    interiorCellCount,
    walkableCellCount,
    walkableAreaRatio: interiorCellCount ? walkableCellCount / interiorCellCount : 0,
    largestComponentRatio: walkableCellCount ? largestComponentSize / walkableCellCount : 0,
    resolved,
    outline,
  };
}

function resolveRequiredAnchors(room, options) {
  const anchors = [{
    id: "room-core",
    kind: "core",
    point: { x: room.width / 2, y: room.height / 2 },
    required: true,
  }];

  for (const port of room.ports ?? []) {
    const frame = resolveRoomPortFrame(room, port);
    const inwardOffset = Math.max(
      82,
      (port.triggerInset ?? 48) + (port.triggerDepth ?? 32) / 2 + 10,
    );
    anchors.push({
      id: port.id,
      kind: "entrance",
      point: {
        x: frame.anchor.x - frame.normal.x * inwardOffset,
        y: frame.anchor.y - frame.normal.y * inwardOffset,
      },
      required: true,
    });
  }

  for (const [kind, entries] of [
    ["spawn", options.spawnPoints ?? []],
    ["required", options.requiredPoints ?? []],
    ["reward", options.rewardPoints ?? []],
  ]) {
    if (!Array.isArray(entries)) throw new TypeError(`${kind}Points must be an array.`);
    entries.forEach((entry, index) => {
      if (!entry || !Number.isFinite(entry.x) || !Number.isFinite(entry.y)) {
        throw new TypeError(`${kind}Points[${index}] must provide finite room-local x/y coordinates.`);
      }
      anchors.push({
        id: entry.id ?? `${kind}-${index + 1}`,
        kind,
        point: { x: entry.x, y: entry.y },
        required: true,
      });
    });
  }
  return anchors;
}

function findAccessibleCover(grid, radius, reachableComponentId = null) {
  const accessibleIds = new Set();
  for (const { placement, definition } of grid.resolved) {
    const category = definition?.category ?? "cover";
    const collision = definition?.collision ?? { mode: "solid", blocksMovement: true };
    if (!collision.blocksMovement || collision.mode === "none" || !["cover", "wall"].includes(category)) continue;
    let accessible = false;
    for (let index = 0; index < grid.walkable.length && !accessible; index++) {
      if (!grid.walkable[index] || (reachableComponentId !== null && grid.componentIds[index] !== reachableComponentId)) continue;
      const column = index % grid.columns;
      const row = Math.floor(index / grid.columns);
      const point = { x: (column + 0.5) * grid.stepX, y: (row + 0.5) * grid.stepY };
      let gap;
      if (collision.shape === "circle") {
        gap = distance(point, placement) - Math.min(placement.width, placement.height) / 2;
      } else if (collision.shape === "ellipse") {
        const rotation = Number.isFinite(placement.rotation) ? placement.rotation : 0;
        const dx = point.x - placement.x;
        const dy = point.y - placement.y;
        const localX = dx * Math.cos(rotation) + dy * Math.sin(rotation);
        const localY = -dx * Math.sin(rotation) + dy * Math.cos(rotation);
        const radiusX = Math.max(1e-8, placement.width / 2);
        const radiusY = Math.max(1e-8, placement.height / 2);
        const normalizedRadius = Math.sqrt((localX / radiusX) ** 2 + (localY / radiusY) ** 2);
        gap = (normalizedRadius - 1) * Math.min(radiusX, radiusY);
      } else {
        gap = pointToRotatedRectangleDistance(point, placement, 0);
      }
      if (gap >= -1 && gap <= radius + Math.max(grid.stepX, grid.stepY) * 1.8) accessible = true;
    }
    if (accessible) accessibleIds.add(placement.id);
  }
  return accessibleIds;
}

/**
 * Check practical room playability using a conservative player-sized walkability grid.
 * Point anchors are room-local pixel coordinates. The grid is an approximation, not
 * a replacement for live Matter collision testing.
 */
export function validateRoomLayoutQuality(room, placements, options = {}) {
  if (!room || !Number.isFinite(room.width) || !Number.isFinite(room.height)) {
    throw new TypeError("validateRoomLayoutQuality requires room dimensions.");
  }
  if (!Array.isArray(placements)) throw new TypeError("Room layout placements must be an array.");

  const settings = {
    cellSize: options.cellSize ?? 40,
    maxGridDimension: options.maxGridDimension ?? 36,
    playerRadius: options.playerRadius ?? 18,
    wallClearance: options.wallClearance ?? 6,
    minWalkableAreaRatio: options.minWalkableAreaRatio ?? 0.28,
    minLargestComponentRatio: options.minLargestComponentRatio ?? 0.72,
    anchorSearchRadius: options.anchorSearchRadius ?? 2,
    minAccessibleCoverRatio: options.minAccessibleCoverRatio ?? 0.5,
  };
  for (const [key, value] of Object.entries(settings)) {
    if (!Number.isFinite(value) || value < 0) throw new TypeError(`${key} must be a non-negative finite number.`);
  }
  if (settings.cellSize < 12 || !Number.isInteger(settings.maxGridDimension) || settings.maxGridDimension < 8) {
    throw new RangeError("Playability grid settings are too small or invalid.");
  }
  for (const key of ["minWalkableAreaRatio", "minLargestComponentRatio", "minAccessibleCoverRatio"]) {
    if (settings[key] > 1) throw new RangeError(`${key} must not exceed 1.`);
  }
  if (!Number.isInteger(settings.anchorSearchRadius)) throw new TypeError("anchorSearchRadius must be an integer.");

  const environmentRegistry = options.environmentRegistry ?? DEFAULT_ENVIRONMENT_REGISTRY;
  if (!environmentRegistry || typeof environmentRegistry.get !== "function") {
    throw new TypeError("environmentRegistry must provide get(definitionId).");
  }

  const grid = buildWalkabilityGrid(room, placements, settings, environmentRegistry);
  const errors = [];
  const warnings = [];
  if (grid.interiorCellCount === 0) {
    errors.push({ code: "no-walkable-room-interior", message: "The room has no interior area large enough for the player." });
    return {
      valid: false,
      errors,
      warnings,
      quality: {
        gridColumns: grid.columns,
        gridRows: grid.rows,
        interiorCellCount: 0,
        walkableCellCount: 0,
        walkableAreaRatio: 0,
        largestComponentRatio: 0,
        connectedComponentCount: 0,
        accessibleEntranceCount: 0,
        entranceCount: (room.ports ?? []).length,
        coverObjectCount: 0,
        accessibleCoverCount: 0,
      },
    };
  }

  if (grid.walkableAreaRatio < settings.minWalkableAreaRatio) {
    errors.push({
      code: "insufficient-walkable-area",
      message: `Only ${(grid.walkableAreaRatio * 100).toFixed(1)}% of the room interior remains walkable.`,
    });
  }
  if (grid.largestComponentRatio < settings.minLargestComponentRatio) {
    errors.push({
      code: "fragmented-walkable-area",
      message: `The largest connected area contains only ${(grid.largestComponentRatio * 100).toFixed(1)}% of walkable space.`,
    });
  } else if (grid.components.length > 1) {
    warnings.push({
      code: "secondary-walkable-regions",
      message: `${grid.components.length - 1} smaller walkable region(s) are separated from the main room area.`,
    });
  }

  const anchors = resolveRequiredAnchors(room, options);
  const anchorResults = anchors.map(anchor => {
    const exactPointClear = pointIsWalkable(anchor.point, grid, settings);
    const index = exactPointClear
      ? nearestWalkableIndex(
        anchor.point,
        grid,
        settings.anchorSearchRadius,
        Math.hypot(grid.stepX, grid.stepY) * 0.75,
      )
      : null;
    return { ...anchor, index, componentId: index === null ? null : grid.componentIds[index] };
  });
  const core = anchorResults.find(anchor => anchor.kind === "core");
  if (!core || core.index === null) {
    errors.push({ code: "room-core-not-walkable", message: "The central room area does not have enough clear space for a player-sized actor." });
  }
  for (const anchor of anchorResults) {
    if (anchor.kind === "core") continue;
    if (anchor.index === null) {
      errors.push({
        code: anchor.kind === "entrance" ? "entrance-approach-not-walkable" : `${anchor.kind}-point-not-walkable`,
        anchorId: anchor.id,
        message: `${anchor.kind} anchor "${anchor.id}" does not have a nearby player-sized walkable position.`,
      });
      continue;
    }
    if (core?.componentId !== null && core?.componentId !== undefined && anchor.componentId !== core.componentId) {
      errors.push({
        code: anchor.kind === "entrance" ? "entrance-disconnected-from-room" : `${anchor.kind}-point-disconnected`,
        anchorId: anchor.id,
        message: `${anchor.kind} anchor "${anchor.id}" is not connected to the room's central walkable area.`,
      });
    }
  }

  const coverIds = findAccessibleCover(grid, settings.playerRadius, core?.componentId ?? null);
  const coverObjects = grid.resolved.filter(({ definition }) => {
    const category = definition?.category ?? "cover";
    return ["cover", "wall"].includes(category) && (definition?.collision?.blocksMovement ?? true);
  });
  const accessibleCoverRatio = coverObjects.length ? coverIds.size / coverObjects.length : 1;
  if (coverObjects.length && accessibleCoverRatio < settings.minAccessibleCoverRatio) {
    warnings.push({
      code: "limited-cover-access",
      message: `Only ${coverIds.size} of ${coverObjects.length} cover object(s) have a nearby walkable approach.`,
    });
  }

  const quality = {
    gridColumns: grid.columns,
    gridRows: grid.rows,
    cellSizeX: Number(grid.stepX.toFixed(2)),
    cellSizeY: Number(grid.stepY.toFixed(2)),
    interiorCellCount: grid.interiorCellCount,
    walkableCellCount: grid.walkableCellCount,
    walkableAreaRatio: Number(grid.walkableAreaRatio.toFixed(4)),
    largestComponentRatio: Number(grid.largestComponentRatio.toFixed(4)),
    connectedComponentCount: grid.components.length,
    entranceCount: anchorResults.filter(anchor => anchor.kind === "entrance").length,
    accessibleEntranceCount: anchorResults.filter(anchor => anchor.kind === "entrance" && anchor.index !== null && anchor.componentId === core?.componentId).length,
    coverObjectCount: coverObjects.length,
    accessibleCoverCount: coverIds.size,
    accessibleCoverRatio: Number(accessibleCoverRatio.toFixed(4)),
    anchors: anchorResults.map(anchor => ({ id: anchor.id, kind: anchor.kind, reachable: anchor.index !== null && anchor.componentId === core?.componentId })),
  };

  return { valid: errors.length === 0, errors, warnings, quality };
}

export function assertRoomLayoutQuality(room, placements, options = {}) {
  const report = validateRoomLayoutQuality(room, placements, options);
  if (!report.valid) {
    throw new Error(`Room layout for "${room.id}" is not playable: ${report.errors.map(issue => issue.message).join(" ")}`);
  }
  return report;
}
