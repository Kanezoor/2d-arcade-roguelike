import { generateSecureWeaponSeed } from "./WeaponVariantResolver.js";

const RUN_FLAG_ID = "weaponLootRandomState";
const STATE_VERSION = 1;

function isValidState(value) {
  return Boolean(
    value &&
    value.version === STATE_VERSION &&
    Number.isInteger(value.state) && value.state >= 0 && value.state <= 0xffffffff &&
    Number.isInteger(value.counter) && value.counter >= 0
  );
}

function nextXorshift32(state) {
  let value = state >>> 0;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  value >>>= 0;
  return value || 0x6d2b79f5;
}

/**
 * Independent loot RNG stream stored in RunState.globalFlags.
 * Its initial state comes from system/browser entropy, never from the world seed.
 */
export default class WeaponLootRandom {
  static getState(runState) {
    if (!runState?.getGlobalFlag || !runState?.setGlobalFlag) return null;

    let snapshot = runState.getGlobalFlag(RUN_FLAG_ID, null);
    if (!isValidState(snapshot)) {
      snapshot = {
        version: STATE_VERSION,
        state: generateSecureWeaponSeed(),
        counter: 0,
      };
      runState.setGlobalFlag(RUN_FLAG_ID, snapshot);
    }
    return snapshot;
  }

  static nextSeed(runState = null) {
    if (!runState?.getGlobalFlag || !runState?.setGlobalFlag) {
      return generateSecureWeaponSeed();
    }

    const current = this.getState(runState);
    const nextState = nextXorshift32(current.state);
    const counter = current.counter + 1;
    // Mix the counter into the state output so every generated item has a
    // distinct identity even if a future PRNG implementation repeats a state.
    const output = (nextState ^ Math.imul(counter, 0x9e3779b1)) >>> 0;
    runState.setGlobalFlag(RUN_FLAG_ID, {
      version: STATE_VERSION,
      state: nextState,
      counter,
    });
    return output || 0x6d2b79f5;
  }

  static getFlagId() {
    return RUN_FLAG_ID;
  }
}
