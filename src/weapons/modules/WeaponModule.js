export default class WeaponModule {
  constructor(weapon) {
    this.weapon = weapon;
    this.player = weapon.owner;
    this.id = null;
  }

  isCompatibleWith(weapon) {
    return weapon === this.weapon;
  }

  install() {
  }

  uninstall() {
  }

  onProjectileCreated(projectile) {
  }

  modifyStats() {
  }

  getStatusEffects() {
    return [];
  }

  modifyStatusEffects() {
  }

  modifyLaserFamilyStats() {
  }

  modifyChargedStats() {
  }

  modifyLaserHandlingStats() {
  }

  modifyLaserBeamStats() {
  }

  modifyContinuousStats() {
  }
}