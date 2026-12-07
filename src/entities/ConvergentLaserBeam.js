import DamageContext from "../combat/DamageContext.js";
import DamageSystem from "../combat/DamageSystem.js";
import DamageType from "../combat/DamageType.js";
import { lineIntersectsExpandedBounds } from "./BeamGeometry.js";
export { lineIntersectsExpandedBounds } from "./BeamGeometry.js";

const EPSILON = 1e-8;

function rotateVector(x, y, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

function normalize(x, y) {
  const length = Math.hypot(x, y);
  if (length <= EPSILON) return { x: 1, y: 0 };
  return { x: x / length, y: y / length };
}

function getGeometry(instance) {
  if (!instance?.placement || !instance?.definition) return null;
  return {
    centerX: instance.placement.x,
    centerY: instance.placement.y,
    width: instance.placement.width,
    height: instance.placement.height,
    rotation: Number.isFinite(instance.placement.rotation) ? instance.placement.rotation : 0,
    shape: instance.definition.collision?.shape ?? "rectangle",
  };
}

/** Exact ray intersection against the same local rectangle/circle/ellipse geometry used by room clearance. */
export function rayIntersectEnvironmentalObject(origin, direction, maxDistance, instance, minDistance = 2, padding = 0) {
  const runtime = instance?.runtimeData;
  const geometry = getGeometry(instance);
  if (!geometry || !runtime?.blocksProjectiles || runtime.collisionMode === "none" || instance.gameObject?.active === false) {
    return null;
  }
  if (![origin?.x, origin?.y, direction?.x, direction?.y, maxDistance].every(Number.isFinite) || maxDistance <= 0) {
    return null;
  }

  const localOrigin = rotateVector(
    origin.x - geometry.centerX,
    origin.y - geometry.centerY,
    -geometry.rotation,
  );
  const localDirection = rotateVector(direction.x, direction.y, -geometry.rotation);
  let distance = null;
  let localNormal = null;

  if (geometry.shape === "circle" || geometry.shape === "ellipse") {
    const radiusX = (geometry.shape === "circle" ? Math.min(geometry.width, geometry.height) : geometry.width) / 2 + Math.max(0, padding);
    const radiusY = (geometry.shape === "circle" ? Math.min(geometry.width, geometry.height) : geometry.height) / 2 + Math.max(0, padding);
    const ox = localOrigin.x / radiusX;
    const oy = localOrigin.y / radiusY;
    const dx = localDirection.x / radiusX;
    const dy = localDirection.y / radiusY;
    const a = dx * dx + dy * dy;
    const b = 2 * (ox * dx + oy * dy);
    const c = ox * ox + oy * oy - 1;
    const discriminant = b * b - 4 * a * c;
    if (discriminant < 0 || a <= EPSILON) return null;
    const root = Math.sqrt(discriminant);
    const first = (-b - root) / (2 * a);
    const second = (-b + root) / (2 * a);
    distance = first >= minDistance ? first : (second >= minDistance ? second : null);
    if (distance === null || distance > maxDistance) return null;
    const hitX = localOrigin.x + localDirection.x * distance;
    const hitY = localOrigin.y + localDirection.y * distance;
    localNormal = normalize(hitX / (radiusX * radiusX), hitY / (radiusY * radiusY));
  } else {
    const halfWidth = geometry.width / 2 + Math.max(0, padding);
    const halfHeight = geometry.height / 2 + Math.max(0, padding);
    let tMin = -Infinity;
    let tMax = Infinity;
    let entryNormal = null;
    let exitNormal = null;

    for (const axis of [
      { origin: localOrigin.x, direction: localDirection.x, min: -halfWidth, max: halfWidth, normalMin: { x: -1, y: 0 }, normalMax: { x: 1, y: 0 } },
      { origin: localOrigin.y, direction: localDirection.y, min: -halfHeight, max: halfHeight, normalMin: { x: 0, y: -1 }, normalMax: { x: 0, y: 1 } },
    ]) {
      if (Math.abs(axis.direction) <= EPSILON) {
        if (axis.origin < axis.min || axis.origin > axis.max) return null;
        continue;
      }
      let first = (axis.min - axis.origin) / axis.direction;
      let second = (axis.max - axis.origin) / axis.direction;
      let firstNormal = axis.normalMin;
      let secondNormal = axis.normalMax;
      if (first > second) {
        [first, second] = [second, first];
        [firstNormal, secondNormal] = [secondNormal, firstNormal];
      }
      if (first > tMin) {
        tMin = first;
        entryNormal = firstNormal;
      }
      if (second < tMax) {
        tMax = second;
        exitNormal = secondNormal;
      }
      if (tMin > tMax) return null;
    }

    if (tMin >= minDistance) {
      distance = tMin;
      localNormal = entryNormal;
    } else if (tMax >= minDistance) {
      distance = tMax;
      localNormal = exitNormal;
    }
    if (distance === null || distance > maxDistance || !localNormal) return null;
  }

  const rotatedNormal = rotateVector(localNormal.x, localNormal.y, geometry.rotation);
  const worldNormal = normalize(rotatedNormal.x, rotatedNormal.y);
  return {
    distance,
    point: {
      x: origin.x + direction.x * distance,
      y: origin.y + direction.y * distance,
    },
    normal: worldNormal,
    instance,
    gameObject: instance.gameObject,
  };
}

export function findNearestEnvironmentalHit(origin, direction, maxDistance, instances, ignoredInstance = null, padding = 0) {
  let nearest = null;
  for (const instance of instances ?? []) {
    if (instance === ignoredInstance) continue;
    const hit = rayIntersectEnvironmentalObject(origin, direction, maxDistance, instance, 2, padding);
    if (hit && (!nearest || hit.distance < nearest.distance)) nearest = hit;
  }
  return nearest;
}

/** Trace one laser ray, optionally reflecting from solid environment surfaces. */
export function traceConvergentRay(origin, angle, range, instances, {
  maxReflections = 0,
  damageRetention = 0.7,
  beamRadius = 0,
} = {}) {
  let direction = { x: Math.cos(angle), y: Math.sin(angle) };
  let currentOrigin = { x: origin.x, y: origin.y };
  let remaining = range;
  let ignoredInstance = null;
  let retention = 1;
  const segments = [];
  const reflectionLimit = Math.max(0, Math.min(5, Math.floor(maxReflections)));

  for (let reflectionIndex = 0; reflectionIndex <= reflectionLimit && remaining > 4; reflectionIndex++) {
    const hit = findNearestEnvironmentalHit(currentOrigin, direction, remaining, instances, ignoredInstance, beamRadius);
    const distance = hit?.distance ?? remaining;
    const end = hit?.point ?? {
      x: currentOrigin.x + direction.x * remaining,
      y: currentOrigin.y + direction.y * remaining,
    };
    segments.push({
      start: { ...currentOrigin },
      end,
      hit,
      damageRetention: retention,
      reflectionIndex,
    });

    if (!hit || reflectionIndex >= reflectionLimit) break;
    const dot = direction.x * hit.normal.x + direction.y * hit.normal.y;
    direction = normalize(
      direction.x - 2 * dot * hit.normal.x,
      direction.y - 2 * dot * hit.normal.y,
    );
    remaining -= distance + 3;
    currentOrigin = {
      x: hit.point.x + direction.x * 3,
      y: hit.point.y + direction.y * 3,
    };
    ignoredInstance = hit.instance;
    retention *= Phaser.Math.Clamp(damageRetention, 0.1, 1);
  }
  return segments;
}

function drawSegment(graphics, segment, width, color, alpha = 1) {
  graphics.lineStyle(Math.max(1, width * 2.2), color, alpha * 0.16);
  graphics.beginPath();
  graphics.moveTo(segment.start.x, segment.start.y);
  graphics.lineTo(segment.end.x, segment.end.y);
  graphics.strokePath();
  graphics.lineStyle(Math.max(1, width), color, alpha * 0.9);
  graphics.beginPath();
  graphics.moveTo(segment.start.x, segment.start.y);
  graphics.lineTo(segment.end.x, segment.end.y);
  graphics.strokePath();
  graphics.lineStyle(Math.max(1, width * 0.24), 0xffffff, alpha * 0.9);
  graphics.beginPath();
  graphics.moveTo(segment.start.x, segment.start.y);
  graphics.lineTo(segment.end.x, segment.end.y);
  graphics.strokePath();
}

export default class ConvergentLaserBeam {
  constructor(scene, owner, weapon) {
    this.scene = scene;
    this.owner = owner;
    this.weapon = weapon;
    this.graphics = scene.add.graphics();
    this.graphics.setDepth?.(850);
    this.active = false;
    this.lastRayCount = 0;
    this.lastStage = "idle";
  }

  start() {
    this.active = true;
  }

  stop() {
    this.active = false;
    this.lastRayCount = 0;
    this.lastStage = "idle";
    this.graphics.clear();
  }

  getAim(pointer, trackedAimAngle = null) {
    const targetX = Number.isFinite(pointer?.worldX) ? pointer.worldX : pointer?.x;
    const targetY = Number.isFinite(pointer?.worldY) ? pointer.worldY : pointer?.y;
    if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) {
      throw new TypeError("Convergent laser requires a pointer with world coordinates.");
    }
    const startX = this.owner.sprite.x;
    const startY = this.owner.sprite.y;
    const angle = Number.isFinite(trackedAimAngle)
      ? trackedAimAngle
      : Phaser.Math.Angle.Between(startX, startY, targetX, targetY);
    return { angle, targetX, targetY };
  }

  getAssemblyPaths(pointer, elapsedMs, stats, trackedAimAngle = null) {
    const { angle } = this.getAim(pointer, trackedAimAngle);
    const forward = { x: Math.cos(angle), y: Math.sin(angle) };
    const perpendicular = { x: -forward.y, y: forward.x };
    const muzzleDistance = stats.muzzleOffset;
    const lens = {
      x: this.owner.sprite.x + forward.x * muzzleDistance,
      y: this.owner.sprite.y + forward.y * muzzleDistance,
    };
    const innerProgress = Phaser.Math.Clamp(elapsedMs / stats.innerConvergenceMs, 0, 1);
    const outerProgress = Phaser.Math.Clamp(
      (elapsedMs - stats.innerConvergenceMs) / Math.max(1, stats.outerConvergenceMs - stats.innerConvergenceMs),
      0,
      1,
    );
    const innerAngle = stats.innerSpreadAngleDeg * (1 - innerProgress);
    const outerAngle = stats.outerSpreadAngleDeg * (1 - outerProgress);
    const offsets = [
      -stats.emitterOffset,
      -stats.emitterOffset / 3,
      stats.emitterOffset / 3,
      stats.emitterOffset,
    ];
    const sourceAt = index => ({
      x: lens.x + perpendicular.x * offsets[index],
      y: lens.y + perpendicular.y * offsets[index],
    });
    const emitterOrigins = offsets.map((_, index) => sourceAt(index));

    if (elapsedMs < stats.innerConvergenceMs) {
      const angleOffsets = [-stats.outerSpreadAngleDeg, -innerAngle, innerAngle, stats.outerSpreadAngleDeg];
      return {
        stage: "ASSEMBLING 0/2",
        lens,
        emitterOrigins,
        paths: angleOffsets.map((offset, index) => ({
          id: `emitter-${index}`,
          origin: sourceAt(index),
          angle: angle + offset * Math.PI / 180,
          damage: stats.assemblyRayDamage,
          referenceDamageKey: "assemblyRayDamage",
          width: stats.assemblyBeamWidth,
          color: stats.beamColor,
        })),
      };
    }

    if (elapsedMs < stats.outerConvergenceMs) {
      const outerOffset = outerAngle;
      return {
        stage: "INNER PAIR FOCUSED",
        lens,
        emitterOrigins,
        paths: [
          {
            id: "inner-focused",
            origin: lens,
            angle,
            damage: stats.innerFocusedDamage,
            referenceDamageKey: "innerFocusedDamage",
            width: stats.innerFocusedBeamWidth,
            color: stats.beamColor,
          },
          {
            id: "outer-left",
            origin: sourceAt(0),
            angle: angle - outerOffset * Math.PI / 180,
            damage: stats.assemblyRayDamage,
            referenceDamageKey: "assemblyRayDamage",
            width: stats.assemblyBeamWidth,
            color: stats.beamColor,
          },
          {
            id: "outer-right",
            origin: sourceAt(3),
            angle: angle + outerOffset * Math.PI / 180,
            damage: stats.assemblyRayDamage,
            referenceDamageKey: "assemblyRayDamage",
            width: stats.assemblyBeamWidth,
            color: stats.beamColor,
          },
        ],
      };
    }

    return {
      stage: "FULL CONVERGENCE",
      lens,
      emitterOrigins,
      paths: [{
        id: "focused-beam",
        origin: lens,
        angle,
        damage: stats.focusedDamagePerTick,
        referenceDamageKey: "focusedDamagePerTick",
        width: stats.finalBeamWidth,
        color: stats.beamColor,
      }],
    };
  }

  update(pointer, elapsedMs, stats, { damageEnabled = false, powerMultiplier = 1, aimAngle = null } = {}) {
    if (!this.active || !pointer) return;
    this.graphics.clear();
    const assembly = this.getAssemblyPaths(pointer, elapsedMs, stats, aimAngle);
    this.lastRayCount = assembly.paths.length;
    this.lastStage = assembly.stage;
    const instances = this.scene.roomManager?.roomEnvironment?.objects ?? [];
    const targetDamage = new Map();
    const obstacleDamage = new Map();

    for (const path of assembly.paths) {
      const referenceDamage = this.weapon.baseStats?.[path.referenceDamageKey] ?? path.damage;
      const width = Math.min(
        stats.maxVisualBeamWidth,
        this.weapon.getDamageScaledBeamWidth(
          path.width,
          path.damage,
          referenceDamage,
          stats.beamWidthMultiplier * (1 + (powerMultiplier - 1) * stats.ammoWidthScaling),
        ),
      );
      const segments = traceConvergentRay(path.origin, path.angle, stats.range, instances, {
        maxReflections: stats.maxReflections,
        damageRetention: stats.refractionDamageRetention,
        beamRadius: width / 2,
      });
      for (const segment of segments) {
        drawSegment(this.graphics, segment, width, path.color, 0.86);
        if (!damageEnabled) continue;
        this.scene.roomManager?.applyEnvironmentalLineReactions?.(
          segment.start,
          segment.end,
          {
            source: this,
            weapon: this.weapon,
            baseDamage: path.damage * powerMultiplier * segment.damageRetention,
            type: DamageType.LASER,
            hitX: segment.end.x,
            hitY: segment.end.y,
          },
        );

        const obstacleInstance = segment.hit?.instance;
        if (obstacleInstance?.definition?.destructible) {
          obstacleDamage.set(
            obstacleInstance.gameObject,
            (obstacleDamage.get(obstacleInstance.gameObject) ?? 0) + path.damage * powerMultiplier * segment.damageRetention,
          );
        }

        const line = new Phaser.Geom.Line(
          segment.start.x,
          segment.start.y,
          segment.end.x,
          segment.end.y,
        );
        const linePadding = width / 2;
        for (const enemySprite of this.scene.enemies?.getChildren?.() ?? []) {
          if (!enemySprite.active || !enemySprite.enemy || enemySprite.enemy.isDead) continue;
          if (!lineIntersectsExpandedBounds(line, enemySprite.getBounds(), linePadding)) continue;
          targetDamage.set(enemySprite.enemy, (targetDamage.get(enemySprite.enemy) ?? 0) + path.damage * powerMultiplier * segment.damageRetention);
        }
        for (const bossSprite of this.scene.bosses?.getChildren?.() ?? []) {
          if (!bossSprite.active || !bossSprite.boss || bossSprite.boss.isDead) continue;
          if (!lineIntersectsExpandedBounds(line, bossSprite.getBounds(), linePadding)) continue;
          targetDamage.set(bossSprite.boss, (targetDamage.get(bossSprite.boss) ?? 0) + path.damage * powerMultiplier * segment.damageRetention);
        }
        for (const dummySprite of this.scene.trainingDummies?.getChildren?.() ?? []) {
          const dummy = dummySprite?.trainingDummy;
          if (!dummySprite?.active || !dummy?.active || dummy.isDepleted) continue;
          if (!lineIntersectsExpandedBounds(line, dummySprite.getBounds(), linePadding)) continue;
          targetDamage.set(dummy, (targetDamage.get(dummy) ?? 0) + path.damage * powerMultiplier * segment.damageRetention);
        }
      }
    }

    // Four closely spaced nozzle tips and their fixed weapon-mounted focal lens.
    this.graphics.lineStyle(1.5, 0x9beaff, 0.82);
    for (const emitter of assembly.emitterOrigins) {
      this.graphics.strokeCircle(emitter.x, emitter.y, 2.2);
    }
    this.graphics.lineStyle(2, 0x9beaff, 0.9);
    this.graphics.strokeCircle(assembly.lens.x, assembly.lens.y, 5 + Math.min(5, powerMultiplier * 1.5));
    this.graphics.lineStyle(1, 0xffffff, 0.92);
    this.graphics.strokeCircle(assembly.lens.x, assembly.lens.y, 2.5);

    if (!damageEnabled) return;
    const now = this.scene.time.now;
    for (const [target, damage] of targetDamage) {
      if (damage <= 0 || target.isDead) continue;
      DamageSystem.apply(new DamageContext({
        source: this,
        weapon: this.weapon,
        target,
        baseDamage: damage,
        type: DamageType.LASER,
        hitX: target.sprite?.x ?? target.x ?? this.owner.sprite.x,
        hitY: target.sprite?.y ?? target.y ?? this.owner.sprite.y,
        knockBackStrength: 0,
      }));
    }
    for (const [gameObject, damage] of obstacleDamage) {
      this.scene.roomManager?.damageEnvironmentalObject?.(gameObject, {
        source: this,
        weapon: this.weapon,
        target: gameObject,
        baseDamage: damage,
        type: DamageType.LASER,
        hitX: gameObject.x,
        hitY: gameObject.y,
        timestamp: now,
      });
    }
  }

  destroy() {
    this.stop();
    this.graphics?.destroy?.();
  }
}
