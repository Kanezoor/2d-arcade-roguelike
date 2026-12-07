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
  // Long enough to read the water's electrified state and test the hazard,
  // while still remaining a short-lived area denial effect.
  durationMs: 1400,
  cooldownMs: 2600,
  chainRadius: 165,
  maxSecondaryTargets: 2,
  repeatedSourceCooldownMs: 350,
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
    if ((types.has("electric") || shock) && material.traits.conductivity >= 0.55 && material.traits.electricalResistance <= 0.45) {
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
      if (this.shouldApplySourceReaction(
        instance,
        context,
        "shock",
        direct ? 1 : (spec?.chance ?? 1),
        SHOCK.repeatedSourceCooldownMs,
      )) {
        result.shock = this.electrify(instance, { allowChain: true });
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

  electrify(instance, { allowChain = false } = {}) {
    if (!instance || instance.isDestroyed || !this.isConductive(instance)) {
      return { applied: false, reason: "material-not-conductive", chainedTargets: [] };
    }
    const now = this.runtime.clockNow;
    const existing = instance.elementalEffects?.shock;
    if (existing && existing.cooldownUntil > now) {
      return { applied: false, reason: "shock-cooldown", chainedTargets: [] };
    }
    instance.elementalEffects = instance.elementalEffects ?? {};
    instance.elementalEffects.shock = {
      expiresAt: now + SHOCK.durationMs,
      cooldownUntil: now + SHOCK.cooldownMs,
    };
    this.runtime.refreshElementalState(instance);

    const chainedTargets = [];
    if (allowChain) {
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
        const secondary = this.electrify(candidate.instance, { allowChain: false });
        if (secondary.applied) chainedTargets.push(candidate.instance.placement.id);
      }
    }
    return { applied: true, chainedTargets };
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

      if (effects.shock && now >= effects.shock.expiresAt && instance.runtimeData.isElectrified) {
        // Stop the hazard/visual when the charge expires, but retain the state
        // until its longer anti-retrigger cooldown has elapsed.
        changed = true;
      }
      if (effects.shock && now >= effects.shock.cooldownUntil) {
        delete effects.shock;
        changed = true;
      }

      if (changed) this.runtime.refreshElementalState(instance);
    }
  }
}

export const ENVIRONMENTAL_REACTION_DEFAULTS = Object.freeze({
  fire: FIRE,
  corrosion: CORROSION,
  shock: SHOCK,
});
