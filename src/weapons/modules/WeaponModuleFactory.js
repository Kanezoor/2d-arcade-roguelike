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
      default:
        console.warn(
          `Unknown weapon module: ${id}`
        );

        return null;
    }
  }
}