const EPSILON = 1e-8;

/** Segment-vs-AABB test expanded by the beam radius. */
export function lineIntersectsExpandedBounds(line, bounds, padding = 0) {
  if (!line || !bounds) return false;

  const x = Number(bounds.x);
  const y = Number(bounds.y);
  const width = Number(bounds.width ?? (Number(bounds.right) - x));
  const height = Number(bounds.height ?? (Number(bounds.bottom) - y));
  const expand = Math.max(0, Number(padding) || 0);
  const values = [line.x1, line.y1, line.x2, line.y2, x, y, width, height];
  if (!values.every(Number.isFinite) || width < 0 || height < 0) return false;

  const minX = x - expand;
  const maxX = x + width + expand;
  const minY = y - expand;
  const maxY = y + height + expand;
  const dx = line.x2 - line.x1;
  const dy = line.y2 - line.y1;
  let tMin = 0;
  let tMax = 1;

  const clipAxis = (origin, direction, minimum, maximum) => {
    if (Math.abs(direction) <= EPSILON) {
      return origin >= minimum && origin <= maximum;
    }
    let first = (minimum - origin) / direction;
    let second = (maximum - origin) / direction;
    if (first > second) [first, second] = [second, first];
    tMin = Math.max(tMin, first);
    tMax = Math.min(tMax, second);
    return tMin <= tMax;
  };

  return clipAxis(line.x1, dx, minX, maxX) &&
    clipAxis(line.y1, dy, minY, maxY) &&
    tMax >= 0 && tMin <= 1;
}

/** Shortest signed angular difference in radians, in [-PI, PI]. */
export function shortestAngleDifference(fromAngle, toAngle) {
  return Math.atan2(Math.sin(toAngle - fromAngle), Math.cos(toAngle - fromAngle));
}
