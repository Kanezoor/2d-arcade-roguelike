const laserGun = {
  id: 'laser_gun',
  name: 'Laser Gun',
  description: 'A continuous laser beam.',
  rarity: 'Common',
  weaponFamily: 'laser',

  stats: {
    damage: 1,
    poiseDamage: 0.35,
    fireRate: 0,
    range: 5000,
    accuracy: 1,
    criticalChance: 0,
    criticalDamage: 1,
  },

  slots: 2,
  fireMode: 'beam',
  reloadMode: 'none',
};

export default laserGun;