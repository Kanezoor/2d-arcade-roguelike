import DamageContext from "../combat/DamageContext.js";
import DamageSystem from "../combat/DamageSystem.js";
import DamageType from "../combat/DamageType.js";
import { getBeamEndPoint } from "./Beam.js";
import { lineIntersectsExpandedBounds } from "./BeamGeometry.js";

/** One-shot high-energy laser pulse, clipped by the first projectile-blocking obstacle. */
export default class ChargedLaserBeam {
  constructor(scene, owner, stats, weapon = null) {
    this.scene = scene;
    this.owner = owner;
    this.stats = stats;
    this.weapon = weapon;
    this.graphics = scene.add.graphics().setDepth(850);
    this.flashEvent = null;
  }

  getPointerWorld(pointer) {
    const x = Number.isFinite(pointer?.worldX) ? pointer.worldX : pointer?.x;
    const y = Number.isFinite(pointer?.worldY) ? pointer.worldY : pointer?.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new TypeError("Charged laser requires a pointer with world coordinates.");
    }
    return { x, y };
  }

  beginCharge() {
    this.graphics.clear();
  }

  updateCharge(pointer, chargeRatio, aimAngle = null) {
    this.graphics.clear();
    if (!pointer) return;

    const originX = this.owner.sprite.x;
    const originY = this.owner.sprite.y;
    const target = this.getPointerWorld(pointer);
    const angle = Number.isFinite(aimAngle)
      ? aimAngle
      : Phaser.Math.Angle.Between(originX, originY, target.x, target.y);
    const overcharging = chargeRatio > 1;
    const intensity = Phaser.Math.Clamp(chargeRatio, 0, 1.5) / 1.5;
    const distance = Math.min(150, Phaser.Math.Distance.Between(originX, originY, target.x, target.y));
    const color = overcharging ? 0xff5a36 : 0x37d9ff;

    const weapon = this.weapon ?? this.owner.activeWeapon;
    const effectiveStats = weapon?.getEffectiveChargedStats?.() ?? this.stats;
    const previewDamage = effectiveStats.damageMin + (effectiveStats.damageMax - effectiveStats.damageMin) * Math.min(1, intensity * 1.5);
    const previewWidth = weapon?.getDamageScaledBeamWidth?.(
      effectiveStats.beamWidth,
      previewDamage,
      weapon?.baseStats?.damageMax ?? effectiveStats.damageMax,
    ) ?? effectiveStats.beamWidth;
    this.graphics.lineStyle(Math.min(previewWidth, effectiveStats.beamWidth * 1.8), color, 0.18 + intensity * 0.5);
    this.graphics.beginPath();
    this.graphics.moveTo(originX, originY);
    this.graphics.lineTo(originX + Math.cos(angle) * distance, originY + Math.sin(angle) * distance);
    this.graphics.strokePath();

    this.graphics.lineStyle(1, color, 0.8);
    this.graphics.strokeCircle(originX, originY, 12 + intensity * 13);
  }

  stopChargeVisual() {
    this.graphics.clear();
  }

  fire(angle, damage, knockbackStrength, beamWidth = this.stats.beamWidth) {
    const startX = this.owner.sprite.x;
    const startY = this.owner.sprite.y;
    const obstacles = this.scene.roomManager?.roomEnvironment?.getGameObjects?.() ?? [];
    const width = Math.max(0.75, beamWidth);
    const effectiveStats = this.weapon?.getEffectiveChargedStats?.() ?? this.stats;
    const beamEnd = getBeamEndPoint(startX, startY, angle, effectiveStats.range, obstacles, width / 2);
    const line = new Phaser.Geom.Line(startX, startY, beamEnd.x, beamEnd.y);
    this.scene.roomManager?.applyEnvironmentalLineReactions?.(
      { x: startX, y: startY },
      { x: beamEnd.x, y: beamEnd.y },
      { source: this, weapon: this.weapon, baseDamage: damage, type: DamageType.LASER, hitX: beamEnd.x, hitY: beamEnd.y },
    );

    if (beamEnd.blockingObject?.environmentalObject?.destructible) {
      this.scene.roomManager?.damageEnvironmentalObject?.(beamEnd.blockingObject, {
        source: this,
        weapon: this.weapon,
        target: beamEnd.blockingObject,
        baseDamage: damage,
        type: DamageType.LASER,
        hitX: beamEnd.x,
        hitY: beamEnd.y,
      });
    }

    this.scene.enemies?.getChildren?.().forEach(enemySprite => {
      if (!enemySprite.active || !enemySprite.enemy || enemySprite.enemy.isDead) return;
      if (!lineIntersectsExpandedBounds(line, enemySprite.getBounds(), width / 2)) return;

      DamageSystem.apply(new DamageContext({
        source: this,
        weapon: this.weapon ?? this.owner.activeWeapon ?? null,
        target: enemySprite.enemy,
        baseDamage: damage,
        type: DamageType.LASER,
        hitX: startX,
        hitY: startY,
        knockBackStrength: knockbackStrength,
      }));
    });

    this.scene.bosses?.getChildren?.().forEach(bossSprite => {
      if (!bossSprite.active || !bossSprite.boss || bossSprite.boss.isDead) return;
      if (!lineIntersectsExpandedBounds(line, bossSprite.getBounds(), width / 2)) return;

      DamageSystem.apply(new DamageContext({
        source: this,
        weapon: this.weapon ?? this.owner.activeWeapon ?? null,
        target: bossSprite.boss,
        baseDamage: damage,
        type: DamageType.LASER,
        hitX: startX,
        hitY: startY,
        knockBackStrength: knockbackStrength,
      }));
    });

    this.scene.trainingDummies?.getChildren?.().forEach(dummySprite => {
      const dummy = dummySprite?.trainingDummy;
      if (!dummySprite?.active || !dummy?.active || dummy.isDepleted) return;
      if (!lineIntersectsExpandedBounds(line, dummySprite.getBounds(), width / 2)) return;
      DamageSystem.apply(new DamageContext({
        source: this,
        weapon: this.weapon ?? this.owner.activeWeapon ?? null,
        target: dummy,
        baseDamage: damage,
        type: DamageType.LASER,
        hitX: startX,
        hitY: startY,
        knockBackStrength: 0,
        weaponPhase: "charged-pulse",
      }));
    });

    this.graphics.clear();
    this.graphics.lineStyle(width, 0x20dfff, 0.88);
    this.graphics.beginPath();
    this.graphics.moveTo(startX, startY);
    this.graphics.lineTo(beamEnd.x, beamEnd.y);
    this.graphics.strokePath();
    this.graphics.lineStyle(Math.max(2, width * 0.28), 0xffffff, 0.95);
    this.graphics.beginPath();
    this.graphics.moveTo(startX, startY);
    this.graphics.lineTo(beamEnd.x, beamEnd.y);
    this.graphics.strokePath();

    this.flashEvent?.remove?.(false);
    this.flashEvent = this.scene.time.delayedCall(135, () => {
      this.graphics.clear();
      this.flashEvent = null;
    });

    return { endX: beamEnd.x, endY: beamEnd.y, blockingObject: beamEnd.blockingObject };
  }

  createSelfDamageContext(damage, angle) {
    const playerX = this.owner.sprite.x;
    const playerY = this.owner.sprite.y;
    return new DamageContext({
      source: this,
      target: this.owner,
      baseDamage: damage,
      type: DamageType.LASER,
      hitX: playerX + Math.cos(angle) * 32,
      hitY: playerY + Math.sin(angle) * 32,
      knockBackStrength: 0,
      hitReactionDistance: 24,
      hitPushDuration: 100,
      hitStunDuration: 120,
      bypassDamageCooldown: true,
    });
  }

  destroy() {
    this.flashEvent?.remove?.(false);
    this.flashEvent = null;
    this.graphics?.destroy?.();
  }
}
