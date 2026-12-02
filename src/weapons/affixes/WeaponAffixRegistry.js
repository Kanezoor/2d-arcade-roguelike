const LASERS = [
  "charged_laser_cannon",
  "continuous_laser_rifle",
  "convergent_laser_cannon",
];

/**
 * Affixes are visible specializations layered on top of independently rolled
 * weapon stats. They are not fixed weapon presets: each affix applies a small
 * set of explicit multipliers to an otherwise individually generated weapon.
 */
export const WEAPON_AFFIXES = Object.freeze([
  {
    id: "rapid",
    name: "Rapid",
    placement: "prefix",
    description: "Faster firing and handling at the cost of some per-hit power.",
    weight: 20,
    supportedWeaponIds: LASERS,
    traderTags: ["rapid", "speed"],
    modifiersByWeaponId: {
      charged_laser_cannon: { maxChargeMs: 0.88, fireCooldownMs: 0.9, damageMin: 0.95, damageMax: 0.95 },
      continuous_laser_rifle: { damageIntervalMs: 0.88, damagePerTick: 0.94, beamWidth: 0.96 },
      convergent_laser_cannon: { innerConvergenceMs: 0.9, outerConvergenceMs: 0.9, focusedDamagePerTick: 0.95 },
    },
  },
  {
    id: "heavy",
    name: "Heavy",
    placement: "prefix",
    description: "Harder-hitting energy with slower handling or recovery.",
    weight: 15,
    supportedWeaponIds: LASERS,
    traderTags: ["heavy", "power"],
    modifiersByWeaponId: {
      charged_laser_cannon: { damageMin: 1.12, damageMax: 1.12, maxChargeMs: 1.08, knockbackMin: 1.12, knockbackMax: 1.12 },
      continuous_laser_rifle: { damagePerTick: 1.13, damageIntervalMs: 1.06, beamWidth: 1.12 },
      convergent_laser_cannon: { assemblyRayDamage: 1.1, focusedDamagePerTick: 1.12, finalBeamWidth: 1.1, outerConvergenceMs: 1.08 },
    },
  },
  {
    id: "efficient",
    name: "of Efficiency",
    placement: "suffix",
    description: "Restores energy faster and makes each cell last longer, with slightly reduced output.",
    weight: 17,
    supportedWeaponIds: LASERS,
    traderTags: ["efficient", "energy"],
    modifiersByWeaponId: {
      charged_laser_cannon: { energyRechargeMs: 0.82, manualEnergyReloadMs: 0.9, damageMax: 0.96 },
      continuous_laser_rifle: { energyRechargeMs: 0.82, manualEnergyReloadMs: 0.9, magazineSize: 1.08, damagePerTick: 0.96 },
      convergent_laser_cannon: { energyRechargeMs: 0.82, manualEnergyReloadMs: 0.9, magazineSize: 1.08, ammoPowerBonus: 0.94 },
    },
  },
  {
    id: "precise",
    name: "of Precision",
    placement: "suffix",
    description: "Tighter, more controlled beams with improved effective range.",
    weight: 12,
    supportedWeaponIds: LASERS,
    traderTags: ["precision", "range"],
    modifiersByWeaponId: {
      charged_laser_cannon: { range: 1.08, beamWidth: 0.9 },
      continuous_laser_rifle: { range: 1.1, beamWidth: 0.9 },
      convergent_laser_cannon: { range: 1.08, innerSpreadAngleDeg: 0.9, outerSpreadAngleDeg: 0.92, finalBeamWidth: 0.94 },
    },
  },
  {
    id: "overcharged",
    name: "Overcharged",
    placement: "prefix",
    description: "Raises overcharge output but makes overloads more dangerous.",
    weight: 9,
    supportedWeaponIds: ["charged_laser_cannon"],
    traderTags: ["overcharge", "risk"],
    modifiersByWeaponId: {
      charged_laser_cannon: { overchargeDamageMultiplier: 1.22, overchargeWindowMs: 0.9, overchargeSelfDamage: 1.18 },
    },
  },
  {
    id: "deep-cell",
    name: "of Deep Cells",
    placement: "suffix",
    description: "Carries more energy but takes longer to refill and has slightly lower tick output.",
    weight: 10,
    supportedWeaponIds: ["continuous_laser_rifle"],
    traderTags: ["capacity", "energy"],
    modifiersByWeaponId: {
      continuous_laser_rifle: { magazineSize: 1.2, damagePerTick: 0.95, energyRechargeMs: 1.08 },
    },
  },
  {
    id: "divergent",
    name: "Divergent",
    placement: "prefix",
    description: "Wider initial rays and slower convergence, with stronger assembly rays.",
    weight: 10,
    supportedWeaponIds: ["convergent_laser_cannon"],
    traderTags: ["divergent", "refraction"],
    modifiersByWeaponId: {
      convergent_laser_cannon: { innerSpreadAngleDeg: 1.16, outerSpreadAngleDeg: 1.2, innerConvergenceMs: 1.12, outerConvergenceMs: 1.16, assemblyRayDamage: 1.15 },
    },
  },
  {
    id: "prismatic",
    name: "of Prisms",
    placement: "suffix",
    description: "Improves reflected energy retention and low-ammunition amplification.",
    weight: 7,
    supportedWeaponIds: ["convergent_laser_cannon"],
    traderTags: ["prismatic", "refraction"],
    modifiersByWeaponId: {
      convergent_laser_cannon: { refractionDamageRetention: 1.2, ammoPowerBonus: 1.12, ammoWidthScaling: 1.1, focusedDamagePerTick: 0.96 },
    },
  },
]);

const AFFIX_BY_ID = new Map(WEAPON_AFFIXES.map(affix => [affix.id, affix]));

export function getWeaponAffix(affixId) {
  return AFFIX_BY_ID.get(affixId) ?? null;
}

export function getAffixesForWeapon(weaponId) {
  return WEAPON_AFFIXES.filter(affix => affix.supportedWeaponIds.includes(weaponId));
}

export function getAffixModifiers(affixId, weaponId) {
  const affix = getWeaponAffix(affixId);
  const modifiers = affix?.modifiersByWeaponId?.[weaponId];
  return modifiers ? { ...modifiers } : null;
}
