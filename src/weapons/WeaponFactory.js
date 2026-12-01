import BasicGun from "../weapons/BasicGun.js";
import Shotgun from "./Shotgun.js";
import LaserGun from "./LaserGun.js";
import ChargedLaserCannon from "./ChargedLaserCannon.js";
import ContinuousLaserRifle from "./ContinuousLaserRifle.js";
import ConvergentLaserCannon from "./ConvergentLaserCannon.js";

export default class WeaponFactory {
  static create(id, owner) {
    switch(id) {
      case 'basic_gun':
        return new BasicGun(owner);
      case 'shotgun': 
        return new Shotgun(owner);
      case 'laser_gun':
        return new LaserGun(owner);
      case 'charged_laser_cannon':
        return new ChargedLaserCannon(owner);
      case 'continuous_laser_rifle':
        return new ContinuousLaserRifle(owner);
      case 'convergent_laser_cannon':
        return new ConvergentLaserCannon(owner);
      default:
        console.warn(`Uknown weapon id: ${id}`);
        return null;
    }
  }
}