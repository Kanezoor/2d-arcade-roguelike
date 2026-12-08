import WeaponFactory from "../weapons/WeaponFactory.js";
import WeaponLootRandom from "../weapons/stats/WeaponLootRandom.js";
import HitReaction from "../combat/HitReaction.js";
import Inventory from "../inventory/Inventory.js";


export default class Player {
  constructor(scene) {
    this.scene = scene;
    

    this.sprite = scene.matter.add.sprite(
      400,
      300,
      'playerSquare',
      undefined,
      {
        ignoreGravity: true,
        frictionAir: 0
      }
    );

    this.sprite.setFixedRotation();
    this.inventory = new Inventory(8, 4);

    this.maxHealth = 100;
    this.health = this.maxHealth;
    this.speed = 5;
    this.knockbackResistance = 0;
    this.hitReaction = new HitReaction(this);
    this.fireRate = 300;
    this.nextFire = 10;
    this.lastDamageTime = 0;
    this.damageCooldown = 500;
    this.currency = 0;
    this.forgeMaterials = { refinementCore: 0 };
    this.level = 0;
    this.experience = 0;
    this.experienceToNextLevel = 100;
    this.pendingLevelUps = 0;
    this.levelUpStacks = {};
    

    this.basicWeapon = WeaponFactory.create('basic_gun', this);
    this.shotgun = WeaponFactory.create('shotgun', this);
    this.laserGun = WeaponFactory.create('laser_gun', this);
    this.chargedLaserCannon = WeaponFactory.create('charged_laser_cannon', this, { deferVariant: true });
    this.continuousLaserRifle = WeaponFactory.create('continuous_laser_rifle', this, { deferVariant: true });
    this.convergentLaserCannon = WeaponFactory.create('convergent_laser_cannon', this, { deferVariant: true });
    this.weaponSlots = [this.basicWeapon, this.shotgun];
    this.activeWeaponSlot = 0;

    this.passiveItems = [];
    // Equipment/passive systems can register typed environmental power sources here.
    this.environmentalPowerSources = [];
    this.fireButtonDown = false;
    this.blockFireUntilRelease = false;

    this.cursors = scene.input.keyboard.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D
    });
    this.switchKeys = this.scene.input.keyboard.addKeys('ONE,TWO');
    this.reloadKey = scene.input.keyboard.addKey(
      Phaser.Input.Keyboard.KeyCodes.R
    );
  }

  /**
   * Give the starter laser pickups independent random rolls from the run's
   * loot stream. This stream is saved in RunState and is unrelated to world seed.
   */
  initializeLaserWeaponVariants(runState = this.scene?.roomManager?.runState ?? null) {
    const entries = [
      this.chargedLaserCannon,
      this.continuousLaserRifle,
      this.convergentLaserCannon,
    ];
    const results = entries.map(weapon => {
      if (!weapon?.initializeVariant || weapon.variantSnapshot) return false;
      const seed = WeaponLootRandom.nextSeed(runState);
      return weapon.initializeVariant(seed);
    });
    this.persistWeaponLoadout();
    return results;
  }

  getWeaponLoadoutSnapshot() {
    return {
      schemaVersion: 1,
      activeWeaponSlot: this.activeWeaponSlot,
      currency: Number.isFinite(this.currency) ? Math.max(0, this.currency) : 0,
      forgeMaterials: { ...(this.forgeMaterials ?? { refinementCore: 0 }) },
      weaponSlots: this.weaponSlots.map(weapon => weapon?.toJSON?.() ?? null),
      knownWeapons: {
        laserGun: this.laserGun?.toJSON?.() ?? null,
        chargedLaserCannon: this.chargedLaserCannon?.toJSON?.() ?? null,
        continuousLaserRifle: this.continuousLaserRifle?.toJSON?.() ?? null,
        convergentLaserCannon: this.convergentLaserCannon?.toJSON?.() ?? null,
      },
    };
  }

  restoreWeaponLoadout(snapshot) {
    if (!snapshot || snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.weaponSlots)) {
      throw new TypeError("Player.restoreWeaponLoadout requires a valid weapon-loadout snapshot.");
    }

    const restoredSlots = [];
    try {
      for (const weaponSnapshot of snapshot.weaponSlots) {
        restoredSlots.push(weaponSnapshot ? WeaponFactory.restore(weaponSnapshot, this) : null);
      }
    } catch (error) {
      restoredSlots.forEach(weapon => weapon?.destroy?.());
      throw error;
    }

    const previousWeapons = new Set([
      ...this.weaponSlots.filter(Boolean),
      this.laserGun,
      this.chargedLaserCannon,
      this.continuousLaserRifle,
      this.convergentLaserCannon,
    ].filter(Boolean));
    this.activeWeapon?.stop?.();
    this.weaponSlots = restoredSlots;
    this.activeWeaponSlot = Number.isInteger(snapshot.activeWeaponSlot)
      ? Phaser.Math.Clamp(snapshot.activeWeaponSlot, 0, Math.max(0, restoredSlots.length - 1))
      : 0;

    const knownWeaponAliases = [
      ["laserGun", "laser_gun"],
      ["chargedLaserCannon", "charged_laser_cannon"],
      ["continuousLaserRifle", "continuous_laser_rifle"],
      ["convergentLaserCannon", "convergent_laser_cannon"],
    ];
    const restoredKnown = new Set(restoredSlots.filter(Boolean));
    for (const [property, expectedId] of knownWeaponAliases) {
      const weaponSnapshot = snapshot.knownWeapons?.[property];
      if (!weaponSnapshot) {
        if (!snapshot.knownWeapons) restoredKnown.add(this[property]);
        continue;
      }
      let weapon = restoredSlots.find(candidate => (
        candidate?.id === expectedId && candidate.instanceId &&
        candidate.instanceId === weaponSnapshot.instanceId
      ));
      if (!weapon && !weaponSnapshot.instanceId) {
        weapon = restoredSlots.find(candidate => candidate?.id === expectedId) ?? null;
      }
      if (!weapon) weapon = WeaponFactory.restore(weaponSnapshot, this);
      this[property] = weapon;
      restoredKnown.add(weapon);
    }

    const slotAliases = [
      ["basic_gun", "basicWeapon"],
      ["shotgun", "shotgun"],
    ];
    for (const [weaponId, property] of slotAliases) {
      const match = restoredSlots.find(weapon => weapon?.id === weaponId);
      if (match) this[property] = match;
    }

    previousWeapons.forEach(weapon => {
      if (!restoredKnown.has(weapon)) weapon.destroy?.();
    });

    if (Number.isFinite(snapshot.currency)) {
      this.currency = Math.max(0, snapshot.currency);
    }
    if (snapshot.forgeMaterials && typeof snapshot.forgeMaterials === "object" && !Array.isArray(snapshot.forgeMaterials)) {
      const restoredMaterials = {};
      for (const [materialId, amount] of Object.entries(snapshot.forgeMaterials)) {
        if (typeof materialId !== "string" || !Number.isInteger(amount) || amount < 0) {
          throw new TypeError(`Invalid forge material balance for "${materialId}".`);
        }
        restoredMaterials[materialId] = amount;
      }
      this.forgeMaterials = restoredMaterials;
    } else {
      this.forgeMaterials ??= { refinementCore: 0 };
    }
    return true;
  }

  getForgeMaterialCount(materialId = "refinementCore") {
    return Math.max(0, Math.floor(this.forgeMaterials?.[materialId] ?? 0));
  }

  grantForgeMaterial(materialId = "refinementCore", amount = 1) {
    if (typeof materialId !== "string" || !materialId.trim() || !Number.isInteger(amount) || amount <= 0) {
      return false;
    }
    this.forgeMaterials ??= {};
    this.forgeMaterials[materialId] = (this.forgeMaterials[materialId] ?? 0) + amount;
    this.persistWeaponLoadout();
    return this.forgeMaterials[materialId];
  }

  persistWeaponLoadout() {
    const runState = this.scene?.roomManager?.runState;
    if (!runState) return false;
    return this.saveWeaponLoadoutToRunState(runState);
  }

  saveWeaponLoadoutToRunState(runState, playerId = "player-1") {
    if (!runState?.getPlayerState || !runState?.setPlayerState) {
      throw new TypeError("A compatible RunState is required to save the weapon loadout.");
    }
    const existing = runState.getPlayerState(playerId) ?? {};
    runState.setPlayerState(playerId, {
      ...existing,
      weaponLoadout: this.getWeaponLoadoutSnapshot(),
    });
    return true;
  }

  restoreWeaponLoadoutFromRunState(runState, playerId = "player-1") {
    const savedState = runState?.getPlayerState?.(playerId);
    if (!savedState?.weaponLoadout) return false;
    return this.restoreWeaponLoadout(savedState.weaponLoadout);
  }

  get activeWeapon() {
    return this.weaponSlots[this.activeWeaponSlot] ?? null;
  }

  selectWeaponSlot(slotIndex) {
    if (
      !Number.isInteger(slotIndex) ||
      slotIndex < 0 ||
      slotIndex >= this.weaponSlots.length
    ) {
      return false;
    }

    if (slotIndex === this.activeWeaponSlot) {
      return true;
    }

    this.activeWeapon?.stop?.();
    this.activeWeaponSlot = slotIndex;
    this.persistWeaponLoadout();

    if (this.scene.input.activePointer.isDown) {
      this.blockFireUntilRelease = true;
      this.fireButtonDown = true;
    }

    return true;
  }

  setWeaponSlot(slotIndex, weapon) {
    if (
      !Number.isInteger(slotIndex) ||
      slotIndex < 0 ||
      slotIndex >= this.weaponSlots.length ||
      (weapon !== null && weapon?.owner !== this)
    ) {
      return false;
    }

    const previousWeapon = this.weaponSlots[slotIndex];

    if (previousWeapon === weapon) {
      return true;
    }

    if (slotIndex === this.activeWeaponSlot) {
      previousWeapon?.stop?.();

      if (this.scene.input.activePointer.isDown) {
        this.blockFireUntilRelease = true;
        this.fireButtonDown = true;
      }
    }

    this.weaponSlots[slotIndex] = weapon;
    this.persistWeaponLoadout();

    return true;
  }

  getEnvironmentalPowerContribution(element, context = {}) {
    const normalized = String(element ?? "").toLowerCase();
    const sources = Array.isArray(this.environmentalPowerSources) ? this.environmentalPowerSources : [];
    let power = 0;
    let powerMultiplier = 1;
    let transferMultiplier = 1;
    let contributed = false;
    for (const source of sources) {
      if (!source || String(source.element ?? "").toLowerCase() !== normalized) continue;
      if (Number.isFinite(source.power)) { power += Math.max(0, source.power); contributed = true; }
      if (Number.isFinite(source.powerPerHit)) { power += Math.max(0, source.powerPerHit); contributed = true; }
      if (Number.isFinite(source.powerMultiplier)) { powerMultiplier *= Math.max(0, source.powerMultiplier); contributed = true; }
      if (Number.isFinite(source.transferMultiplier)) { transferMultiplier *= Math.max(0, source.transferMultiplier); contributed = true; }
    }
    return contributed ? { power, powerMultiplier, transferMultiplier } : null;
  }

  registerEnvironmentalPowerSource(source) {
    if (!source || typeof source !== "object" || typeof source.element !== "string" || !source.element.trim()) {
      throw new TypeError("Environmental power sources require an element identifier.");
    }
    this.environmentalPowerSources.push({ ...source, element: source.element.toLowerCase() });
    return this.environmentalPowerSources.length - 1;
  }

  unregisterEnvironmentalPowerSource(sourceOrIndex) {
    if (Number.isInteger(sourceOrIndex)) {
      if (sourceOrIndex < 0 || sourceOrIndex >= this.environmentalPowerSources.length) return false;
      this.environmentalPowerSources.splice(sourceOrIndex, 1);
      return true;
    }
    const index = this.environmentalPowerSources.indexOf(sourceOrIndex);
    if (index < 0) return false;
    this.environmentalPowerSources.splice(index, 1);
    return true;
  }

  hasPassive(passiveId) {
    return this.passiveItems.includes(passiveId);
  }

  addPassive(passiveId) {
    if (!this.hasPassive(passiveId)) {
      this.passiveItems.push(passiveId);
    }
  }
  update() {
    if (this.scene.isGameOver || this.scene.isRoomTransitioning) return;

    if (Phaser.Input.Keyboard.JustDown(this.switchKeys.ONE)) {
      this.selectWeaponSlot(0);
    }

    if (Phaser.Input.Keyboard.JustDown(this.switchKeys.TWO)) {
      this.selectWeaponSlot(1);
    } 

    this.move();

    if (Phaser.Input.Keyboard.JustDown(this.reloadKey)) {
      this.activeWeapon?.reload?.();
    }
    
    const pointer = this.scene.input.activePointer;

    if (this.blockFireUntilRelease) {
      if (!pointer.isDown) {
        this.activeWeapon?.release?.();
        this.blockFireUntilRelease = false;
        this.fireButtonDown = false;
      }
    } else {
      const triggerStarted =
        pointer.isDown && !this.fireButtonDown;

      if (pointer.isDown) {
        this.activeWeapon?.shoot(pointer, triggerStarted);
        this.fireButtonDown = true;
      } else {
        if (this.fireButtonDown) {
          this.activeWeapon?.release?.();
        }

        this.fireButtonDown = false;
      }
    }

    this.activeWeapon?.update?.(pointer);
  }

  move() {

    const delta = this.scene.game.loop.delta;

    if (this.hitReaction.update(delta)) {
      return;
    }

    let velocityX = 0;
    let velocityY = 0

    const movementMultiplier = this.activeWeapon?.getCurrentMovementSpeedMultiplier?.() ?? 1;
    const effectiveSpeed = this.speed * movementMultiplier;

    if (this.cursors.left.isDown)
      velocityX -= effectiveSpeed;
    else if (this.cursors.right.isDown)
      velocityX += effectiveSpeed;

    if (this.cursors.up.isDown)
      velocityY -= effectiveSpeed;
    else if (this.cursors.down.isDown)
      velocityY += effectiveSpeed;

    this.sprite.setVelocity(
      velocityX,
      velocityY
    );
  }

  shoot() { 
    const pointer = this.scene.input.activePointer;

    if (pointer.isDown && this.activeWeapon) {
      this.activeWeapon.shoot(pointer);
    }
  }

  gainExperience(amount) {
    if (amount <= 0) {
      return;
    }

    this.experience += amount;

    console.log(
      'XP gained',
      amount,
      'Total XP',
      this.experience,
    );

    while (this.experience >= this.experienceToNextLevel) {
      this.experience -= this.experienceToNextLevel;

      this.level++;
      this.pendingLevelUps++;

      this.experienceToNextLevel = 100 + this.level * 50;

      console.log(
        'LEVEL UP',
        'Level: ',
        this.level,
        'Pending level-ups',
        this.pendingLevelUps,
        'Next level: ',
        this.experienceToNextLevel,
      );
    }

    this.showNextLevelUp();
  }

  showNextLevelUp() {
    if (this.pendingLevelUps > 0 && !this.scene.levelUpManager.isOpen) {
      this.scene.levelUpManager.show();
    }
  }

  completeLevelUp() {
    if (this.pendingLevelUps <= 0) {
      return;
    }

    this.pendingLevelUps--;
    this.showNextLevelUp();
  }

  takeDamage(context) {
    const sourceX =
      context.hitX ??
      context.source?.x ??
      this.sprite.x;

    const sourceY = 
      context.hitY ??
      context.source?.y ??
      this.sprite.y;

    const angle = Phaser.Math.Angle.Between(
      sourceX,
      sourceY,
      this.sprite.x,
      this.sprite.y,
    );

    const knockbackMultiplier = 
      1 - this.knockbackResistance;
    
      const distance =
        context.hitReactionDistance *
        knockbackMultiplier;

      this.hitReaction.start(
        distance,
        context.hitPushDuration,
        context.hitStunDuration,
        angle,
      );

      if (
        !context.bypassDamageCooldown &&
        this.scene.time.now - this.lastDamageTime < this.damageCooldown
      ) {
        return false;
      }

      this.lastDamageTime = this.scene.time.now;

      const effectiveDamage = Number.isFinite(context.finalDamage)
        ? context.finalDamage
        : context.baseDamage;
      this.health -= effectiveDamage;

      console.log(
        'Player damage: ',
        effectiveDamage,
      );

      console.log(
        'Player health: ',
        this.health,
      );

      if (this.health <= 0) {

        this.health = 0;
        this.die();

        return true;
      }

      return false;
  }

  increaseKnockbackResistance(amount) {
    this.knockbackResistance = Math.min(
      this.knockbackResistance + amount,
      0.75
    );
  }

  die() {
    this.scene.isGameOver = true;
    this.sprite.setTint(0xff0000);
  }

  getLevelUpStacks(familyId) {
    return this.levelUpStacks[familyId] ?? 0;
  }

  addLevelUpStack(familyId) {
    this.levelUpStacks[familyId] = 
      this.getLevelUpStacks(familyId) + 1;
  }
}
