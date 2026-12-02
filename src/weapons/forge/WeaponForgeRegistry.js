import { LASER_STAT_ROLL_RANGES } from "../stats/LaserStatRollRanges.js";
import WeaponVariantResolver from "../stats/WeaponVariantResolver.js";
import { WEAPON_FORGE_RULES } from "./WeaponForgeRules.js";

const SUPPORTED_WEAPONS = new Set(Object.keys(LASER_STAT_ROLL_RANGES));
const clone = value => JSON.parse(JSON.stringify(value));

/**
 * Defines which rolled statistics can receive permanent forge improvements.
 * Preference stats such as convergent spread are deliberately excluded: they
 * are build choices rather than universally-better values.
 */
export default class WeaponForgeRegistry {
  static supports(weaponId) {
    return SUPPORTED_WEAPONS.has(weaponId);
  }

  static createDefaultState() {
    return {
      schemaVersion: 1,
      enhancementLevel: 0,
      statMultipliers: {},
      history: [],
    };
  }

  static getStatDefinitions(weaponId, stats = null) {
    if (!this.supports(weaponId)) return [];
    return Object.entries(LASER_STAT_ROLL_RANGES[weaponId])
      .filter(([statId, definition]) => (
        definition.direction !== "neutral" &&
        (!stats || Number.isFinite(stats[statId]))
      ))
      .map(([statId, definition]) => ({
        statId,
        direction: definition.direction,
        displayDirection: definition.direction === "lower" ? "lower is better" : "higher is better",
      }));
  }

  static validateState(state, weaponId) {
    if (!this.supports(weaponId)) {
      throw new Error(`Weapon "${weaponId}" is not configured for forging.`);
    }
    if (!state || typeof state !== "object" || Array.isArray(state)) {
      throw new TypeError("Weapon forge state must be an object.");
    }
    if (state.schemaVersion !== 1) {
      throw new Error(`Unsupported weapon forge-state version "${state.schemaVersion}".`);
    }
    if (!Number.isInteger(state.enhancementLevel) || state.enhancementLevel < 0 || state.enhancementLevel > WEAPON_FORGE_RULES.maxEnhancementLevel) {
      throw new RangeError(`Enhancement level must be between 0 and ${WEAPON_FORGE_RULES.maxEnhancementLevel}.`);
    }
    if (!state.statMultipliers || typeof state.statMultipliers !== "object" || Array.isArray(state.statMultipliers)) {
      throw new TypeError("Forge state requires statMultipliers.");
    }
    if (!Array.isArray(state.history) || state.history.length !== state.enhancementLevel) {
      throw new TypeError("Forge history must contain one entry per enhancement level.");
    }

    const definitions = new Map(this.getStatDefinitions(weaponId).map(entry => [entry.statId, entry]));
    for (const [statId, multiplier] of Object.entries(state.statMultipliers)) {
      const definition = definitions.get(statId);
      if (!definition || !Number.isFinite(multiplier)) {
        throw new TypeError(`Invalid forge stat multiplier "${statId}".`);
      }
      if (multiplier < WEAPON_FORGE_RULES.statMultiplierBounds.minimum - 1e-8 || multiplier > WEAPON_FORGE_RULES.statMultiplierBounds.maximum + 1e-8) {
        throw new RangeError(`Forge multiplier for "${statId}" is outside the permitted bounds.`);
      }
      if (definition.direction === "higher" && multiplier < 1 - 1e-8) {
        throw new RangeError(`Forge multiplier for "${statId}" must not reduce a beneficial higher-is-better stat.`);
      }
      if (definition.direction === "lower" && multiplier > 1 + 1e-8) {
        throw new RangeError(`Forge multiplier for "${statId}" must not increase a beneficial lower-is-better stat.`);
      }
    }

    state.history.forEach((entry, index) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
          entry.level !== index + 1 ||
          !definitions.has(entry.statId) ||
          !["random", "targeted"].includes(entry.mode) ||
          !Number.isFinite(entry.beforeValue) ||
          !Number.isFinite(entry.afterValue) ||
          !Number.isFinite(entry.multiplierAfter) ||
          !Number.isFinite(entry.currencyCost) || entry.currencyCost < 0) {
        throw new TypeError(`Invalid forge history entry at index ${index}.`);
      }
      if (entry.mode === "targeted" && (typeof entry.materialId !== "string" || !Number.isInteger(entry.materialCost) || entry.materialCost < 1)) {
        throw new TypeError(`Targeted forge history entry ${index} requires a material cost.`);
      }
    });
    return true;
  }

  static apply(stats, state, weaponId) {
    this.validateState(state, weaponId);
    const result = { ...stats };
    for (const [statId, multiplier] of Object.entries(state.statMultipliers)) {
      if (!Number.isFinite(result[statId])) {
        throw new TypeError(`Weapon "${weaponId}" does not contain forgeable stat "${statId}".`);
      }
      result[statId] *= multiplier;
    }
    return WeaponVariantResolver.normalizeStats(result, weaponId);
  }

  static getUpgradeableStats(weapon) {
    if (!weapon || !this.supports(weapon.id) || !weapon.variantSnapshot) return [];
    const state = weapon.forgeState ?? this.createDefaultState();
    const multipliers = state.statMultipliers ?? {};
    return this.getStatDefinitions(weapon.id, weapon.variantBaseStats ?? weapon.stats)
      .filter(({ statId, direction }) => {
        const current = multipliers[statId] ?? 1;
        return direction === "higher"
          ? current < WEAPON_FORGE_RULES.statMultiplierBounds.maximum - 1e-8
          : current > WEAPON_FORGE_RULES.statMultiplierBounds.minimum + 1e-8;
      });
  }

  static cloneState(state) {
    return clone(state);
  }
}
