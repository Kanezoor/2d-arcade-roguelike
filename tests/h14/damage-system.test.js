import assert from "node:assert/strict";
import DamageContext from "../../src/combat/DamageContext.js";
import DamageSystem from "../../src/combat/DamageSystem.js";
import DamageType from "../../src/combat/DamageType.js";
import { damageTypeRegistry } from "../../src/combat/DamageTypeRegistry.js";

function makeTarget({ health = 100, damageDefense = {}, damageTakenMultiplier = 1 } = {}) {
  return {
    health,
    maxHealth: health,
    damageDefense,
    damageTakenMultiplier,
    takeDamage(context) {
      this.health = Math.max(0, this.health - context.finalDamage);
      return true;
    },
  };
}

const armored = makeTarget({
  damageDefense: {
    flatArmor: 10,
    resistances: { laser: 0.25 },
  },
});
const armoredContext = new DamageContext({ target: armored, baseDamage: 100, type: DamageType.LASER });
DamageSystem.apply(armoredContext);
assert.equal(armoredContext.damageResolution.damageAfterArmor, 90);
assert.equal(armoredContext.finalDamage, 67.5);
assert.equal(armored.health, 32.5);

const penetrated = DamageSystem.calculate(new DamageContext({
  target: makeTarget({ damageDefense: { flatArmor: 10 } }),
  baseDamage: 50,
  type: DamageType.KINETIC,
  armorPenetration: 4,
}));
assert.equal(penetrated.effectiveFlatArmor, 6);
assert.equal(penetrated.finalDamage, 44);

const vulnerable = DamageSystem.calculate(new DamageContext({
  target: makeTarget({ damageDefense: { vulnerabilities: { thermal: 0.5 }, typeMultipliers: { thermal: 1.2 } } }),
  baseDamage: 20,
  type: DamageType.THERMAL,
}));
assert.equal(vulnerable.finalDamage, 36);

const immune = DamageSystem.calculate(new DamageContext({
  target: makeTarget({ damageDefense: { immunities: ["electric"] } }),
  baseDamage: 100,
  type: DamageType.ELECTRIC,
}));
assert.equal(immune.finalDamage, 0);
assert.equal(immune.immune, true);

const guardianProtected = makeTarget({ damageTakenMultiplier: 0.65 });
const guardianResult = DamageSystem.calculate(new DamageContext({
  target: guardianProtected,
  baseDamage: 100,
  type: DamageType.KINETIC,
}));
assert.equal(guardianResult.targetProtectionMultiplier, 0.65);
assert.equal(guardianResult.finalDamage, 65);


const exposedTarget = makeTarget({ damageTakenMultiplier: 1.5 });
const exposedResult = DamageSystem.calculate(new DamageContext({ target: exposedTarget, baseDamage: 20, type: DamageType.KINETIC }));
assert.equal(exposedResult.targetProtectionMultiplier, 1.5);
assert.equal(exposedResult.finalDamage, 30, "target-side vulnerability multipliers may increase incoming damage");

const dot = DamageSystem.calculate(new DamageContext({
  target: makeTarget({ damageDefense: { flatArmor: 100, dotFlatArmorMode: "ignore" } }),
  baseDamage: 5,
  type: DamageType.CORROSION,
  isDamageOverTime: true,
}));
assert.equal(dot.effectiveFlatArmor, 0);
assert.equal(dot.finalDamage, 5);

const customType = damageTypeRegistry.register({ id: "void", label: "Void", family: "custom" });
assert.equal(customType.id, "void");
const custom = DamageSystem.calculate(new DamageContext({
  target: makeTarget({ damageDefense: { resistances: { void: 0.4 } } }),
  baseDamage: 10,
  type: "void",
}));
assert.equal(custom.finalDamage, 6);


// Family-wide defense applies to child types such as laser -> energy, while
// an exact laser rule overrides the family default.
const familyResistant = DamageSystem.calculate(new DamageContext({
  target: makeTarget({ damageDefense: { resistances: { energy: 0.65 } } }),
  baseDamage: 100,
  type: DamageType.LASER,
}));
assert.equal(familyResistant.damageFamily, "energy");
assert.equal(familyResistant.finalDamage, 35);
const exactOverridesFamily = DamageSystem.calculate(new DamageContext({
  target: makeTarget({ damageDefense: { resistances: { energy: 0.65, laser: 0.2 } } }),
  baseDamage: 100,
  type: DamageType.LASER,
}));
assert.equal(exactOverridesFamily.finalDamage, 80);

// Physical plating must not automatically reduce laser damage.
const physicalPlating = { flatArmorByFamily: { physical: 5 } };
const physicalHit = DamageSystem.calculate(new DamageContext({
  target: makeTarget({ damageDefense: physicalPlating }), baseDamage: 10, type: DamageType.KINETIC,
}));
const laserHitAgainstPhysicalPlating = DamageSystem.calculate(new DamageContext({
  target: makeTarget({ damageDefense: physicalPlating }), baseDamage: 10, type: DamageType.LASER,
}));
assert.equal(physicalHit.finalDamage, 5);
assert.equal(laserHitAgainstPhysicalPlating.finalDamage, 10);

// Universal, defense-family and exact-type flat armor are additive.
const layeredArmor = DamageSystem.calculate(new DamageContext({
  target: makeTarget({ damageDefense: {
    flatArmor: 2,
    flatArmorByFamily: { energy: 3 },
    flatArmorByType: { laser: 1 },
  } }),
  baseDamage: 20,
  type: DamageType.LASER,
}));
assert.equal(layeredArmor.flatArmorBreakdown.universal, 2);
assert.equal(layeredArmor.flatArmorBreakdown.family, 3);
assert.equal(layeredArmor.flatArmorBreakdown.type, 1);
assert.equal(layeredArmor.finalDamage, 14);

const bypass = DamageSystem.calculate(new DamageContext({
  target: makeTarget({ damageDefense: { flatArmor: 100, immunities: ["laser"] } }),
  baseDamage: 12,
  type: DamageType.LASER,
  bypassDefense: true,
}));
assert.equal(bypass.finalDamage, 12);

console.log("damage-system.test.js: flat armor, penetration, exact/family resistances, vulnerabilities, immunity, Guardian protection, DoT policy and custom types passed");
