import WeaponLootRandom from "../stats/WeaponLootRandom.js";
import { hashWeaponSeed } from "../stats/WeaponVariantResolver.js";
import WeaponForgeRegistry from "./WeaponForgeRegistry.js";
import { WEAPON_FORGE_RULES } from "./WeaponForgeRules.js";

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

function getRunState(player, explicitRunState) {
  return explicitRunState ?? player?.scene?.roomManager?.runState ?? null;
}

function validatePlayerAndWeapon(player, weapon) {
  if (!player || typeof player.currency !== "number" || !Number.isFinite(player.currency) || player.currency < 0) {
    return "A player with a valid currency balance is required.";
  }
  if (!weapon || weapon.owner !== player) return "The weapon must belong to this player.";
  if (!WeaponForgeRegistry.supports(weapon.id) || !weapon.variantSnapshot) {
    return "This weapon does not support individual weapon forging.";
  }
  const state = weapon.forgeState ?? WeaponForgeRegistry.createDefaultState();
  if (state.enhancementLevel >= WEAPON_FORGE_RULES.maxEnhancementLevel) {
    return `This weapon has reached the maximum enhancement level (+${WEAPON_FORGE_RULES.maxEnhancementLevel}).`;
  }
  return null;
}

function makeFailure(reason) {
  return { success: false, reason };
}

function getCurrentMultiplier(weapon, statId) {
  return weapon.forgeState?.statMultipliers?.[statId] ?? 1;
}

function makeNextMultiplier(current, direction, increase) {
  const bounds = WEAPON_FORGE_RULES.statMultiplierBounds;
  return direction === "higher"
    ? Math.min(bounds.maximum, current * (1 + increase))
    : Math.max(bounds.minimum, current * (1 - increase));
}

/**
 * Forge operations are intentionally data-only: the eventual forge NPC/UI can
 * call these same methods. Currency and material balances live on the player,
 * and every successful operation is stored on the individual weapon instance.
 */
export default class WeaponForgeService {
  static getQuote(player, weapon) {
    const validationError = validatePlayerAndWeapon(player, weapon);
    const level = Number.isInteger(weapon?.forgeState?.enhancementLevel)
      ? weapon.forgeState.enhancementLevel
      : 0;
    const eligibleStats = validationError ? [] : WeaponForgeRegistry.getUpgradeableStats(weapon);
    const randomCost = WEAPON_FORGE_RULES.randomUpgrade.baseCurrencyCost +
      level * WEAPON_FORGE_RULES.randomUpgrade.currencyCostPerLevel;
    const targetedCost = WEAPON_FORGE_RULES.targetedUpgrade.baseCurrencyCost +
      level * WEAPON_FORGE_RULES.targetedUpgrade.currencyCostPerLevel;
    const materialCount = player?.forgeMaterials?.[WEAPON_FORGE_RULES.refinementMaterialId] ?? 0;
    return {
      available: !validationError && eligibleStats.length > 0,
      reason: validationError ?? (eligibleStats.length ? null : "No eligible statistics remain for forging."),
      enhancementLevel: level,
      maxEnhancementLevel: WEAPON_FORGE_RULES.maxEnhancementLevel,
      randomUpgrade: {
        currencyCost: randomCost,
        available: !validationError && eligibleStats.length > 0 && player.currency >= randomCost,
      },
      targetedUpgrade: {
        currencyCost: targetedCost,
        materialId: WEAPON_FORGE_RULES.refinementMaterialId,
        materialCost: WEAPON_FORGE_RULES.targetedUpgrade.materialCost,
        materialsAvailable: materialCount,
        available: !validationError && eligibleStats.length > 0 && player.currency >= targetedCost && materialCount >= WEAPON_FORGE_RULES.targetedUpgrade.materialCost,
      },
      eligibleStats: eligibleStats.map(entry => ({ ...entry, currentValue: weapon.stats[entry.statId] })),
    };
  }

  static randomUpgrade(player, weapon, runState = getRunState(player, null)) {
    const validationError = validatePlayerAndWeapon(player, weapon);
    if (validationError) return makeFailure(validationError);

    const state = WeaponForgeRegistry.cloneState(weapon.forgeState ?? WeaponForgeRegistry.createDefaultState());
    const eligibleStats = WeaponForgeRegistry.getUpgradeableStats(weapon);
    if (!eligibleStats.length) return makeFailure("No eligible statistics remain for forging.");

    const currencyCost = WEAPON_FORGE_RULES.randomUpgrade.baseCurrencyCost +
      state.enhancementLevel * WEAPON_FORGE_RULES.randomUpgrade.currencyCostPerLevel;
    if (player.currency < currencyCost) return makeFailure("Not enough currency for a random enhancement.");

    // Forge randomness consumes the independent saved loot stream, never the world-generation seed.
    const randomSeed = WeaponLootRandom.nextSeed(runState);
    const random = createRandom(randomSeed);
    const selected = eligibleStats[Math.floor(random() * eligibleStats.length)];
    const increase = WEAPON_FORGE_RULES.randomUpgrade.minStatIncrease +
      random() * (WEAPON_FORGE_RULES.randomUpgrade.maxStatIncrease - WEAPON_FORGE_RULES.randomUpgrade.minStatIncrease);
    return this.#commitUpgrade(player, weapon, state, selected, increase, "random", currencyCost, null, 0, randomSeed);
  }

  static targetedUpgrade(player, weapon, statId) {
    const validationError = validatePlayerAndWeapon(player, weapon);
    if (validationError) return makeFailure(validationError);

    const state = WeaponForgeRegistry.cloneState(weapon.forgeState ?? WeaponForgeRegistry.createDefaultState());
    const selected = WeaponForgeRegistry.getUpgradeableStats(weapon).find(entry => entry.statId === statId);
    if (!selected) return makeFailure(`Statistic "${statId}" cannot currently be enhanced on this weapon.`);

    const currencyCost = WEAPON_FORGE_RULES.targetedUpgrade.baseCurrencyCost +
      state.enhancementLevel * WEAPON_FORGE_RULES.targetedUpgrade.currencyCostPerLevel;
    if (player.currency < currencyCost) return makeFailure("Not enough currency for a targeted enhancement.");

    const materialId = WEAPON_FORGE_RULES.refinementMaterialId;
    const materialCost = WEAPON_FORGE_RULES.targetedUpgrade.materialCost;
    const materialCount = player.forgeMaterials?.[materialId] ?? 0;
    if (materialCount < materialCost) return makeFailure(`Not enough ${materialId} for a targeted enhancement.`);

    return this.#commitUpgrade(
      player,
      weapon,
      state,
      selected,
      WEAPON_FORGE_RULES.targetedUpgrade.statIncrease,
      "targeted",
      currencyCost,
      materialId,
      materialCost,
      null,
    );
  }

  static #commitUpgrade(player, weapon, state, selected, increase, mode, currencyCost, materialId, materialCost, randomSeed) {
    const { statId, direction } = selected;
    const previousMultiplier = getCurrentMultiplier(weapon, statId);
    const nextMultiplier = makeNextMultiplier(previousMultiplier, direction, increase);
    if (Math.abs(nextMultiplier - previousMultiplier) < 1e-10) {
      return makeFailure(`Statistic "${statId}" has reached its forge limit.`);
    }

    const beforeValue = weapon.stats[statId];
    state.statMultipliers[statId] = Number(nextMultiplier.toFixed(8));
    const nextLevel = state.enhancementLevel + 1;
    const calculatedStats = WeaponForgeRegistry.apply(weapon.variantBaseStats ?? weapon.baseStats, state, weapon.id);
    const afterValue = calculatedStats[statId];
    state.enhancementLevel = nextLevel;
    state.history.push({
      level: nextLevel,
      mode,
      statId,
      direction,
      increase: Number(increase.toFixed(6)),
      multiplierBefore: Number(previousMultiplier.toFixed(8)),
      multiplierAfter: state.statMultipliers[statId],
      beforeValue: Number(beforeValue.toFixed(6)),
      afterValue: Number(afterValue.toFixed(6)),
      currencyCost,
      materialId,
      materialCost,
      randomSeed,
    });

    // setForgeState validates and recalculates before resources are deducted.
    if (!weapon.setForgeState(state)) return makeFailure("Weapon rejected the forge state; no resources were spent.");

    player.currency -= currencyCost;
    if (materialId) {
      player.forgeMaterials ??= {};
      player.forgeMaterials[materialId] = Math.max(0, (player.forgeMaterials[materialId] ?? 0) - materialCost);
    }
    player.persistWeaponLoadout?.();

    return {
      success: true,
      mode,
      weapon,
      enhancementLevel: nextLevel,
      statId,
      direction,
      beforeValue,
      afterValue: weapon.stats[statId],
      currencySpent: currencyCost,
      materialId,
      materialSpent: materialCost,
      randomSeed,
    };
  }

  static grantMaterial(player, materialId = WEAPON_FORGE_RULES.refinementMaterialId, amount = 1) {
    if (!player || typeof materialId !== "string" || !materialId.trim() || !Number.isInteger(amount) || amount <= 0) {
      return false;
    }
    player.forgeMaterials ??= {};
    player.forgeMaterials[materialId] = (player.forgeMaterials[materialId] ?? 0) + amount;
    player.persistWeaponLoadout?.();
    return player.forgeMaterials[materialId];
  }
}
