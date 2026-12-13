import Projectile from "./Projectile.js";
import { enemyCounterplayProfileRegistry } from "../combat/EnemyCounterplayProfileRegistry.js";
import PoiseComponent from "../combat/PoiseComponent.js";
export default class Boss {

  constructor(sprite, scene, config = {}) {

    this.scene = scene;
    this.sprite = sprite;
    this.isBoss = true;
    this.isDeveloperSpawned = config.isDeveloperSpawned === true;
    this.testBehaviorMode = "full-ai";
    this.testHealthMode = "normal";
    this.displayName = typeof config.displayName === "string" && config.displayName.trim()
      ? config.displayName.trim()
      : (typeof config.name === "string" && config.name.trim() ? config.name.trim() : "BOSS");
  
    sprite.boss = this;

    this.maxHealth = 100;
    this.health = this.maxHealth;
    this.counterplayProfileId = config.counterplayProfileId ?? "standard";
    const counterplay = enemyCounterplayProfileRegistry.resolve(this.counterplayProfileId, {
      damageDefense: config.damageDefense ?? {},
      statusEffects: config.statusEffects ?? {},
    });
    this.damageDefense = counterplay.damageDefense;
    this.statusEffectConfig = {
      enabled: counterplay.statusEffects.enabled !== false,
      acceptedIds: counterplay.statusEffects.acceptedIds ?? null,
      immunities: Array.isArray(counterplay.statusEffects.immunities)
        ? [...counterplay.statusEffects.immunities]
        : [],
      resistances: { ...(counterplay.statusEffects.resistances ?? {}) },
    };
    this.statusEffectImmunities = [...this.statusEffectConfig.immunities];
    this.statusEffectResistances = { ...this.statusEffectConfig.resistances };
    this.activeStatusEffects = new Map();
    this.statusStunnedUntil = 0;

    this.phase = 1;
    const poiseConfig = config.poiseConfig && typeof config.poiseConfig === "object"
      ? config.poiseConfig
      : {};
    this.poiseState = new PoiseComponent(this, {
      maxPoise: 80,
      recoveryDelayMs: 2200,
      recoveryPerSecond: 14,
      breakDurationMs: 850,
      postBreakRecoveryRatio: 0.38,
      postBreakRecoveryDelayMs: 1100,
      antiStunlockDurationMs: 2200,
      antiStunlockDamageMultiplier: 0.35,
      phaseDamageMultipliers: { 1: 1, 2: 0.75 },
      ...poiseConfig,
      enabled: config.hasPoise !== false && poiseConfig.enabled !== false,
    });
    this.hasPoise = this.poiseState.enabled;

    this.isDead = false;

    this.attackState = 'idle';
    this.attackTimer = 0;

    this.burstShotsRemaining = 0;
    this.burstTimer = 0;
    
  }

  setTestBehaviorMode(mode) {
    const validModes = ["full-ai", "passive-target", "stationary-attacker", "immobile-ai"];
    if (!this.isDeveloperSpawned || !validModes.includes(mode)) return false;
    this.testBehaviorMode = mode;
    this.sprite?.setVelocity?.(0, 0);
    return true;
  }

  setTestHealthMode(mode) {
    if (!this.isDeveloperSpawned || !["normal", "immortal"].includes(mode)) return false;
    this.testHealthMode = mode;
    this.testImmortalDamageTaken = 0;
    if (mode === "immortal") {
      this.health = this.maxHealth;
      this.testImmortalStartingHealth = this.health;
    } else {
      this.testImmortalStartingHealth = null;
    }
    return true;
  }

  get maxPoise() {
    return this.hasPoise ? (this.poiseState?.maxPoise ?? 0) : 0;
  }

  get poise() {
    return this.hasPoise ? (this.poiseState?.current ?? 0) : 0;
  }

  get isPoiseBroken() {
    return Boolean(this.poiseState?.isBroken);
  }

  applyPoiseDamage(amount, context = null) {
    return this.poiseState?.applyDamage(amount, this.scene?.time?.now ?? 0, context) ?? {
      enabled: false, appliedDamage: 0, broken: false, ignored: "disabled",
    };
  }

  updatePoise(delta) {
    this.poiseState?.update(delta);
  }

  onPoiseBreak() {
    this.attackState = "staggered";
    this.attackTimer = 0;
    this.burstShotsRemaining = 0;
    this.burstTimer = 0;
    this.sprite?.setVelocity?.(0, 0);
    this.sprite?.setTint?.(0xffc15a);
  }

  onPoiseRecovered() {
    this.sprite?.clearTint?.();
    // A broken attack does not resume halfway through its wind-up/burst. The
    // boss must complete a fresh cooldown before beginning another attack.
    this.attackState = "cooldown";
    this.attackTimer = 0;
  }

  canReceiveStatusEffect(statusEffectId) {
    if (this.isDead || this.statusEffectConfig?.enabled === false) return false;
    const accepted = this.statusEffectConfig?.acceptedIds;
    return accepted == null || (Array.isArray(accepted) && accepted.includes(statusEffectId));
  }

  update(delta) {
    if (this.isDead) return;
    this.updatePoise(delta);
    if (this.isPoiseBroken) {
      this.sprite?.setVelocity?.(0, 0);
      return;
    }
    if (this.scene?.statusEffectSystem?.isStunned?.(this)) {
      this.sprite?.setVelocity?.(0, 0);
      return;
    }
    if (this.isDeveloperSpawned && this.testBehaviorMode === "passive-target") {
      this.sprite?.setVelocity?.(0, 0);
      return;
    }

    if (this.burstShotsRemaining > 0) {
      this.burstTimer -= delta;
      if (this.burstTimer <= 0) {
        this.fireBurstShot();

        this.burstShotsRemaining--;

        if (this.burstShotsRemaining > 0) {
          this.burstTimer = 300;
        } else {
          this.attackTimer = 0;
          this.attackState = 'cooldown';
        }
      }

      return;
    }


    this.attackTimer += delta;

    if (this.attackState === 'idle') {
      if (this.attackTimer >= 500) {
        this.attackTimer = 0;
        this.attackState = 'cone';
        this.fireCone();
      }

      return;
    }

    if (this.attackState === 'cone') {
      if (this.attackTimer >= 1500) {
        this.attackTimer = 0;
        
        if(this.phase === 2) {
          this.attackState = 'burst';
          this.fireBurst();
        } else {
          this.attackState = 'cooldown';
        }
      }

      return;
    }

    if (this.attackState === 'cooldown') {
      if (this.attackTimer >= 2000) {
        this.attackTimer = 0;
        this.attackState = 'idle';
      }

      return;
    }
  }

  takeDamage(context) {
    if (this.isDead || !this.sprite?.active) return false;

    const effectiveDamage = Math.max(0, Number.isFinite(context.finalDamage)
      ? context.finalDamage
      : context.baseDamage);
    const immortalTestActor = this.isDeveloperSpawned && this.testHealthMode === "immortal";
    if (immortalTestActor) {
      this.testImmortalDamageTaken = Math.max(0, Number(this.testImmortalDamageTaken) || 0) + effectiveDamage;
      const startingHealth = Number.isFinite(this.testImmortalStartingHealth)
        ? this.testImmortalStartingHealth : this.health;
      if (startingHealth - this.testImmortalDamageTaken <= this.maxHealth / 2) this.phase = 2;
      // Return the accepted hit amount without reducing HP or entering death.
      return { appliedDamage: effectiveDamage, immortal: true };
    }

    this.health -= effectiveDamage;
    if (this.health <= 0) {
      this.health = 0;
      this.die();
      return true;
    }

    if (this.health <= this.maxHealth / 2) this.phase = 2;
    return true;
  }

  fireCone() {
    const player = this.scene.player.sprite;
    const baseAngle = Phaser.Math.Angle.Between(this.sprite.x, this.sprite.y, player.x, player.y);

    const spread = Phaser.Math.DegToRad(30);

    const angles = [
      baseAngle - spread,
      baseAngle - spread / 2,
      baseAngle,
      baseAngle + spread / 2,
      baseAngle + spread
    ];

    angles.forEach(angle => {
      new Projectile(
        this.scene,
        this.sprite.x,
        this.sprite.y,
        'bullet',
        1,
        6,
        angle,
        1000, 
        5000,
        this,
        'enemy',
        5,
        60,
        0,
      );
    });


  }

  fireBurst() {
    this.burstShotsRemaining = 5;
    this.fireBurstShot();
    this.burstShotsRemaining--;
    this.burstTimer = 300;
  }

  fireBurstShot() {
    const player = this.scene.player.sprite;

    const angle = Phaser.Math.Angle.Between(
      this.sprite.x,
      this.sprite.y,
      player.x,
      player.y
    );

    new Projectile(
      this.scene,
      this.sprite.x,
      this.sprite.y,
      'bullet',
      1,
      9,
      angle,
      1000,
      5000,
      this,
      'enemy',
      8,
      80,
      0,
    );
  }

  die() {

    this.isDead = true;
    this.scene?.statusEffectSystem?.clearTarget?.(this);

    this.sprite.destroy();

    if (this.isDeveloperSpawned) {
      if (this.scene?.roomManager?.boss === this) this.scene.roomManager.boss = null;
      this.scene?.bosses?.remove?.(this.sprite, false, false);
      return;
    }

    console.log("Boss defeated!");

    this.scene.roomManager.bossDefeated();

  }

}