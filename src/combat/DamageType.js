/** Canonical built-in damage identifiers. Custom identifiers are also supported. */
const DamageType = Object.freeze({
  PHYSICAL: 'physical',
  KINETIC: 'kinetic',
  ENERGY: 'energy',
  LASER: 'laser',
  THERMAL: 'thermal',
  FIRE: 'fire',
  ICE: 'ice',
  POISON: 'poison',
  CORROSIVE: 'corrosive',
  CORROSION: 'corrosion',
  ELECTRIC: 'electric',
  RADIATION: 'radiation',
  EXPLOSIVE: 'explosive',
  ENVIRONMENTAL: 'environmental',
});

export default DamageType;
