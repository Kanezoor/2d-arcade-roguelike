import BasicGun from "../weapons/BasicGun.js";
import Shotgun from "./Shotgun.js";
import LaserGun from "./LaserGun.js";
import ChargedLaserCannon from "./ChargedLaserCannon.js";
import ContinuousLaserRifle from "./ContinuousLaserRifle.js";
import ConvergentLaserCannon from "./ConvergentLaserCannon.js";
import WeaponModuleFactory from "./modules/WeaponModuleFactory.js";
import WeaponVariantResolver from "./stats/WeaponVariantResolver.js";
import WeaponLootRandom from "./stats/WeaponLootRandom.js";

export default class WeaponFactory {
  static create(id, owner, options = {}) {
    let weapon = null;
    switch (id) {
      case "basic_gun": weapon = new BasicGun(owner); break;
      case "shotgun": weapon = new Shotgun(owner); break;
      case "laser_gun": weapon = new LaserGun(owner); break;
      case "charged_laser_cannon": weapon = new ChargedLaserCannon(owner); break;
      case "continuous_laser_rifle": weapon = new ContinuousLaserRifle(owner); break;
      case "convergent_laser_cannon": weapon = new ConvergentLaserCannon(owner); break;
      default:
        console.warn(`Unknown weapon id: ${id}`);
        return null;
    }

    const supportsRandomRoll = WeaponVariantResolver.supports(id);
    const hasSnapshot = Boolean(options.variantSnapshot);
    const hasSeed = options.variantSeed !== undefined && options.variantSeed !== null;
    const shouldGenerate = supportsRandomRoll && options.deferVariant !== true;

    if (hasSnapshot || hasSeed || shouldGenerate) {
      weapon.initializeVariant({
        snapshot: options.variantSnapshot,
        seed: hasSeed ? options.variantSeed : undefined,
        instanceId: options.instanceId,
        affixChanceBonus: options.affixChanceBonus,
        affixWeightMultipliers: options.affixWeightMultipliers,
        preferredAffixIds: options.preferredAffixIds,
        forceAffixId: options.forceAffixId,
      });
    }
    return weapon;
  }

  /**
   * Generate a new loot weapon using the independent, serializable run loot
   * stream. It intentionally does not use the floor/world seed.
   */
  static createLoot(id, owner, runState, options = {}) {
    const seed = options.variantSeed ?? WeaponLootRandom.nextSeed(runState);
    return this.create(id, owner, {
      ...options,
      variantSeed: seed,
      deferVariant: false,
    });
  }

  /**
   * Backward-compatible alias. The old run-seeded behavior is intentionally
   * removed: weapon rolls must not be coupled to world generation.
   */
  static createForRun(id, owner, _worldSeed, _instanceKey = "") {
    const runState = owner?.scene?.roomManager?.runState ?? null;
    return this.createLoot(id, owner, runState);
  }

  /** Reconstruct a serializable weapon instance, including roll, rarity and modules. */
  static restore(snapshot, owner) {
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
      throw new TypeError("WeaponFactory.restore requires a weapon snapshot.");
    }
    if (snapshot.schemaVersion !== 1 || typeof snapshot.weaponId !== "string") {
      throw new Error("Unsupported or invalid weapon snapshot.");
    }

    const weapon = this.create(snapshot.weaponId, owner, {
      variantSnapshot: snapshot.variantSnapshot ?? undefined,
      variantSeed: snapshot.variantSeed ?? undefined,
      instanceId: snapshot.instanceId ?? undefined,
      deferVariant: !snapshot.variantSnapshot && snapshot.variantSeed == null,
    });
    if (!weapon) throw new Error(`Unable to restore weapon "${snapshot.weaponId}".`);

    try {
      if (snapshot.forgeState && weapon.variantSnapshot) {
        weapon.setForgeState(snapshot.forgeState);
      } else if (snapshot.forgeState && !weapon.variantSnapshot) {
        throw new Error("Forge state cannot be restored without a generated weapon variant.");
      }
      if (snapshot.rarity) weapon.rarity = snapshot.rarity;
      if (Array.isArray(snapshot.moduleSlots)) {
        weapon.moduleSlots = new Array(Math.min(10, snapshot.moduleSlots.length)).fill(null);
        snapshot.moduleSlots.slice(0, 10).forEach((moduleId, index) => {
          if (moduleId === null || moduleId === undefined) return;
          if (typeof moduleId !== "string") {
            throw new TypeError(`Invalid module id in weapon slot ${index}.`);
          }
          const module = WeaponModuleFactory.create(moduleId, weapon);
          if (!module || !weapon.installModule(module, index)) {
            throw new Error(`Unable to restore module "${moduleId}" into weapon slot ${index}.`);
          }
        });
      }

      if (Number.isFinite(snapshot.currentAmmo) && Number.isFinite(weapon.stats.magazineSize)) {
        weapon.currentAmmo = Math.max(0, Math.min(weapon.stats.magazineSize, snapshot.currentAmmo));
      }
      if (Number.isFinite(snapshot.energy) && Number.isFinite(weapon.energy)) {
        weapon.energy = Math.max(0, Math.min(1, snapshot.energy));
      }
      return weapon;
    } catch (error) {
      weapon.destroy?.();
      throw error;
    }
  }
}
