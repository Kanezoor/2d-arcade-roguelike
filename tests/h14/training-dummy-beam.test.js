import assert from "node:assert/strict";
import Beam from "../../src/entities/Beam.js";
import ChargedLaserBeam from "../../src/entities/ChargedLaserBeam.js";
import { createFakeScene, createOwner, installPhaserStubs } from "./test-support.js";

installPhaserStubs();
function makeDummySprite(x = 280, y = 100) {
  const dummy = {
    id: "beam-test-dummy",
    isTrainingDummy: true,
    active: true,
    totalDamage: 0,
    hits: 0,
    takeDamage(context) {
      this.totalDamage += context.finalDamage;
      this.hits += 1;
      return { applied: true, appliedDamage: context.finalDamage };
    },
  };
  const sprite = {
    x, y, active: true, trainingDummy: dummy,
    getBounds() { return { x: this.x - 12, y: this.y - 12, width: 24, height: 24 }; },
  };
  dummy.sprite = sprite;
  return { dummy, sprite };
}

const { scene } = createFakeScene();
const { dummy, sprite: dummySprite } = makeDummySprite();
scene.trainingDummies = { getChildren: () => [dummySprite] };
const owner = createOwner(scene);
const weapon = { id: "continuous_laser_rifle", instanceId: "beam-test-weapon", scene };
owner.activeWeapon = weapon;
const continuous = new Beam(scene, owner, 4, 500);
continuous.weapon = weapon;
continuous.beamWidth = 8;
continuous.damageInterval = 180;
continuous.start();
scene.time.now = 200;
continuous.update({ worldX: 400, worldY: 100 }, { damageEnabled: true });
assert.equal(dummy.hits, 1);
assert.equal(dummy.totalDamage, 4);

// The one-shot charged beam uses the same generic target interface.
const chargedDummy = makeDummySprite(280, 100);
scene.trainingDummies = { getChildren: () => [chargedDummy.sprite] };
const charged = new ChargedLaserBeam(scene, owner, { range: 500, beamWidth: 10 }, weapon);
charged.fire(0, 12, 0, 10);
assert.equal(chargedDummy.dummy.hits, 1);
assert.equal(chargedDummy.dummy.totalDamage, 12);

continuous.stop();
charged.destroy();
console.log("training-dummy-beam.test.js: continuous and charged lasers damage generic training targets");
