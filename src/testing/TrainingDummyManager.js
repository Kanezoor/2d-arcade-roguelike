import TrainingDummy from "../entities/TrainingDummy.js";
import { isPointInsideRoom } from "../world/RoomGeometry.js";
import {
  getTrainingDummyDefenseProfile,
  listTrainingDummyDefenseProfiles,
} from "./TrainingDummyDefenseProfiles.js";

export default class TrainingDummyManager {
  constructor(scene, { radius = 27 } = {}) {
    if (!scene) throw new TypeError("TrainingDummyManager requires a game scene.");
    this.scene = scene;
    this.radius = radius;
    this.dummies = [];
    this.nextId = 1;
    this.profileIds = listTrainingDummyDefenseProfiles().map(profile => profile.id);
    this.activeProfileId = "unarmored";
    this.defaultHealthMode = "infinite";
    this.defaultMaxHealth = 1000;
    this.defaultShowDamageNumbers = true;
  }

  get currentProfile() {
    return getTrainingDummyDefenseProfile(this.activeProfileId);
  }

  getDummies() {
    return this.dummies.filter(dummy => dummy.active);
  }

  getById(id) {
    return this.dummies.find(dummy => dummy.id === id && dummy.active) ?? null;
  }

  isCandidateClear(x, y, radius = this.radius) {
    const room = this.scene?.roomManager?.currentRoomData;
    if (!room || !isPointInsideRoom(room, x, y, radius + 5)) return false;
    const environment = this.scene?.roomManager?.roomEnvironment;
    if (environment?.isSafeSpawnPosition && !environment.isSafeSpawnPosition(x, y, radius + 4)) return false;

    const player = this.scene?.player?.sprite;
    if (player && Math.hypot(x - player.x, y - player.y) < radius + 58) return false;
    if (this.getDummies().some(dummy => Math.hypot(x - dummy.x, y - dummy.y) < radius * 2 + 14)) return false;
    return true;
  }

  findSafePosition(requestedX, requestedY) {
    if (![requestedX, requestedY].every(Number.isFinite)) return null;
    if (this.isCandidateClear(requestedX, requestedY)) return { x: requestedX, y: requestedY };

    const steps = [42, 72, 108, 144, 180, 220, 260];
    for (const distance of steps) {
      for (let index = 0; index < 24; index++) {
        const angle = (Math.PI * 2 * index) / 24;
        const x = requestedX + Math.cos(angle) * distance;
        const y = requestedY + Math.sin(angle) * distance;
        if (this.isCandidateClear(x, y)) return { x, y };
      }
    }

    const player = this.scene?.player?.sprite;
    if (player) {
      for (const distance of [120, 160, 200, 240, 280, 320]) {
        for (let index = 0; index < 24; index++) {
          const angle = (Math.PI * 2 * index) / 24;
          const x = player.x + Math.cos(angle) * distance;
          const y = player.y + Math.sin(angle) * distance;
          if (this.isCandidateClear(x, y)) return { x, y };
        }
      }
    }
    return null;
  }

  spawnAt(x, y, options = {}) {
    const position = this.findSafePosition(x, y);
    if (!position) return { ok: false, reason: "No safe dummy position is available in this room." };
    const profileId = options.profileId ?? this.activeProfileId;
    const profile = getTrainingDummyDefenseProfile(profileId);
    const defense = options.defense ?? profile?.defense ?? {};
    const dummy = new TrainingDummy(this.scene, {
      id: options.id ?? `training-dummy-${this.nextId++}`,
      x: position.x,
      y: position.y,
      radius: options.radius ?? this.radius,
      name: options.name ?? "Training Dummy",
      profileId: options.profileId ?? this.activeProfileId,
      defense,
      healthMode: options.healthMode ?? this.defaultHealthMode,
      maxHealth: options.maxHealth ?? this.defaultMaxHealth,
      autoResetDelayMs: options.autoResetDelayMs ?? 1200,
      statusEffects: options.statusEffects,
      showDamageNumbers: options.showDamageNumbers ?? this.defaultShowDamageNumbers,
    });
    this.dummies.push(dummy);
    this.scene.trainingDummies?.add?.(dummy.sprite);
    return { ok: true, dummy, position: { ...position } };
  }

  spawnAtPointer() {
    const pointer = this.scene?.input?.activePointer;
    const x = Number.isFinite(pointer?.worldX) ? pointer.worldX : pointer?.x;
    const y = Number.isFinite(pointer?.worldY) ? pointer.worldY : pointer?.y;
    if (![x, y].every(Number.isFinite)) return { ok: false, reason: "The pointer has no valid world position." };
    return this.spawnAt(x, y);
  }

  removeAll() {
    const count = this.getDummies().length;
    for (const dummy of this.dummies) {
      this.scene.trainingDummies?.remove?.(dummy.sprite, false, false);
      dummy.destroy();
    }
    this.dummies = [];
    return count;
  }

  // RoomManager calls clearAll during room teardown. Keep this explicit alias
  // so developer dummies never leak into a different room.
  clearAll() {
    return this.removeAll();
  }

  setActiveProfile(profileId, { applyToExisting = true } = {}) {
    const profile = getTrainingDummyDefenseProfile(profileId);
    if (!profile) return false;
    this.activeProfileId = profileId;
    if (applyToExisting) {
      this.getDummies().forEach(dummy => dummy.setDefenseConfig(profile.defense, { replace: true, profileId }));
    }
    return profile;
  }

  cycleProfile() {
    const index = this.profileIds.indexOf(this.activeProfileId);
    const next = this.profileIds[(index + 1) % this.profileIds.length];
    return this.setActiveProfile(next);
  }

  configureDummy(id, config) {
    const dummy = this.getById(id);
    return dummy ? dummy.configure(config) : false;
  }

  configureAll(config) {
    return this.getDummies().map(dummy => dummy.configure(config));
  }

  setAllDefenses(defenseConfig, profileId = "custom") {
    return this.getDummies().map(dummy => dummy.setDefenseConfig(defenseConfig, { replace: true, profileId }));
  }


  setDamageNumbersEnabledAll(enabled) {
    if (typeof enabled !== "boolean") return false;
    this.defaultShowDamageNumbers = enabled;
    this.configureAll({ showDamageNumbers: enabled });
    return this.defaultShowDamageNumbers;
  }

  toggleDamageNumbersAll() {
    return this.setDamageNumbersEnabledAll(!this.defaultShowDamageNumbers);
  }

  setHealthModeAll(healthMode) {
    if (!["infinite", "finite", "resetting"].includes(healthMode)) return false;
    this.defaultHealthMode = healthMode;
    return this.configureAll({ healthMode, maxHealth: this.defaultMaxHealth });
  }

  cycleHealthMode() {
    const modes = ["infinite", "finite", "resetting"];
    const current = modes.indexOf(this.defaultHealthMode);
    const next = modes[(current + 1) % modes.length];
    this.setHealthModeAll(next);
    return next;
  }

  setMaxHealthAll(maxHealth) {
    if (!Number.isFinite(maxHealth) || maxHealth <= 0) return false;
    this.defaultMaxHealth = Math.max(1, maxHealth);
    this.configureAll({ maxHealth: this.defaultMaxHealth });
    return this.defaultMaxHealth;
  }

  adjustMaxHealthAll(multiplier) {
    if (!Number.isFinite(multiplier) || multiplier <= 0) return false;
    return this.setMaxHealthAll(Math.max(1, Math.round(this.defaultMaxHealth * multiplier)));
  }

  resetAllHealth({ clearDamageHistory = false } = {}) {
    return this.getDummies().map(dummy => dummy.reset({ clearDamageHistory }));
  }

  update(_delta, now = this.scene?.time?.now ?? 0) {
    this.getDummies().forEach(dummy => dummy.update(now));
  }

  destroy() {
    this.removeAll();
    this.scene = null;
  }
}
