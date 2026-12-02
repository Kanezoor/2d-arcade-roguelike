const LASER_WEAPONS = [
  "charged_laser_cannon",
  "continuous_laser_rifle",
  "convergent_laser_cannon",
];

const TRADERS = [
  {
    id: "junkyard_arms_dealer",
    name: "Junkyard Arms Dealer",
    specialization: "Salvaged laser weapons with hard-hitting and mixed modifications.",
    stockSlots: 5,
    weaponWeights: {
      charged_laser_cannon: 3,
      continuous_laser_rifle: 3,
      convergent_laser_cannon: 2,
    },
    affixChanceBonus: 0.22,
    preferredAffixIds: ["heavy", "rapid", "efficient"],
    affixWeightMultipliers: { heavy: 2.2, rapid: 1.5, efficient: 1.25, overcharged: 0.75 },
  },
  {
    id: "capacitor_technician",
    name: "Capacitor Technician",
    specialization: "Energy storage, firing cadence and efficient weapon operation.",
    stockSlots: 4,
    weaponWeights: {
      charged_laser_cannon: 3,
      continuous_laser_rifle: 5,
      convergent_laser_cannon: 1,
    },
    affixChanceBonus: 0.3,
    preferredAffixIds: ["rapid", "efficient", "deep-cell", "overcharged"],
    affixWeightMultipliers: { rapid: 1.8, efficient: 2.5, "deep-cell": 2.5, overcharged: 1.2 },
  },
  {
    id: "prismatic_specialist",
    name: "Prismatic Specialist",
    specialization: "Convergent emitters, unusual beam geometry and refraction.",
    stockSlots: 4,
    weaponWeights: {
      charged_laser_cannon: 1,
      continuous_laser_rifle: 1,
      convergent_laser_cannon: 7,
    },
    affixChanceBonus: 0.38,
    preferredAffixIds: ["divergent", "prismatic", "precise"],
    affixWeightMultipliers: { divergent: 3, prismatic: 3, precise: 1.4 },
  },
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

const TRADER_MAP = new Map(TRADERS.map(trader => [trader.id, trader]));

export default class WeaponTraderRegistry {
  static get(traderId) {
    const trader = TRADER_MAP.get(traderId);
    return trader ? clone(trader) : null;
  }

  static list() {
    return TRADERS.map(clone);
  }

  static supportsWeapon(traderId, weaponId) {
    const trader = TRADER_MAP.get(traderId);
    return Boolean(trader && Object.hasOwn(trader.weaponWeights, weaponId) && LASER_WEAPONS.includes(weaponId));
  }
}
