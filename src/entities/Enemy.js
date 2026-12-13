import Projectile from "./Projectile.js";
import { createParticles } from "../particles.js";
import { enemyCounterplayProfileRegistry } from "../combat/EnemyCounterplayProfileRegistry.js";
import PoiseComponent from "../combat/PoiseComponent.js";


export default class Enemy {

  constructor(sprite, config, scene) {

    this.sprite = sprite;
    sprite.enemy = this;
    this.scene = scene;
    this.id = config.id ?? null;
    this.spawnPointId = config.spawnPointId ?? null;
    this.spawnRole = config.spawnRole ?? null;
    this.environmentalTacticsProfileId = config.environmentalTacticsProfileId ?? "standard";
    this.environmentalTacticsConfig = config.environmentalTacticsConfig && typeof config.environmentalTacticsConfig === "object"
      ? { ...config.environmentalTacticsConfig }
      : {};
    this.environmentalTacticalState = null;

    this.health = config.health;
    this.maxHealth = config.health;
    this.isDeveloperSpawned = config.isDeveloperSpawned === true;
    this.testBehaviorMode = "full-ai";
    this.testHealthMode = "normal";
    this.isDead = false;
    const requestedHealthBarMode = config.healthBarMode ?? "on-damage";
    this.healthBarMode = ["always", "on-damage", "hidden"].includes(requestedHealthBarMode)
      ? requestedHealthBarMode
      : "on-damage";
    this.healthBarVisibleUntil = 0;
    this.speed = config.speed;
    this.damage = config.damage;
    this.score = config.score;
    this.xp = config.xp ?? 0;
    this.color = config.color;
    this.knockbackResistance = config.knockbackResistance;
    this.enemyType = config.enemyType ?? "blue";
    this.burnReactionProfileId = config.burnReactionProfileId ?? "none";
    this.burnReactionConfig = config.burnReactionConfig && typeof config.burnReactionConfig === "object"
      ? { ...config.burnReactionConfig }
      : {};
    this.burnReactionState = null;
    this.burnReactionCooldownUntil = 0;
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
    this.poiseState = new PoiseComponent(this, {
      ...(config.poiseConfig && typeof config.poiseConfig === "object" ? config.poiseConfig : {}),
      enabled: config.hasPoise === true && config.poiseConfig?.enabled !== false,
    });
    this.hasPoise = this.poiseState.enabled;
    this.hitReactionDistance = config.hitReactionDistance ?? 0;
    this.chargeHitPushDuration = config.chargeHitPushDuration ?? 0;
    this.chargeHitReactionDistance = config.chargeHitReactionDistance ?? 0;
    this.chargeHitStunDuration = config.chargeHitStunDuration ?? 0;
    this.kbX = 0;
    this.kbY = 0;
    this.maxKnockbackSpeed = 6;

    this.preferredDistance = config.preferredDistance ?? 250;
    this.state = config.state ?? 'chase';

    this.burstShots = config.burstShots ?? 0;
    this.burstDelay = config.burstDelay ?? 0;
    this.burstCooldown = config.burstCooldown ?? 0;
    this.repositionTime = config.repositionTime ?? 0;

    this.stateTimer = 0;
    this.burstShotsRemaining = 0;
    this.burstTimer = 0;
    this.lastBurst = 0;
    
    this.behavior = config.behavior ?? 'chase';
    this.damageTakenMultiplier = 1;
    this.protectedByGuardianId = null;
    const guardianConfig = config.guardianTactics && typeof config.guardianTactics === "object"
      ? config.guardianTactics
      : {};
    this.guardianConfig = {
      protectionRadius: guardianConfig.protectionRadius ?? 188,
      protectedDamageMultiplier: guardianConfig.protectedDamageMultiplier ?? 0.65,
      allySearchRadius: guardianConfig.allySearchRadius ?? 315,
      guardOffset: guardianConfig.guardOffset ?? 72,
      guardMoveSpeedMultiplier: guardianConfig.guardMoveSpeedMultiplier ?? 0.92,
      soloPreferredDistance: guardianConfig.soloPreferredDistance ?? 158,
      soloDistanceBand: guardianConfig.soloDistanceBand ?? 34,
      arrivalDistance: guardianConfig.arrivalDistance ?? 13,
      routeSampleSpacing: guardianConfig.routeSampleSpacing ?? 24,
      roomPadding: guardianConfig.roomPadding ?? 30,
    };
    this.guardianAI = null;
    this.guardianAuraVisual = null;
    const skirmisherConfig = config.skirmisherTactics && typeof config.skirmisherTactics === "object"
      ? config.skirmisherTactics
      : {};
    this.skirmisherConfig = {
      preferredDistance: skirmisherConfig.preferredDistance ?? 178,
      distanceBand: skirmisherConfig.distanceBand ?? 42,
      orbitSpeedMultiplier: skirmisherConfig.orbitSpeedMultiplier ?? 0.92,
      radialSpeedMultiplier: skirmisherConfig.radialSpeedMultiplier ?? 0.72,
      directionChangeMs: skirmisherConfig.directionChangeMs ?? 1850,
      stuckThresholdMs: skirmisherConfig.stuckThresholdMs ?? 480,
      lungeMinDistance: skirmisherConfig.lungeMinDistance ?? 105,
      lungeMaxDistance: skirmisherConfig.lungeMaxDistance ?? 235,
      lungeCooldownMs: skirmisherConfig.lungeCooldownMs ?? 2500,
      initialLungeDelayMs: skirmisherConfig.initialLungeDelayMs ?? 1100,
      windupMs: skirmisherConfig.windupMs ?? 360,
      lungeDurationMs: skirmisherConfig.lungeDurationMs ?? 260,
      lungeSpeed: skirmisherConfig.lungeSpeed ?? 7.8,
      recoveryMs: skirmisherConfig.recoveryMs ?? 650,
      enemyRadius: skirmisherConfig.enemyRadius ?? 16,
    };
    this.skirmisherAI = null;
    const summonerConfig = config.summonerTactics && typeof config.summonerTactics === "object"
      ? config.summonerTactics
      : {};
    this.summonerConfig = {
      preferredDistance: summonerConfig.preferredDistance ?? 278,
      distanceBand: summonerConfig.distanceBand ?? 48,
      initialSummonDelayMs: summonerConfig.initialSummonDelayMs ?? 2600,
      summonCooldownMs: summonerConfig.summonCooldownMs ?? 7200,
      summonRetryMs: summonerConfig.summonRetryMs ?? 1400,
      windupMs: summonerConfig.windupMs ?? 820,
      recoveryMs: summonerConfig.recoveryMs ?? 620,
      maxSummonsAlive: summonerConfig.maxSummonsAlive ?? 2,
      summonsPerWave: summonerConfig.summonsPerWave ?? 2,
      summonSpawnRadius: summonerConfig.summonSpawnRadius ?? 68,
      minPlayerDistance: summonerConfig.minPlayerDistance ?? 112,
      minEnemySpacing: summonerConfig.minEnemySpacing ?? 42,
      minRoomPadding: summonerConfig.minRoomPadding ?? 28,
    };
    this.summonerAI = null;
    this.isSummoned = Boolean(config.isSummoned);
    this.summonedBy = config.summonedBy ?? null;
    const coverConfig = config.coverTactics && typeof config.coverTactics === "object"
      ? config.coverTactics
      : {};
    this.usesCover = coverConfig.enabled === true;
    this.coverAIConfig = {
      enemyRadius: coverConfig.enemyRadius ?? 18,
      clearance: coverConfig.clearance ?? 16,
      peekClearance: coverConfig.peekClearance ?? 22,
      arrivalDistance: coverConfig.arrivalDistance ?? 14,
      hideDurationMs: coverConfig.hideDurationMs ?? 650,
      searchRetryMs: coverConfig.searchRetryMs ?? 1100,
      burstShots: coverConfig.burstShots ?? this.burstShots ?? 2,
      burstDelayMs: coverConfig.burstDelayMs ?? this.burstDelay ?? 180,
    };
    this.coverAIState = this.usesCover ? "searching" : null;
    this.coverPlan = null;
    this.coverAITimer = 0;
    this.coverBurstRemaining = 0;
    this.coverBurstTimer = 0;
    this.nextCoverSearchAt = 0;
    this.chargeTriggerDistance = config.chargeTriggerDistance ?? 300;
    this.chargeTelegraphTime = config.chargeTelegraphTime ?? 600;
    this.chargeCooldown = config.chargeCooldown ?? 1800;
    this.chargeSpeed = config.chargeSpeed ?? 6;
    this.chargeDuration = config.chargeDuration ?? 500;
    this.chargeRecovery = config.chargeRecovery ?? 600;
    this.chargeAngle = 0;
    this.chargeTimer = 0;
    this.lastCharge = 0;
    this.hasHitPlayerThisCharge = false;
    this.isVulnerable = false;
  }

  startBurst() {
    if (this.state !== 'kite') {
      return;
    } 

    this.state = 'burst';

    this.burstShotsRemaining = this.burstShots;
    this.burstTimer = 0;

    this.sprite.setVelocity(0, 0);
  }

  fireBurstShot() {
    const player = this.scene.player.sprite;
    const environment = this.scene.roomManager?.roomEnvironment;
    if (environment?.hasLineOfSight && !environment.hasLineOfSight(
      { x: this.sprite.x, y: this.sprite.y },
      { x: player.x, y: player.y },
    )) {
      return false;
    }

    const angle = Phaser.Math.Angle.Between(
      this.sprite.x,
      this.sprite.y,
      player.x,
      player.y
    );

    const speed = 6;

    new Projectile(
      this.scene,
      this.sprite.x,
      this.sprite.y,
      'bullet',
      this.damage,
      speed,
      angle,
      1000,
      5000,
      this,
      'enemy',
      3,
      50,
      0,
    );
    return true;
  }

  updateBurst() {
    const delta = this.scene.game.loop.delta;

    this.burstTimer -= delta;

    if (this.burstTimer > 0) {
      return;
    }
    this.fireBurstShot();
    this.burstShotsRemaining--;
    if (this.burstShotsRemaining > 0) {
      this.burstTimer = this.burstDelay;
    } else {
      this.lastBurst = this.scene.time.now;
      this.state = 'reposition';
      this.stateTimer = this.repositionTime;
    }
  }

  updateReposition() {
    const delta = this.scene.game.loop.delta;
    this.stateTimer -= delta;
    const player = this.scene.player.sprite;

    const angle = Phaser.Math.Angle.Between(
      this.sprite.x,
      this.sprite.y,
      player.x,
      player.y
    );

    const direction = this.sprite.x < player.x ? 1 : -1;

    this.sprite.setVelocity(
      Math.cos(angle + Math.PI / 2) * this.speed * direction,
      Math.sin(angle + Math.PI / 2) * this.speed * direction,
    );

    if (this.stateTimer <= 0) {
      this.sprite.setVelocity(0, 0);
      this.state = 'kite';
    }
  }

  startChargeTelegraph() {
    if (this.behavior !== 'charger') {
      return;
    }

    this.isVulnerable = false;
    this.sprite.clearTint();

    this.state = 'telegraph';
    this.chargeTimer = this.chargeTelegraphTime;
    this.sprite.setVelocity(0, 0)
  }

  updateCharger() {
    const delta = this.scene.game.loop.delta;
    const player = this.scene.player.sprite;

    if (this.state === 'chase') {

      const distance = Phaser.Math.Distance.Between(
        this.sprite.x,
        this.sprite.y,
        player.x,
        player.y
      );

      const angle = Phaser.Math.Angle.Between(
        this.sprite.x,
        this.sprite.y,
        player.x,
        player.y
      );

      if (
        distance <= this.chargeTriggerDistance &&
        this.scene.time.now - this.lastCharge >= this.chargeCooldown
      ) {
        this.startChargeTelegraph();
        return;
      }

      this.sprite.setVelocity(
        Math.cos(angle) * this.speed,
        Math.sin(angle) * this.speed
      );

      return;
    }

    if (this.state === 'telegraph') {

      this.sprite.setVelocity(0, 0);

      this.chargeTimer -= delta;

      if (this.chargeTimer <= 0) {
        this.startCharge();
      }

      return;
    }

    if (this.state === 'charge') {

      this.chargeTimer -= delta;

      if (this.chargeTimer <= 0) {

        this.sprite.setVelocity(0, 0);

        this.state = 'chargeRecovery';
        this.chargeTimer = this.chargeRecovery;
        this.isVulnerable = true;
        this.sprite.setTint(0xffff00);

      }

      return;
    }

    if (this.state === 'chargeRecovery') {

      this.sprite.setVelocity(0, 0);

      this.chargeTimer -= delta;

      if (this.chargeTimer <= 0) {

        this.lastCharge = this.scene.time.now;
        this.state = 'chase';
        this.isVulnerable = false;
        this.sprite.clearTint();
      }

      return;
    }
  }

  startCharge() {

    const player = this.scene.player.sprite;
    this.isVulnerable = false;

    this.chargeAngle = Phaser.Math.Angle.Between(
      this.sprite.x,
      this.sprite.y,
      player.x,
      player.y,
    );

    this.state = 'charge';
    this.chargeTimer = this.chargeDuration;
    this.hasHitPlayerThisCharge = false;

    this.sprite.setVelocity(
      Math.cos(this.chargeAngle) * this.chargeSpeed,
      Math.sin(this.chargeAngle) * this.chargeSpeed
    );

  }

  setTestBehaviorMode(mode) {
    const validModes = ["full-ai", "passive-target", "stationary-attacker", "immobile-ai"];
    if (!this.isDeveloperSpawned || !validModes.includes(mode)) return false;
    this.testBehaviorMode = mode;
    if (mode !== "full-ai") {
      this.sprite?.setVelocity?.(0, 0);
      this.kbX = 0;
      this.kbY = 0;
    }
    if (["passive-target", "stationary-attacker"].includes(mode)) {
      this.burnReactionState = null;
      this.environmentalTacticalState = null;
    }
    return true;
  }

  setTestHealthMode(mode) {
    if (!this.isDeveloperSpawned || !["normal", "immortal"].includes(mode)) return false;
    this.testHealthMode = mode;
    this.testImmortalDamageTaken = 0;
    if (mode === "immortal") {
      // Restore the actor immediately when Immortal is enabled. Subsequent
      // hits are fully processed but do not lower HP, so damage numbers,
      // status procs, Poise and the testing lab continue to receive each hit.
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
    const now = this.scene?.time?.now ?? 0;
    this.kbX = 0;
    this.kbY = 0;

    // A Poise break cancels committed enemy attacks rather than letting an
    // interrupted wind-up or burst continue after the stagger ends.
    if (this.behavior === "charger" && ["telegraph", "charge", "chargeRecovery"].includes(this.state)) {
      this.state = "chase";
      this.chargeTimer = 0;
      this.lastCharge = now;
      this.hasHitPlayerThisCharge = false;
      this.isVulnerable = false;
    } else if (this.state === "burst") {
      this.state = "kite";
      this.burstShotsRemaining = 0;
      this.burstTimer = 0;
      this.lastBurst = now;
    }

    this.sprite?.setVelocity?.(0, 0);
    this.sprite?.setTint?.(0xffc15a);
  }

  onPoiseRecovered() {
    this.sprite?.clearTint?.();
  }

  canReceiveStatusEffect(statusEffectId) {
    if (this.isDead || this.statusEffectConfig?.enabled === false) return false;
    const accepted = this.statusEffectConfig?.acceptedIds;
    return accepted == null || (Array.isArray(accepted) && accepted.includes(statusEffectId));
  }

  takeDamage(context) {
    // A destroyed enemy can still be present in a collision iteration for the
    // current frame. Ignore further hits so XP and score are awarded once.
    if (this.isDead || !this.sprite?.active) {
      return false;
    }

    const effectiveDamage = Math.max(0, Number.isFinite(context.finalDamage)
      ? context.finalDamage
      : context.baseDamage);
    const immortalTestActor = this.isDeveloperSpawned && this.testHealthMode === "immortal";
    if (immortalTestActor) {
      this.testImmortalDamageTaken = Math.max(0, Number(this.testImmortalDamageTaken) || 0) + effectiveDamage;
    } else {
      this.health -= effectiveDamage;
    }

    createParticles(
      this.scene,
      context.hitX ?? this.sprite.x,
      context.hitY ?? this.sprite.y,
      0xffffff,
      5
    );

    if (context.knockbackStrength > 0) {
      const angle = Phaser.Math.Angle.Between(
        context.hitX ?? this.sprite.x,
        context.hitY ?? this.sprite.y,
        this.sprite.x,
        this.sprite.y
      );

      this.kbX += 
        Math.cos(angle) *
        context.knockbackStrength *
        this.knockbackResistance;

      this.kbY += 
        Math.sin(angle) *
        context.knockbackStrength *
        this.knockbackResistance;

      const knockbackSpeed = Math.hypot(this.kbX, this.kbY);

      if (knockbackSpeed > this.maxKnockbackSpeed) {
        const scale = this.maxKnockbackSpeed / knockbackSpeed;

        this.kbX *= scale;
        this.kbY *= scale;
      }
    }

    if (!immortalTestActor && this.health <= 0) {
      this.health = 0;
      this.isDead = true;
      this.scene?.statusEffectSystem?.clearTarget?.(this);

      createParticles(
        this.scene,
        this.sprite.x,
        this.sprite.y,
        this.color,
        20
      );

      this.scene.player.gainExperience(this.xp);
      if (this.id) {
        const roomManager = this.scene.roomManager;
        const roomState = roomManager?.floor?.getRoomState?.(roomManager.currentRoomId);
        roomState?.recordDefeatedEnemy?.(this.id);
      }
      this.guardianAuraVisual?.destroy?.();
      this.guardianAuraVisual = null;
      this.sprite.destroy();

      this.scene.score = (this.scene.score ?? 0) + this.score;
      // HUDScene reads GameScene.score and renders it independently. Enemy
      // entities must not hold or update screen-space HUD objects.
      return true;
    }

    return immortalTestActor
      ? { appliedDamage: effectiveDamage, immortal: true }
      : true;
  }

}