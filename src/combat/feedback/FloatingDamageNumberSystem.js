const DAMAGE_COLORS = Object.freeze({
  physical: "#f8fafc",
  kinetic: "#ffffff",
  explosive: "#ffc45c",
  energy: "#9deaff",
  laser: "#52ddff",
  thermal: "#ff9b45",
  fire: "#ff8738",
  ice: "#8eeaff",
  poison: "#a4df72",
  corrosive: "#83e16b",
  corrosion: "#83e16b",
  electric: "#55a9ff",
  radiation: "#c58aff",
  environmental: "#d8dee8",
});

const SECONDARY_DAMAGE_TAGS = new Set([
  "status-effect",
  "damage-over-time",
  "shock-chain",
  "environmental",
  "environmental-hazard",
  "environmental-reaction",
  "passive-environmental",
]);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function parseHex(color) {
  const normalized = String(color ?? "#ffffff").replace("#", "");
  const value = Number.parseInt(normalized.length === 3
    ? normalized.split("").map(char => char + char).join("")
    : normalized, 16);
  return Number.isFinite(value) ? value : 0xffffff;
}

function toCssColor(value) {
  return `#${Math.round(value).toString(16).padStart(6, "0").slice(-6)}`;
}

function mixColor(from, to, amount) {
  const a = parseHex(from);
  const b = parseHex(to);
  const t = clamp(amount, 0, 1);
  const channel = shift => {
    const av = (a >> shift) & 0xff;
    const bv = (b >> shift) & 0xff;
    return Math.round(av + (bv - av) * t);
  };
  return toCssColor((channel(16) << 16) | (channel(8) << 8) | channel(0));
}

function getTargetSprite(target) {
  return target?.sprite ?? target;
}

function getTargetBounds(target, feedbackAnchor = null) {
  // Prefer the pre-damage snapshot supplied by DamageSystem. Lethal hits can
  // destroy their target sprite synchronously inside takeDamage().
  if (feedbackAnchor && Number.isFinite(feedbackAnchor.x) && Number.isFinite(feedbackAnchor.y)) {
    const width = Math.max(12, finite(feedbackAnchor.width, 32));
    const height = Math.max(12, finite(feedbackAnchor.height, width));
    return { x: feedbackAnchor.x, y: feedbackAnchor.y, width, height };
  }

  const sprite = getTargetSprite(target);
  if (!sprite || sprite.active === false || !Number.isFinite(sprite.x) || !Number.isFinite(sprite.y)) return null;
  const width = Math.max(12, finite(sprite.displayWidth, finite(sprite.width, 32)));
  const height = Math.max(12, finite(sprite.displayHeight, finite(sprite.height, width)));
  return { x: sprite.x, y: sprite.y, width, height };
}

function formatDamage(value) {
  if (!Number.isFinite(value) || value <= 0) return "";
  const rounded = Math.max(1, Math.round(value));
  return rounded.toLocaleString("en-US");
}

function resolveDamageEntries(context, resolution, appliedDamage) {
  const components = Array.isArray(resolution?.components)
    ? resolution.components.filter(component => finite(component?.finalDamage) > 0)
    : [];
  const componentTotal = components.reduce((sum, component) => sum + finite(component.finalDamage), 0);

  if (components.length && componentTotal > 0) {
    const appliedRatio = Math.max(0, appliedDamage) / componentTotal;
    return components.map(component => ({
      damageType: component.componentType ?? component.damageType ?? context.type ?? "physical",
      amount: finite(component.finalDamage) * appliedRatio,
    })).filter(entry => entry.amount > 0);
  }

  const damageType = resolution?.damageType && resolution.damageType !== "hybrid"
    ? resolution.damageType
    : context?.type ?? "physical";
  return appliedDamage > 0 ? [{ damageType, amount: appliedDamage }] : [];
}

/**
 * World-space combat feedback. Every accepted hit creates its own number; the
 * system deliberately does not aggregate rapid-fire or shotgun pellet hits.
 */
export default class FloatingDamageNumberSystem {
  constructor(scene, {
    maxActive = 96,
    maxPool = 48,
    random = Math.random,
    fadeDelayMs = 135,
    totalLifetimeMs = 560,
  } = {}) {
    if (!scene?.add?.text) throw new TypeError("FloatingDamageNumberSystem requires a scene with add.text().");
    this.scene = scene;
    this.maxActive = Math.max(8, Math.floor(finite(maxActive, 96)));
    this.maxPool = Math.max(0, Math.floor(finite(maxPool, 48)));
    this.random = typeof random === "function" ? random : Math.random;
    this.fadeDelayMs = Math.max(0, finite(fadeDelayMs, 135));
    this.totalLifetimeMs = Math.max(250, finite(totalLifetimeMs, 560));
    this.active = new Map();
    this.pool = [];
    this.targetSequences = new WeakMap();
    this.sequence = 0;
    this.destroyed = false;
  }

  static isFeedbackTarget(target) {
    return Boolean(target && (
      target.sprite?.enemy === target ||
      target.sprite?.boss === target ||
      target.isBoss === true ||
      (target.isTrainingDummy === true && target.showDamageNumbers !== false)
    ));
  }

  static isSecondaryDamage(context) {
    if (context?.isDamageOverTime) return true;
    const tags = Array.isArray(context?.tags) ? context.tags : [];
    return tags.some(tag => SECONDARY_DAMAGE_TAGS.has(String(tag).toLowerCase()));
  }

  showDamage(context, resolution, appliedDamage, feedbackAnchor = null) {
    if (this.destroyed || !FloatingDamageNumberSystem.isFeedbackTarget(context?.target) || appliedDamage <= 0) {
      return [];
    }

    const entries = resolveDamageEntries(context, resolution, appliedDamage);
    if (!entries.length) return [];

    const secondary = FloatingDamageNumberSystem.isSecondaryDamage(context) || !context?.weapon;
    const side = secondary ? 1 : -1;
    const bounds = getTargetBounds(context.target, feedbackAnchor);
    if (!bounds) return [];
    const hitSequence = finite(this.targetSequences.get(context.target), 0);
    this.targetSequences.set(context.target, hitSequence + 1);
    const horizontalLane = hitSequence % 2;
    const verticalLane = Math.floor(hitSequence / 2) % 3;
    const created = [];

    entries.forEach((entry, index) => {
      const color = DAMAGE_COLORS[String(entry.damageType).toLowerCase()] ?? "#ffffff";
      const label = formatDamage(entry.amount);
      if (!label) return;
      const text = this.acquire();
      if (!text) return;

      const randomX = this.random();
      const randomY = this.random();
      const randomDrift = this.random();
      const spread = Math.max(8, bounds.width * 0.28);
      const anchorX = finite(context?.hitX, bounds.x);
      // Training dummies also show a multi-line name/HP label above their
      // sprite, so lift their damage numbers above that label instead of
      // drawing over it.
      const headY = bounds.y - bounds.height * 0.48 - (context.target?.isTrainingDummy ? 54 : 0);
      const targetScale = clamp(0.78 + Math.max(bounds.width, bounds.height) / 88, 0.82, 1.65) *
        (context?.critical ? 1.14 : 1);
      const fontSize = Math.round(clamp(13 + Math.max(bounds.width, bounds.height) * 0.17, 14, 30));
      const laneDistance = bounds.width * (horizontalLane === 0 ? 0.22 : 0.7);
      const componentOffset = index * Math.max(12, fontSize * 0.92);
      const startX = bounds.x + side * (laneDistance + componentOffset) +
        side * (randomX - 0.5) * Math.max(5, spread * 0.28) + (anchorX - bounds.x) * 0.12;
      const startY = headY - 5 - verticalLane * Math.max(5, bounds.height * 0.14) -
        randomY * Math.max(4, bounds.height * 0.08) - index * 2;
      const driftX = side * (8 + randomDrift * Math.max(8, bounds.width * 0.28));
      const driftY = -(12 + randomY * Math.max(8, bounds.height * 0.3));
      const startingColor = mixColor(color, "#ffffff", 0.62);

      text.setText?.(label);
      text.setFontSize?.(fontSize);
      text.setColor?.(startingColor);
      text.setOrigin?.(0.5, 0.5);
      text.setPosition?.(startX, startY + 5);
      text.setAlpha?.(0.08);
      text.setScale?.(targetScale * 0.52);
      text.setVisible?.(true);
      text.setActive?.(true);
      text.setDepth?.(1250 + (this.sequence % 100));
      if (context?.critical) text.setStyle?.({ fontStyle: "bold" });

      const id = ++this.sequence;
      const entryState = {
        id,
        text,
        bornAt: finite(this.scene?.time?.now, 0),
        delayedCall: null,
        targetColor: color,
        startingColor,
        side,
      };
      this.active.set(id, entryState);
      created.push(text);

      this.scene.tweens?.killTweensOf?.(text);
      if (typeof this.scene.tweens?.add !== "function") {
        text.setColor?.(color);
        text.setAlpha?.(1);
        text.setScale?.(targetScale);
        this.finish(entryState);
        return;
      }

      this.scene.tweens.add({
        targets: text,
        x: startX + driftX * 0.22,
        y: startY - 4,
        scaleX: targetScale * 1.13,
        scaleY: targetScale * 1.13,
        alpha: 1,
        duration: 105,
        ease: "Back.Out",
        onUpdate: tween => {
          const progress = clamp(finite(tween?.progress, 0), 0, 1);
          text.setColor?.(mixColor(startingColor, color, progress));
        },
        onComplete: () => this.settle(entryState, targetScale, startX, startY, driftX, driftY),
      });
    });

    return created;
  }

  acquire() {
    if (this.active.size >= this.maxActive) {
      const oldest = [...this.active.values()].sort((a, b) => a.bornAt - b.bornAt)[0];
      if (oldest) this.recycle(oldest);
    }
    const pooled = this.pool.pop();
    if (pooled) return pooled;
    return this.scene.add.text(0, 0, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "16px",
      fontStyle: "bold",
      color: "#ffffff",
      stroke: "#111827",
      strokeThickness: 3,
      align: "center",
      padding: { x: 2, y: 1 },
    });
  }

  settle(entryState, targetScale, startX, startY, driftX, driftY) {
    if (!this.active.has(entryState.id)) return;
    const text = entryState.text;
    this.scene.tweens.add({
      targets: text,
      scaleX: targetScale,
      scaleY: targetScale,
      duration: 65,
      ease: "Sine.Out",
      onComplete: () => {
        if (!this.active.has(entryState.id)) return;
        entryState.delayedCall = this.scene.time?.delayedCall?.(this.fadeDelayMs, () => {
          this.fade(entryState, startX + driftX, startY + driftY);
        }) ?? null;
        if (!entryState.delayedCall) this.fade(entryState, startX + driftX, startY + driftY);
      },
    });
  }

  fade(entryState, endX, endY) {
    if (!this.active.has(entryState.id)) return;
    this.scene.tweens.add({
      targets: entryState.text,
      x: endX,
      y: endY,
      scaleX: Math.max(0.55, finite(entryState.text.scaleX, 1) * 0.76),
      scaleY: Math.max(0.55, finite(entryState.text.scaleY, 1) * 0.76),
      alpha: 0,
      duration: Math.max(150, this.totalLifetimeMs - 170 - this.fadeDelayMs),
      ease: "Quad.In",
      onUpdate: tween => {
        const progress = clamp(finite(tween?.progress, 0), 0, 1);
        entryState.text.setColor?.(mixColor(entryState.targetColor, "#ffffff", progress * 0.35));
      },
      onComplete: () => this.recycle(entryState),
    });
  }

  finish(entryState) {
    this.recycle(entryState);
  }

  recycle(entryState) {
    if (!entryState || !this.active.has(entryState.id)) return;
    this.active.delete(entryState.id);
    entryState.delayedCall?.remove?.(false);
    this.scene.tweens?.killTweensOf?.(entryState.text);
    entryState.text.setVisible?.(false);
    entryState.text.setActive?.(false);
    entryState.text.setAlpha?.(0);
    if (this.pool.length < this.maxPool && !this.destroyed) {
      this.pool.push(entryState.text);
    } else {
      entryState.text.destroy?.();
    }
  }

  clear() {
    for (const entryState of [...this.active.values()]) this.recycle(entryState);
  }

  destroy() {
    if (this.destroyed) return;
    this.clear();
    this.destroyed = true;
    for (const text of this.pool) text.destroy?.();
    this.pool.length = 0;
    this.scene = null;
  }
}

export { DAMAGE_COLORS, resolveDamageEntries };
