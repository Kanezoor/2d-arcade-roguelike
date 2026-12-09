import DamageContext from "../DamageContext.js";
import DamageSystem from "../DamageSystem.js";
import { statusEffectRegistry } from "./StatusEffectRegistry.js";
import { statusEffectInteractionRegistry } from "./StatusEffectInteractionRegistry.js";

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function normalizeSpec(spec) {
  if (typeof spec === "string") return { id: spec.trim().toLowerCase() };
  if (!spec || typeof spec !== "object" || typeof spec.id !== "string") return null;
  return { ...spec, id: spec.id.trim().toLowerCase() };
}

function getPosition(target) {
  const object = target?.sprite ?? target;
  return Number.isFinite(object?.x) && Number.isFinite(object?.y)
    ? { x: object.x, y: object.y }
    : null;
}

function isAliveTarget(target) {
  if (!target || typeof target.takeDamage !== "function") return false;
  if (target.isDead || target.active === false || target.isDepleted) return false;
  if (target.sprite && target.sprite.active === false) return false;
  if (Number.isFinite(target.health) && target.health <= 0) return false;
  return true;
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value == null) return [];
  return [value];
}

/**
 * Scene-level status runtime. Statuses are target-owned runtime state, tick
 * through DamageSystem, and never maintain a second health/damage pipeline.
 */
export default class StatusEffectSystem {
  constructor(scene, {
    registry = statusEffectRegistry,
    interactionRegistry = statusEffectInteractionRegistry,
    random = Math.random,
  } = {}) {
    if (!scene) throw new TypeError("StatusEffectSystem requires a scene.");
    this.scene = scene;
    this.registry = registry;
    this.interactionRegistry = interactionRegistry;
    this.random = random;
    this.targets = new Map();
    this.clockNow = finite(scene?.time?.now, 0);
    this.maxCatchUpTicksPerEffect = 5;
  }

  // Use simulation time rather than raw Scene.time so DoTs and stuns pause
  // whenever GameScene pauses combat for inventory/level-up/room transitions.
  now() {
    return this.clockNow;
  }

  getTargetEffects(target, { create = false } = {}) {
    if (!target) return null;
    let effects = this.targets.get(target);
    if (!effects && create) {
      effects = target.activeStatusEffects instanceof Map ? target.activeStatusEffects : new Map();
      target.activeStatusEffects = effects;
      this.targets.set(target, effects);
    }
    return effects ?? null;
  }

  getStatusDefense(target) {
    const config = target?.statusEffectConfig ?? {};
    const defense = target?.damageDefense ?? target?.defenseProfile ?? {};
    return {
      enabled: config.enabled !== false,
      acceptedIds: config.acceptedIds ?? null,
      immunities: [
        ...asArray(config.immunities),
        ...asArray(config.immuneTo),
        ...asArray(target?.statusEffectImmunities),
        ...asArray(defense.statusEffectImmunities),
      ],
      resistances: {
        ...(defense.statusEffectResistances ?? {}),
        ...(config.resistances ?? {}),
        ...(target?.statusEffectResistances ?? {}),
      },
    };
  }

  apply(target, rawSpec, context = {}) {
    const spec = normalizeSpec(rawSpec);
    if (!spec || !this.registry.has(spec.id) || !isAliveTarget(target)) {
      return { applied: false, reason: "invalid-target-or-effect" };
    }

    if (typeof target.canReceiveStatusEffect === "function" && !target.canReceiveStatusEffect(spec.id)) {
      return { applied: false, reason: "target-rejected-effect" };
    }

    const defense = this.getStatusDefense(target);
    if (!defense.enabled) return { applied: false, reason: "status-effects-disabled" };
    if (Array.isArray(defense.acceptedIds) && !defense.acceptedIds.includes(spec.id)) {
      return { applied: false, reason: "effect-not-accepted" };
    }
    if (defense.immunities.some(id => String(id).toLowerCase() === spec.id)) {
      return { applied: false, reason: "status-effect-immune" };
    }

    const definition = this.registry.get(spec.id);
    const resistance = clamp(finite(defense.resistances[spec.id]), 0, 1);
    if (resistance >= 1) return { applied: false, reason: "status-effect-resisted" };

    const chance = clamp(finite(spec.chance, 1), 0, 1);
    if (chance <= 0 || this.random() >= chance) return { applied: false, reason: "chance-failed" };

    const now = this.now();
    const effects = this.getTargetEffects(target, { create: true });
    const stored = effects.get(spec.id) ?? null;
    const current = stored && stored.expiresAt > now ? stored : null;
    const reapplyCooldownMs = Math.max(0, finite(spec.reapplyCooldownMs, definition.reapplyCooldownMs));
    if (current && now - current.lastAppliedAt < reapplyCooldownMs) {
      return { applied: false, reason: "reapply-cooldown", id: spec.id, stacks: current.stacks };
    }
    const requestedStacks = Math.max(1, Math.floor(finite(spec.stacks, 1)));
    const stacks = current && definition.stacking === "intensity"
      ? Math.min(definition.maxStacks, current.stacks + requestedStacks)
      : 1;
    const baseDuration = Math.max(0, finite(spec.durationMs, definition.durationMs));
    const durationMs = baseDuration * (1 - resistance);
    const intervalMs = Math.max(0, finite(spec.tickIntervalMs, definition.tickIntervalMs));
    const previousNextTickAt = current?.nextTickAt;
    const nextTickAt = intervalMs > 0
      ? (Number.isFinite(previousNextTickAt) && previousNextTickAt > now
        ? previousNextTickAt
        : now + intervalMs)
      : Infinity;

    const entry = {
      id: spec.id,
      label: definition.label,
      category: definition.category,
      damageType: spec.damageType ?? definition.damageType,
      stacks,
      appliedAt: current?.appliedAt ?? now,
      lastAppliedAt: now,
      expiresAt: current && definition.refreshDuration === false
        ? current.expiresAt
        : now + durationMs,
      durationMs,
      tickIntervalMs: intervalMs,
      nextTickAt,
      damagePerTick: Math.max(0, finite(spec.damagePerTick, finite(spec.tickDamage, definition.damagePerTick))),
      potencyMultiplier: 1 - resistance,
      source: context.source ?? current?.source ?? null,
      weapon: context.weapon ?? current?.weapon ?? null,
      armorReductionByFamily: spec.armorReductionByFamily ?? definition.armorReductionByFamily ?? null,
      payload: { ...(current?.payload ?? {}), ...(spec.payload ?? {}), ...(context.payload ?? {}) },
      metadata: context.metadata ? { ...context.metadata } : null,
    };
    effects.set(spec.id, entry);

    // Burning reactions trigger only on a fresh ignition. Reapplying Burn to
    // add intensity or refresh its duration must not repeatedly restart AI.
    if (spec.id === "burn" && !current) {
      this.scene?.enemyBurnReactionSystem?.onBurnApplied?.(target, {
        isNewApplication: true,
        stacks,
        source: context.source ?? null,
      });
    }

    const stunDurationMs = Math.max(0, finite(spec.stunDurationMs, finite(definition.stunDurationMs)));
    if (stunDurationMs > 0) {
      target.statusStunnedUntil = Math.max(finite(target.statusStunnedUntil), now + stunDurationMs * (1 - resistance));
    }

    let chainedTargets = [];
    if (spec.chain !== false && context.allowChain !== false && spec.allowChain !== false && spec.id === "shock") {
      chainedTargets = this.applyShockChain(target, definition, spec, context, resistance);
    }

    return {
      applied: true,
      id: spec.id,
      stacks,
      durationMs,
      expiresAt: entry.expiresAt,
      chainedTargets: chainedTargets.map(candidate => candidate.id ?? candidate.name ?? "target"),
    };
  }

  applyFromHit(target, rawSpecs, context = {}) {
    const specs = asArray(rawSpecs).map(normalizeSpec).filter(Boolean);
    const orderedSpecs = this.interactionRegistry.getApplicationOrder(specs);
    const results = [];
    for (const spec of orderedSpecs) {
      results.push(this.apply(target, spec, context));
    }
    return results;
  }

  applyShockChain(primaryTarget, definition, spec, context, primaryResistance) {
    const origin = getPosition(primaryTarget);
    if (!origin) return [];
    const interaction = this.interactionRegistry.getShockChainModifiers(
      this.getTargetEffects(primaryTarget),
      this.now(),
    );
    const radius = Math.max(0, finite(spec.chainRadius, definition.chainRadius)) * interaction.radiusMultiplier;
    const maxTargets = Math.max(0, Math.floor(finite(spec.maxChainTargets, definition.maxChainTargets)));
    if (radius <= 0 || maxTargets <= 0) return [];

    const candidates = this.getAllTargets()
      .filter(target => target !== primaryTarget && isAliveTarget(target))
      .map(target => ({ target, position: getPosition(target) }))
      .filter(entry => entry.position)
      .map(entry => ({
        ...entry,
        distance: Math.hypot(entry.position.x - origin.x, entry.position.y - origin.y),
      }))
      .filter(entry => entry.distance <= radius)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, maxTargets);

    const appliedTargets = [];
    const sourceDamage = Math.max(0, finite(context.appliedDamage, finite(context.baseDamage, 0)));
    const baseRatio = Math.max(0, finite(spec.chainDamageRatio, definition.chainDamageRatio));
    const minimum = Math.max(0, finite(spec.minimumChainDamage, definition.minimumChainDamage));
    // Apply the minimum to the base chain hit first, then apply active
    // interaction bonuses. Otherwise the minimum floor masks bonuses for
    // low-damage weapons (for example 1.0 * 1.20 was still clamped to 1.0).
    const baseChainDamage = Math.max(minimum, sourceDamage * baseRatio);
    const chainDamage = baseChainDamage * interaction.damageMultiplier * (1 - primaryResistance);
    const source = context.weapon?.owner ?? context.source ?? null;

    for (const candidate of candidates) {
      const target = candidate.target;
      const hit = DamageSystem.apply(new DamageContext({
        source,
        weapon: context.weapon ?? null,
        statusEffects: [],
        target,
        baseDamage: chainDamage,
        type: "electric",
        hitX: origin.x,
        hitY: origin.y,
        bypassDamageCooldown: true,
        tags: ["status-effect", "shock-chain"],
        metadata: { statusEffectId: "shock", chainFrom: primaryTarget.id ?? null },
      }));
      const appliedDamage = finite(hit?.appliedDamage, finite(target?.lastDamageResolution?.appliedDamage));
      if (appliedDamage <= 0) continue;

      this.apply(target, {
        id: "shock",
        durationMs: finite(spec.secondaryStunDurationMs, definition.secondaryStunDurationMs),
        stunDurationMs: finite(spec.secondaryStunDurationMs, definition.secondaryStunDurationMs),
        chain: false,
      }, {
        source,
        weapon: context.weapon ?? null,
        appliedDamage,
        allowChain: false,
      });
      appliedTargets.push(target);
    }
    return appliedTargets;
  }

  getAllTargets() {
    const scene = this.scene;
    const enemies = scene?.enemies?.getChildren?.().map(sprite => sprite?.enemy).filter(Boolean) ?? [];
    const bosses = scene?.bosses?.getChildren?.().map(sprite => sprite?.boss).filter(Boolean) ?? [];
    const dummies = scene?.trainingDummyManager?.getDummies?.() ?? [];
    const roomBoss = scene?.roomManager?.boss;
    return [...new Set([...enemies, ...bosses, ...dummies, ...(roomBoss ? [roomBoss] : [])])];
  }

  getDefenseModifiers(target) {
    const effects = this.getTargetEffects(target);
    const flatArmorReductionByFamily = {};
    if (!effects) return { flatArmorReductionByFamily };

    for (const entry of effects.values()) {
      if (entry.id !== "corrosion" || entry.expiresAt <= this.now()) continue;
      for (const [family, amount] of Object.entries(entry.armorReductionByFamily ?? {})) {
        if (Number.isFinite(amount) && amount > 0) {
          flatArmorReductionByFamily[family] = (flatArmorReductionByFamily[family] ?? 0) + amount * entry.stacks * entry.potencyMultiplier;
        }
      }
    }
    return { flatArmorReductionByFamily };
  }

  getActiveEffects(target) {
    const effects = this.getTargetEffects(target);
    if (!effects) return [];
    const now = this.now();
    return [...effects.values()]
      .filter(entry => entry.expiresAt > now)
      .map(entry => ({
        id: entry.id,
        label: entry.label,
        stacks: entry.stacks,
        remainingMs: Math.max(0, entry.expiresAt - now),
        damageType: entry.damageType,
      }));
  }

  getActiveInteractions(target) {
    return this.interactionRegistry.getActive(this.getTargetEffects(target), this.now());
  }

  isStunned(target, now = this.now()) {
    return finite(target?.statusStunnedUntil) > now;
  }

  remove(target, effectId) {
    const effects = this.getTargetEffects(target);
    if (!effects) return false;
    const removed = effects.delete(String(effectId ?? "").toLowerCase());
    if (effects.size === 0) this.targets.delete(target);
    this.updateTargetIndicator(target, effects, this.now());
    return removed;
  }

  removeStacks(target, effectId, amount = 1) {
    const effects = this.getTargetEffects(target);
    const id = String(effectId ?? "").toLowerCase();
    const entry = effects?.get(id);
    if (!entry || !Number.isFinite(entry.stacks)) return { removed: 0, remainingStacks: 0 };
    const requested = Math.max(1, Math.floor(finite(amount, 1)));
    const removed = Math.min(entry.stacks, requested);
    entry.stacks -= removed;
    if (entry.stacks <= 0) effects.delete(id);
    if (effects.size === 0) this.targets.delete(target);
    this.updateTargetIndicator(target, effects, this.now());
    return { removed, remainingStacks: Math.max(0, entry.stacks) };
  }

  updateTargetIndicator(target, effects, now = this.now()) {
    if (!target || target.isTrainingDummy) return;
    const sprite = target.sprite;
    if (!sprite || sprite.active === false || !this.scene?.add?.text) return;
    const active = [...(effects?.values?.() ?? [])].filter(entry => entry.expiresAt > now);
    if (!active.length) {
      target.statusEffectIndicator?.destroy?.();
      target.statusEffectIndicator = null;
      return;
    }

    const labels = active.map(entry => `${entry.label ?? entry.id}${entry.stacks > 1 ? ` x${entry.stacks}` : ""}`);
    const reactionLabel = target.burnReactionState?.indicatorLabel;
    if (reactionLabel) labels.push(reactionLabel);
    const interactions = this.interactionRegistry.getActive(effects, now).map(entry => `✦ ${entry.label}`);
    const text = [...labels, ...interactions].join(" · ");
    if (!target.statusEffectIndicator) {
      const indicator = this.scene.add.text(sprite.x, sprite.y, text, {
        fontFamily: "monospace",
        fontSize: "10px",
        color: "#f8fafc",
        backgroundColor: "#0f172acc",
        padding: { x: 4, y: 2 },
        align: "center",
      });
      indicator.setOrigin?.(0.5, 1);
      indicator.setDepth?.(1200);
      target.statusEffectIndicator = indicator;
    }
    target.statusEffectIndicator?.setText?.(text);
    const visualHeight = finite(sprite.displayHeight, finite(sprite.height, 30));
    target.statusEffectIndicator?.setPosition?.(sprite.x, sprite.y - visualHeight / 2 - 5);
  }

  clearTarget(target) {
    const effects = this.getTargetEffects(target);
    if (effects) effects.clear();
    this.targets.delete(target);
    this.scene?.enemyBurnReactionSystem?.clearTarget?.(target);
    target?.statusEffectIndicator?.destroy?.();
    if (target) {
      target.statusEffectIndicator = null;
      target.statusStunnedUntil = 0;
    }
  }

  clearAll() {
    for (const target of this.targets.keys()) this.clearTarget(target);
    this.targets.clear();
  }

  update(delta = 0) {
    this.clockNow += Math.max(0, finite(delta));
    const now = this.clockNow;
    for (const [target, effects] of [...this.targets.entries()]) {
      if (!isAliveTarget(target)) {
        this.clearTarget(target);
        continue;
      }

      for (const [effectId, entry] of [...effects.entries()]) {
        if (entry.tickIntervalMs > 0) {
          let ticks = 0;
          while (
            entry.nextTickAt <= now &&
            entry.nextTickAt <= entry.expiresAt &&
            ticks < this.maxCatchUpTicksPerEffect
          ) {
            const interactionMultiplier = this.interactionRegistry.getDamageMultiplier(effects, effectId, now);
            const tickDamage = entry.damagePerTick * entry.stacks * entry.potencyMultiplier * interactionMultiplier;
            if (tickDamage > 0 && isAliveTarget(target)) {
              DamageSystem.apply(new DamageContext({
                source: entry.weapon?.owner ?? entry.source,
                weapon: entry.weapon,
                target,
                baseDamage: tickDamage,
                type: entry.damageType,
                isDamageOverTime: true,
                bypassDamageCooldown: true,
                statusEffectId: effectId,
                tags: ["status-effect", "damage-over-time", effectId],
                metadata: { statusEffectId: effectId, stacks: entry.stacks },
                hitX: getPosition(target)?.x ?? null,
                hitY: getPosition(target)?.y ?? null,
              }));
            }
            entry.nextTickAt += entry.tickIntervalMs;
            ticks += 1;
          }
        }

        if (!isAliveTarget(target) || entry.expiresAt <= now) {
          effects.delete(effectId);
        }
      }

      if (effects.size === 0) this.targets.delete(target);
      this.updateTargetIndicator(target, effects, now);
      target.refreshDisplay?.();
    }
  }

  destroy() {
    this.clearAll();
    this.scene = null;
  }
}
