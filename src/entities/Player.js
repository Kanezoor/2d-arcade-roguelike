import WeaponFactory from "../weapons/WeaponFactory.js";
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
    this.level = 0;
    this.experience = 0;
    this.experienceToNextLevel = 100;
    this.pendingLevelUps = 0;
    this.levelUpStacks = {};
    

    this.basicWeapon = WeaponFactory.create('basic_gun', this);
    this.shotgun = WeaponFactory.create('shotgun', this);
    this.laserGun = WeaponFactory.create('laser_gun', this);
    this.chargedLaserCannon = WeaponFactory.create('charged_laser_cannon', this);
    this.continuousLaserRifle = WeaponFactory.create('continuous_laser_rifle', this);
    this.convergentLaserCannon = WeaponFactory.create('convergent_laser_cannon', this);
    this.weaponSlots = [this.basicWeapon, this.shotgun];
    this.activeWeaponSlot = 0;

    this.passiveItems = [];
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

    if (this.cursors.left.isDown)
      velocityX -= this.speed;
    else if (this.cursors.right.isDown)
      velocityX += this.speed;

    if (this.cursors.up.isDown)
      velocityY -= this.speed;
    else if (this.cursors.down.isDown)
      velocityY += this.speed;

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

      this.health -= context.baseDamage;

      console.log(
        'Player damage: ',
        context.baseDamage,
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
