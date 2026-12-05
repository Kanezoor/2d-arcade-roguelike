
export const ITEM_DEFINITIONS = {
  laserDamageAmplifier: {
    id: 'laserDamageAmplifier',
    name: 'Laser Damage Amplifier',
    description: 'Increases damage across every laser firing stage by 12%.',
    category: 'weaponModule',
    moduleId: 'laserDamageAmplifier',
    footprint: [[0, 0]],
  },

  laserEnergyRegulator: {
    id: 'laserEnergyRegulator',
    name: 'Laser Energy Regulator',
    description: 'Reduces automatic energy recovery time by 15% and manual cell-swap time by 12%.',
    category: 'weaponModule',
    moduleId: 'laserEnergyRegulator',
    footprint: [[0, 0]],
  },

  laserRangeLens: {
    id: 'laserRangeLens',
    name: 'Laser Range Lens',
    description: 'Legacy module retained for old saves; not offered for the current laser family.',
    deprecated: true,
    category: 'weaponModule',
    moduleId: 'laserRangeLens',
    footprint: [[0, 0]],
  },

  laserBeamWidthEnhancer: {
    id: 'laserBeamWidthEnhancer',
    name: 'Beam Width Enhancer',
    description: 'Increases the visual and collision width of laser beams by 25%.',
    category: 'weaponModule',
    moduleId: 'laserBeamWidthEnhancer',
    footprint: [[0, 0]],
  },

  gyroscopicStabilizer: {
    id: 'gyroscopicStabilizer',
    name: 'Gyroscopic Stabilizer',
    description: 'Increases laser barrel rotation speed by 35% while firing.',
    category: 'weaponModule',
    moduleId: 'gyroscopicStabilizer',
    footprint: [[0, 0]],
  },

  stabilizedWeaponMount: {
    id: 'stabilizedWeaponMount',
    name: 'Stabilized Weapon Mount',
    description: 'Reduces the movement penalty while actively using a laser.',
    category: 'weaponModule',
    moduleId: 'stabilizedWeaponMount',
    footprint: [[0, 0]],
  },

  rapidIgnitionCoil: {
    id: 'rapidIgnitionCoil',
    name: 'Rapid Ignition Coil',
    description: 'Reduces Continuous Laser Rifle startup delay by 35%.',
    category: 'weaponModule',
    moduleId: 'rapidIgnitionCoil',
    footprint: [[0, 0]],
  },

  manualEnergyCell: {
    id: 'manualEnergyCell',
    name: 'Manual Energy Cell',
    description: 'Laser weapons no longer recover energy automatically. Press R to swap an energy cell much faster.',
    category: 'weaponModule',
    moduleId: 'manualEnergyCell',
    footprint: [[0, 0]],
  },

  divergentEmitters: {
    id: 'divergentEmitters',
    name: 'Divergent Emitters',
    description: 'Widens the four initial rays for broader room coverage, but takes longer to fully converge.',
    category: 'weaponModule',
    moduleId: 'divergentEmitters',
    footprint: [[0, 0]],
  },

  refractionArray: {
    id: 'refractionArray',
    name: 'Prismatic Refraction Array',
    description: 'Allows convergent laser rays to reflect from solid surfaces up to two times, retaining some damage after each bounce.',
    category: 'weaponModule',
    moduleId: 'refractionArray',
    footprint: [[0, 0]],
  },

  innerFocusingLens: {
    id: 'innerFocusingLens',
    name: 'Inner Focusing Lens',
    description: 'Reduces the time required for the two inner rays to converge.',
    category: 'weaponModule',
    moduleId: 'innerFocusingLens',
    footprint: [[0, 0]],
  },

  outerFocusingLens: {
    id: 'outerFocusingLens',
    name: 'Outer Focusing Lens',
    description: 'Reduces the time required for the two outer rays to complete the second convergence stage.',
    category: 'weaponModule',
    moduleId: 'outerFocusingLens',
    footprint: [[0, 0]],
  },

  convergentEnergyAmplifier: {
    id: 'convergentEnergyAmplifier',
    name: 'Convergent Energy Amplifier',
    description: 'Increases assembly-ray and focused-beam damage by 20%, and increases beam thickness by 12%.',
    category: 'weaponModule',
    moduleId: 'convergentEnergyAmplifier',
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

  incendiaryRounds: {
    id: 'incendiaryRounds',
    name: 'Incendiary Rounds',
    description: 'Adds a 22% chance to inflict Burn on a successful ballistic hit.',
    category: 'weaponModule',
    moduleId: 'incendiaryRounds',
    footprint: [[0, 0]],
  },

  corrosivePayload: {
    id: 'corrosivePayload',
    name: 'Corrosive Payload',
    description: 'Adds a 16% chance to inflict Corrosion on a successful ballistic hit.',
    category: 'weaponModule',
    moduleId: 'corrosivePayload',
    footprint: [[0, 0]],
  },

  radioactiveEmitter: {
    id: 'radioactiveEmitter',
    name: 'Radioactive Emitter',
    description: 'Adds a 14% chance to inflict Radiation on a successful laser hit.',
    category: 'weaponModule',
    moduleId: 'radioactiveEmitter',
    footprint: [[0, 0]],
  },

  chainLightningCoil: {
    id: 'chainLightningCoil',
    name: 'Chain Lightning Coil',
    description: 'Adds an 8% chance to inflict Shock on a successful laser hit.',
    category: 'weaponModule',
    moduleId: 'chainLightningCoil',
    footprint: [[0, 0]],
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