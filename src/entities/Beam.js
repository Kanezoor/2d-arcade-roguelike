import DamageContext from "../combat/DamageContext.js";
import DamageSystem from "../combat/DamageSystem.js";
import DamageType from "../combat/DamageType.js";
import { lineIntersectsExpandedBounds } from "./BeamGeometry.js";

function rayBoundsDistance(originX, originY, directionX, directionY, maxDistance, bounds, padding = 0) {
  let minimum = 0;
  let maximum = maxDistance;
  const axes = [
    { origin: originX, direction: directionX, min: bounds.x - padding, max: bounds.x + bounds.width + padding },
    { origin: originY, direction: directionY, min: bounds.y - padding, max: bounds.y + bounds.height + padding },
  ];

  for (const axis of axes) {
    if (Math.abs(axis.direction) < 1e-9) {
      if (axis.origin < axis.min || axis.origin > axis.max) return null;
      continue;
    }
    let first = (axis.min - axis.origin) / axis.direction;
    let second = (axis.max - axis.origin) / axis.direction;
    if (first > second) [first, second] = [second, first];
    minimum = Math.max(minimum, first);
    maximum = Math.min(maximum, second);
    if (maximum < minimum) return null;
  }

  if (maximum < 0 || minimum > maxDistance) return null;
  return Math.max(0, minimum);
}

/** Returns the first point where a beam reaches any blocking environment object. */
export function getBeamEndPoint(startX, startY, angle, range, obstacles = [], beamRadius = 0) {
  const directionX = Math.cos(angle);
  const directionY = Math.sin(angle);
  let nearestDistance = range;
  let blockingObject = null;

  for (const obstacle of obstacles) {
    if (!obstacle || obstacle.active === false || !obstacle.environmentalObject?.blocksProjectiles ||
        typeof obstacle.getBounds !== "function") continue;
    const distance = rayBoundsDistance(
      startX, startY, directionX, directionY, range, obstacle.getBounds(), Math.max(0, beamRadius)
    );
    if (distance !== null && distance > 2 && distance < nearestDistance) {
      nearestDistance = distance;
      blockingObject = obstacle;
    }
  }

  const endDistance = Math.max(0, nearestDistance - (blockingObject ? 2 : 0));
  return {
    x: startX + directionX * endDistance,
    y: startY + directionY * endDistance,
    distance: endDistance,
    blockingObject,
  };
}

export default class Beam {
  constructor(scene, owner, damage = 1, range = 500) {
    this.scene = scene;
    this.owner = owner;
    this.damage = damage;
    this.range = range;
    this.active = false;
    this.graphics = scene.add.graphics();
    this.damageInterval = 200;
    this.beamWidth = 8;
    this.beamColor = 0xff0000;
    this.lastDamageTimes = new Map();
    this.lastEnvironmentDamageTimes = new Map();
  }

  start() {
    this.active = true;
  }

  stop() {
    this.active = false;
    this.graphics.clear();
  }

  drawStartup(angle, progress = 0) {
    if (!Number.isFinite(angle)) return;
    this.graphics.clear();
    const startX = this.owner.sprite.x;
    const startY = this.owner.sprite.y;
    const intensity = Math.max(0, Math.min(1, progress));
    const distance = 55 + intensity * 65;
    const endX = startX + Math.cos(angle) * distance;
    const endY = startY + Math.sin(angle) * distance;
    this.graphics.lineStyle(1 + intensity * 2, this.beamColor, 0.12 + intensity * 0.38);
    this.graphics.beginPath();
    this.graphics.moveTo(startX, startY);
    this.graphics.lineTo(endX, endY);
    this.graphics.strokePath();
    this.graphics.lineStyle(1.5 + intensity * 2, this.beamColor, 0.25 + intensity * 0.65);
    this.graphics.strokeCircle(endX, endY, 3 + intensity * 5);
  }

  update(pointer, { damageEnabled = true, aimAngle = null, beamWidth = null } = {}) {
    if (!this.active) {
      return;
    }

    this.graphics.clear();

    const startX = this.owner.sprite.x;
    const startY = this.owner.sprite.y;

    const angle = Number.isFinite(aimAngle)
      ? aimAngle
      : Phaser.Math.Angle.Between(startX, startY, pointer.worldX, pointer.worldY);
    const currentWidth = Number.isFinite(beamWidth) ? Math.max(0.75, beamWidth) : this.beamWidth;

    const environmentObjects = this.scene.roomManager?.roomEnvironment?.getGameObjects?.() ?? [];
    const beamEnd = getBeamEndPoint(startX, startY, angle, this.range, environmentObjects, currentWidth / 2);
    const endX = beamEnd.x;
    const endY = beamEnd.y;

    if (damageEnabled) {
      this.scene.roomManager?.applyEnvironmentalLineReactions?.(
        { x: startX, y: startY },
        { x: endX, y: endY },
        {
          source: this,
          weapon: this.owner?.activeWeapon ?? null,
          baseDamage: this.damage,
          type: DamageType.LASER,
          hitX: endX,
          hitY: endY,
        },
      );
    }

    // A continuous laser can damage destructible cover at the beam's first impact point.
    if (damageEnabled && beamEnd.blockingObject?.environmentalObject?.destructible) {
      const now = this.scene.time.now;
      const lastDamageTime = this.lastEnvironmentDamageTimes.get(beamEnd.blockingObject) ?? -Infinity;
      if (now - lastDamageTime >= this.damageInterval) {
        this.lastEnvironmentDamageTimes.set(beamEnd.blockingObject, now);
        this.scene.roomManager?.damageEnvironmentalObject(beamEnd.blockingObject, {
          source: this,
          weapon: this.owner?.activeWeapon ?? null,
          target: beamEnd.blockingObject,
          baseDamage: this.damage,
          type: DamageType.LASER,
          hitX: endX,
          hitY: endY,
        });
      }
    }

    this.graphics.lineStyle(
      currentWidth,
      this.beamColor,
      1
    );

    this.graphics.beginPath();
    this.graphics.moveTo(startX, startY);
    this.graphics.lineTo(endX, endY);
    this.graphics.strokePath();

    const beamLine = new Phaser.Geom.Line(
      startX,
      startY,
      endX,
      endY
    );

    if (damageEnabled) {
      this.checkEnemyCollisions(beamLine, currentWidth / 2);
      this.checkBossCollisions(beamLine, currentWidth / 2);
      this.checkTrainingDummyCollisions(beamLine, currentWidth / 2);
    }
  }

  checkEnemyCollisions(beamLine, padding = this.beamWidth / 2) {
    const now = this.scene.time.now;

    this.scene.enemies.getChildren().forEach(enemySprite => {
      if (!enemySprite.active) {
        return;
      }

      const bounds = enemySprite.getBounds();

      if (!lineIntersectsExpandedBounds(beamLine, bounds, padding)) {
        return;
      }

      const lastDamageTime = this.lastDamageTimes.get(enemySprite) ?? - Infinity;

      if (now - lastDamageTime < this.damageInterval) {
        return;
      }

      this.lastDamageTimes.set(enemySprite, now);

      const context = new DamageContext({
        source: this,
        weapon: this.weapon ?? this.owner.activeWeapon ?? null,
        target: enemySprite.enemy,
        baseDamage: this.damage,
        type: DamageType.LASER,
        hitX: enemySprite.x,
        hitY: enemySprite.y,
        knockBackStrength: 0,
      });

      DamageSystem.apply(context);
    })
  }

  checkBossCollisions(beamLine, padding = this.beamWidth / 2) {
    const now = this.scene.time.now;

    this.scene.bosses.getChildren().forEach(bossSprite => {
      if (!bossSprite.active) {
        return;
      }

      const boss = bossSprite.boss;

      if (!boss || boss.isDead) {
        return;
      }

      const bounds = bossSprite.getBounds();

      if (!lineIntersectsExpandedBounds(beamLine, bounds, padding)) {
        return;
      }

      const lastDamageTime = this.lastDamageTimes.get(bossSprite) ?? -Infinity;

      if (now - lastDamageTime < this.damageInterval) {
        return;
      }

      this.lastDamageTimes.set(bossSprite, now);

      const context = new DamageContext({
        source: this,
        weapon: this.weapon ?? this.owner.activeWeapon ?? null,
        target: boss,
        baseDamage: this.damage,
        type: DamageType.LASER,
        hitX: bossSprite.x,
        hitY: bossSprite.y,
        knockBackStrength: 0,
      });

      DamageSystem.apply(context);
    });
  }

  checkTrainingDummyCollisions(beamLine, padding = this.beamWidth / 2) {
    const now = this.scene.time.now;
    for (const dummySprite of this.scene.trainingDummies?.getChildren?.() ?? []) {
      const dummy = dummySprite?.trainingDummy;
      if (!dummySprite?.active || !dummy?.active || dummy.isDepleted) continue;
      if (!lineIntersectsExpandedBounds(beamLine, dummySprite.getBounds(), padding)) continue;
      const lastDamageTime = this.lastDamageTimes.get(dummySprite) ?? -Infinity;
      if (now - lastDamageTime < this.damageInterval) continue;
      this.lastDamageTimes.set(dummySprite, now);
      DamageSystem.apply(new DamageContext({
        source: this,
        weapon: this.weapon ?? this.owner.activeWeapon ?? null,
        target: dummy,
        baseDamage: this.damage,
        type: DamageType.LASER,
        hitX: dummySprite.x,
        hitY: dummySprite.y,
        weaponPhase: "continuous-beam",
      }));
    }
  }
}