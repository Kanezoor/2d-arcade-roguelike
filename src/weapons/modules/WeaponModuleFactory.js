import PrecisionModule from "./PrecisionModule.js";
import AcceleratedRoundsModule from "./AcceleratedRoundsModule.js";
import HeavyRoundsModule from "./HeavyRoundsModule.js";
import PenetratorModule from "./PenetratorModule.js";
import ManualEnergyCellModule from "./ManualEnergyCellModule.js";
import DivergentEmitterModule from "./DivergentEmitterModule.js";
import RefractionArrayModule from "./RefractionArrayModule.js";
import InnerFocusingLensModule from "./InnerFocusingLensModule.js";
import EnergyAmplifierModule from "./EnergyAmplifierModule.js";
import OuterFocusingLensModule from "./OuterFocusingLensModule.js";
import GyroscopicStabilizerModule from "./GyroscopicStabilizerModule.js";
import StabilizedWeaponMountModule from "./StabilizedWeaponMountModule.js";
import RapidIgnitionCoilModule from "./RapidIgnitionCoilModule.js";
import LaserBeamWidthEnhancerModule from "./LaserBeamWidthEnhancerModule.js";
import LaserDamageAmplifierModule from "./LaserDamageAmplifierModule.js";
import LaserEnergyRegulatorModule from "./LaserEnergyRegulatorModule.js";
import LaserRangeLensModule from "./LaserRangeLensModule.js";
import IncendiaryRoundsModule from "./IncendiaryRoundsModule.js";
import CorrosivePayloadModule from "./CorrosivePayloadModule.js";
import RadioactiveEmitterModule from "./RadioactiveEmitterModule.js";
import ChainLightningCoilModule from "./ChainLightningCoilModule.js";

export default class WeaponModuleFactory {

  static create(id, weapon) {
    switch (id) {
      case "precision":
        return new PrecisionModule(weapon);
      case "acceleratedRounds":
        return new AcceleratedRoundsModule(weapon);
      case "heavyRounds":
        return new HeavyRoundsModule(weapon);
      case "penetrator":
        return new PenetratorModule(weapon);
      case "manualEnergyCell":
        return new ManualEnergyCellModule(weapon);
      case "divergentEmitters":
        return new DivergentEmitterModule(weapon);
      case "refractionArray":
        return new RefractionArrayModule(weapon);
      case "innerFocusingLens":
        return new InnerFocusingLensModule(weapon);
      case "outerFocusingLens":
        return new OuterFocusingLensModule(weapon);
      case "convergentEnergyAmplifier":
        return new EnergyAmplifierModule(weapon);
      case "gyroscopicStabilizer":
        return new GyroscopicStabilizerModule(weapon);
      case "stabilizedWeaponMount":
        return new StabilizedWeaponMountModule(weapon);
      case "rapidIgnitionCoil":
        return new RapidIgnitionCoilModule(weapon);
      case "laserBeamWidthEnhancer":
        return new LaserBeamWidthEnhancerModule(weapon);
      case "laserDamageAmplifier":
        return new LaserDamageAmplifierModule(weapon);
      case "laserEnergyRegulator":
        return new LaserEnergyRegulatorModule(weapon);
      case "laserRangeLens":
        return new LaserRangeLensModule(weapon);
      case "incendiaryRounds":
        return new IncendiaryRoundsModule(weapon);
      case "corrosivePayload":
        return new CorrosivePayloadModule(weapon);
      case "radioactiveEmitter":
        return new RadioactiveEmitterModule(weapon);
      case "chainLightningCoil":
        return new ChainLightningCoilModule(weapon);
      default:
        console.warn(
          `Unknown weapon module: ${id}`
        );

        return null;
    }
  }
}