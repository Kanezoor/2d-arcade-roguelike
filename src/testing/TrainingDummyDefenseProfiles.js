function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Starter presets are examples only; callers may supply arbitrary custom profiles. */
export const TRAINING_DUMMY_DEFENSE_PROFILES = Object.freeze({
  unarmored: Object.freeze({
    id: "unarmored",
    label: "Unarmored",
    defense: Object.freeze({ enabled: true, flatArmor: 0 }),
  }),
  lightArmor: Object.freeze({
    id: "lightArmor",
    label: "Light Armor",
    defense: Object.freeze({ enabled: true, flatArmor: 3 }),
  }),
  heavyArmor: Object.freeze({
    id: "heavyArmor",
    label: "Heavy Armor",
    defense: Object.freeze({ enabled: true, flatArmor: 10 }),
  }),
  energyResistant: Object.freeze({
    id: "energyResistant",
    label: "Energy Resistant",
    defense: Object.freeze({ enabled: true, flatArmor: 1, resistances: Object.freeze({ energy: 0.65 }) }),
  }),
  energyVulnerable: Object.freeze({
    id: "energyVulnerable",
    label: "Energy Vulnerable",
    defense: Object.freeze({ enabled: true, vulnerabilities: Object.freeze({ laser: 0.5, energy: 0.5 }) }),
  }),
  hybrid: Object.freeze({
    id: "hybrid",
    label: "Hybrid Armor",
    defense: Object.freeze({
      enabled: true,
      flatArmor: 4,
      resistances: Object.freeze({ kinetic: 0.35, laser: 0.2, electric: 0.1 }),
      vulnerabilities: Object.freeze({ corrosive: 0.25 }),
      dotFlatArmorMode: "ignore",
    }),
  }),
});

export function getTrainingDummyDefenseProfile(profileId) {
  const profile = TRAINING_DUMMY_DEFENSE_PROFILES[profileId];
  return profile ? clone(profile) : null;
}

export function listTrainingDummyDefenseProfiles() {
  return Object.values(TRAINING_DUMMY_DEFENSE_PROFILES).map(clone);
}
