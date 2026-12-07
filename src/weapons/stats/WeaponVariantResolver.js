import {
  LASER_FAMILY_PROFILES,
  LASER_BLUEPRINT_PROFILES,
} from "./LaserFamilyProfiles.js";
import { LASER_STAT_ROLL_RANGES } from "./LaserStatRollRanges.js";
import WeaponAffixResolver from "../affixes/WeaponAffixResolver.js";

const SUPPORTED_LASER_BLUEPRINTS = new Set(Object.keys(LASER_STAT_ROLL_RANGES));

export const WEAPON_RARITIES = Object.freeze([
  { id: "Common", weight: 55, qualityMultiplier: 1.00, color: "#c5c9ce" },
  { id: "Uncommon", weight: 27, qualityMultiplier: 1.045, color: "#62d18b" },
  { id: "Rare", weight: 12, qualityMultiplier: 1.09, color: "#62aaff" },
  { id: "Epic", weight: 5, qualityMultiplier: 1.16, color: "#c08aff" },
  { id: "Legendary", weight: 1, qualityMultiplier: 1.25, color: "#ffbd55" },
]);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

let fallbackSeedCounter = 0;

export function hashWeaponSeed(seed) {
  const text = String(seed ?? "random-weapon-instance");
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Uses independent system entropy; it intentionally does not read the world seed. */
export function generateSecureWeaponSeed() {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject?.getRandomValues) {
    const value = new Uint32Array(1);
    cryptoObject.getRandomValues(value);
    return value[0] >>> 0;
  }

  fallbackSeedCounter += 1;
  return hashWeaponSeed(
    `${Date.now()}|${Math.random()}|${fallbackSeedCounter}|${globalThis.performance?.now?.() ?? 0}`
  );
}

function createRandom(seed) {
  let state = hashWeaponSeed(seed) || 0x6d2b79f5;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function chooseWeighted(entries, random) {
  const totalWeight = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = random() * totalWeight;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1];
}

function normalizeStats(stats, weaponId) {
  for (const key of Object.keys(stats)) {
    if (Number.isFinite(stats[key])) stats[key] = Math.max(0, stats[key]);
  }

  if (Number.isFinite(stats.magazineSize)) stats.magazineSize = Math.max(1, Math.round(stats.magazineSize));
  if (Number.isFinite(stats.damageIntervalMs)) stats.damageIntervalMs = Math.max(40, stats.damageIntervalMs);
  if (Number.isFinite(stats.energyRechargeMs)) stats.energyRechargeMs = Math.max(500, stats.energyRechargeMs);
  if (Number.isFinite(stats.manualEnergyReloadMs)) stats.manualEnergyReloadMs = Math.max(250, stats.manualEnergyReloadMs);
  if (Number.isFinite(stats.firingMovementMultiplier)) {
    stats.firingMovementMultiplier = Math.min(1, Math.max(0.4, stats.firingMovementMultiplier));
  }
  if (Number.isFinite(stats.aimRotationDegPerSecond)) {
    stats.aimRotationDegPerSecond = Math.min(900, Math.max(20, stats.aimRotationDegPerSecond));
  }
  if (Number.isFinite(stats.startupDelayMs)) {
    stats.startupDelayMs = Math.min(4000, Math.max(100, stats.startupDelayMs));
  }

  if (weaponId === "charged_laser_cannon") {
    stats.minimumChargeMs = Math.max(30, Math.min(stats.minimumChargeMs, stats.maxChargeMs));
    stats.maxChargeMs = Math.max(100, stats.maxChargeMs);
    stats.overchargeWindowMs = Math.max(100, stats.overchargeWindowMs);
    stats.beamWidth = Math.max(1, stats.beamWidth);
  }

  if (weaponId === "convergent_laser_cannon") {
    stats.innerSpreadAngleDeg = Math.min(45, Math.max(1, stats.innerSpreadAngleDeg));
    stats.outerSpreadAngleDeg = Math.min(65, Math.max(stats.innerSpreadAngleDeg + 1, stats.outerSpreadAngleDeg));
    stats.innerConvergenceMs = Math.max(100, stats.innerConvergenceMs);
    stats.outerConvergenceMs = Math.max(stats.innerConvergenceMs + 100, stats.outerConvergenceMs);
    stats.assemblyBeamWidth = Math.max(0.5, stats.assemblyBeamWidth);
    stats.innerFocusedBeamWidth = Math.max(0.5, stats.innerFocusedBeamWidth);
    stats.finalBeamWidth = Math.max(0.5, stats.finalBeamWidth);
    stats.maxVisualBeamWidth = Math.max(stats.finalBeamWidth, stats.maxVisualBeamWidth);
  }

  return stats;
}

function applyLegacyBlueprintModifiers(stats, weaponId, modifiers) {
  const multiply = (field, key) => {
    if (Number.isFinite(stats[field]) && Number.isFinite(modifiers[key])) stats[field] *= modifiers[key];
  };
  if (weaponId === "charged_laser_cannon") {
    multiply("maxChargeMs", "maxChargeMsMultiplier");
    multiply("fireCooldownMs", "fireCooldownMsMultiplier");
    multiply("overchargeWindowMs", "overchargeWindowMsMultiplier");
    multiply("overchargeDamageMultiplier", "overchargeDamageMultiplierMultiplier");
    multiply("overchargeSelfDamage", "overchargeSelfDamageMultiplier");
    multiply("knockbackMin", "knockbackMultiplier");
    multiply("knockbackMax", "knockbackMultiplier");
  }
  if (weaponId === "continuous_laser_rifle") {
    multiply("damageIntervalMs", "damageIntervalMsMultiplier");
    multiply("magazineSize", "magazineSizeMultiplier");
    multiply("beamWidth", "beamWidthMultiplier");
  }
  if (weaponId === "convergent_laser_cannon") {
    multiply("innerSpreadAngleDeg", "innerSpreadAngleDegMultiplier");
    multiply("outerSpreadAngleDeg", "outerSpreadAngleDegMultiplier");
    multiply("innerConvergenceMs", "innerConvergenceMsMultiplier");
    multiply("outerConvergenceMs", "outerConvergenceMsMultiplier");
    multiply("refractionDamageRetention", "refractionDamageRetentionMultiplier");
    multiply("ammoPowerBonus", "ammoPowerBonusMultiplier");
    multiply("ammoWidthScaling", "ammoWidthScalingMultiplier");
  }
}

function applyLegacySnapshot(baseStats, snapshot, weaponId) {
  const stats = clone(baseStats);
  const family = snapshot.familyModifiers ?? {};
  const multiplyFields = (fields, multiplier) => {
    if (!Number.isFinite(multiplier) || multiplier <= 0) return;
    fields.forEach(field => {
      if (Number.isFinite(stats[field])) stats[field] *= multiplier;
    });
  };
  multiplyFields([
    "damage", "damageMin", "damageMax", "damagePerTick", "assemblyRayDamage",
    "innerFocusedDamage", "focusedDamagePerTick",
  ], family.damageMultiplier ?? 1);
  multiplyFields([
    "beamWidth", "assemblyBeamWidth", "innerFocusedBeamWidth", "finalBeamWidth", "maxVisualBeamWidth",
  ], family.beamWidthMultiplier ?? 1);
  multiplyFields(["range"], family.rangeMultiplier ?? 1);
  multiplyFields(["magazineSize"], family.energyCapacityMultiplier ?? 1);
  if (Number.isFinite(stats.energyRechargeMs)) stats.energyRechargeMs /= family.energyRecoveryRateMultiplier ?? 1;
  if (Number.isFinite(stats.manualEnergyReloadMs)) stats.manualEnergyReloadMs /= family.manualReloadSpeedMultiplier ?? 1;
  applyLegacyBlueprintModifiers(stats, weaponId, snapshot.blueprintModifiers ?? {});
  return normalizeStats(stats, weaponId);
}

function applyRarityToStat(value, direction, qualityMultiplier) {
  if (direction === "higher") return value * qualityMultiplier;
  if (direction === "lower") return value / qualityMultiplier;
  return value;
}

export default class WeaponVariantResolver {
  static normalizeStats(stats, weaponId) {
    return normalizeStats({ ...stats }, weaponId);
  }

  static supports(weaponId) {
    return SUPPORTED_LASER_BLUEPRINTS.has(weaponId);
  }

  /** Kept for tests/tools that need a reproducible roll; live loot must not use the world seed. */
  static deriveSeed(seed, weaponId, instanceKey = "") {
    return hashWeaponSeed(`${String(seed)}|weapon|${weaponId}|${instanceKey}`);
  }

  static roll(weaponId, seed = generateSecureWeaponSeed(), baseStats = null, affixOptions = {}) {
    if (!this.supports(weaponId)) throw new Error(`Weapon variants are not configured for "${weaponId}".`);
    if (typeof seed !== "string" && !Number.isFinite(seed)) throw new TypeError("Weapon roll seed must be a string or finite number.");

    if (!baseStats || typeof baseStats !== "object" || Array.isArray(baseStats)) {
      throw new TypeError("WeaponVariantResolver.roll requires the blueprint's baseStats.");
    }

    const normalizedSeed = hashWeaponSeed(seed);
    const random = createRandom(normalizedSeed);
    const rarity = chooseWeighted(WEAPON_RARITIES, random);
    const definitions = LASER_STAT_ROLL_RANGES[weaponId];
    const statRollMultipliers = {};
    const generatedStats = clone(baseStats);

    for (const [field, range] of Object.entries(definitions)) {
      if (!Number.isFinite(generatedStats[field])) continue;
      const roll = range.min + random() * (range.max - range.min);
      statRollMultipliers[field] = Number(roll.toFixed(5));
      const rolled = generatedStats[field] * roll;
      generatedStats[field] = applyRarityToStat(rolled, range.direction, rarity.qualityMultiplier);
    }
    normalizeStats(generatedStats, weaponId);
    const rolledStatsBeforeAffix = clone(generatedStats);
    const affix = WeaponAffixResolver.roll(weaponId, random, {
      rarity: rarity.id,
      chanceBonus: affixOptions.affixChanceBonus ?? 0,
      weightMultipliers: affixOptions.affixWeightMultipliers ?? {},
      preferredAffixIds: affixOptions.preferredAffixIds ?? [],
      forceAffixId: affixOptions.forceAffixId ?? null,
    });
    const finalStats = affix
      ? normalizeStats(WeaponAffixResolver.apply(generatedStats, affix), weaponId)
      : generatedStats;

    return {
      schemaVersion: 4,
      weaponId,
      seed: normalizedSeed,
      rarity: rarity.id,
      rarityQualityMultiplier: rarity.qualityMultiplier,
      statRollMultipliers,
      rolledStatsBeforeAffix,
      affix,
      generatedStats: finalStats,
    };
  }

  static apply(baseStats, snapshot, weaponId) {
    if (!this.supports(weaponId)) return clone(baseStats);
    this.validateSnapshot(snapshot, weaponId);

    if (snapshot.schemaVersion === 1) return applyLegacySnapshot(baseStats, snapshot, weaponId);

    // Persisted generated stats are authoritative. Schema 2/3 snapshots may
    // predate H.14.4.4 handling/startup stats, so new blueprint defaults are
    // merged in without rerolling old weapon characteristics.
    if (snapshot.schemaVersion !== 2 && snapshot.schemaVersion !== 3 && snapshot.schemaVersion !== 4) {
      throw new Error(`Unsupported weapon roll schema version "${snapshot.schemaVersion}".`);
    }
    const merged = { ...clone(baseStats), ...clone(snapshot.generatedStats) };
    if (snapshot.schemaVersion === 4) {
      for (const key of Object.keys(baseStats)) {
        if (!Object.hasOwn(snapshot.generatedStats, key)) {
          throw new TypeError(`Weapon roll is missing generated statistic "${key}".`);
        }
      }
    }
    return normalizeStats(merged, weaponId);
  }

  static migrateSnapshot(snapshot, baseStats, weaponId) {
    if (!snapshot || snapshot.schemaVersion === 1) {
      return clone(snapshot);
    }
    // H.14.4.11 introduced Poise coefficients as additive blueprint metadata,
    // not as a randomly rolled combat stat. Preserve all existing schema-4
    // rolls and affixes while supplying the new default to older saved laser
    // weapon instances that predate the field.
    if (snapshot.schemaVersion === 4) {
      const migrated = clone(snapshot);
      if (Number.isFinite(baseStats?.poiseDamage)) {
        if (!Number.isFinite(migrated.generatedStats?.poiseDamage)) {
          migrated.generatedStats ??= {};
          migrated.generatedStats.poiseDamage = baseStats.poiseDamage;
        }
        if (migrated.rolledStatsBeforeAffix && !Number.isFinite(migrated.rolledStatsBeforeAffix.poiseDamage)) {
          migrated.rolledStatsBeforeAffix.poiseDamage = baseStats.poiseDamage;
        }
      }
      return migrated;
    }
    if (snapshot.schemaVersion > 4) return clone(snapshot);
    const migrated = clone(snapshot);
    migrated.statRollMultipliers ??= {};
    for (const field of Object.keys(LASER_STAT_ROLL_RANGES[weaponId])) {
      if (!Number.isFinite(migrated.statRollMultipliers[field])) {
        migrated.statRollMultipliers[field] = 1;
      }
    }
    migrated.generatedStats = { ...clone(baseStats), ...(migrated.generatedStats ?? {}) };
    migrated.rolledStatsBeforeAffix = {
      ...clone(baseStats),
      ...(migrated.rolledStatsBeforeAffix ?? migrated.generatedStats),
    };
    migrated.affix ??= null;
    migrated.schemaVersion = 4;
    return migrated;
  }

  static rollFromSnapshotBase(weaponId, seed, baseStats) {
    return this.roll(weaponId, seed, baseStats);
  }

  static validateSnapshot(snapshot, expectedWeaponId = null) {
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
      throw new TypeError("Weapon variant snapshot must be an object.");
    }
    if (typeof snapshot.weaponId !== "string" || !this.supports(snapshot.weaponId)) {
      throw new TypeError("Weapon variant snapshot has an unsupported weaponId.");
    }
    if (expectedWeaponId && snapshot.weaponId !== expectedWeaponId) {
      throw new Error("Weapon variant snapshot belongs to a different weapon blueprint.");
    }
    if (!Number.isInteger(snapshot.seed) || snapshot.seed < 0 || snapshot.seed > 0xffffffff) {
      throw new TypeError("Weapon variant snapshot requires a valid unsigned seed.");
    }

    if (snapshot.schemaVersion === 1) {
      const family = LASER_FAMILY_PROFILES.find(profile => profile.id === snapshot.familyProfileId);
      const blueprint = LASER_BLUEPRINT_PROFILES[snapshot.weaponId].find(profile => profile.id === snapshot.blueprintProfileId);
      if (!family || !blueprint) throw new Error("Legacy weapon variant snapshot references an unknown profile.");
      for (const key of Object.keys(family.modifiers)) {
        if (!Number.isFinite(snapshot.familyModifiers?.[key]) || snapshot.familyModifiers[key] <= 0) {
          throw new TypeError(`Invalid legacy family modifier "${key}".`);
        }
      }
      for (const [key, value] of Object.entries(snapshot.blueprintModifiers ?? {})) {
        if (!Number.isFinite(value) || value <= 0) throw new TypeError(`Invalid legacy blueprint modifier "${key}".`);
      }
      return true;
    }

    if (snapshot.schemaVersion !== 2 && snapshot.schemaVersion !== 3 && snapshot.schemaVersion !== 4) throw new Error(`Unsupported weapon roll schema version "${snapshot.schemaVersion}".`);
    if (!WEAPON_RARITIES.some(rarity => rarity.id === snapshot.rarity)) throw new TypeError("Weapon roll has an unknown rarity.");
    const rarityDefinition = WEAPON_RARITIES.find(rarity => rarity.id === snapshot.rarity);
    if (!Number.isFinite(snapshot.rarityQualityMultiplier) ||
      Math.abs(snapshot.rarityQualityMultiplier - rarityDefinition.qualityMultiplier) > 0.000001) {
      throw new TypeError("Weapon roll rarity quality multiplier does not match its rarity tier.");
    }
    if (!snapshot.statRollMultipliers || typeof snapshot.statRollMultipliers !== "object" || Array.isArray(snapshot.statRollMultipliers)) {
      throw new TypeError("Weapon roll requires statRollMultipliers.");
    }
    const statRanges = LASER_STAT_ROLL_RANGES[snapshot.weaponId];
    for (const [field, range] of Object.entries(statRanges)) {
      const value = snapshot.statRollMultipliers[field];
      if (value === undefined && snapshot.schemaVersion < 4) continue;
      if (!Number.isFinite(value) || value < range.min - 0.00001 || value > range.max + 0.00001) {
        throw new TypeError(`Invalid or missing stat roll multiplier "${field}".`);
      }
    }
    for (const field of Object.keys(snapshot.statRollMultipliers)) {
      if (!Object.hasOwn(statRanges, field)) throw new TypeError(`Unknown stat roll multiplier "${field}".`);
    }
    if (!snapshot.generatedStats || typeof snapshot.generatedStats !== "object" || Array.isArray(snapshot.generatedStats)) {
      throw new TypeError("Weapon roll requires generatedStats for persistent restoration.");
    }
    for (const [field, value] of Object.entries(snapshot.generatedStats)) {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new TypeError(`Generated weapon statistic "${field}" must be finite.`);
      }
    }
    if (snapshot.schemaVersion >= 3) {
      if (!snapshot.rolledStatsBeforeAffix || typeof snapshot.rolledStatsBeforeAffix !== "object" || Array.isArray(snapshot.rolledStatsBeforeAffix)) {
        throw new TypeError("Weapon roll schema 3 requires rolledStatsBeforeAffix.");
      }
      for (const [field, value] of Object.entries(snapshot.rolledStatsBeforeAffix)) {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          throw new TypeError(`Pre-affix weapon statistic "${field}" must be finite.`);
        }
      }
      WeaponAffixResolver.validateSnapshot(snapshot.affix ?? null, snapshot.weaponId);
    }
    return true;
  }
}
