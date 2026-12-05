const RUN_FLAG_ID = "weaponTestingLab";
const SCHEMA_VERSION = 1;
const MAX_REPORTS = 40;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function getEffectiveStats(weapon) {
  try {
    if (weapon?.id === "charged_laser_cannon") return { ...weapon.getEffectiveChargedStats() };
    if (weapon?.id === "continuous_laser_rifle") return { ...weapon.getEffectiveContinuousStats() };
    if (weapon?.id === "convergent_laser_cannon") return { ...weapon.getEffectiveConvergentStats() };
    if (weapon?.weaponFamily === "laser") return { ...weapon.getEffectiveLaserFamilyStats() };
  } catch {
    // Preserve the raw calculated stats if a transient weapon state cannot
    // produce an effective snapshot (for example during scene shutdown).
  }
  return { ...(weapon?.stats ?? {}) };
}

function getWeaponSnapshot(weapon) {
  const variant = weapon?.getVariantSummary?.() ?? null;
  return {
    instanceId: weapon?.instanceId ?? null,
    weaponId: weapon?.id ?? "unknown",
    displayName: weapon?.displayName ?? weapon?.name ?? "Unknown weapon",
    rarity: weapon?.rarity ?? "Common",
    enhancementLevel: weapon?.enhancementLevel ?? 0,
    affix: weapon?.affix ? clone(weapon.affix) : null,
    moduleIds: (weapon?.modules ?? []).map(module => module?.id).filter(Boolean).sort(),
    activeSynergies: (weapon?.getActiveModuleSynergies?.() ?? []).map(item => item.id).sort(),
    damageComponents: Array.isArray(weapon?.damageComponents) ? clone(weapon.damageComponents) : null,
    statusEffects: Array.isArray(weapon?.getEffectiveStatusEffects?.())
      ? clone(weapon.getEffectiveStatusEffects())
      : Array.isArray(weapon?.statusEffects) ? clone(weapon.statusEffects) : [],
    variantSnapshot: variant ? clone(variant) : null,
    effectiveStats: getEffectiveStats(weapon),
    displayedStats: (weapon?.getStatDisplayEntries?.() ?? []).map(entry => ({ label: entry.label, value: entry.value })),
  };
}

function resolveTargetKind(target) {
  if (target?.isTrainingDummy === true || target?.sprite?.trainingDummy === target) return "trainingDummy";
  if (target?.sprite?.boss === target) return "boss";
  if (target?.sprite?.enemy === target) return "enemy";
  if (target?.isBoss === true) return "boss";
  return "target";
}

function resolveTargetId(target, fallback) {
  if (typeof target?.id === "string" && target.id) return target.id;
  if (typeof target?.spawnPointId === "string" && target.spawnPointId) return target.spawnPointId;
  return fallback;
}

function isValidState(state) {
  return Boolean(
    state &&
    state.schemaVersion === SCHEMA_VERSION &&
    Number.isInteger(state.nextReportNumber) && state.nextReportNumber >= 1 &&
    Array.isArray(state.reports) &&
    (state.activeSession === null || (state.activeSession && typeof state.activeSession === "object")),
  );
}

function makeEmptyState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    nextReportNumber: 1,
    reports: [],
    activeSession: null,
  };
}

/**
 * Persistent, opt-in telemetry for weapon tests.
 *
 * It records damage actually removed from enemy/boss health (after protection
 * and other target-side reductions), resource consumption, target kills and
 * weapon/module snapshots. Reports are stored in RunState.globalFlags and are
 * therefore included in RunState serialization.
 */
export default class WeaponTestingLab {
  constructor(scene, runState) {
    this.scene = scene ?? null;
    this.runState = runState ?? null;
    this.state = this.loadState();

    // Passive live DPS is intentionally independent from opt-in test recording.
    // It is transient because event timestamps belong to the current scene clock.
    this.liveDamageEvents = [];

    // Phaser's scene clock resets when a scene is reconstructed. Continue an
    // in-progress recording from its last persisted elapsed duration.
    if (this.state.activeSession) {
      const now = this.now();
      const session = this.state.activeSession;
      if (!Number.isFinite(session.startedAt) || session.startedAt > now) {
        session.startedAt = now - Math.max(0, finite(session.elapsedMs));
        // The previous scene clock's event timestamps cannot be compared to
        // this reconstructed scene clock, so start the live window afresh.
        session.recentDamageEvents = [];
        session.restoredAfterClockReset = true;
      }
      this.persist();
    }
  }

  now() {
    return Math.max(0, finite(this.scene?.time?.now, 0));
  }

  loadState() {
    const snapshot = this.runState?.getGlobalFlag?.(RUN_FLAG_ID, null);
    if (!isValidState(snapshot)) return makeEmptyState();
    const state = clone(snapshot);
    const migrateMetrics = metrics => {
      metrics.dummyDamage ??= 0;
      metrics.damageByType ??= {};
      metrics.damageBreakdownEvents ??= [];
      metrics.targets ??= {};
    };
    state.reports.forEach(report => {
      if (report?.metrics) migrateMetrics(report.metrics);
    });
    if (state.activeSession?.metrics) migrateMetrics(state.activeSession.metrics);
    if (state.activeSession) state.activeSession.recentDamageEvents ??= [];
    return state;
  }

  persist() {
    if (this.runState?.setGlobalFlag) {
      this.runState.setGlobalFlag(RUN_FLAG_ID, this.state);
    }
    return this.state;
  }

  get isRecording() {
    return Boolean(this.state.activeSession);
  }

  get activeSession() {
    return this.state.activeSession ? clone(this.state.activeSession) : null;
  }

  matchesWeapon(weapon) {
    const session = this.state.activeSession;
    if (!session || !weapon) return false;
    const currentInstanceId = weapon.instanceId ?? null;
    if (session.weapon.instanceId && currentInstanceId) {
      return session.weapon.instanceId === currentInstanceId;
    }
    return session.weapon.weaponId === weapon.id;
  }

  startRecording(weapon, { label = "Manual test" } = {}) {
    if (!weapon || typeof weapon !== "object" || !weapon.id) {
      return { ok: false, reason: "No valid weapon was supplied." };
    }
    if (this.state.activeSession) {
      return { ok: false, reason: "A weapon test is already recording." };
    }

    const startedAt = this.now();
    const reportNumber = this.state.nextReportNumber++;
    const weaponSnapshot = getWeaponSnapshot(weapon);
    this.state.activeSession = {
      id: `weapon-test-${reportNumber}`,
      label: String(label).slice(0, 80),
      startedAt,
      lastEventAt: startedAt,
      elapsedMs: 0,
      recentDamageEvents: [],
      weapon: weaponSnapshot,
      metrics: {
        damageEvents: 0,
        totalDamage: 0,
        enemyDamage: 0,
        bossDamage: 0,
        environmentDamage: 0,
        dummyDamage: 0,
        requestedDamage: 0,
        highestHit: 0,
        damageByType: {},
        damageBreakdownEvents: [],
        ammoConsumed: 0,
        energyCellsConsumed: 0,
        kills: 0,
        targets: {},
      },
    };
    this.persist();
    return { ok: true, sessionId: this.state.activeSession.id };
  }

  updateElapsed(session, timestamp = this.now()) {
    if (!session) return;
    session.lastEventAt = Math.max(finite(session.lastEventAt), finite(timestamp));
    session.elapsedMs = Math.max(0, session.lastEventAt - session.startedAt);
  }

  recordLiveDamage(weapon, target, appliedDamage, timestamp = this.now()) {
    const player = this.scene?.player;
    // The passive meter measures player output, not damage from any future
    // enemy-owned weapon that might also use the central DamageSystem.
    if (player && weapon?.owner && weapon.owner !== player) return false;
    if (!weapon || !target || !(appliedDamage > 0)) return false;

    const eventTimestamp = finite(timestamp, this.now());
    this.liveDamageEvents.push({
      timestamp: eventTimestamp,
      damage: Math.max(0, finite(appliedDamage)),
      weaponId: weapon.id ?? "unknown",
      weaponName: weapon.displayName ?? weapon.name ?? weapon.id ?? "Unknown weapon",
    });

    // Keep a bounded, one-second event window. It runs even when no report is
    // being recorded and is deliberately not persisted across scene clocks.
    this.liveDamageEvents = this.liveDamageEvents
      .filter(event => event.timestamp >= eventTimestamp - 1000)
      .slice(-500);
    return true;
  }

  getAlwaysOnLiveSummary() {
    const now = this.now();
    this.liveDamageEvents = this.liveDamageEvents.filter(event => {
      const age = now - finite(event.timestamp, -Infinity);
      return age >= 0 && age <= 1000;
    });

    const damage = this.liveDamageEvents.reduce((sum, event) => sum + Math.max(0, finite(event.damage)), 0);
    const weapons = [...new Set(this.liveDamageEvents.map(event => event.weaponName))];
    return {
      liveDps: damage,
      damageLastSecond: damage,
      hitsLastSecond: this.liveDamageEvents.length,
      weaponNames: weapons,
      lastWeaponName: this.liveDamageEvents.at(-1)?.weaponName ?? null,
    };
  }

  recordDamage(weapon, target, {
    requestedDamage = 0,
    appliedDamage = 0,
    timestamp = this.now(),
    phase = null,
    damageType = "unknown",
    damageResolution = null,
  } = {}) {
    const applied = Math.max(0, finite(appliedDamage));
    if (!weapon || !target || applied <= 0) return false;

    // Always update the passive meter first. Saved test reports remain opt-in
    // and continue to accept only hits from their selected weapon instance.
    this.recordLiveDamage(weapon, target, applied, timestamp);

    const session = this.state.activeSession;
    if (!this.matchesWeapon(weapon) || !session) return true;

    // Keep a compact one-second rolling window for the recording-specific
    // live DPS readout as well. Historical totals and report calculations
    // remain completely separate.
    session.recentDamageEvents ??= [];
    session.recentDamageEvents.push({ timestamp: finite(timestamp), damage: applied });
    session.recentDamageEvents = session.recentDamageEvents
      .filter(event => finite(event.timestamp) >= finite(timestamp) - 1000)
      .slice(-200);

    const metrics = session.metrics;
    metrics.dummyDamage ??= 0;
    metrics.damageByType ??= {};
    metrics.damageBreakdownEvents ??= [];
    const targetKind = resolveTargetKind(target);
    const targetId = resolveTargetId(target, `target-${Object.keys(metrics.targets).length + 1}`);
    const isDummy = targetKind === "trainingDummy";
    const existing = metrics.targets[targetId] ?? {
      id: targetId,
      kind: targetKind,
      healthMode: isDummy ? (target.healthMode ?? "infinite") : null,
      defenseProfileId: isDummy ? (target.profileId ?? "custom") : null,
      defenseConfig: isDummy ? clone(target.damageDefense ?? {}) : null,
      defenseSnapshots: [],
      initialHealth: isDummy && target.healthMode === "infinite"
        ? null
        : finite(target.maxHealth, finite(target.health) + applied),
      finalHealth: isDummy && target.healthMode === "infinite" ? null : finite(target.health),
      totalDamage: 0,
      hitCount: 0,
      firstHitAt: timestamp,
      lastHitAt: timestamp,
      killed: false,
      timeToKillMs: null,
      phases: {},
      damageByType: {},
      lastBreakdown: null,
    };

    if (isDummy) {
      existing.defenseProfileId = target.profileId ?? "custom";
      existing.defenseConfig = clone(target.damageDefense ?? {});
      existing.defenseSnapshots ??= [];
      const defenseSnapshot = {
        profileId: target.profileId ?? "custom",
        config: clone(target.damageDefense ?? {}),
      };
      const snapshotKey = JSON.stringify(defenseSnapshot);
      if (!existing.defenseSnapshots.some(snapshot => JSON.stringify(snapshot) === snapshotKey)) {
        existing.defenseSnapshots.push(defenseSnapshot);
      }
    }

    existing.totalDamage += applied;
    existing.hitCount += 1;
    existing.lastHitAt = timestamp;
    existing.finalHealth = isDummy && target.healthMode === "infinite"
      ? null
      : Math.max(0, finite(target.health));
    if (phase) existing.phases[phase] = (existing.phases[phase] ?? 0) + applied;
    const resolvedDamageType = typeof damageType === "string" ? damageType : "unknown";
    const componentResults = Array.isArray(damageResolution?.components) ? damageResolution.components : null;
    const componentTotal = componentResults?.reduce((sum, component) => sum + Math.max(0, finite(component.finalDamage)), 0) ?? 0;
    if (componentTotal > 0 && componentResults.length > 0) {
      for (const component of componentResults) {
        const componentType = component.damageType ?? component.componentType ?? "unknown";
        const componentApplied = applied * Math.max(0, finite(component.finalDamage)) / componentTotal;
        existing.damageByType[componentType] = (existing.damageByType[componentType] ?? 0) + componentApplied;
        metrics.damageByType[componentType] = (metrics.damageByType[componentType] ?? 0) + componentApplied;
      }
    } else {
      existing.damageByType[resolvedDamageType] = (existing.damageByType[resolvedDamageType] ?? 0) + applied;
      metrics.damageByType[resolvedDamageType] = (metrics.damageByType[resolvedDamageType] ?? 0) + applied;
    }
    existing.lastBreakdown = damageResolution ? clone(damageResolution) : null;
    if (damageResolution) {
      metrics.damageBreakdownEvents.push({
        targetId,
        targetKind,
        damageType: resolvedDamageType,
        phase,
        requestedDamage: Math.max(0, finite(requestedDamage)),
        appliedDamage: applied,
        resolution: clone(damageResolution),
        targetDefense: isDummy ? {
          profileId: target.profileId ?? "custom",
          config: clone(target.damageDefense ?? {}),
        } : null,
        timestamp,
      });
      if (metrics.damageBreakdownEvents.length > 300) metrics.damageBreakdownEvents.shift();
    }

    const killedNow = Boolean(!isDummy && (target.isDead || target.health <= 0));
    if (killedNow && !existing.killed) {
      existing.killed = true;
      existing.timeToKillMs = Math.max(0, timestamp - existing.firstHitAt);
      metrics.kills += 1;
    }
    metrics.targets[targetId] = existing;

    metrics.damageEvents += 1;
    metrics.totalDamage += applied;
    metrics.requestedDamage += Math.max(0, finite(requestedDamage));
    metrics.highestHit = Math.max(metrics.highestHit, applied);
    if (targetKind === "boss") metrics.bossDamage += applied;
    else if (targetKind === "enemy") metrics.enemyDamage += applied;
    else if (targetKind === "trainingDummy") metrics.dummyDamage += applied;
    this.updateElapsed(session, timestamp);
    this.persist();
    return true;
  }

  recordAmmoConsumption(weapon, amount = 1, resourceType = "ammo", timestamp = this.now()) {
    const session = this.state.activeSession;
    if (!this.matchesWeapon(weapon) || !session) return false;
    const consumed = Math.max(0, finite(amount));
    if (consumed <= 0) return false;

    session.metrics.ammoConsumed += consumed;
    if (resourceType === "energyCell") session.metrics.energyCellsConsumed += consumed;
    this.updateElapsed(session, timestamp);
    this.persist();
    return true;
  }

  recordEnvironmentDamage(weapon, result, timestamp = this.now()) {
    const session = this.state.activeSession;
    if (!this.matchesWeapon(weapon) || !session || !result?.applied) return false;
    const damage = Math.max(0, finite(result.damage));
    if (damage <= 0) return false;
    session.metrics.environmentDamage += damage;
    const damageType = result.damageResolution?.damageType ?? "unknown";
    session.metrics.damageByType[damageType] = (session.metrics.damageByType[damageType] ?? 0) + damage;
    this.updateElapsed(session, timestamp);
    this.persist();
    return true;
  }

  getLiveSummary() {
    const session = this.state.activeSession;
    if (!session) return null;
    const now = this.now();
    const elapsedMs = Math.max(session.elapsedMs ?? 0, now - session.startedAt);
    const seconds = elapsedMs / 1000;
    const damage = session.metrics.totalDamage;
    const activeWindowMs = session.metrics.damageEvents > 1
      ? Math.max(1, session.lastEventAt - Math.min(...Object.values(session.metrics.targets).map(target => target.firstHitAt)))
      : elapsedMs;
    const liveWindowDamage = (session.recentDamageEvents ?? []).reduce((sum, event) => {
      const age = now - finite(event.timestamp, -Infinity);
      return age >= 0 && age <= 1000 ? sum + Math.max(0, finite(event.damage)) : sum;
    }, 0);
    const liveDps = liveWindowDamage; // Damage in the trailing 1,000 ms, expressed as damage/second.
    return {
      id: session.id,
      weaponName: session.weapon.displayName,
      elapsedMs,
      totalDamage: damage,
      dps: liveDps, // Backward-compatible field now means live rolling DPS.
      liveDps,
      sustainedDps: seconds > 0 ? damage / seconds : 0,
      activeDps: activeWindowMs > 0 ? damage / (activeWindowMs / 1000) : 0,
      hits: session.metrics.damageEvents,
      kills: session.metrics.kills,
      ammoConsumed: session.metrics.ammoConsumed,
      dummyDamage: session.metrics.dummyDamage ?? 0,
      damageByType: clone(session.metrics.damageByType ?? {}),
    };
  }

  stopRecording({ label = null } = {}) {
    const session = this.state.activeSession;
    if (!session) return { ok: false, reason: "No active weapon test." };

    this.updateElapsed(session, this.now());
    const metrics = session.metrics;
    const elapsedMs = Math.max(0, session.elapsedMs);
    const durationSeconds = elapsedMs / 1000;
    const targetReports = Object.values(metrics.targets).map(target => ({ ...target }));
    const killedTargets = targetReports.filter(target => target.killed);
    const firstHitAt = targetReports.length
      ? Math.min(...targetReports.map(target => target.firstHitAt))
      : null;
    const lastHitAt = targetReports.length
      ? Math.max(...targetReports.map(target => target.lastHitAt))
      : null;
    const activeWindowSeconds = firstHitAt !== null && lastHitAt !== null
      ? Math.max(0, (lastHitAt - firstHitAt) / 1000)
      : 0;
    const totalDamage = metrics.totalDamage;

    const report = {
      schemaVersion: 1,
      id: session.id,
      label: label === null ? session.label : String(label).slice(0, 80),
      completedAt: this.now(),
      elapsedMs,
      weapon: clone(session.weapon),
      metrics: {
        ...metrics,
        targets: targetReports,
        averageHitDamage: metrics.damageEvents > 0 ? totalDamage / metrics.damageEvents : 0,
        sustainedDps: durationSeconds > 0 ? totalDamage / durationSeconds : 0,
        activeDps: activeWindowSeconds > 0 ? totalDamage / activeWindowSeconds : 0,
        damagePerCharge: metrics.ammoConsumed > 0 ? totalDamage / metrics.ammoConsumed : null,
        killedTargets: killedTargets.length,
        averageTimeToKillMs: killedTargets.length > 0
          ? killedTargets.reduce((sum, target) => sum + (target.timeToKillMs ?? 0), 0) / killedTargets.length
          : null,
      },
    };

    this.state.reports.unshift(report);
    this.state.reports = this.state.reports.slice(0, MAX_REPORTS);
    this.state.activeSession = null;
    this.persist();
    return { ok: true, report: clone(report) };
  }

  getReports(limit = 10) {
    return this.state.reports.slice(0, Math.max(0, Math.min(MAX_REPORTS, Math.floor(limit)))).map(clone);
  }

  getReport(reportId) {
    const report = this.state.reports.find(candidate => candidate.id === reportId);
    return report ? clone(report) : null;
  }

  compareReports(firstReportId, secondReportId) {
    const first = this.getReport(firstReportId);
    const second = this.getReport(secondReportId);
    if (!first || !second) return null;
    const firstMetrics = first.metrics;
    const secondMetrics = second.metrics;
    const delta = (key) => finite(secondMetrics[key]) - finite(firstMetrics[key]);
    return {
      first: { id: first.id, weaponName: first.weapon.displayName },
      second: { id: second.id, weaponName: second.weapon.displayName },
      totalDamageDelta: delta("totalDamage"),
      sustainedDpsDelta: delta("sustainedDps"),
      averageHitDamageDelta: delta("averageHitDamage"),
      damagePerChargeDelta: finite(secondMetrics.damagePerCharge, 0) - finite(firstMetrics.damagePerCharge, 0),
      killDelta: delta("kills"),
      averageTimeToKillMsDelta: finite(secondMetrics.averageTimeToKillMs, 0) - finite(firstMetrics.averageTimeToKillMs, 0),
    };
  }

  exportReports() {
    return JSON.stringify({ schemaVersion: SCHEMA_VERSION, reports: this.state.reports }, null, 2);
  }

  clearReports() {
    if (this.state.activeSession) return false;
    this.state.reports = [];
    this.persist();
    return true;
  }

  toJSON() {
    return clone(this.state);
  }

  static getRunFlagId() {
    return RUN_FLAG_ID;
  }
}
