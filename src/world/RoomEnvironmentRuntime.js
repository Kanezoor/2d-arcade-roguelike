import { createDefaultEnvironmentalObjectRegistry } from "./EnvironmentalObjectRegistry.js";
import { createDefaultMaterialProfileRegistry } from "./MaterialProfileRegistry.js";
import EnvironmentalDamageSystem from "./EnvironmentalDamageSystem.js";
import EnvironmentalReactionSystem from "./EnvironmentalReactionSystem.js";
import { isPointInsideRoom } from "./RoomGeometry.js";
import {
  getEnvironmentalObjectSupportRadius,
  pointOverlapsEnvironmentalObject,
  segmentIntersectsEnvironmentalObject,
} from "./CoverGeometry.js";

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;

function isValidPlacement(placement) {
  return placement &&
    typeof placement.id === "string" && placement.id.trim() &&
    typeof placement.definitionId === "string" && placement.definitionId.trim() &&
    ["x", "y", "width", "height", "rotation"].every(key => Number.isFinite(placement[key])) &&
    placement.width > 0 && placement.height > 0;
}

function mergeVisual(base, override = {}) {
  return { ...base, ...override };
}

function visualForState(definition, health, maxHealth, destroyed) {
  const destructible = definition.destructible;
  if (!destructible) return { ...definition.visual };
  if (destroyed) return mergeVisual(definition.visual, destructible.destroyedVisual);
  const ratio = maxHealth > 0 ? health / maxHealth : 1;
  const stage = destructible.stages.find(candidate => ratio <= candidate.healthRatioBelow);
  return stage ? mergeVisual(definition.visual, stage.visual) : { ...definition.visual };
}

/** Creates and owns the Phaser/Matter representation of a saved room layout. */
export default class RoomEnvironmentRuntime {
  constructor(scene, room, {
    registry = createDefaultEnvironmentalObjectRegistry(),
    materialRegistry = createDefaultMaterialProfileRegistry(),
    roomState = null,
    onWarning = message => console.warn(message),
    random = Math.random,
  } = {}) {
    if (!scene || !scene.add || !scene.matter?.add?.gameObject) {
      throw new TypeError("RoomEnvironmentRuntime requires a Phaser scene with Matter support.");
    }
    if (!room || typeof room.id !== "string") {
      throw new TypeError("RoomEnvironmentRuntime requires a room definition.");
    }
    this.scene = scene;
    this.room = room;
    this.registry = registry;
    this.materialRegistry = materialRegistry;
    this.structuralDamageSystem = new EnvironmentalDamageSystem({ materialRegistry });
    this.clockNow = finite(scene?.time?.now, 0);
    this.roomState = roomState;
    this.onWarning = onWarning;
    this.objects = [];
    this.byPlacementId = new Map();
    this.debrisObjects = [];
    this.isDestroyed = false;
    this.reactionSystem = new EnvironmentalReactionSystem(this, { random });

    const placements = room.roomLayout?.placements ?? [];
    for (const placement of placements) this.createPlacement(placement);
  }

  readSavedState(placement, definition) {
    if (!definition.destructible) return null;
    const saved = this.roomState?.getEnvironmentalObjectState?.(placement.id);
    if (!saved || (saved.definitionId && saved.definitionId !== definition.id)) return null;
    const layers = definition.structure?.layers ?? [];
    const layerMaximums = layers.map(layer => layer.maxIntegrity);
    let layerHealth;

    if (Array.isArray(saved.layerHealth) && saved.layerHealth.length === layers.length &&
        saved.layerHealth.every(value => Number.isFinite(value) && value >= 0)) {
      layerHealth = saved.layerHealth.map((value, index) => Math.min(layerMaximums[index], value));
    } else {
      // H.14.4.11 and earlier room snapshots store only aggregate integrity.
      // Migrate by filling the outside layer first, preserving the old total HP.
      let remaining = Number.isFinite(saved.health)
        ? Math.max(0, Math.min(definition.structure.maxIntegrity, saved.health))
        : definition.structure.maxIntegrity;
      layerHealth = layerMaximums.map(maximum => {
        const value = Math.min(maximum, remaining);
        remaining -= value;
        return value;
      });
    }

    const maxHealth = definition.structure.maxIntegrity;
    const health = layerHealth.reduce((sum, value) => sum + value, 0);
    return {
      maxHealth,
      health,
      layerHealth,
      destroyed: Boolean(saved.destroyed || health <= 0),
    };
  }

  persistInstanceState(instance) {
    if (instance?.isTemporary || !instance.definition.destructible || !this.roomState?.setEnvironmentalObjectState) return;
    this.roomState.setEnvironmentalObjectState(instance.placement.id, {
      definitionId: instance.definition.id,
      health: instance.health,
      maxHealth: instance.maxHealth,
      layerHealth: [...instance.layerHealth],
      destroyed: instance.isDestroyed,
    });
  }

  restoreElementalEffects(placementId) {
    const saved = this.roomState?.getEnvironmentalObjectEffects?.(placementId) ?? {};
    const effects = {};
    if (saved.fire && Number.isFinite(saved.fire.remainingMs) && saved.fire.remainingMs > 0) {
      effects.fire = {
        expiresAt: this.clockNow + saved.fire.remainingMs,
        nextTickAt: this.clockNow + Math.max(0, finite(saved.fire.tickInMs, 1000)),
        nextSpreadAt: this.clockNow + Math.max(0, finite(saved.fire.spreadInMs, 1350)),
        intensity: Math.max(1, Math.min(3, Math.floor(finite(saved.fire.intensity, 1)))),
        sourcePower: Math.max(0.5, Math.min(2, finite(saved.fire.sourcePower, 1))),
        spreadTargets: Array.isArray(saved.fire.spreadTargets) ? saved.fire.spreadTargets.slice(0, 2) : [],
        chainId: typeof saved.fire.chainId === "string" ? saved.fire.chainId : `fire:${placementId}:restored`,
        chainSpreadCount: Math.max(0, Math.min(3, Math.floor(finite(saved.fire.chainSpreadCount, 0)))),
      };
    }
    if (saved.corrosion && Number.isFinite(saved.corrosion.remainingMs) && saved.corrosion.remainingMs > 0) {
      effects.corrosion = {
        expiresAt: this.clockNow + saved.corrosion.remainingMs,
        nextTickAt: this.clockNow + Math.max(0, finite(saved.corrosion.tickInMs, 1000)),
        intensity: Math.max(1, Math.min(3, Math.floor(finite(saved.corrosion.intensity, 1)))),
      };
    }
    const savedShockCooldownMs = finite(saved.shock?.chainCooldownRemainingMs, finite(saved.shock?.cooldownRemainingMs));
    if (saved.shock && Number.isFinite(saved.shock.remainingMs) &&
        (Number.isFinite(saved.shock.chainCooldownRemainingMs) || Number.isFinite(saved.shock.cooldownRemainingMs)) &&
        Math.max(saved.shock.remainingMs, savedShockCooldownMs) > 0) {
      effects.shock = {
        expiresAt: this.clockNow + Math.max(0, saved.shock.remainingMs),
        chainCooldownUntil: this.clockNow + Math.max(0, savedShockCooldownMs),
        chargePower: Math.max(0, finite(saved.shock.chargePower)),
        chargedAt: this.clockNow,
        lastChargeAt: this.clockNow,
      };
    }
    return effects;
  }

  persistElementalEffects(instance) {
    if (!instance || instance.isTemporary || !this.roomState?.setEnvironmentalObjectEffects) return;
    const now = this.clockNow;
    const source = instance.elementalEffects ?? {};
    const effects = {};
    if (source.fire && source.fire.expiresAt > now) {
      effects.fire = {
        remainingMs: source.fire.expiresAt - now,
        tickInMs: Math.max(0, source.fire.nextTickAt - now),
        spreadInMs: Math.max(0, source.fire.nextSpreadAt - now),
        intensity: source.fire.intensity,
        sourcePower: source.fire.sourcePower,
        spreadTargets: [...(source.fire.spreadTargets ?? [])].slice(0, 2),
        chainId: source.fire.chainId,
        chainSpreadCount: source.fire.chainSpreadCount ?? 0,
      };
    }
    if (source.corrosion && source.corrosion.expiresAt > now) {
      effects.corrosion = {
        remainingMs: source.corrosion.expiresAt - now,
        tickInMs: Math.max(0, source.corrosion.nextTickAt - now),
        intensity: source.corrosion.intensity,
      };
    }
    if (source.shock && Math.max(source.shock.expiresAt ?? 0, source.shock.chainCooldownUntil ?? source.shock.cooldownUntil ?? 0) > now) {
      effects.shock = {
        remainingMs: Math.max(0, source.shock.expiresAt - now),
        chainCooldownRemainingMs: Math.max(0, (source.shock.chainCooldownUntil ?? source.shock.cooldownUntil ?? 0) - now),
        chargePower: this.reactionSystem?.getCurrentChargePower?.(instance, now) ?? Math.max(0, finite(source.shock.chargePower)),
      };
    }
    this.roomState.setEnvironmentalObjectEffects(instance.placement.id, effects);
  }

  updateReactionMarker(instance) {
    if (!instance) return;
    const effects = instance.elementalEffects ?? {};
    const active = [];
    const now = this.clockNow;
    if (effects.fire?.expiresAt > now) active.push("FIRE");
    if (effects.shock?.expiresAt > now) {
      active.push(instance.definition.id === "water_pool" ? "ELECTRIFIED" : "ARC");
    }
    if (effects.corrosion?.expiresAt > now) active.push("ACID");

    const recentDamage = (instance.damageFeedbackEvents ?? []).filter(event => event.expiresAt > now);
    const showIntegrity = Boolean(instance.definition.destructible && (active.length || recentDamage.length));
    const lines = [];
    if (active.length) lines.push(active.join("  "));
    if (effects.shock?.expiresAt > now && instance.definition.reactions?.electrifiedHazard) {
      const chargePower = this.reactionSystem?.getCurrentChargePower?.(instance, now) ?? 0;
      const pulseDamage = this.reactionSystem?.getHazardDamage?.(instance) ?? instance.definition.reactions.electrifiedHazard.damage;
      lines.push(`CHARGE ${chargePower.toFixed(1)}  CONTACT ${pulseDamage.toFixed(1)}`);
    }
    if (showIntegrity) {
      lines.push(`HP ${Math.max(0, instance.health).toFixed(1)} / ${instance.maxHealth.toFixed(1)}`);
    }
    if (recentDamage.length) {
      const mostRecentByType = new Map();
      for (const event of recentDamage) mostRecentByType.set(event.type, event);
      lines.push([...mostRecentByType.values()]
        .slice(-3)
        .map(event => `${event.label} -${event.amount.toFixed(2)}`)
        .join("  "));
    }
    const markerText = lines.join("\n");
    const isVisible = markerText.length > 0;

    if (isVisible && !instance.reactionMarker && typeof this.scene.add.text === "function") {
      const marker = this.scene.add.text(
        instance.placement.x,
        instance.placement.y - instance.placement.height / 2 - (lines.length > 1 ? 20 : 12),
        markerText,
        {
          fontFamily: "Arial, sans-serif",
          fontSize: "10px",
          color: "#ffffff",
          backgroundColor: "#20242a",
          padding: { x: 4, y: 3 },
          align: "center",
        },
      );
      marker.setOrigin?.(0.5, 0.5);
      marker.setDepth?.((instance.definition.visual.depth ?? -1) + 10);
      instance.reactionMarker = marker;
    }
    if (instance.reactionMarker) {
      instance.reactionMarker.setText?.(markerText);
      instance.reactionMarker.setPosition?.(
        instance.placement.x,
        instance.placement.y - instance.placement.height / 2 - (lines.length > 1 ? 20 : 12),
      );
      instance.reactionMarker.setVisible?.(isVisible);
    }
  }

  recordDamageFeedback(instance, amount, damageType) {
    if (!instance || !Number.isFinite(amount) || amount <= 0) return;
    const type = String(damageType ?? "impact").toLowerCase();
    const labels = {
      fire: "FIRE",
      thermal: "FIRE",
      corrosive: "ACID",
      corrosion: "ACID",
      kinetic: "KINETIC",
      physical: "PHYSICAL",
      explosive: "EXPLOSIVE",
      laser: "LASER",
      energy: "ENERGY",
      electric: "SHOCK",
    };
    const events = (instance.damageFeedbackEvents ?? []).filter(event => event.expiresAt > this.clockNow);
    events.push({
      type,
      label: labels[type] ?? type.toUpperCase(),
      amount,
      expiresAt: this.clockNow + 1800,
    });
    instance.damageFeedbackEvents = events.slice(-6);
    this.updateReactionMarker(instance);
  }

  refreshElementalState(instance, { persist = true } = {}) {
    if (!instance) return;
    const effects = instance.elementalEffects ?? {};
    const electrified = Boolean(effects.shock && effects.shock.expiresAt > this.clockNow);
    instance.runtimeData.elementalEffects = Object.keys(effects).reduce((result, key) => {
      const effect = effects[key];
      if (effect && effect.expiresAt > this.clockNow) result[key] = {
        intensity: effect.intensity ?? 1,
        remainingMs: effect.expiresAt - this.clockNow,
      };
      return result;
    }, {});
    instance.runtimeData.isElectrified = electrified;
    const electricHazard = instance.definition.reactions?.electrifiedHazard;
    if (electrified && electricHazard) {
      instance.runtimeData.hazard = {
        kind: "electrical",
        damage: this.reactionSystem?.getHazardDamage?.(instance, electricHazard) ?? electricHazard.damage,
        baseDamage: electricHazard.damage,
        chargePower: this.reactionSystem?.getCurrentChargePower?.(instance) ?? 0,
        cooldownMs: electricHazard.cooldownMs,
        affects: [...electricHazard.affects],
        damageType: electricHazard.damageType ?? "electric",
      };
    } else {
      instance.runtimeData.hazard = instance.definition.hazard;
    }
    this.updateReactionMarker(instance);
    if (persist) this.persistElementalEffects(instance);
  }

  update(deltaMs) {
    if (this.isDestroyed || !Number.isFinite(deltaMs) || deltaMs <= 0) return;
    this.clockNow += deltaMs;
    this.reactionSystem?.update?.();
    for (const instance of this.objects) {
      if (!instance.damageFeedbackEvents?.length) continue;
      const remaining = instance.damageFeedbackEvents.filter(event => event.expiresAt > this.clockNow);
      if (remaining.length !== instance.damageFeedbackEvents.length) {
        instance.damageFeedbackEvents = remaining;
        this.updateReactionMarker(instance);
      }
    }
  }

  applyEnvironmentalPower(target, descriptor = {}) {
    return this.reactionSystem?.applyEnvironmentalPower?.(target, descriptor) ?? {
      applied: false,
      reason: "environmental-reaction-system-unavailable",
    };
  }

  canReactToImpact(target, context = {}) {
    return this.reactionSystem?.canReactToImpact?.(target, context) ?? false;
  }

  getReactiveObjectsAlongSegment(start, end, context = {}) {
    if (!start || !end || ![start.x, start.y, end.x, end.y].every(Number.isFinite)) return [];
    return this.objects.filter(instance => {
      if (!instance || instance.gameObject?.active === false || instance.isDestroyed || instance.runtimeData.blocksProjectiles) return false;
      if (!this.canReactToImpact(instance.gameObject, context)) return false;
      return segmentIntersectsEnvironmentalObject(start, end, instance);
    });
  }

  getExposedLayerIndex(instance) {
    if (!instance) return -1;
    if (!instance.definition.destructible) {
      return instance.definition.structure?.layers?.length ? 0 : -1;
    }
    return instance.layerHealth?.findIndex(value => value > 1e-9) ?? -1;
  }

  getExposedMaterial(instance) {
    const index = this.getExposedLayerIndex(instance);
    if (index < 0) return null;
    const layer = instance.definition.structure.layers[index];
    return this.materialRegistry.get(layer.materialId);
  }

  updateExposedLayer(instance) {
    const index = this.getExposedLayerIndex(instance);
    const layer = index >= 0 ? instance.definition.structure.layers[index] : null;
    instance.activeLayerIndex = index;
    instance.runtimeData.activeLayerIndex = index;
    instance.runtimeData.exposedMaterialId = layer?.materialId ?? null;
    instance.runtimeData.exposedMaterial = layer ? this.materialRegistry.get(layer.materialId) : null;
    return layer;
  }

  createPlacement(placement, { temporary = false } = {}) {
    if (!isValidPlacement(placement)) {
      this.onWarning(`Skipping invalid environmental placement in room "${this.room.id}".`);
      return null;
    }
    if (this.byPlacementId.has(placement.id)) {
      this.onWarning(`Skipping duplicate environmental placement "${placement.id}" in room "${this.room.id}".`);
      return null;
    }

    const definition = this.registry.get(placement.definitionId);
    if (!definition) {
      this.onWarning(`Unknown environmental object "${placement.definitionId}" in room "${this.room.id}"; placement was skipped.`);
      return null;
    }

    const isTemporary = temporary === true || placement.isTemporary === true;
    const saved = isTemporary ? null : this.readSavedState(placement, definition);
    const destructible = definition.destructible;
    const maxHealth = destructible ? definition.structure.maxIntegrity : null;
    const layerHealth = destructible
      ? (saved?.layerHealth ?? definition.structure.layers.map(layer => layer.maxIntegrity))
      : [];
    const health = destructible ? layerHealth.reduce((sum, value) => sum + value, 0) : null;
    const isDestroyed = Boolean(destructible && (saved?.destroyed || health <= 0));
    const visual = visualForState(definition, health, maxHealth, isDestroyed);
    const { x, y, width, height, rotation = 0 } = placement;
    const gameObject = visual.shape === "ellipse"
      ? this.scene.add.ellipse(x, y, width, height, visual.fillColor, visual.alpha)
      : this.scene.add.rectangle(x, y, width, height, visual.fillColor, visual.alpha);

    if (typeof gameObject.setStrokeStyle === "function" && visual.strokeWidth > 0) {
      gameObject.setStrokeStyle(visual.strokeWidth, visual.strokeColor, 1);
    }
    gameObject.setDepth?.(visual.depth);

    const collision = definition.collision;
    if (collision.mode !== "none" && !isDestroyed) {
      const bodyOptions = {
        isStatic: true,
        isSensor: collision.mode === "sensor",
        label: `environment:${definition.id}:${placement.id}`,
      };
      if (collision.shape === "circle") {
        bodyOptions.shape = {
          type: "circle",
          radius: Math.min(width, height) / 2,
        };
      } else if (collision.shape === "ellipse") {
        // Matter.js does not expose a native ellipse body. Approximate the
        // visible ellipse with a convex 32-vertex polygon so the entire oval
        // blocks movement/projectiles instead of only its inscribed circle.
        const sides = 32;
        bodyOptions.shape = {
          type: "fromVerts",
          verts: Array.from({ length: sides }, (_, index) => {
            const angle = (Math.PI * 2 * index) / sides;
            return {
              x: Math.cos(angle) * width / 2,
              y: Math.sin(angle) * height / 2,
            };
          }),
        };
      }
      this.scene.matter.add.gameObject(gameObject, bodyOptions);
      // Match the visual and Matter body after attachment (same rule as room walls).
      if (rotation !== 0) gameObject.setRotation(rotation);
    } else if (rotation !== 0) {
      gameObject.setRotation(rotation);
    }

    const runtimeData = {
      placementId: placement.id,
      definitionId: definition.id,
      category: definition.category,
      blocksMovement: isDestroyed ? false : collision.blocksMovement,
      blocksProjectiles: isDestroyed ? false : collision.blocksProjectiles,
      collisionMode: isDestroyed ? "none" : collision.mode,
      hazard: definition.hazard,
      destructible: Boolean(destructible),
      health,
      maxHealth,
      layerHealth: [...layerHealth],
      materialComposition: definition.structure.layers.map(layer => layer.materialId),
      activeLayerIndex: -1,
      exposedMaterialId: null,
      exposedMaterial: null,
      isDestroyed,
      isElectrified: false,
      elementalEffects: {},
      lastContactAt: new WeakMap(),
    };
    gameObject.environmentalObject = runtimeData;
    gameObject.environmentPlacementId = placement.id;

    const instance = {
      gameObject,
      placement,
      definition,
      runtimeData,
      health,
      maxHealth,
      layerHealth: [...layerHealth],
      activeLayerIndex: -1,
      isDestroyed,
      isTemporary,
      elementalEffects: isTemporary ? {} : this.restoreElementalEffects(placement.id),
      reactionMarker: null,
      identityMarker: null,
      damageFeedbackEvents: [],
    };
    this.updateExposedLayer(instance);
    const interactionLabel = definition.metadata?.interactionLabel;
    if (interactionLabel && typeof this.scene.add.text === "function") {
      const identityMarker = this.scene.add.text(x, y, interactionLabel, {
        fontFamily: "Arial, sans-serif",
        fontSize: "9px",
        fontStyle: "bold",
        color: definition.metadata?.interactionLabelColor ?? "#f4fbff",
        backgroundColor: definition.metadata?.interactionLabelBackground ?? "#24404f",
        padding: { x: 3, y: 1 },
      });
      identityMarker.setOrigin?.(0.5, 0.5);
      identityMarker.setDepth?.((definition.visual.depth ?? -1) + 5);
      instance.identityMarker = identityMarker;
    }
    this.objects.push(instance);
    this.byPlacementId.set(placement.id, instance);
    this.refreshElementalState(instance, { persist: false });
    return instance;
  }

  /** Adds a room-local developer object using the same runtime/material/reaction pipeline as authored objects. */
  createTemporaryPlacement(definitionId, x, y, { width = 64, height = 64, rotation = 0 } = {}) {
    if (this.isDestroyed || !this.registry.has(definitionId) || ![x, y, width, height, rotation].every(Number.isFinite) || width <= 0 || height <= 0) {
      return { ok: false, reason: "invalid-placement" };
    }
    const id = `test-object-${this.nextTemporaryId = (this.nextTemporaryId ?? 0) + 1}`;
    const instance = this.createPlacement({
      id,
      definitionId,
      x,
      y,
      width,
      height,
      rotation,
      isTemporary: true,
    }, { temporary: true });
    if (!instance) return { ok: false, reason: "placement-rejected" };
    return { ok: true, instance, placementId: id };
  }

  getTemporaryObjects() {
    return this.objects.filter(instance => instance?.isTemporary && instance.gameObject?.active !== false);
  }

  removeTemporaryObject(target) {
    const instance = typeof target === "string"
      ? this.byPlacementId.get(target)
      : (target?.isTemporary ? target : this.getInstance(target));
    if (!instance?.isTemporary) return false;
    instance.isDestroyed = true;
    instance.elementalEffects = {};
    instance.reactionMarker?.destroy?.();
    instance.identityMarker?.destroy?.();
    instance.gameObject?.destroy?.();
    this.byPlacementId.delete(instance.placement.id);
    this.objects = this.objects.filter(candidate => candidate !== instance);
    return true;
  }

  removeAllTemporaryObjects() {
    const temporary = this.getTemporaryObjects();
    temporary.forEach(instance => this.removeTemporaryObject(instance));
    return temporary.length;
  }

  canPlaceTemporaryObject(definitionId, x, y, width, height) {
    const definition = this.registry.get(definitionId);
    if (!definition || ![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return false;
    const padding = Math.max(width, height) / 2 + 5;
    if (!isPointInsideRoom(this.room, x, y, padding)) return false;
    const point = { x, y };
    const isSolid = definition.collision.mode === "solid" && definition.collision.blocksMovement;
    if (!isSolid) return true;
    return !this.objects.some(instance => {
      if (!instance || instance.isDestroyed || instance.gameObject?.active === false || !instance.runtimeData.blocksMovement) return false;
      return pointOverlapsEnvironmentalObject(point, padding, instance);
    });
  }

  getGameObjects() {
    return this.objects.map(instance => instance.gameObject).filter(object => object?.active !== false);
  }

  getInstance(target) {
    if (typeof target === "string") return this.byPlacementId.get(target) ?? null;
    if (!target) return null;
    const placementId = target.environmentPlacementId ?? target.environmentalObject?.placementId;
    return placementId ? (this.byPlacementId.get(placementId) ?? null) : null;
  }

  /** Active contact hazards that can affect a particular actor category. */
  getActiveHazards(targetKind = "enemy") {
    if (typeof targetKind !== "string" || !targetKind.trim()) return [];
    return this.objects.flatMap(instance => {
      const hazard = instance?.runtimeData?.hazard;
      if (!hazard || !Array.isArray(hazard.affects) || !hazard.affects.includes(targetKind)) return [];
      if (instance.isDestroyed || instance.runtimeData.isDestroyed || instance.gameObject?.active === false) return [];
      if (!Number.isFinite(hazard.damage) || hazard.damage <= 0) return [];
      return [{ instance, hazard }];
    });
  }

  /**
   * Signed clearance from the nearest active hazard's boundary. Negative values
   * mean the actor overlaps a hazard; padding represents the actor's radius.
   */
  getHazardClearanceAt(x, y, padding = 0, targetKind = "enemy") {
    if (![x, y, padding].every(Number.isFinite) || padding < 0) return -Infinity;
    const hazards = this.getActiveHazards(targetKind);
    if (!hazards.length) return Infinity;
    let nearest = Infinity;
    for (const { instance } of hazards) {
      const dx = x - instance.placement.x;
      const dy = y - instance.placement.y;
      const distance = Math.hypot(dx, dy);
      const support = getEnvironmentalObjectSupportRadius(instance, dx, dy);
      nearest = Math.min(nearest, distance - support - padding);
    }
    return nearest;
  }

  getHazardClearanceForInstanceAt(instance, x, y, padding = 0) {
    if (!instance?.placement || ![x, y, padding].every(Number.isFinite) || padding < 0) return -Infinity;
    const dx = x - instance.placement.x;
    const dy = y - instance.placement.y;
    const distance = Math.hypot(dx, dy);
    const support = getEnvironmentalObjectSupportRadius(instance, dx, dy);
    return distance - support - padding;
  }

  getHazardRiskAt(x, y, padding = 0, targetKind = "enemy") {
    if (![x, y, padding].every(Number.isFinite) || padding < 0) return 0;
    const point = { x, y };
    return this.getActiveHazards(targetKind).reduce((risk, { instance, hazard }) => (
      pointOverlapsEnvironmentalObject(point, padding, instance) ? risk + hazard.damage : risk
    ), 0);
  }

  isPositionSafeFromHazards(x, y, padding = 18, targetKind = "enemy", clearance = 0) {
    if (![x, y, padding, clearance].every(Number.isFinite) || padding < 0 || clearance < 0) return false;
    return this.getHazardClearanceAt(x, y, padding, targetKind) >= clearance;
  }

  getCoverInstances() {
    return this.objects.filter(instance => {
      const category = instance.definition.category;
      return instance.gameObject?.active !== false &&
        !instance.isDestroyed &&
        instance.runtimeData.blocksMovement &&
        instance.runtimeData.blocksProjectiles &&
        (category === "cover" || category === "wall");
    });
  }

  isCoverAvailable(placementId) {
    const instance = this.getInstance(placementId);
    return Boolean(instance && !instance.isDestroyed &&
      instance.gameObject?.active !== false &&
      instance.runtimeData.blocksMovement && instance.runtimeData.blocksProjectiles &&
      (instance.definition.category === "cover" || instance.definition.category === "wall"));
  }

  hasLineOfSight(start, end, { ignorePlacementId = null } = {}) {
    if (!start || !end || ![start.x, start.y, end.x, end.y].every(Number.isFinite)) return false;
    return !this.objects.some(instance => {
      if (instance.placement.id === ignorePlacementId || instance.gameObject?.active === false) return false;
      if (!instance.runtimeData.blocksProjectiles || instance.runtimeData.collisionMode === "none") return false;
      return segmentIntersectsEnvironmentalObject(start, end, instance);
    });
  }

  isPositionClear(x, y, padding = 18, { ignorePlacementId = null } = {}) {
    if (![x, y, padding].every(Number.isFinite) || padding < 0) return false;
    const point = { x, y };
    return !this.objects.some(instance => {
      if (instance.placement.id === ignorePlacementId || instance.gameObject?.active === false) return false;
      if (!instance.runtimeData.blocksMovement || instance.runtimeData.collisionMode === "none") return false;
      return pointOverlapsEnvironmentalObject(point, padding, instance);
    });
  }

  /** True when a player-sized actor can spawn without overlapping solid cover or a damaging player hazard. */
  isSafeSpawnPosition(x, y, padding = 18, targetKind = "player") {
    if (!this.isPositionClear(x, y, padding)) return false;
    return this.getHazardRiskAt(x, y, padding, targetKind) <= 0;
  }

  findCoverPosition(enemyPosition, playerPosition, { enemyRadius = 18, clearance = 16 } = {}) {
    if (!enemyPosition || !playerPosition) return null;
    const candidates = [];

    for (const instance of this.getCoverInstances()) {
      const center = { x: instance.placement.x, y: instance.placement.y };
      const dx = center.x - playerPosition.x;
      const dy = center.y - playerPosition.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 1) continue;
      const directionX = dx / distance;
      const directionY = dy / distance;
      const support = getEnvironmentalObjectSupportRadius(instance, directionX, directionY);
      const offset = support + enemyRadius + clearance;
      const hidePosition = {
        x: center.x + directionX * offset,
        y: center.y + directionY * offset,
      };

      if (!isPointInsideRoom(this.room, hidePosition.x, hidePosition.y, enemyRadius + 4)) continue;
      if (!this.isPositionClear(hidePosition.x, hidePosition.y, enemyRadius)) continue;
      if (!this.isPositionSafeFromHazards(hidePosition.x, hidePosition.y, enemyRadius, "enemy", 12)) continue;
      if (!segmentIntersectsEnvironmentalObject(playerPosition, hidePosition, instance)) continue;
      if (!this.hasLineOfSight(enemyPosition, hidePosition)) continue;

      candidates.push({
        placementId: instance.placement.id,
        instance,
        hidePosition,
        distanceFromEnemy: Math.hypot(hidePosition.x - enemyPosition.x, hidePosition.y - enemyPosition.y),
      });
    }

    candidates.sort((a, b) => a.distanceFromEnemy - b.distanceFromEnemy);
    return candidates[0] ?? null;
  }

  findPeekPosition(placementId, playerPosition, {
    fromPosition = null,
    enemyRadius = 18,
    clearance = 22,
  } = {}) {
    const instance = this.getInstance(placementId);
    if (!instance || !this.isCoverAvailable(placementId) || !playerPosition) return null;

    const center = { x: instance.placement.x, y: instance.placement.y };
    const towardEnemyX = center.x - playerPosition.x;
    const towardEnemyY = center.y - playerPosition.y;
    const baseAngle = Math.atan2(towardEnemyY, towardEnemyX);
    const offsets = [65, -65, 80, -80, 95, -95, 110, -110, 125, -125];
    const candidates = [];

    for (const offsetDegrees of offsets) {
      const angle = baseAngle + offsetDegrees * Math.PI / 180;
      const directionX = Math.cos(angle);
      const directionY = Math.sin(angle);
      const support = getEnvironmentalObjectSupportRadius(instance, directionX, directionY);
      const distance = support + enemyRadius + clearance;
      const position = {
        x: center.x + directionX * distance,
        y: center.y + directionY * distance,
      };

      if (!isPointInsideRoom(this.room, position.x, position.y, enemyRadius + 4)) continue;
      if (!this.isPositionClear(position.x, position.y, enemyRadius)) continue;
      if (!this.isPositionSafeFromHazards(position.x, position.y, enemyRadius, "enemy", 12)) continue;
      if (!this.hasLineOfSight(playerPosition, position)) continue;
      if (fromPosition && !this.hasLineOfSight(fromPosition, position)) continue;

      candidates.push({
        ...position,
        distanceFromStart: fromPosition
          ? Math.hypot(position.x - fromPosition.x, position.y - fromPosition.y)
          : 0,
      });
    }

    candidates.sort((a, b) => a.distanceFromStart - b.distanceFromStart);
    return candidates[0] ? { x: candidates[0].x, y: candidates[0].y } : null;
  }

  updateVisual(instance, destroyed = false) {
    const visual = visualForState(
      instance.definition,
      instance.health,
      instance.maxHealth,
      destroyed,
    );
    const object = instance.gameObject;
    object.setFillStyle?.(visual.fillColor, visual.alpha);
    if (visual.alpha !== undefined) object.setAlpha?.(visual.alpha);
    if (typeof object.setStrokeStyle === "function" && visual.strokeWidth > 0) {
      object.setStrokeStyle(visual.strokeWidth, visual.strokeColor, 1);
    }
    return visual;
  }

  spawnDebris(instance) {
    const settings = instance.definition.destructible?.debris;
    if (!settings?.count || typeof this.scene.add.rectangle !== "function") return;
    const { x, y } = instance.placement;
    const offsets = [
      [-0.32, -0.24], [0.28, -0.30], [-0.12, 0.34], [0.36, 0.18], [-0.38, 0.16], [0.02, -0.42], [0.16, 0.43], [-0.04, 0.08],
    ];
    for (let index = 0; index < settings.count; index++) {
      const [offsetX, offsetY] = offsets[index % offsets.length];
      const fragment = this.scene.add.rectangle(
        x + offsetX * instance.placement.width,
        y + offsetY * instance.placement.height,
        settings.size,
        settings.size * (index % 2 ? 0.65 : 1),
        settings.color,
        0.95,
      );
      fragment.setDepth?.(instance.definition.visual.depth + 1);
      this.debrisObjects.push(fragment);
      if (this.scene.tweens?.add) {
        this.scene.tweens.add({
          targets: fragment,
          x: fragment.x + offsetX * 28,
          y: fragment.y + offsetY * 28,
          alpha: 0,
          scaleX: 0.25,
          scaleY: 0.25,
          duration: settings.durationMs,
          onComplete: () => {
            fragment.destroy?.();
            this.debrisObjects = this.debrisObjects.filter(item => item !== fragment);
          },
        });
      }
    }
  }

  removeCollision(instance) {
    const object = instance.gameObject;
    if (typeof object.setSensor === "function") object.setSensor(true);
    else if (object.body) object.body.isSensor = true;
    if (object.body) object.body.isSensor = true;
    instance.runtimeData.blocksMovement = false;
    instance.runtimeData.blocksProjectiles = false;
    instance.runtimeData.collisionMode = "none";
    instance.runtimeData.hazard = null;
  }

  destroyInstance(instance) {
    if (instance.isDestroyed) return false;
    instance.health = 0;
    instance.layerHealth = instance.layerHealth.map(() => 0);
    instance.isDestroyed = true;
    instance.elementalEffects = {};
    instance.identityMarker?.setVisible?.(false);
    instance.runtimeData.health = 0;
    instance.runtimeData.layerHealth = [...instance.layerHealth];
    instance.runtimeData.isDestroyed = true;
    this.updateExposedLayer(instance);
    this.refreshElementalState(instance);
    this.removeCollision(instance);
    this.updateVisual(instance, true);
    this.spawnDebris(instance);
    this.persistInstanceState(instance);
    return true;
  }

  applyDamageToObject(target, context = {}) {
    const instance = this.getInstance(target);
    if (!instance || instance.isDestroyed || instance.gameObject.active === false) {
      return { applied: false, destroyed: Boolean(instance?.isDestroyed), health: instance?.health ?? null, damage: 0, reactions: [] };
    }
    const elementalReaction = context.skipElementalReactions
      ? { applied: false, reactions: [] }
      : this.reactionSystem?.applyImpact?.(instance, context) ?? { applied: false, reactions: [] };
    if (!instance.definition.destructible) {
      return {
        applied: false,
        destroyed: false,
        health: null,
        damage: 0,
        reactionApplied: elementalReaction.applied,
        reactions: elementalReaction.reactions,
        elementalReaction,
      };
    }
    const baseDamage = context.baseDamage;
    if (!Number.isFinite(baseDamage) || baseDamage <= 0) {
      return {
        applied: false,
        destroyed: false,
        health: instance.health,
        damage: 0,
        reactionApplied: elementalReaction.applied,
        reactions: elementalReaction.reactions,
        elementalReaction,
      };
    }

    const layerIndex = this.getExposedLayerIndex(instance);
    if (layerIndex < 0) {
      this.destroyInstance(instance);
      return { applied: false, destroyed: true, health: 0, damage: 0, reactionApplied: elementalReaction.applied, reactions: elementalReaction.reactions, elementalReaction };
    }
    const layer = instance.definition.structure.layers[layerIndex];
    const material = this.materialRegistry.get(layer.materialId);
    if (!material) {
      this.onWarning(`Environmental object "${instance.definition.id}" references unknown material "${layer.materialId}".`);
      return { applied: false, destroyed: false, health: instance.health, damage: 0, reason: "unknown-material", materialId: layer.materialId, reactionApplied: elementalReaction.applied, reactions: elementalReaction.reactions, elementalReaction };
    }

    const structuralResolution = this.structuralDamageSystem.calculate(
      context,
      material,
      layer,
      instance.definition.destructible,
    );
    if (!structuralResolution.applied) {
      return {
        applied: false,
        destroyed: false,
        health: instance.health,
        maxHealth: instance.maxHealth,
        damage: 0,
        layerIndex,
        materialId: material.id,
        structuralResolution,
        reason: structuralResolution.reason,
        reactionApplied: elementalReaction.applied,
        reactions: elementalReaction.reactions,
        elementalReaction,
      };
    }

    const previousHealth = instance.health;
    const previousLayerHealth = instance.layerHealth[layerIndex];
    const damage = Math.min(previousLayerHealth, structuralResolution.damage);
    instance.layerHealth[layerIndex] = Math.max(0, previousLayerHealth - damage);
    instance.health = instance.layerHealth.reduce((sum, value) => sum + value, 0);
    instance.runtimeData.health = instance.health;
    instance.runtimeData.layerHealth = [...instance.layerHealth];
    this.updateExposedLayer(instance);

    const destroyed = instance.health <= 1e-9;
    if (destroyed) {
      this.destroyInstance(instance);
    } else {
      this.updateVisual(instance, false);
      this.persistInstanceState(instance);
    }
    const feedbackType = context.type ?? structuralResolution.components?.[0]?.damageType ?? "impact";
    this.recordDamageFeedback(instance, damage, feedbackType);
    return {
      applied: damage > 0,
      destroyed,
      damage,
      previousHealth,
      health: instance.health,
      maxHealth: instance.maxHealth,
      layerIndex,
      materialId: material.id,
      layerHealth: [...instance.layerHealth],
      exposedMaterialId: instance.runtimeData.exposedMaterialId,
      structuralResolution,
      reactionApplied: elementalReaction.applied,
      reactions: elementalReaction.reactions,
      elementalReaction,
    };
  }

  destroy() {
    if (this.isDestroyed) return;
    this.isDestroyed = true;
    for (const instance of this.objects) {
      const gameObject = instance.gameObject;
      this.persistElementalEffects(instance);
      instance.reactionMarker?.destroy?.();
      instance.identityMarker?.destroy?.();
      if (gameObject?.active !== false) gameObject?.destroy?.();
    }
    for (const fragment of this.debrisObjects) fragment?.destroy?.();
    this.debrisObjects = [];
    this.objects = [];
    this.byPlacementId.clear();
  }
}
