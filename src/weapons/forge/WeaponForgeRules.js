/** Shared tuning for the first laser-family forging pass. */
export const WEAPON_FORGE_RULES = Object.freeze({
  maxEnhancementLevel: 5,
  refinementMaterialId: "refinementCore",
  randomUpgrade: Object.freeze({
    baseCurrencyCost: 30,
    currencyCostPerLevel: 25,
    minStatIncrease: 0.025,
    maxStatIncrease: 0.045,
  }),
  targetedUpgrade: Object.freeze({
    baseCurrencyCost: 80,
    currencyCostPerLevel: 55,
    statIncrease: 0.05,
    materialCost: 1,
  }),
  statMultiplierBounds: Object.freeze({
    minimum: 0.75,
    maximum: 1.25,
  }),
});
