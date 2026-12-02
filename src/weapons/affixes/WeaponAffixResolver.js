import { getAffixesForWeapon, getAffixModifiers, getWeaponAffix } from "./WeaponAffixRegistry.js";

const AFFIX_CHANCE_BY_RARITY = Object.freeze({
  Common: 0.24,
  Uncommon: 0.38,
  Rare: 0.58,
  Epic: 0.78,
  Legendary: 0.94,
});

function applyMultipliers(stats, modifiers) {
  const result = { ...stats };
  for (const [stat, multiplier] of Object.entries(modifiers ?? {})) {
    if (Number.isFinite(result[stat]) && Number.isFinite(multiplier) && multiplier > 0) {
      result[stat] *= multiplier;
    }
  }
  return result;
}

function chooseWeighted(entries, random) {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (!(total > 0)) return null;
  let value = random() * total;
  for (const entry of entries) {
    value -= entry.weight;
    if (value < 0) return entry;
  }
  return entries[entries.length - 1] ?? null;
}

export default class WeaponAffixResolver {
  static getAffixChance(rarity, bonus = 0) {
    return Math.max(0, Math.min(1, (AFFIX_CHANCE_BY_RARITY[rarity] ?? AFFIX_CHANCE_BY_RARITY.Common) + bonus));
  }

  /**
   * Selects an affix with the weapon's own loot RNG. Trader preferences bias
   * weights; they don't force one fixed weapon profile or one guaranteed affix.
   */
  static roll(weaponId, random, {
    rarity = "Common",
    chanceBonus = 0,
    weightMultipliers = {},
    preferredAffixIds = [],
    forceAffixId = null,
  } = {}) {
    if (typeof random !== "function") throw new TypeError("WeaponAffixResolver.roll requires a random function.");
    const candidates = getAffixesForWeapon(weaponId);
    if (!candidates.length) return null;

    if (forceAffixId) {
      const forced = candidates.find(affix => affix.id === forceAffixId);
      if (!forced) throw new Error(`Affix "${forceAffixId}" is not valid for weapon "${weaponId}".`);
      return this.createSnapshot(forced, weaponId);
    }

    if (random() >= this.getAffixChance(rarity, chanceBonus)) return null;

    const preferred = new Set(preferredAffixIds);
    const weighted = candidates.map(affix => ({
      affix,
      weight: affix.weight * (Number.isFinite(weightMultipliers[affix.id]) ? Math.max(0, weightMultipliers[affix.id]) : 1) * (preferred.has(affix.id) ? 1.35 : 1),
    })).filter(entry => entry.weight > 0);
    const selected = chooseWeighted(weighted, random)?.affix;
    return selected ? this.createSnapshot(selected, weaponId) : null;
  }

  static createSnapshot(affix, weaponId) {
    const modifiers = getAffixModifiers(affix.id, weaponId);
    if (!modifiers) throw new Error(`Affix "${affix.id}" has no modifiers for "${weaponId}".`);
    return {
      id: affix.id,
      name: affix.name,
      placement: affix.placement,
      description: affix.description,
      modifiers,
      traderTags: [...affix.traderTags],
    };
  }

  static apply(stats, affixSnapshot) {
    if (!affixSnapshot) return { ...stats };
    if (!affixSnapshot || typeof affixSnapshot !== "object" || !affixSnapshot.id) {
      throw new TypeError("Affix snapshot must contain an id.");
    }
    const known = getWeaponAffix(affixSnapshot.id);
    if (!known) throw new Error(`Unknown weapon affix "${affixSnapshot.id}".`);
    if (!['prefix', 'suffix'].includes(affixSnapshot.placement)) {
      throw new TypeError(`Affix "${affixSnapshot.id}" has invalid name placement.`);
    }
    return applyMultipliers(stats, affixSnapshot.modifiers);
  }

  static validateSnapshot(affixSnapshot, weaponId) {
    if (affixSnapshot == null) return true;
    if (!affixSnapshot || typeof affixSnapshot !== "object" || Array.isArray(affixSnapshot)) {
      throw new TypeError("Weapon affix snapshot must be an object or null.");
    }
    const definition = getWeaponAffix(affixSnapshot.id);
    if (!definition || !definition.supportedWeaponIds.includes(weaponId)) {
      throw new Error(`Affix "${affixSnapshot.id}" is not supported by "${weaponId}".`);
    }
    // Keep saved display metadata authoritative so later naming changes do not
    // rewrite an already-owned weapon instance.
    if (typeof affixSnapshot.name !== "string" || !affixSnapshot.name.trim() ||
        !['prefix', 'suffix'].includes(affixSnapshot.placement)) {
      throw new Error(`Weapon affix snapshot "${affixSnapshot.id}" has invalid display metadata.`);
    }
    const expected = getAffixModifiers(affixSnapshot.id, weaponId);
    if (!affixSnapshot.modifiers || typeof affixSnapshot.modifiers !== "object" || Array.isArray(affixSnapshot.modifiers)) {
      throw new TypeError("Weapon affix snapshot requires modifiers.");
    }
    for (const [stat, multiplier] of Object.entries(affixSnapshot.modifiers)) {
      if (!Object.hasOwn(expected, stat) || !Number.isFinite(multiplier) || multiplier <= 0) {
        throw new TypeError(`Invalid weapon affix modifier "${stat}".`);
      }
    }
    if (Object.keys(affixSnapshot.modifiers).length !== Object.keys(expected).length) {
      throw new TypeError("Weapon affix snapshot is missing one or more modifiers.");
    }
    return true;
  }
}
