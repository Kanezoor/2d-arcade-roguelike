function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function mergeConfig(base, patch) {
  const result = { ...base };
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (value && typeof value === "object" && !Array.isArray(value) && base?.[key] && typeof base[key] === "object" && !Array.isArray(base[key])) {
      result[key] = mergeConfig(base[key], value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

/** Developer-only target. It receives resolved damage without entering enemy death/reward logic. */
export default class TrainingDummy {
  constructor(scene, {
    id,
    x,
    y,
    radius = 27,
    name = "Training Dummy",
    profileId = "unarmored",
    defense = {},
    healthMode = "infinite",
    maxHealth = 1000,
    autoResetDelayMs = 1200,
    statusEffects = { enabled: true, acceptedIds: null },
    showDamageNumbers = true,
  } = {}) {
    if (!scene?.add?.circle || !scene?.matter?.add?.gameObject) {
      throw new TypeError("TrainingDummy requires a Phaser scene with Matter support.");
    }
    if (![x, y, radius].every(Number.isFinite) || radius <= 0) {
      throw new TypeError("TrainingDummy requires a valid position and positive radius.");
    }

    this.scene = scene;
    this.id = id ?? `training-dummy-${Date.now().toString(36)}`;
    this.name = name;
    this.isTrainingDummy = true;
    this.showDamageNumbers = showDamageNumbers !== false;
    this.radius = radius;
    this.profileId = profileId;
    this.healthMode = ["infinite", "finite", "resetting"].includes(healthMode) ? healthMode : "infinite";
    this.configuredMaxHealth = Math.max(1, finite(maxHealth, 1000));
    this.maxHealth = this.healthMode === "infinite" ? Infinity : this.configuredMaxHealth;
    this.health = this.maxHealth;
    this.autoResetDelayMs = Math.max(0, finite(autoResetDelayMs, 1200));
    this.resetAt = null;
    this.isDepleted = false;
    this.active = true;
    this.totalDamage = 0;
    this.hitCount = 0;
    this.damageByType = {};
    this.damageBreakdownHistory = [];
    this.lastHitDamage = 0;
    this.lastDamageAt = 0;
    this.lastDamageResolution = null;
    this.damageDefense = clone(defense ?? {});
    this.statusEffectConfig = mergeConfig({ enabled: true, acceptedIds: null }, statusEffects ?? {});
    this.activeStatusEffects = new Map();

    this.sprite = scene.add.circle(x, y, radius, 0x334155, 0.96);
    this.sprite.setStrokeStyle?.(3, 0x67e8f9, 1);
    this.sprite.setDepth?.(1100);
    scene.matter.add.gameObject(this.sprite, {
      isStatic: true,
      isSensor: true,
      shape: { type: "circle", radius },
      label: `training-dummy:${this.id}`,
    });
    this.sprite.trainingDummy = this;
    this.sprite.isTrainingDummy = true;

    this.label = scene.add.text(x, y - radius - 13, this.getDisplayText(), {
      fontFamily: "monospace",
      fontSize: "11px",
      color: "#d9fbff",
      backgroundColor: "#0f172acc",
      padding: { x: 5, y: 3 },
      align: "center",
    }).setOrigin(0.5, 1).setDepth?.(1101);
  }

  get x() { return this.sprite?.x ?? 0; }
  get y() { return this.sprite?.y ?? 0; }

  getDisplayText() {
    const health = this.healthMode === "infinite"
      ? "HP: ∞ (INFINITE)"
      : `HP: ${Math.ceil(this.health)} / ${this.maxHealth} (${this.healthMode.toUpperCase()})`;
    const statusLine = this.activeStatusEffects?.size
      ? [...this.activeStatusEffects.values()].map(effect => `${effect.label ?? effect.id}${effect.stacks > 1 ? ` x${effect.stacks}` : ""}`).join(", ")
      : "No active effects";
    const interactions = this.scene?.statusEffectSystem?.getActiveInteractions?.(this) ?? [];
    const interactionLine = interactions.length
      ? `\n✦ ${interactions.map(interaction => interaction.label).join(", ")}`
      : "";
    return `${this.name}\n${health}\nΣ ${this.totalDamage.toFixed(1)}  |  Hits ${this.hitCount}\n${statusLine}${interactionLine}`;
  }

  refreshDisplay() {
    this.label?.setText?.(this.getDisplayText());
    this.label?.setPosition?.(this.x, this.y - this.radius - 13);
  }

  setDefenseConfig(config, { replace = true, profileId = "custom" } = {}) {
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      throw new TypeError("Training dummy defense configuration must be an object.");
    }
    this.damageDefense = replace ? clone(config) : mergeConfig(this.damageDefense, config);
    this.profileId = profileId;
    return clone(this.damageDefense);
  }

  configure(patch = {}) {
    if (patch.defense) this.setDefenseConfig(patch.defense, {
      replace: patch.replaceDefense !== false,
      profileId: patch.profileId ?? "custom",
    });
    if (patch.statusEffects) this.statusEffectConfig = mergeConfig(this.statusEffectConfig, patch.statusEffects);
    if (typeof patch.showDamageNumbers === "boolean") this.showDamageNumbers = patch.showDamageNumbers;

    const hasMaxHealth = Number.isFinite(patch.maxHealth) && patch.maxHealth > 0;
    if (hasMaxHealth) {
      const previousRatio = this.healthMode === "infinite" || !Number.isFinite(this.maxHealth) || this.maxHealth <= 0
        ? 1
        : Math.max(0, Math.min(1, this.health / this.maxHealth));
      this.configuredMaxHealth = Math.max(1, patch.maxHealth);
      if (this.healthMode !== "infinite") {
        this.maxHealth = this.configuredMaxHealth;
        this.health = Math.max(0, Math.min(this.maxHealth, this.maxHealth * previousRatio));
        this.isDepleted = this.health <= 0;
      }
    }

    if (patch.healthMode && ["infinite", "finite", "resetting"].includes(patch.healthMode)) {
      this.healthMode = patch.healthMode;
      this.maxHealth = this.healthMode === "infinite" ? Infinity : this.configuredMaxHealth;
      this.health = this.healthMode === "infinite" ? Infinity : this.maxHealth;
      this.isDepleted = false;
      this.resetAt = null;
    }
    if (Number.isFinite(patch.autoResetDelayMs) && patch.autoResetDelayMs >= 0) {
      this.autoResetDelayMs = patch.autoResetDelayMs;
    }
    this.refreshDisplay();
    return this.getConfiguration();
  }

  getConfiguration() {
    return {
      id: this.id,
      name: this.name,
      profileId: this.profileId,
      healthMode: this.healthMode,
      maxHealth: this.configuredMaxHealth,
      autoResetDelayMs: this.autoResetDelayMs,
      showDamageNumbers: this.showDamageNumbers,
      defense: clone(this.damageDefense),
      statusEffects: clone(this.statusEffectConfig),
    };
  }

  canReceiveStatusEffect(statusEffectId) {
    if (!this.statusEffectConfig.enabled) return false;
    const accepted = this.statusEffectConfig.acceptedIds;
    return accepted == null || (Array.isArray(accepted) && accepted.includes(statusEffectId));
  }

  takeDamage(context) {
    if (!this.active || (this.isDepleted && this.healthMode !== "infinite")) {
      return { applied: false, appliedDamage: 0 };
    }
    const appliedDamage = Math.max(0, finite(context?.finalDamage, finite(context?.baseDamage)));
    if (appliedDamage <= 0) return { applied: false, appliedDamage: 0 };

    if (this.healthMode !== "infinite") {
      this.health = Math.max(0, this.health - appliedDamage);
      if (this.health <= 0) {
        this.isDepleted = true;
        if (this.healthMode === "resetting") {
          this.resetAt = finite(this.scene?.time?.now) + this.autoResetDelayMs;
        }
      }
    }

    this.totalDamage += appliedDamage;
    this.hitCount += 1;
    this.lastHitDamage = appliedDamage;
    this.lastDamageAt = finite(this.scene?.time?.now);
    const componentResults = context?.damageResolution?.components;
    const componentTotal = Array.isArray(componentResults)
      ? componentResults.reduce((sum, component) => sum + Math.max(0, finite(component.finalDamage)), 0)
      : 0;
    if (componentTotal > 0 && componentResults.length > 0) {
      for (const component of componentResults) {
        const type = component.damageType ?? component.componentType ?? "unknown";
        const componentApplied = appliedDamage * Math.max(0, finite(component.finalDamage)) / componentTotal;
        this.damageByType[type] = (this.damageByType[type] ?? 0) + componentApplied;
      }
    } else {
      const type = context?.damageResolution?.damageType ?? context?.type ?? "unknown";
      this.damageByType[type] = (this.damageByType[type] ?? 0) + appliedDamage;
    }
    this.lastDamageResolution = context?.damageResolution ? clone(context.damageResolution) : null;
    this.damageBreakdownHistory.push(this.lastDamageResolution);
    if (this.damageBreakdownHistory.length > 100) this.damageBreakdownHistory.shift();
    this.refreshDisplay();

    return {
      applied: true,
      appliedDamage,
      health: this.healthMode === "infinite" ? null : this.health,
      healthMode: this.healthMode,
      damageResolution: this.lastDamageResolution,
    };
  }

  update(now = this.scene?.time?.now ?? 0) {
    if (this.healthMode === "resetting" && this.isDepleted && this.resetAt !== null && now >= this.resetAt) {
      this.reset();
    }
  }

  reset({ clearDamageHistory = true } = {}) {
    this.scene?.statusEffectSystem?.clearTarget?.(this);
    if (this.healthMode !== "infinite") this.health = this.maxHealth;
    this.isDepleted = false;
    this.resetAt = null;
    if (clearDamageHistory) {
      this.totalDamage = 0;
      this.hitCount = 0;
      this.damageByType = {};
      this.damageBreakdownHistory = [];
      this.lastHitDamage = 0;
      this.lastDamageResolution = null;
    }
    this.refreshDisplay();
    return true;
  }

  destroy() {
    if (!this.active) return;
    this.scene?.statusEffectSystem?.clearTarget?.(this);
    this.active = false;
    this.sprite.trainingDummy = null;
    this.sprite.destroy?.();
    this.label?.destroy?.();
    this.sprite = null;
    this.label = null;
  }
}
