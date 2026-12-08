import FireModeFactory from "./firemodes/FireModeFactory.js";
import Projectile from "../entities/Projectile.js";
import DamageType from "../combat/DamageType.js";
import WeaponVariantResolver from "./stats/WeaponVariantResolver.js";
import WeaponForgeRegistry from "./forge/WeaponForgeRegistry.js";
import WeaponModuleSynergyRegistry from "./modules/WeaponModuleSynergyRegistry.js";
const PROJECTILE_REFERENCE_SPEED = 5;
const MAX_MODULE_SLOTS = 10;

function normalizeWeaponDamageComponents(definitions, totalDamage) {
  if (!Array.isArray(definitions) || definitions.length === 0) return null;
  const entries = definitions.filter(item => item && typeof item === "object" && typeof item.type === "string");
  if (!entries.length) return null;
  const explicit = entries.map(item => {
    const value = Number.isFinite(item.baseDamage) ? item.baseDamage
      : Number.isFinite(item.amount) ? item.amount
        : Number.isFinite(item.damage) ? item.damage : null;
    return value === null ? null : Math.max(0, value);
  });
  const fixedTotal = explicit.reduce((sum, value) => sum + (value ?? 0), 0);
  const remaining = Math.max(0, totalDamage - fixedTotal);
  const weights = entries.map((item, index) => explicit[index] === null
    ? Math.max(0, Number.isFinite(item.ratio) ? item.ratio
      : Number.isFinite(item.weight) ? item.weight
        : Number.isFinite(item.fraction) ? item.fraction : 1)
    : 0);
  const totalWeight = weights.reduce((sum, value) => sum + value, 0);
  return entries.map((item, index) => {
    const baseDamage = explicit[index] === null
      ? (totalWeight > 0 ? remaining * weights[index] / totalWeight : 0)
      : explicit[index];
    const normalized = { ...structuredClone(item), type: item.type.trim().toLowerCase(), baseDamage };
    delete normalized.amount;
    delete normalized.damage;
    delete normalized.ratio;
    delete normalized.weight;
    delete normalized.fraction;
    return normalized;
  });
}


export default class Weapon {
  constructor(owner) {
    this.owner = owner;
    this.scene = owner.scene;
    this.sprite = owner.sprite;

    this.id = '';
    this.name = '';
    this.baseName = '';
    this.instanceId = null;
    this.variantSeed = null;
    this.variantSnapshot = null;
    this.affix = null;
    this.familyStats = {};
    this.uniqueStats = {};
    this.variantBaseStats = null;
    this.forgeState = WeaponForgeRegistry.createDefaultState();
    this.description = '';
    this.weaponFamily = "ballistic";
    this.supportsManualEnergyCell = false;
    this.damageComponents = null;
    this.statusEffects = [];

    this.rarity = 'Common';
    this.stats = {};
    this.nextFire = 0;
    this.moduleSlots = [];

    this.currentAmmo = Infinity;
    this.isReloading = false;
    this.reloadEndTime = 0;
  }

  get modules() {
    return this.moduleSlots.filter(Boolean);
  }

  getDamageComponentsForHit(totalDamage) {
    return normalizeWeaponDamageComponents(this.damageComponents, Math.max(0, Number.isFinite(totalDamage) ? totalDamage : 0));
  }

  /** Aggregate optional module hooks into one reusable environmental power contribution. */
  getEnvironmentalPowerContribution(element, context = {}) {
    let power = 0;
    let powerMultiplier = 1;
    let transferMultiplier = 1;
    let contributed = false;
    for (const module of this.modules) {
      const value = module?.getEnvironmentalPowerContribution?.(element, context);
      if (Number.isFinite(value)) {
        power += Math.max(0, value);
        contributed = true;
      } else if (value && typeof value === "object") {
        if (Number.isFinite(value.power)) power += Math.max(0, value.power);
        if (Number.isFinite(value.flatPower)) power += Math.max(0, value.flatPower);
        if (Number.isFinite(value.powerMultiplier)) powerMultiplier *= Math.max(0, value.powerMultiplier);
        else if (Number.isFinite(value.multiplier)) powerMultiplier *= Math.max(0, value.multiplier);
        if (Number.isFinite(value.transferMultiplier)) transferMultiplier *= Math.max(0, value.transferMultiplier);
        if (Number.isFinite(value.power) || Number.isFinite(value.flatPower) ||
            Number.isFinite(value.powerMultiplier) || Number.isFinite(value.multiplier) ||
            Number.isFinite(value.transferMultiplier)) contributed = true;
      }
    }
    return contributed ? { power, powerMultiplier, transferMultiplier } : null;
  }

  loadDefinition(definition) {
    this.id = definition.id;
    this.name = definition.name;
    this.description = definition.description;
    this.rarity = definition.rarity;
    this.weaponFamily = definition.weaponFamily ?? "ballistic";
    this.supportsManualEnergyCell = Boolean(definition.supportsManualEnergyCell);
    this.damageComponents = Array.isArray(definition.damageComponents)
      ? structuredClone(definition.damageComponents)
      : null;
    this.statusEffects = Array.isArray(definition.statusEffects)
      ? structuredClone(definition.statusEffects)
      : definition.statusEffects ? [structuredClone(definition.statusEffects)] : [];
    this.baseStats = structuredClone(definition.stats);
    this.variantBaseStats = structuredClone(definition.stats);
    this.stats = structuredClone(definition.stats);
    this.forgeState = WeaponForgeRegistry.createDefaultState();
    this.variantSnapshot = null;
    this.variantSeed = null;
    this.affix = null;
    this.familyStats = {};
    this.uniqueStats = {};
    this.baseName = definition.name;
    this.currentAmmo = this.stats.magazineSize ?? Infinity;
    this.isReloading = false;
    this.reloadEndTime = 0;
    this.reloadMode = definition.reloadMode ?? 'magazine';
    const initialSlotCount = Phaser.Math.Clamp(
      definition.slots ?? 2,
      0,
      MAX_MODULE_SLOTS,
    );
    this.moduleSlots = new Array(initialSlotCount).fill(null);
    this.fireModeId = definition.fireMode;
    this.fireMode = FireModeFactory.create(
      this.fireModeId,
      this,
    );
  }


  /**
   * Apply a persistent per-instance random stat roll. Passing an explicit seed
   * makes tests/replays reproducible; live loot obtains seeds from the separate
   * weapon-loot RNG rather than the world-generation seed.
   */
  initializeVariant(seedOrOptions, maybeOptions = {}) {
    if (!WeaponVariantResolver.supports(this.id)) return false;
    const options = typeof seedOrOptions === "object" && seedOrOptions !== null
      ? seedOrOptions
      : { ...maybeOptions, seed: seedOrOptions };
    const generatedSnapshot = options.snapshot ?? options.variantSnapshot ??
      WeaponVariantResolver.roll(this.id, options.seed ?? options.variantSeed, this.baseStats, {
        affixChanceBonus: options.affixChanceBonus,
        affixWeightMultipliers: options.affixWeightMultipliers,
        preferredAffixIds: options.preferredAffixIds,
        forceAffixId: options.forceAffixId,
      });
    WeaponVariantResolver.validateSnapshot(generatedSnapshot, this.id);
    const snapshot = WeaponVariantResolver.migrateSnapshot(generatedSnapshot, this.baseStats, this.id);
    WeaponVariantResolver.validateSnapshot(snapshot, this.id);

    const previousMagazine = this.stats.magazineSize;
    const previousAmmoRatio = Number.isFinite(previousMagazine) && previousMagazine > 0
      ? Phaser.Math.Clamp(this.currentAmmo / previousMagazine, 0, 1)
      : 1;
    const resolvedBaseStats = WeaponVariantResolver.apply(this.baseStats, snapshot, this.id);
    this.variantBaseStats = structuredClone(resolvedBaseStats);
    const resolvedStats = WeaponForgeRegistry.apply(
      resolvedBaseStats,
      this.forgeState ?? WeaponForgeRegistry.createDefaultState(),
      this.id,
    );

    for (const key of Object.keys(this.stats)) delete this.stats[key];
    Object.assign(this.stats, resolvedStats);

    if (Number.isFinite(this.stats.magazineSize)) {
      this.currentAmmo = Math.round(this.stats.magazineSize * previousAmmoRatio);
    }

    this.variantSnapshot = JSON.parse(JSON.stringify(snapshot));
    this.variantSeed = snapshot.seed;
    this.rarity = snapshot.rarity ?? this.rarity ?? "Common";
    this.affix = snapshot.affix ? JSON.parse(JSON.stringify(snapshot.affix)) : null;
    this.instanceId = options.instanceId ?? `${this.id}-${snapshot.seed.toString(36)}`;
    this.familyStats = snapshot.schemaVersion >= 2
      ? { ...snapshot.statRollMultipliers }
      : { ...(snapshot.familyModifiers ?? {}) };
    this.uniqueStats = snapshot.schemaVersion >= 2
      ? { ...snapshot.generatedStats }
      : { ...(snapshot.blueprintModifiers ?? {}) };
    this.variantLabel = null;
    this.fireMode?.onWeaponStatsChanged?.();
    return true;
  }

  get enhancementLevel() {
    return this.forgeState?.enhancementLevel ?? 0;
  }

  /** Apply a persistent forge state to the weapon's rolled, affixed base stats. */
  setForgeState(snapshot) {
    if (!WeaponForgeRegistry.supports(this.id) || !this.variantSnapshot) return false;
    WeaponForgeRegistry.validateState(snapshot, this.id);
    const baseStats = this.variantBaseStats ?? this.baseStats;
    const nextStats = WeaponForgeRegistry.apply(baseStats, snapshot, this.id);
    const previousAmmo = this.currentAmmo;

    this.forgeState = WeaponForgeRegistry.cloneState(snapshot);
    for (const key of Object.keys(this.stats)) delete this.stats[key];
    Object.assign(this.stats, nextStats);

    if (Number.isFinite(this.stats.magazineSize)) {
      this.currentAmmo = Number.isFinite(previousAmmo)
        ? Math.max(0, Math.min(this.stats.magazineSize, previousAmmo))
        : this.stats.magazineSize;
    }
    this.fireMode?.onWeaponStatsChanged?.();
    return true;
  }

  /**
   * Resolve immutable weapon-definition procs and installed module procs into
   * one deterministic on-hit list. Duplicate effect sources combine their
   * independent proc chances instead of attempting multiple applications in
   * the same hit event.
   */
  getEffectiveStatusEffects() {
    const candidates = [];
    const append = value => {
      if (Array.isArray(value)) candidates.push(...value);
      else if (value != null) candidates.push(value);
    };

    append(this.statusEffects);
    const orderedModules = this.modules.slice().sort((left, right) =>
      String(left?.id).localeCompare(String(right?.id))
    );
    for (const module of orderedModules) append(module?.getStatusEffects?.());

    const merged = new Map();
    for (const raw of candidates) {
      const spec = typeof raw === "string" ? { id: raw } : raw;
      if (!spec || typeof spec !== "object" || typeof spec.id !== "string") continue;
      const id = spec.id.trim().toLowerCase();
      if (!id) continue;
      const chance = Number.isFinite(spec.chance)
        ? Phaser.Math.Clamp(spec.chance, 0, 1)
        : 1;
      const previous = merged.get(id);
      if (!previous) {
        merged.set(id, { ...structuredClone(spec), id, chance });
        continue;
      }
      previous.chance = 1 - (1 - previous.chance) * (1 - chance);
      previous.stacks = Math.max(
        Math.max(1, Math.floor(previous.stacks ?? 1)),
        Math.max(1, Math.floor(spec.stacks ?? 1)),
      );
      for (const [key, value] of Object.entries(spec)) {
        if (key !== "id" && key !== "chance" && key !== "stacks" && previous[key] === undefined) {
          previous[key] = structuredClone(value);
        }
      }
    }

    const result = [...merged.values()];
    this.applyModuleStatModifiers("modifyStatusEffects", result);
    return result;
  }

  get displayName() {
    let weaponName = this.baseName;
    if (this.affix?.name) {
      weaponName = this.affix.placement === "suffix"
        ? `${weaponName} ${this.affix.name}`
        : `${this.affix.name} ${weaponName}`;
    }
    const enhancement = this.enhancementLevel > 0 ? ` +${this.enhancementLevel}` : "";
    return `${weaponName} · ${this.rarity ?? "Common"}${enhancement}`;
  }

  get rarityColor() {
    return {
      Common: "#c5c9ce",
      Uncommon: "#62d18b",
      Rare: "#62aaff",
      Epic: "#c08aff",
      Legendary: "#ffbd55",
    }[this.rarity] ?? "#ffffff";
  }

  getStatDisplayEntries() {
    const s = this.id === "convergent_laser_cannon"
      ? (this.getEffectiveConvergentStats?.() ?? this.stats)
      : this.id === "continuous_laser_rifle"
        ? (this.getEffectiveContinuousStats?.() ?? this.stats)
        : this.id === "charged_laser_cannon"
          ? (this.getEffectiveChargedStats?.() ?? this.stats)
          : this.stats;
    const handling = this.weaponFamily === "laser"
      ? this.getEffectiveLaserHandlingStats()
      : null;
    const fixed = (value, digits = 1) => Number.isFinite(value) ? Number(value.toFixed(digits)).toString() : "—";
    const seconds = value => `${fixed(value / 1000, 2)} s`;
    const entriesByWeapon = {
      charged_laser_cannon: [
        ["Damage", `${fixed(s.damageMin)}–${fixed(s.damageMax)}`],
        ["Full charge", seconds(s.maxChargeMs)],
        ["Overcharge window", seconds(s.overchargeWindowMs)],
        ["Energy recovery", seconds(s.energyRechargeMs)],
        ["Knockback", `${fixed(s.knockbackMin, 0)}–${fixed(s.knockbackMax, 0)}`],
        ["Beam width", `${fixed(s.beamWidth)} px`],
      ],
      continuous_laser_rifle: [
        ["Damage per tick", fixed(s.damagePerTick, 2)],
        ["Startup delay", seconds(s.startupDelayMs)],
        ["Damage interval", `${fixed(s.damageIntervalMs, 0)} ms`],
        ["Energy capacity", `${fixed(s.magazineSize, 0)} charges`],
        ["Energy recovery", seconds(s.energyRechargeMs)],
        ["Beam width", `${fixed(s.beamWidth)} px`],
        ["Range", `${fixed(s.range, 0)} units`],
      ],
      convergent_laser_cannon: [
        ["Focused damage", fixed(s.focusedDamagePerTick, 2)],
        ["Energy capacity", `${fixed(s.magazineSize, 0)} charges`],
        ["Initial spread", `${fixed(s.innerSpreadAngleDeg, 1)}° / ${fixed(s.outerSpreadAngleDeg, 1)}°`],
        ["Convergence", `${fixed(s.innerConvergenceMs, 0)} / ${fixed(s.outerConvergenceMs, 0)} ms`],
        ["Energy recovery", seconds(s.energyRechargeMs)],
        ["Final beam width", `${fixed(s.finalBeamWidth * (s.beamWidthMultiplier ?? 1), 1)} px`],
      ],
    };
    const entries = (entriesByWeapon[this.id] ?? []).map(([label, value]) => ({ label, value }));
    if (handling) {
      entries.push({ label: "Move speed while firing", value: `${fixed(handling.firingMovementMultiplier * 100, 0)}%` });
      entries.push({ label: "Aim rotation", value: `${fixed(handling.aimRotationDegPerSecond, 0)}°/s` });
    }
    const effectiveStatusEffects = this.getEffectiveStatusEffects();
    if (effectiveStatusEffects.length > 0) {
      const statusSummary = effectiveStatusEffects.map(effect => {
        const id = String(effect?.id ?? "status").replace(/[-_]/g, " ");
        const chance = Number.isFinite(effect?.chance) ? Math.max(0, Math.min(1, effect.chance)) : 1;
        return `${id}${chance < 1 ? ` (${fixed(chance * 100, 0)}%)` : ""}`;
      }).join(", ");
      entries.push({ label: "On-hit effects", value: statusSummary });
    }
    if (this.enhancementLevel > 0) {
      entries.unshift({ label: "Enhancement", value: `+${this.enhancementLevel}` });
    }
    for (const synergy of this.getActiveModuleSynergies()) {
      entries.push({ label: "Active synergy", value: synergy.name });
    }
    return entries;
  }

  getVariantSummary() {
    if (!this.variantSnapshot) return null;
    return {
      instanceId: this.instanceId,
      seed: this.variantSeed,
      rarity: this.rarity,
      rarityQualityMultiplier: this.variantSnapshot.rarityQualityMultiplier ?? 1,
      affix: this.affix ? JSON.parse(JSON.stringify(this.affix)) : null,
      statRollMultipliers: { ...this.variantSnapshot.statRollMultipliers },
      generatedStats: { ...this.variantSnapshot.generatedStats },
      forgeState: WeaponForgeRegistry.cloneState(this.forgeState ?? WeaponForgeRegistry.createDefaultState()),
      currentStats: { ...this.stats },
    };
  }

  toJSON() {
    return {
      schemaVersion: 1,
      weaponId: this.id,
      instanceId: this.instanceId,
      rarity: this.rarity,
      variantSeed: this.variantSeed,
      variantSnapshot: this.variantSnapshot
        ? JSON.parse(JSON.stringify(this.variantSnapshot))
        : null,
      forgeState: WeaponForgeRegistry.supports(this.id)
        ? WeaponForgeRegistry.cloneState(this.forgeState ?? WeaponForgeRegistry.createDefaultState())
        : null,
      moduleSlots: this.moduleSlots.map(module => module?.id ?? null),
      currentAmmo: Number.isFinite(this.currentAmmo) ? this.currentAmmo : null,
      energy: Number.isFinite(this.energy) ? this.energy : null,
    };
  }

  canShoot() {
    if (this.isReloading) {
      return false;
    }

    if (this.currentAmmo <= 0) {
      return false;
    }

    return this.owner.scene.time.now >= this.nextFire;
  }

  consumeAmmo(amount = 1) {
    if (this.currentAmmo === Infinity) {
      return true;
    }

    if (this.currentAmmo < amount) {
      return false;
    }

    this.currentAmmo -= amount;
    this.scene?.weaponTestingLab?.recordAmmoConsumption?.(this, amount, "ammo", this.scene?.time?.now ?? 0);

    return true;
  }

  reload() {
    if (this.currentAmmo === Infinity) {
      return;
    }

    if (this.isReloading) {
      return;
    }

    if (this.currentAmmo >= this.stats.magazineSize) {
      return;
    }

    if (this.reloadMode === 'none') {
      return;
    }

    this.stop();

    this.isReloading = true;

    if (this.reloadMode === 'shell') {
      this.reloadEndTime =
        this.scene.time.now +
        this.stats.reloadTime;

      return;
    }

    this.reloadEndTime =
      this.scene.time.now +
      this.stats.reloadTime;
  }

  cancelReload() {
    if (!this.isReloading) {
      return false;
    }

    if (this.reloadMode !== 'shell') {
      return false;
    }

    if (this.currentAmmo <= 0) {
      return false;
    }

    this.isReloading = false;
    this.reloadEndTime = 0;

    return true;
  }

  updateReload() {
    if (!this.isReloading) {
      return;
    }

    if (this.scene.time.now < this.reloadEndTime) {
      return;
    }

    if (this.reloadMode === 'shell') {
      this.currentAmmo++;

      if (
        this.currentAmmo >=
        this.stats.magazineSize
      ) {
        this.currentAmmo =
          this.stats.magazineSize;

        this.isReloading = false;
        this.reloadEndTime = 0;

        return;
      }

      this.reloadEndTime =
        this.scene.time.now +
        this.stats.reloadTime;

      return;
    }

    this.currentAmmo =
      this.stats.magazineSize;

    this.isReloading = false;
    this.reloadEndTime = 0;
  }

  isMagazineEmpty() {
    return (
      this.currentAmmo !== Infinity &&
      this.currentAmmo <= 0
    );
  }

  shoot(pointer, triggerStarted = false) {
    if (
      triggerStarted &&
      this.isReloading
    ) {
      this.cancelReload();
    }

    this.fireMode?.shoot(
      pointer,
      triggerStarted
    );
  }

  update(pointer) {
    this.updateReload();

    if (
      this.isMagazineEmpty() &&
      !this.isReloading
    ) {
      this.reload();
    }

    this.fireMode?.update(pointer);
  }

  /**
   * Calculate aim using Phaser's camera-adjusted world coordinates.
   * Pointer.x/y are screen coordinates and become incorrect when the
   * gameplay camera is zoomed or scrolled.
   */
  getAimAngle(pointer) {
    if (!pointer) {
      throw new TypeError("Weapon.getAimAngle requires a pointer.");
    }

    const targetX = Number.isFinite(pointer.worldX)
      ? pointer.worldX
      : pointer.x;
    const targetY = Number.isFinite(pointer.worldY)
      ? pointer.worldY
      : pointer.y;

    if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) {
      throw new TypeError("Pointer must provide finite worldX/worldY or x/y coordinates.");
    }

    return Phaser.Math.Angle.Between(
      this.owner.sprite.x,
      this.owner.sprite.y,
      targetX,
      targetY,
    );
  }

  /** Apply one module-stat hook, followed by every active derived synergy. */
  applyModuleStatModifiers(hook, stats) {
    if (!stats || typeof stats !== "object") return stats;
    // Module modifiers always apply in stable ID order, independent of the
    // inventory slot order in which the player installed them.
    const orderedModules = this.modules.slice().sort((left, right) => String(left.id).localeCompare(String(right.id)));
    for (const module of orderedModules) {
      module?.[hook]?.(stats, this);
    }
    // Synergies are resolved once after individual module effects.
    WeaponModuleSynergyRegistry.apply(this, hook, stats);
    return stats;
  }

  /** Shared laser-family modifiers are applied before blueprint-specific hooks. */
  getEffectiveLaserFamilyStats() {
    const effective = { ...this.stats };
    this.applyModuleStatModifiers("modifyLaserFamilyStats", effective);
    return effective;
  }

  getActiveModuleSynergies() {
    return WeaponModuleSynergyRegistry.getActive(this).map(({ id, name, description }) => ({ id, name, description }));
  }

  /** Effective laser handling stats after installed modules and synergies are applied. */
  getEffectiveLaserHandlingStats() {
    const familyStats = this.getEffectiveLaserFamilyStats();
    const effective = {
      firingMovementMultiplier: familyStats.firingMovementMultiplier ?? 1,
      aimRotationDegPerSecond: familyStats.aimRotationDegPerSecond ?? 720,
    };
    this.applyModuleStatModifiers("modifyLaserHandlingStats", effective);
    effective.firingMovementMultiplier = Phaser.Math.Clamp(
      effective.firingMovementMultiplier,
      0.4,
      1,
    );
    effective.aimRotationDegPerSecond = Phaser.Math.Clamp(
      effective.aimRotationDegPerSecond,
      20,
      900,
    );
    return effective;
  }

  getCurrentMovementSpeedMultiplier() {
    if (this.weaponFamily !== "laser" || !this.fireMode?.isMovementRestricted) return 1;
    return this.getEffectiveLaserHandlingStats().firingMovementMultiplier;
  }

  getCurrentAimRotationDegPerSecond() {
    return this.getEffectiveLaserHandlingStats().aimRotationDegPerSecond;
  }

  /** Snap the tracking barrel to the cursor when a new firing action begins. */
  beginAimTracking(pointer) {
    this.trackedAimAngle = this.getAimAngle(pointer);
    return this.trackedAimAngle;
  }

  /** Advance the laser barrel towards the cursor at its effective turn rate. */
  getTrackedAimAngle(pointer) {
    const targetAngle = this.getAimAngle(pointer);
    if (!Number.isFinite(this.trackedAimAngle)) {
      this.trackedAimAngle = targetAngle;
      return this.trackedAimAngle;
    }

    const frameDelta = Math.max(0, Math.min(100,
      this.scene.game?.loop?.delta ?? this.scene.time?.delta ?? (1000 / 60),
    ));
    const maximumStep = Phaser.Math.DegToRad
      ? Phaser.Math.DegToRad(this.getCurrentAimRotationDegPerSecond() * frameDelta / 1000)
      : this.getCurrentAimRotationDegPerSecond() * frameDelta / 1000 * Math.PI / 180;
    const difference = Math.atan2(
      Math.sin(targetAngle - this.trackedAimAngle),
      Math.cos(targetAngle - this.trackedAimAngle),
    );
    const step = Phaser.Math.Clamp(difference, -maximumStep, maximumStep);
    this.trackedAimAngle += step;
    return this.trackedAimAngle;
  }

  endAimTracking() {
    this.trackedAimAngle = null;
  }

  /**
   * Resolve the independent Poise impact of one attack. The per-blueprint Poise
   * coefficient scales with the actual hit strength, so charging, damage rolls
   * and projectile modifiers can matter without equating Poise with HP damage.
   */
  getPoiseDamageForHit(baseDamage = 0) {
    const poiseDamage = Number.isFinite(this.stats?.poiseDamage)
      ? Math.max(0, this.stats.poiseDamage)
      : 0;
    if (poiseDamage <= 0) return 0;

    const referenceStats = this.baseStats ?? this.stats ?? {};
    const referenceDamage = [
      referenceStats.damage,
      referenceStats.damagePerTick,
      referenceStats.damageMin,
      referenceStats.focusedDamagePerTick,
      referenceStats.assemblyRayDamage,
    ].find(value => Number.isFinite(value) && value > 0) ?? 1;
    const hitStrength = Number.isFinite(baseDamage) ? Math.max(0, baseDamage) : referenceDamage;
    const modifiers = { poiseDamage };
    this.applyModuleStatModifiers?.("modifyPoiseDamageStats", modifiers);
    const resolved = Math.max(0, Number.isFinite(modifiers.poiseDamage) ? modifiers.poiseDamage : poiseDamage);
    return resolved * (hitStrength / referenceDamage);
  }

  /** General laser modules may increase beam width independently of damage. */
  getEffectiveLaserBeamWidthMultiplier() {
    const familyStats = this.getEffectiveLaserFamilyStats();
    const effective = { beamWidthMultiplier: familyStats.beamWidthMultiplier ?? 1 };
    this.applyModuleStatModifiers("modifyLaserBeamStats", effective);
    return Phaser.Math.Clamp(effective.beamWidthMultiplier, 0.5, 3);
  }

  /** Scale visible and collision width from actual damage relative to blueprint output. */
  getDamageScaledBeamWidth(baseWidth, damage, referenceDamage, extraMultiplier = 1) {
    const baseline = Math.max(0.001, Number(referenceDamage) || 1);
    const actual = Math.max(0, Number(damage) || 0);
    const damageScale = Math.sqrt(actual / baseline);
    const width = baseWidth * damageScale * this.getEffectiveLaserBeamWidthMultiplier() * extraMultiplier;
    return Phaser.Math.Clamp(width, Math.max(0.75, baseWidth * 0.45), Math.max(baseWidth * 0.45, baseWidth * 3));
  }

  createProjectile({
    texture = 'bullet',
    damage,
    speed,
    angle,
    range,
    projectileLifetime,
    hitReactionDistance = 0,
    hitPushDuration = 0,
    hitStunDuration = 0,
  }) {
    const projectile = new Projectile(
      this.scene,
      this.owner.sprite.x,
      this.owner.sprite.y,
      texture,
      damage,
      speed,
      angle,
      range,
      projectileLifetime,
      this.owner,
      'player',
      hitReactionDistance,
      hitPushDuration,
      hitStunDuration,
      this.stats.penetrationSpeedRetention,
      this.stats.environmentDamageType ?? DamageType.KINETIC,
    );

    projectile.weapon = this;
    projectile.statusEffects = this.getEffectiveStatusEffects();
    if (projectile.sprite) {
      projectile.sprite.weapon = this;
      projectile.sprite.statusEffects = projectile.statusEffects;
    }
    this.onProjectileCreated(projectile);


    console.log(
      "Projectile:",
      {
        speed: projectile.currentSpeed,
        retention:
        projectile.penetrationSpeedRetention,
        modules: this.modules
      }
    );

    return projectile;
  }

  getProjectileAngle(baseAngle, additionalOffset = 0) {
    const accuracy = Phaser.Math.Clamp(
      this.stats.accuracy ?? 1,
      0,
      1
    );

    const maxDeviation = this.stats.accuracySpread ?? 0;

    const deviation = Phaser.Math.FloatBetween(-1, 1) * maxDeviation * (1 - accuracy);

    return (
      baseAngle + additionalOffset + Phaser.Math.DegToRad(deviation)
    );
  }

  getProjectileImpactMultiplier(speed) {
    const speedRatio = speed / PROJECTILE_REFERENCE_SPEED;

    return Phaser.Math.Clamp(
      Math.sqrt(speedRatio),
      0.75,
      1.5,
    );
  }

  addModuleSlots(count = 1) {
    if (
      !Number.isInteger(count) ||
      count <= 0 ||
      this.moduleSlots.length + count > MAX_MODULE_SLOTS
    ) {
      return false;
    }

    this.moduleSlots.push(...new Array(count).fill(null));

    return true;
  }

  canAddModule() {
    return this.moduleSlots.some(
      module => module === null
    );
  }
  
  canAddModuleSlots(count = 1) {
    return (
      Number.isInteger(count) &&
      count > 0 &&
      this.moduleSlots.length + count <= MAX_MODULE_SLOTS
    );
  }

  addModuleSlots(count = 1) {
    if (!this.canAddModuleSlots(count)) {
      return false;
    }

    this.moduleSlots.push(
      ...new Array(count).fill(null)
    );

    return true;
  }

  installModule(
    module,
    slotIndex = this.moduleSlots.findIndex(
      existingModule => existingModule === null
    )
  ) {
    if (
      !module ||
      !module.isCompatibleWith?.(this) ||
      !Number.isInteger(slotIndex) ||
      slotIndex < 0 ||
      slotIndex >= this.moduleSlots.length ||
      this.moduleSlots[slotIndex] !== null ||
      this.modules.includes(module) ||
      module.weapon !== this
    ) {
      return false;
    }

    this.moduleSlots[slotIndex] = module;

    module.install();

    return true;
  }

  onProjectileCreated(projectile) {
    if (!projectile) {
      return;
    }

    this.modules.forEach(module => {
      module.onProjectileCreated?.(projectile);
    });
  }

  addModule(module) {
    return this.installModule(module);
  }

  moveModule(fromIndex, toIndex) {
    if (
      !Number.isInteger(fromIndex) ||
      !Number.isInteger(toIndex) ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= this.moduleSlots.length ||
      toIndex >= this.moduleSlots.length ||
      fromIndex === toIndex
    ) {
      return false;
    }

    const module = this.moduleSlots[fromIndex];

    if (
      !module ||
      this.moduleSlots[toIndex] !== null
    ) {
      return false;
    }

    this.moduleSlots[fromIndex] = null;
    this.moduleSlots[toIndex] = module;

    return true;
  }

  removeModuleAt(slotIndex) {
    if (
      !Number.isInteger(slotIndex) ||
    slotIndex < 0 ||
      slotIndex >= this.moduleSlots.length
    ) {
      return null;
    }

    const module = this.moduleSlots[slotIndex];

    if (!module) {
      return null;
    }

    this.moduleSlots[slotIndex] = null;

    module.uninstall();

    return module;
  }

  removeModule(module) {
    const slotIndex = this.moduleSlots.indexOf(module);

    if (slotIndex === -1) {
      return false;
    }

    return this.removeModuleAt(slotIndex) !== null;
  }
  

  hasModule(moduleId) {
    return this.modules.some(
      module => module.id === moduleId
    );
  }

  release() {
    this.fireMode?.release?.();
  }

  stop() {
    this.fireMode?.stop();
  }

  destroy() {
    this.fireMode?.destroy?.();
  }
}

