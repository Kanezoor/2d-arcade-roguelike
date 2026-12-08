import EnvironmentalPowerSystem from "./EnvironmentalPowerSystem.js";
const FIRE = Object.freeze({
  durationMs: 6000,
  tickIntervalMs: 1000,
  baseTickDamage: 2.2,
  spreadIntervalMs: 1350,
  spreadRadius: 128,
  spreadChance: 0.38,
  maxSpreadTargets: 2,
  maxSpreadPerUpdate: 3,
  maxSpreadPerChain: 3,
  maximumStacks: 3,
  repeatedSourceCooldownMs: 350,
});

const CORROSION = Object.freeze({
  durationMs: 6000,
  tickIntervalMs: 1000,
  baseTickDamage: 3.8,
  maximumStacks: 3,
  repeatedSourceCooldownMs: 350,
});

const SHOCK = Object.freeze({
  // Repeated charge inputs build power while the surface remains electrified.
  durationMs: 1400,
  chargeHalfLifeMs: 2600,
  minimumChargeIntervalMs: 120,
  chainCooldownMs: 2600,
  chainRadius: 165,
  maxSecondaryTargets: 2,
  chainPowerTransferRatio: 0.5,
  repeatedSourceCooldownMs: 350,
  defaultStatusEnvironmentalChance: 0.30,
  defaultStatusPowerRatio: 0.35,
});

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));

function getWeapon(context = {}) {
  return context.weapon ?? context.source?.weapon ?? context.source?.projectile?.weapon ??
    context.source?.owner?.activeWeapon ?? context.source?.projectile?.owner?.activeWeapon ?? null;
}

function getStatusEffects(context = {}) {
  const weapon = getWeapon(context);
  const candidates = context.statusEffects ?? context.source?.statusEffects ??
    context.source?.projectile?.statusEffects ?? weapon?.getEffectiveStatusEffects?.() ?? weapon?.statusEffects ?? [];
  if (!Array.isArray(candidates)) return candidates ? [candidates] : [];
  return candidates;
}

function getDamageTypes(context = {}) {
  const components = context.damageResolution?.components;
  const types = Array.isArray(components) ? components.map(item => item?.damageType ?? item?.componentType).filter(Boolean) : [];
  if (Array.isArray(context.damageComponents)) {
    types.push(...context.damageComponents.map(item => item?.type ?? item?.damageType ?? item?.componentType).filter(Boolean));
  }
  if (typeof context.type === "string") types.push(context.type);
  return new Set(types.map(value => String(value).toLowerCase()));
}

function findEffect(effects, id) {
  return effects.find(effect => (typeof effect === "string" ? effect : effect?.id)?.toLowerCase() === id) ?? null;
}

/**
 * Room-local, bounded elemental reactions for environmental objects.
 * It reuses the room runtime's structural damage and persistence paths; it does
 * not introduce a second health system.
 */
export default class EnvironmentalReactionSystem {
  constructor(roomRuntime, { random = Math.random } = {}) {
    if (!roomRuntime) throw new TypeError("EnvironmentalReactionSystem requires a room runtime.");
    this.runtime = roomRuntime;
    this.random = random;
    this.fireChainCounts = new Map();
    this.powerSystem = EnvironmentalPowerSystem;
  }

  getMaterial(instance) {
    const layerIndex = this.runtime.getExposedLayerIndex(instance);
    if (layerIndex < 0) return null;
    const layer = instance.definition.structure.layers[layerIndex];
    return this.runtime.materialRegistry.get(layer.materialId);
  }

  getReactionPotential(target, context = {}) {
    const instance = this.runtime.getInstance(target);
    if (!instance || instance.isDestroyed || instance.gameObject?.active === false) return [];
    const material = this.getMaterial(instance);
    if (!material) return [];
    const types = getDamageTypes(context);
    const statusEffects = getStatusEffects(context);
    const burn = findEffect(statusEffects, "burn");
    const corrosion = findEffect(statusEffects, "corrosion");
    const shock = findEffect(statusEffects, "shock");
    const reactions = [];
    if ((types.has("fire") || types.has("thermal") || burn) && material.traits.flammability >= 0.3 && instance.definition.destructible) {
      reactions.push("fire");
    }
    if ((types.has("corrosive") || types.has("corrosion") || corrosion) &&
        material.traits.corrosionResistance < 0.98 && instance.definition.destructible) {
      reactions.push("corrosion");
    }
    const environmentalElectricPower = this.powerSystem.resolve("electric", context);
    if ((types.has("electric") || shock || environmentalElectricPower.power > 0) &&
        material.traits.conductivity >= 0.55 && material.traits.electricalResistance <= 0.45) {
      reactions.push("shock");
    }
    return reactions;
  }

  canReactToImpact(target, context = {}) {
    return this.getReactionPotential(target, context).length > 0;
  }

  applyImpact(instance, context = {}) {
    const reactionTypes = this.getReactionPotential(instance?.gameObject, context);
    if (!reactionTypes.length) return { applied: false, reactions: [] };
    const statusEffects = getStatusEffects(context);
    const result = { applied: false, reactions: [], fire: null, corrosion: null, shock: null };
    const directTypes = getDamageTypes(context);

    if (reactionTypes.includes("fire")) {
      const spec = findEffect(statusEffects, "burn");
      const direct = directTypes.has("fire") || directTypes.has("thermal");
      if (this.shouldApplySourceReaction(
        instance,
        context,
        "fire",
        direct ? 1 : (spec?.chance ?? 1),
        FIRE.repeatedSourceCooldownMs,
      )) {
        result.fire = this.ignite(instance, {
          stacks: spec && typeof spec === "object" ? spec.stacks : 1,
          durationMs: spec && typeof spec === "object" ? spec.durationMs : FIRE.durationMs,
          sourcePower: finite(context.environmentalReactionPower, 1),
        });
        if (result.fire.applied) result.reactions.push("fire");
      }
    }

    if (reactionTypes.includes("corrosion")) {
      const spec = findEffect(statusEffects, "corrosion");
      const direct = directTypes.has("corrosive") || directTypes.has("corrosion");
      if (this.shouldApplySourceReaction(
        instance,
        context,
        "corrosion",
        direct ? 1 : (spec?.chance ?? 1),
        CORROSION.repeatedSourceCooldownMs,
      )) {
        result.corrosion = this.corrodify(instance, {
          stacks: spec && typeof spec === "object" ? spec.stacks : 1,
          durationMs: spec && typeof spec === "object" ? spec.durationMs : CORROSION.durationMs,
        });
        if (result.corrosion.applied) result.reactions.push("corrosion");
      }
    }

    if (reactionTypes.includes("shock")) {
      const spec = findEffect(statusEffects, "shock");
      const direct = directTypes.has("electric");
      const environmentalPower = this.powerSystem.resolve("electric", context);
      const passiveOnly = environmentalPower.sourceKind === "passive-source" && !spec;
      const environmentalChance = direct || passiveOnly
        ? 1
        : (Number.isFinite(spec?.environmentalChance)
          ? spec.environmentalChance
          : (Number.isFinite(spec?.chance) ? spec.chance : SHOCK.defaultStatusEnvironmentalChance));
      if (this.shouldApplySourceReaction(
        instance,
        context,
        "shock",
        environmentalChance,
        SHOCK.repeatedSourceCooldownMs,
      )) {
        result.shock = this.electrify(instance, {
          allowChain: true,
          power: environmentalPower.power,
          transferMultiplier: environmentalPower.transferMultiplier,
          sourceKind: environmentalPower.sourceKind,
        });
        result.shock.powerResolution = environmentalPower;
        if (result.shock.applied) result.reactions.push("shock");
      }
    }

    result.applied = result.reactions.length > 0;
    if (result.applied) this.runtime.refreshElementalState(instance);
    return result;
  }

  rollChance(rawChance) {
    const chance = clamp(finite(rawChance, 1), 0, 1);
    return chance >= 1 || (chance > 0 && this.random() < chance);
  }

  shouldApplySourceReaction(instance, context, effectId, chance, cooldownMs) {
    const source = context?.source;
    if (source && (typeof source === "object" || typeof source === "function")) {
      instance.reactionProcTimesBySource = instance.reactionProcTimesBySource ?? new WeakMap();
      let sourceTimes = instance.reactionProcTimesBySource.get(source);
      if (!sourceTimes) {
        sourceTimes = new Map();
        instance.reactionProcTimesBySource.set(source, sourceTimes);
      }
      const now = this.runtime.clockNow;
      const lastAppliedAt = sourceTimes.get(effectId);
      if (Number.isFinite(lastAppliedAt) && now - lastAppliedAt < cooldownMs) return false;
      // Record attempts as well as successes, matching ordinary weapon proc cadence.
      sourceTimes.set(effectId, now);
    }
    return this.rollChance(chance);
  }

  ignite(instance, { stacks = 1, durationMs = FIRE.durationMs, sourcePower = 1, isSpread = false, chainId = null, chainSpreadCount = 0 } = {}) {
    if (!instance || instance.isDestroyed || !instance.definition.destructible) {
      return { applied: false, reason: "not-flammable-structure" };
    }
    const material = this.getMaterial(instance);
    const flammability = finite(material?.traits?.flammability);
    if (flammability < 0.3) return { applied: false, reason: "material-not-flammable" };

    const now = this.runtime.clockNow;
    const existing = instance.elementalEffects?.fire;
    const intensity = Math.min(FIRE.maximumStacks, Math.max(1, finite(existing?.intensity)) + Math.max(1, Math.floor(finite(stacks, 1))));
    const resolvedChainId = existing?.chainId ?? chainId ?? `fire:${instance.placement.id}:${Math.floor(now)}`;
    const savedChainCount = Math.max(0, Math.floor(finite(existing?.chainSpreadCount, chainSpreadCount)));
    this.fireChainCounts.set(resolvedChainId, Math.max(this.fireChainCounts.get(resolvedChainId) ?? 0, savedChainCount));
    instance.elementalEffects = instance.elementalEffects ?? {};
    instance.elementalEffects.fire = {
      expiresAt: Math.max(existing?.expiresAt ?? 0, now + Math.max(1000, finite(durationMs, FIRE.durationMs))),
      nextTickAt: existing?.nextTickAt ?? now + FIRE.tickIntervalMs,
      nextSpreadAt: existing?.nextSpreadAt ?? now + FIRE.spreadIntervalMs,
      intensity: Math.min(FIRE.maximumStacks, existing ? intensity : Math.max(1, Math.floor(finite(stacks, 1)))),
      sourcePower: clamp(finite(sourcePower, 1), 0.5, 2),
      spreadTargets: Array.isArray(existing?.spreadTargets) ? [...existing.spreadTargets] : [],
      chainId: resolvedChainId,
      chainSpreadCount: this.fireChainCounts.get(resolvedChainId) ?? 0,
    };
    if (!isSpread) instance.lastIgnitedAt = now;
    this.runtime.refreshElementalState(instance);
    return { applied: true, intensity: instance.elementalEffects.fire.intensity, spread: isSpread };
  }

  corrodify(instance, { stacks = 1, durationMs = CORROSION.durationMs } = {}) {
    if (!instance || instance.isDestroyed || !instance.definition.destructible) {
      return { applied: false, reason: "not-corrodible-structure" };
    }
    const material = this.getMaterial(instance);
    const resistance = finite(material?.traits?.corrosionResistance, 1);
    if (resistance >= 0.98) return { applied: false, reason: "corrosion-immune-material" };

    const now = this.runtime.clockNow;
    const existing = instance.elementalEffects?.corrosion;
    const intensity = Math.min(CORROSION.maximumStacks,
      Math.max(0, Math.floor(finite(existing?.intensity))) + Math.max(1, Math.floor(finite(stacks, 1))));
    instance.elementalEffects = instance.elementalEffects ?? {};
    instance.elementalEffects.corrosion = {
      expiresAt: Math.max(existing?.expiresAt ?? 0, now + Math.max(1000, finite(durationMs, CORROSION.durationMs))),
      nextTickAt: existing?.nextTickAt ?? now + CORROSION.tickIntervalMs,
      intensity,
    };
    this.runtime.refreshElementalState(instance);
    return { applied: true, intensity };
  }

  isConductive(instance) {
    const material = this.getMaterial(instance);
    return Boolean(material && material.traits.conductivity >= 0.55 && material.traits.electricalResistance <= 0.45);
  }

  getCurrentChargePower(instance, now = this.runtime.clockNow) {
    const shock = instance?.elementalEffects?.shock;
    if (!shock) return 0;
    const chargedAt = Number.isFinite(shock.chargedAt) ? shock.chargedAt : now;
    return this.powerSystem.decayPower(
      shock.chargePower,
      Math.max(0, now - chargedAt),
      SHOCK.chargeHalfLifeMs,
    );
  }

  getHazardDamage(instance, hazardDefinition = instance?.definition?.reactions?.electrifiedHazard) {
    if (!hazardDefinition) return 0;
    const chargePower = this.getCurrentChargePower(instance);
    return this.powerSystem.calculateHazardDamage(
      hazardDefinition.damage,
      chargePower,
      hazardDefinition.damagePerPower ?? 0.2,
    );
  }

  electrify(instance, {
    allowChain = false,
    power = 0,
    transferMultiplier = 1,
    durationMs = SHOCK.durationMs,
    sourceKind = "weapon-or-passive",
  } = {}) {
    if (!instance || instance.isDestroyed || !this.isConductive(instance)) {
      return { applied: false, reason: "material-not-conductive", chainedTargets: [], addedCharge: 0 };
    }
    const now = this.runtime.clockNow;
    const material = this.getMaterial(instance);
    const transferEfficiency = this.powerSystem.getMaterialTransferEfficiency(
      material,
      "electric",
      transferMultiplier,
    );
    const incomingPower = Math.max(0, finite(power)) * transferEfficiency;
    if (incomingPower <= 0) {
      return { applied: false, reason: "no-electrical-power", chainedTargets: [], addedCharge: 0 };
    }

    const existing = instance.elementalEffects?.shock;
    const currentCharge = this.getCurrentChargePower(instance, now);
    if (existing && Number.isFinite(existing.lastChargeAt) &&
        now - existing.lastChargeAt < SHOCK.minimumChargeIntervalMs) {
      return { applied: false, reason: "charge-input-cooldown", chainedTargets: [], addedCharge: 0, chargePower: currentCharge };
    }

    const chargePower = currentCharge + incomingPower;
    const chainCooldownUntil = Number.isFinite(existing?.chainCooldownUntil)
      ? existing.chainCooldownUntil
      : Number.isFinite(existing?.cooldownUntil) ? existing.cooldownUntil : 0;
    const shouldChain = allowChain && now >= chainCooldownUntil;
    instance.elementalEffects = instance.elementalEffects ?? {};
    instance.elementalEffects.shock = {
      expiresAt: now + Math.max(250, finite(durationMs, SHOCK.durationMs)),
      chainCooldownUntil: shouldChain ? now + SHOCK.chainCooldownMs : chainCooldownUntil,
      chargePower,
      chargedAt: now,
      lastChargeAt: now,
      sourceKind: sourceKind ?? existing?.sourceKind ?? "weapon-or-passive",
    };
    this.runtime.refreshElementalState(instance);

    const chainedTargets = [];
    if (shouldChain) {
      const origin = instance.placement;
      const candidates = this.runtime.objects
        .filter(candidate => candidate !== instance && !candidate.isDestroyed && candidate.gameObject?.active !== false && this.isConductive(candidate))
        .map(candidate => ({
          instance: candidate,
          distance: Math.hypot(candidate.placement.x - origin.x, candidate.placement.y - origin.y),
        }))
        .filter(candidate => candidate.distance <= SHOCK.chainRadius)
        .sort((a, b) => a.distance - b.distance);

      for (const candidate of candidates) {
        if (chainedTargets.length >= SHOCK.maxSecondaryTargets) break;
        const secondary = this.electrify(candidate.instance, {
          allowChain: false,
          power: incomingPower * SHOCK.chainPowerTransferRatio,
          durationMs,
        });
        if (secondary.applied) chainedTargets.push(candidate.instance.placement.id);
      }
    }
    return {
      applied: true,
      chainedTargets,
      addedCharge: incomingPower,
      chargePower,
      hazardDamage: this.getHazardDamage(instance),
      transferEfficiency,
    };
  }

  /**
   * Public deterministic entry point for passive/environmental power sources.
   * Shoulder equipment, future auras or room devices can charge an object
   * without pretending to be a weapon hit or rolling an on-hit proc chance.
   */
  applyEnvironmentalPower(target, descriptor = {}) {
    const instance = this.runtime.getInstance(target);
    if (!instance || instance.isDestroyed) return { applied: false, reason: "invalid-target" };
    const element = String(descriptor.element ?? "").trim().toLowerCase();
    if (element === "electric" || element === "shock") {
      const resolution = this.powerSystem.resolve("electric", {
        source: descriptor.source ?? null,
        environmentalPowerSources: [{
          element: "electric",
          power: Math.max(0, finite(descriptor.power)),
          powerMultiplier: Math.max(0, finite(descriptor.powerMultiplier, 1)),
          transferMultiplier: Math.max(0, finite(descriptor.transferMultiplier, 1)),
          sourceId: descriptor.sourceId ?? "passive-environmental-source",
        }],
      });
      const result = this.electrify(instance, {
        allowChain: descriptor.allowChain !== false,
        power: resolution.power,
        transferMultiplier: resolution.transferMultiplier,
        durationMs: descriptor.durationMs ?? SHOCK.durationMs,
        sourceKind: descriptor.sourceKind ?? "passive-source",
      });
      result.powerResolution = resolution;
      if (result.applied) this.runtime.refreshElementalState(instance);
      return result;
    }
    return { applied: false, reason: "unsupported-environmental-power-element", element };
  }

  update() {
    const now = this.runtime.clockNow;
    let spreadBudget = FIRE.maxSpreadPerUpdate;
    for (const instance of this.runtime.objects) {
      if (instance.gameObject?.active === false || instance.isDestroyed) continue;
      const effects = instance.elementalEffects ?? {};
      let changed = false;

      if (effects.fire) {
        const fire = effects.fire;
        const material = this.getMaterial(instance);
        const flammability = finite(material?.traits?.flammability);
        if (now >= fire.expiresAt || flammability < 0.3) {
          delete effects.fire;
          changed = true;
        } else {
          let ticks = 0;
          while (now >= fire.nextTickAt && fire.nextTickAt <= fire.expiresAt && ticks < 4 && !instance.isDestroyed) {
            const baseDamage = FIRE.baseTickDamage * flammability * fire.intensity * fire.sourcePower;
            this.runtime.applyDamageToObject(instance.gameObject, {
              baseDamage,
              type: "fire",
              structuralPenetrationMultiplier: 1,
              preResolvedStructuralDamage: true,
              skipElementalReactions: true,
            });
            fire.nextTickAt += FIRE.tickIntervalMs;
            ticks++;
            changed = true;
          }
          if (ticks >= 4 && now >= fire.nextTickAt) fire.nextTickAt = now + FIRE.tickIntervalMs;

          const chainSpreadCount = this.fireChainCounts.get(fire.chainId) ?? fire.chainSpreadCount ?? 0;
          if (!instance.isDestroyed && spreadBudget > 0 && chainSpreadCount < FIRE.maxSpreadPerChain &&
              fire.spreadTargets.length < FIRE.maxSpreadTargets && now >= fire.nextSpreadAt) {
            fire.nextSpreadAt = now + FIRE.spreadIntervalMs;
            const candidates = this.runtime.objects
              .filter(candidate => candidate !== instance && !candidate.isDestroyed && candidate.gameObject?.active !== false &&
                !fire.spreadTargets.includes(candidate.placement.id) && !candidate.elementalEffects?.fire)
              .map(candidate => ({
                instance: candidate,
                distance: Math.hypot(candidate.placement.x - instance.placement.x, candidate.placement.y - instance.placement.y),
              }))
              .filter(candidate => candidate.distance <= FIRE.spreadRadius)
              .sort((a, b) => a.distance - b.distance);

            for (const candidate of candidates) {
              const targetMaterial = this.getMaterial(candidate.instance);
              const targetFlammability = finite(targetMaterial?.traits?.flammability);
              if (targetFlammability < 0.45) continue;
              const chance = Math.min(0.72, FIRE.spreadChance * (0.55 + targetFlammability * 0.55));
              if (!this.rollChance(chance)) continue;
              const ignition = this.ignite(candidate.instance, {
                stacks: 1,
                sourcePower: fire.sourcePower,
                isSpread: true,
                chainId: fire.chainId,
                chainSpreadCount: chainSpreadCount + 1,
              });
              if (!ignition.applied) continue;
              fire.spreadTargets.push(candidate.instance.placement.id);
              const nextChainCount = chainSpreadCount + 1;
              this.fireChainCounts.set(fire.chainId, nextChainCount);
              for (const member of this.runtime.objects) {
                const memberFire = member.elementalEffects?.fire;
                if (memberFire?.chainId !== fire.chainId) continue;
                memberFire.chainSpreadCount = nextChainCount;
                this.runtime.refreshElementalState(member);
              }
              spreadBudget--;
              changed = true;
              break;
            }
          }
          if (instance.isDestroyed) {
            delete effects.fire;
            changed = true;
          }
        }
      }

      if (!instance.isDestroyed && effects.corrosion) {
        const corrosion = effects.corrosion;
        const material = this.getMaterial(instance);
        const resistance = finite(material?.traits?.corrosionResistance, 1);
        if (now >= corrosion.expiresAt || resistance >= 0.98) {
          delete effects.corrosion;
          changed = true;
        } else {
          let ticks = 0;
          while (now >= corrosion.nextTickAt && corrosion.nextTickAt <= corrosion.expiresAt && ticks < 4 && !instance.isDestroyed) {
            const susceptibility = clamp(1 - resistance, 0, 1);
            const baseDamage = CORROSION.baseTickDamage * susceptibility * corrosion.intensity;
            if (baseDamage > 0) {
              this.runtime.applyDamageToObject(instance.gameObject, {
                baseDamage,
                type: "corrosive",
                preResolvedStructuralDamage: true,
                skipElementalReactions: true,
              });
            }
            corrosion.nextTickAt += CORROSION.tickIntervalMs;
            ticks++;
            changed = true;
          }
          if (ticks >= 4 && now >= corrosion.nextTickAt) corrosion.nextTickAt = now + CORROSION.tickIntervalMs;
          if (instance.isDestroyed) {
            delete effects.corrosion;
            changed = true;
          }
        }
      }

      if (effects.shock) {
        if (now >= effects.shock.expiresAt && instance.runtimeData.isElectrified) {
          // Stop the hazard/visual when active charge expires.
          changed = true;
        }
        const chainCooldownUntil = effects.shock.chainCooldownUntil ?? effects.shock.cooldownUntil ?? 0;
        if (now >= Math.max(effects.shock.expiresAt, chainCooldownUntil)) {
          delete effects.shock;
          changed = true;
        } else if (now < effects.shock.expiresAt && instance.definition.reactions?.electrifiedHazard) {
          // Charge decays continuously; keep the live contact damage and label
          // synchronized without extending the effect or resetting its decay.
          this.runtime.refreshElementalState(instance, { persist: false });
        }
      }

      if (changed) this.runtime.refreshElementalState(instance);
    }
  }
}

export const ENVIRONMENTAL_REACTION_DEFAULTS = Object.freeze({
  fire: FIRE,
  corrosion: CORROSION,
  shock: SHOCK,
  power: Object.freeze({ chargeHalfLifeMs: SHOCK.chargeHalfLifeMs, hazardDamagePerPower: 0.2 }),
});
