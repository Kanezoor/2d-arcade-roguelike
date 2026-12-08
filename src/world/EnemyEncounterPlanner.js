function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
}

function chooseWeighted(entries, random) {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (total <= 0) return null;
  let value = random() * total;
  for (const entry of entries) {
    value -= entry.weight;
    if (value < 0) return entry;
  }
  return entries[entries.length - 1] ?? null;
}

const DEFAULT_ARCHETYPES = Object.freeze({
  blue: { role: "melee", tier: 1, cost: 2 },
  ranged: { role: "ranged", tier: 1, cost: 3 },
  skirmisher: { role: "melee", tier: 2, cost: 3 },
  summoner: { role: "ranged", tier: 2, cost: 5 },
  brute: { role: "heavy", tier: 2, cost: 4 },
  charger: { role: "charger", tier: 2, cost: 4 },
  guardian: { role: "support", tier: 2, cost: 5 },
});

const DEFAULT_POOLS = Object.freeze({
  basic: [
    { type: "blue", weight: 82 },
    { type: "ranged", weight: 18 },
  ],
  expanded: [
    { type: "blue", weight: 35 },
    { type: "ranged", weight: 24 },
    { type: "skirmisher", weight: 13 },
    { type: "summoner", weight: 7 },
    { type: "brute", weight: 16 },
    { type: "charger", weight: 12 },
    { type: "guardian", weight: 8 },
  ],
  advanced: [
    { type: "blue", weight: 20 },
    { type: "ranged", weight: 22 },
    { type: "skirmisher", weight: 18 },
    { type: "summoner", weight: 10 },
    { type: "brute", weight: 20 },
    { type: "charger", weight: 20 },
    { type: "guardian", weight: 12 },
  ],
});

function normalizeExplicitGroups(groups) {
  if (groups == null) return null;
  if (!Array.isArray(groups)) throw new TypeError("Explicit room enemy groups must be an array.");
  const result = [];
  for (const group of groups) {
    if (!group || typeof group.type !== "string" || !Number.isInteger(group.count) || group.count < 0) {
      throw new TypeError("Explicit enemy groups require a type and non-negative integer count.");
    }
    for (let index = 0; index < group.count; index++) result.push(group.type);
  }
  return result;
}

/**
 * Builds a deterministic enemy lineup for validated room-local spawn slots.
 * Spawn location selection and enemy archetype selection remain separate.
 */
export default class EnemyEncounterPlanner {
  constructor({ archetypes = DEFAULT_ARCHETYPES, pools = DEFAULT_POOLS } = {}) {
    if (!archetypes || typeof archetypes !== "object" || Array.isArray(archetypes)) {
      throw new TypeError("EnemyEncounterPlanner archetypes must be an object.");
    }
    if (!pools || typeof pools !== "object" || Array.isArray(pools)) {
      throw new TypeError("EnemyEncounterPlanner pools must be an object.");
    }
    this.archetypes = JSON.parse(JSON.stringify(archetypes));
    this.pools = JSON.parse(JSON.stringify(pools));
    for (const [poolId, entries] of Object.entries(this.pools)) {
      if (!Array.isArray(entries) || !entries.length) throw new TypeError(`Enemy pool "${poolId}" must be a non-empty array.`);
      for (const entry of entries) {
        if (!this.archetypes[entry.type] || !Number.isFinite(entry.weight) || entry.weight <= 0) {
          throw new TypeError(`Enemy pool "${poolId}" contains an invalid entry.`);
        }
      }
    }
  }

  getArchetype(enemyType) {
    const archetype = this.archetypes[enemyType];
    return archetype ? { ...archetype } : null;
  }

  planEncounter(room, spawnProfile, {
    poolId = "basic",
    seed = 0,
    encounterBudget = 10,
    maxEnemyTier = 1,
    explicitGroups = null,
  } = {}) {
    if (!room || typeof room.id !== "string") throw new TypeError("planEncounter requires a room definition.");
    if (!spawnProfile || !Array.isArray(spawnProfile.slots)) throw new TypeError("planEncounter requires a resolved spawn profile.");
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new TypeError("Encounter seed must be an unsigned 32-bit integer.");
    if (!Number.isFinite(encounterBudget) || encounterBudget < 0) throw new TypeError("Encounter budget must be non-negative.");
    if (!Number.isInteger(maxEnemyTier) || maxEnemyTier < 1) throw new TypeError("maxEnemyTier must be a positive integer.");

    const random = createRandom(seed);
    const explicitTypes = normalizeExplicitGroups(explicitGroups);
    const pool = this.pools[poolId];
    if (!explicitTypes && !pool) throw new Error(`Unknown enemy composition pool "${poolId}".`);

    const entries = [];
    let remainingBudget = encounterBudget;
    const slots = [...spawnProfile.slots];

    if (explicitTypes) {
      for (const selectedType of explicitTypes) {
        const archetype = this.archetypes[selectedType];
        if (!archetype) throw new Error(`Unknown explicit enemy archetype "${selectedType}" in room "${room.id}".`);
        let slotIndex = slots.findIndex(slot => slot.allowedRoles.includes(archetype.role));
        // Explicit authored groups are authoritative. If a custom profile has
        // no role-matched slot, use the next clear slot rather than dropping an
        // enemy from the authored encounter.
        if (slotIndex < 0) slotIndex = slots.length ? 0 : -1;
        if (slotIndex < 0) break;
        const [slot] = slots.splice(slotIndex, 1);
        entries.push({
          id: `${room.id}:enemy-${String(entries.length + 1).padStart(2, "0")}`,
          enemyType: selectedType,
          spawnPointId: slot.id,
          x: slot.x,
          y: slot.y,
          role: archetype.role,
          tier: archetype.tier,
          budgetCost: archetype.cost,
          ...(archetype.healthBarMode ? { healthBarMode: archetype.healthBarMode } : {}),
        });
      }
    } else {
      for (const slot of slots) {
        const eligible = pool.filter(entry => {
          const candidate = this.archetypes[entry.type];
          return candidate.tier <= maxEnemyTier &&
            candidate.cost <= remainingBudget &&
            slot.allowedRoles.includes(candidate.role);
        });
        const selected = chooseWeighted(eligible, random);
        if (!selected) continue;
        const archetype = this.archetypes[selected.type];
        entries.push({
          id: `${room.id}:enemy-${String(entries.length + 1).padStart(2, "0")}`,
          enemyType: selected.type,
          spawnPointId: slot.id,
          x: slot.x,
          y: slot.y,
          role: archetype.role,
          tier: archetype.tier,
          budgetCost: archetype.cost,
          ...(archetype.healthBarMode ? { healthBarMode: archetype.healthBarMode } : {}),
        });
        remainingBudget = Math.max(0, remainingBudget - archetype.cost);
        if (remainingBudget <= 0) break;
      }
    }

    return {
      version: 1,
      profileId: spawnProfile.profileId,
      poolId,
      seed,
      encounterBudget,
      spentBudget: entries.reduce((sum, entry) => sum + entry.budgetCost, 0),
      entries,
      explicit: Boolean(explicitTypes),
    };
  }
}

export function createDefaultEnemyEncounterPlanner() {
  return new EnemyEncounterPlanner();
}
