import WeaponFactory from "../WeaponFactory.js";
import WeaponLootRandom from "../stats/WeaponLootRandom.js";
import { hashWeaponSeed } from "../stats/WeaponVariantResolver.js";
import WeaponTraderRegistry from "./WeaponTraderRegistry.js";

const RUN_FLAG_ID = "weaponTraderInventories";
const STOCK_SCHEMA_VERSION = 1;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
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

function chooseWeightedWeapon(weaponWeights, random) {
  const entries = Object.entries(weaponWeights).map(([weaponId, weight]) => ({ weaponId, weight }));
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (!(total > 0)) throw new Error("Trader weapon weights must contain a positive total.");
  let roll = random() * total;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll < 0) return entry.weaponId;
  }
  return entries[entries.length - 1].weaponId;
}

function validateStockSnapshot(snapshot, expectedTraderId = null) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new TypeError("Trader stock snapshot must be an object.");
  }
  if (snapshot.schemaVersion !== STOCK_SCHEMA_VERSION) {
    throw new Error(`Unsupported trader stock schema version "${snapshot.schemaVersion}".`);
  }
  if (typeof snapshot.traderId !== "string" || !WeaponTraderRegistry.get(snapshot.traderId)) {
    throw new TypeError("Trader stock snapshot references an unknown trader.");
  }
  if (expectedTraderId && snapshot.traderId !== expectedTraderId) {
    throw new Error("Trader stock snapshot belongs to a different trader.");
  }
  if (typeof snapshot.stockKey !== "string" || !snapshot.stockKey.trim() || !Array.isArray(snapshot.items)) {
    throw new TypeError("Trader stock snapshot requires a stockKey and items array.");
  }
  const ids = new Set();
  for (const item of snapshot.items) {
    const weaponSnapshot = item?.weaponSnapshot;
    if (!Number.isInteger(item?.slotIndex) || item.slotIndex < 0 || !weaponSnapshot || typeof weaponSnapshot.instanceId !== "string") {
      throw new TypeError("Trader stock entries require a slot index and serialized weapon instance.");
    }
    if (ids.has(weaponSnapshot.instanceId)) throw new Error(`Trader stock contains duplicate weapon instance "${weaponSnapshot.instanceId}".`);
    ids.add(weaponSnapshot.instanceId);
    if (typeof item.sold !== "boolean") throw new TypeError("Trader stock sold state must be boolean.");
  }
  return true;
}

/**
 * Builds and persists specialized trader inventories. The current prototype
 * has no purchase/currency UI yet; this service supplies stable stock data for
 * the future trader runtime without giving away items as free world pickups.
 */
export default class WeaponTraderInventoryFactory {
  static getRunFlagId() {
    return RUN_FLAG_ID;
  }

  static getOrCreateStock({ traderId, stockKey, owner, runState }) {
    if (typeof stockKey !== "string" || !stockKey.trim()) {
      throw new TypeError("Weapon trader stock requires a stable room/shop stockKey.");
    }
    if (!runState?.getGlobalFlag || !runState?.setGlobalFlag) {
      throw new TypeError("Weapon trader stock requires a serializable RunState.");
    }
    const trader = WeaponTraderRegistry.get(traderId);
    if (!trader) throw new Error(`Unknown weapon trader "${traderId}".`);

    const allStocks = runState.getGlobalFlag(RUN_FLAG_ID, {});
    const stored = allStocks[stockKey];
    if (stored) {
      validateStockSnapshot(stored, traderId);
      return clone(stored);
    }

    const items = [];
    for (let slotIndex = 0; slotIndex < trader.stockSlots; slotIndex += 1) {
      const selectionSeed = WeaponLootRandom.nextSeed(runState);
      const weaponId = chooseWeightedWeapon(trader.weaponWeights, createRandom(selectionSeed));
      const weapon = WeaponFactory.createLoot(weaponId, owner, runState, {
        affixChanceBonus: trader.affixChanceBonus,
        preferredAffixIds: trader.preferredAffixIds,
        affixWeightMultipliers: trader.affixWeightMultipliers,
        instanceId: `${stockKey}:${slotIndex}:${weaponId}`,
      });
      if (!weapon) throw new Error(`Trader "${traderId}" could not create weapon "${weaponId}".`);
      items.push({
        slotIndex,
        sold: false,
        weaponSnapshot: weapon.toJSON(),
      });
    }

    const snapshot = {
      schemaVersion: STOCK_SCHEMA_VERSION,
      traderId,
      traderName: trader.name,
      specialization: trader.specialization,
      stockKey,
      generatedAtDepth: runState.progressionContext?.depth ?? 1,
      items,
    };
    validateStockSnapshot(snapshot, traderId);
    runState.setGlobalFlag(RUN_FLAG_ID, { ...allStocks, [stockKey]: snapshot });
    return clone(snapshot);
  }

  static restoreAvailableWeapons(stockSnapshot, owner) {
    validateStockSnapshot(stockSnapshot);
    return stockSnapshot.items
      .filter(item => !item.sold)
      .map(item => ({
        slotIndex: item.slotIndex,
        weapon: WeaponFactory.restore(item.weaponSnapshot, owner),
      }));
  }

  static markSold(runState, stockKey, weaponInstanceId) {
    if (!runState?.getGlobalFlag || !runState?.setGlobalFlag) return false;
    const allStocks = runState.getGlobalFlag(RUN_FLAG_ID, {});
    const stock = allStocks[stockKey];
    if (!stock) return false;
    const item = stock.items.find(entry => entry.weaponSnapshot.instanceId === weaponInstanceId);
    if (!item || item.sold) return false;
    item.sold = true;
    runState.setGlobalFlag(RUN_FLAG_ID, allStocks);
    return true;
  }
}
