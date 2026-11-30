
export const ITEM_DEFINITIONS = {
  manualEnergyCell: {
    id: 'manualEnergyCell',
    name: 'Manual Energy Cell',
    description: 'Laser weapons no longer recover energy automatically. Press R to swap an energy cell much faster.',
    category: 'weaponModule',
    moduleId: 'manualEnergyCell',
    footprint: [[0, 0]],
  },

  precision: {
    id: 'precision',
    name: 'Precision Module',
    description: '+10% weapon accuracy.',
    category: 'weaponModule',
    moduleId: 'precision',
    footprint: [
      [0, 0],
    ],
  },

  acceleratedRounds: {
    id: 'acceleratedRounds',
    name: 'Accelerated Rounds',
    description: '+20% projectile speed.',
    category: 'weaponModule',
    moduleId: 'acceleratedRounds',
    footprint: [
      [0, 0],
    ],
  },

  heavyRounds: {
    id: 'heavyRounds',
    name: 'Heavy Rounds',
    description: '+25% base damage, -20% projectile speed.',
    category: 'weaponModule',
    moduleId: 'heavyRounds',
    footprint: [
      [0, 0],
    ],
  },

  penetrator: {
    id: 'penetrator',
    name: 'Penetrator',
    description: '+10% penetration speed retention.',
    category: 'weaponModule',
    moduleId: 'penetrator',
    footprint: [
      [0, 0],
    ],
  },

  medkit: {
    id: 'medkit',
    name: 'Medkit',
    description: 'A medical supply item.',
    category: 'consumable',
    footprint: [
      [0, 0],
      [1, 0],
    ],
  },

  maintenanceKey: {
    id: 'maintenanceKey',
    name: 'Maintenance Key',
    description: 'A key for a restricted area.',
    category: 'questItem',
    footprint: [
      [0, 0],
    ],
  },

  salvagePart: {
    id: 'salvagePart',
    name: 'Salvaged Component',
    description: 'A salvaged mechanical component.',
    category: 'misc',
    footprint: [
      [0, 0],
      [1, 0],
      [0, 1],
    ],
  },
};