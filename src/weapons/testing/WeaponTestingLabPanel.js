function format(value, digits = 1) {
  return Number.isFinite(value) ? Number(value.toFixed(digits)).toString() : "—";
}

function formatLastDamageBreakdown(resolution) {
  if (!resolution) return "No damage received yet.";
  if (Array.isArray(resolution.components) && resolution.components.length > 1) {
    const components = resolution.components.map(component =>
      `${component.damageType}: ${format(component.rawDamage, 2)} → ${format(component.finalDamage, 2)}`
    ).join(" | ");
    return `LAST HIT: ${components} | TOTAL ${format(resolution.finalDamage, 2)}`;
  }
  const armor = resolution.flatArmorBreakdown
    ? Object.entries(resolution.flatArmorBreakdown)
      .filter(([, value]) => value > 0)
      .map(([key, value]) => `${key} ${format(value, 2)}`)
      .join(", ") || "none"
    : format(resolution.flatArmor, 2);
  return `LAST HIT: ${resolution.damageType} ${format(resolution.rawDamage, 2)} | armor ${armor} | resist ${format((resolution.resistance ?? 0) * 100, 0)}% | final ${format(resolution.finalDamage, 2)}`;
}

/** Small developer-only HUD panel for recording and reviewing weapon tests. */
export default class WeaponTestingLabPanel {
  constructor(hudScene, lab) {
    this.hudScene = hudScene;
    this.gameScene = hudScene.gameScene;
    this.lab = lab;
    this.isOpen = false;
    this.lastRenderedText = "";
    this.panelWidth = 470;
    this.panelHeight = 630;

    this.container = hudScene.add.container(0, 0).setScrollFactor(0).setDepth(6000);
    this.background = hudScene.add.rectangle(0, 0, this.panelWidth, this.panelHeight, 0x111827, 0.96)
      .setOrigin(0)
      .setStrokeStyle(2, 0x38bdf8, 0.9);
    this.title = hudScene.add.text(16, 12, "WEAPON TEST LAB  [SHIFT+L]", {
      fontFamily: "sans-serif", fontSize: "18px", color: "#7dd3fc", fontStyle: "bold",
    });
    this.subtitle = hudScene.add.text(16, 39, "Record damage; Shift+N spawns a dummy, Shift+M clears dummies", {
      fontFamily: "sans-serif", fontSize: "10px", color: "#cbd5e1",
    });

    this.statusText = hudScene.add.text(16, 67, "", {
      fontFamily: "monospace", fontSize: "10px", color: "#f8fafc", lineSpacing: 2,
      wordWrap: { width: this.panelWidth - 32 },
    });
    this.spawnDummyButton = this.createButton(16, 172, 210, 24, "SPAWN DUMMY  [SHIFT+N]", () => {
      const result = this.gameScene?.trainingDummyManager?.spawnAtPointer?.();
      this.notice = result?.ok
        ? `Spawned dummy (${result.dummy.profileId}) at cursor.`
        : (result?.reason ?? "Unable to spawn training dummy.");
      this.refresh(true);
    }, 0x155e75, 9);
    this.clearDummiesButton = this.createButton(230, 172, 224, 24, "REMOVE DUMMIES  [SHIFT+M]", () => {
      const removed = this.gameScene?.trainingDummyManager?.removeAll?.() ?? 0;
      this.notice = `Removed ${removed} training dummy target(s).`;
      this.refresh(true);
    }, 0x7f1d1d, 9);
    this.profileButton = this.createButton(16, 202, 438, 24, "CYCLE DEFENSE PROFILE FOR ALL DUMMIES", () => {
      const profile = this.gameScene?.trainingDummyManager?.cycleProfile?.();
      this.notice = profile ? `Applied ${profile.label} to all training dummies.` : "No defense profile selected.";
      this.refresh(true);
    }, 0x334155, 9);

    this.healthModeButton = this.createButton(16, 232, 438, 24, "HEALTH MODE: INFINITE", () => {
      const mode = this.gameScene?.trainingDummyManager?.cycleHealthMode?.();
      this.notice = mode ? `Dummy health mode changed to ${mode}.` : "Unable to change dummy health mode.";
      this.refresh(true);
    }, 0x334155, 10);
    this.lowerHpButton = this.createButton(16, 262, 140, 24, "MAX HP ÷ 2", () => {
      const value = this.gameScene?.trainingDummyManager?.adjustMaxHealthAll?.(0.5);
      this.notice = value ? `Default dummy maximum HP: ${format(value, 0)}.` : "Unable to adjust maximum HP.";
      this.refresh(true);
    }, 0x334155, 10);
    this.raiseHpButton = this.createButton(162, 262, 140, 24, "MAX HP × 2", () => {
      const value = this.gameScene?.trainingDummyManager?.adjustMaxHealthAll?.(2);
      this.notice = value ? `Default dummy maximum HP: ${format(value, 0)}.` : "Unable to adjust maximum HP.";
      this.refresh(true);
    }, 0x334155, 10);
    this.resetHpButton = this.createButton(308, 262, 146, 24, "RESTORE ALL HP", () => {
      const dummies = this.gameScene?.trainingDummyManager?.resetAllHealth?.({ clearDamageHistory: false }) ?? [];
      this.notice = `Restored HP for ${dummies.length} dummy target(s); damage history preserved.`;
      this.refresh(true);
    }, 0x166534, 9);

    this.damageNumbersButton = this.createButton(16, 292, 438, 24, "DUMMY DAMAGE NUMBERS: ON", () => {
      const enabled = this.gameScene?.trainingDummyManager?.toggleDamageNumbersAll?.();
      this.notice = typeof enabled === "boolean"
        ? `Floating damage numbers ${enabled ? "enabled" : "disabled"} for all training dummies.`
        : "Unable to change training dummy damage-number visibility.";
      this.refresh(true);
    }, 0x1e3a5f, 9);

    this.burnTestButton = this.createButton(16, 322, 104, 24, "TEST BURN", () => this.testStatusEffect("burn"), 0x9a3412, 9);
    this.radiationTestButton = this.createButton(126, 322, 104, 24, "TEST RAD", () => this.testStatusEffect("radiation"), 0x4d7c0f, 9);
    this.corrosionTestButton = this.createButton(236, 322, 104, 24, "TEST CORROSION", () => this.testStatusEffect("corrosion"), 0x0f766e, 8);
    this.shockTestButton = this.createButton(346, 322, 108, 24, "TEST SHOCK", () => this.testStatusEffect("shock"), 0x1d4ed8, 9);

    this.startButton = this.createButton(16, 354, 210, 28, "START ACTIVE WEAPON", () => {
      const weapon = this.gameScene?.player?.activeWeapon;
      const result = this.lab?.startRecording(weapon);
      if (!result?.ok) this.notice = result?.reason ?? "No active weapon.";
      else this.notice = `Recording ${weapon.displayName ?? weapon.name}.`;
      this.refresh(true);
    }, 0x155e75);
    this.stopButton = this.createButton(230, 354, 224, 28, "STOP & SAVE REPORT", () => {
      const result = this.lab?.stopRecording();
      this.notice = result?.ok ? `Saved report ${result.report.id}.` : (result?.reason ?? "No active test.");
      this.refresh(true);
    }, 0x166534);

    this.reportsText = hudScene.add.text(16, 394, "", {
      fontFamily: "monospace", fontSize: "10px", color: "#cbd5e1", lineSpacing: 4,
      wordWrap: { width: this.panelWidth - 32 },
    });

    this.clearButton = this.createButton(16, 598, 210, 22, "CLEAR HISTORY", () => {
      const cleared = this.lab?.clearReports();
      this.notice = cleared ? "Saved report history cleared." : "Stop the active test before clearing history.";
      this.refresh(true);
    }, 0x7f1d1d, 10);
    this.closeButton = this.createButton(230, 598, 224, 22, "CLOSE  [SHIFT+L]", () => this.close(), 0x334155, 10);

    this.container.add([
      this.background,
      this.title,
      this.subtitle,
      this.statusText,
      this.spawnDummyButton,
      this.clearDummiesButton,
      this.profileButton,
      this.healthModeButton,
      this.lowerHpButton,
      this.raiseHpButton,
      this.resetHpButton,
      this.damageNumbersButton,
      this.burnTestButton,
      this.radiationTestButton,
      this.corrosionTestButton,
      this.shockTestButton,
      this.startButton,
      this.stopButton,
      this.reportsText,
      this.clearButton,
      this.closeButton,
    ]);
    this.container.setVisible(false);
    this.layout();
  }

  testStatusEffect(effectId) {
    const manager = this.gameScene?.trainingDummyManager;
    const dummies = manager?.getDummies?.() ?? [];
    const system = this.gameScene?.statusEffectSystem;
    if (!system) {
      this.notice = "Status-effect runtime is unavailable in this scene.";
      this.refresh(true);
      return;
    }

    let targets = dummies;
    let targetDescription = "dummy target(s)";
    if (effectId === "shock") {
      const playerSprite = this.gameScene?.player?.sprite;
      const playerPosition = playerSprite ?? this.gameScene?.player;
      const hostileTargets = system.getAllTargets()
        .filter(target => !target?.isTrainingDummy && !target?.isDead && !target?.isDepleted && target?.active !== false)
        .filter(target => !Number.isFinite(target?.health) || target.health > 0)
        .filter(target => !target?.sprite || target.sprite.active !== false);
      hostileTargets.sort((a, b) => {
        const distance = target => Math.hypot(
          (target.sprite?.x ?? target.x ?? 0) - (playerPosition?.x ?? 0),
          (target.sprite?.y ?? target.y ?? 0) - (playerPosition?.y ?? 0),
        );
        return distance(a) - distance(b);
      });
      if (hostileTargets.length) {
        targets = [hostileTargets[0]];
        targetDescription = "nearest enemy/boss";
      } else {
        targets = dummies.slice(0, 1);
        targetDescription = "dummy fallback (no nearby enemy/boss)";
      }
    }

    if (!targets.length) {
      this.notice = effectId === "shock"
        ? "No live enemy, boss or Training Dummy is available for the Shock test."
        : "Spawn at least one Training Dummy before running this status-effect test.";
      this.refresh(true);
      return;
    }

    const results = targets.map(target => system.apply(target, effectId, {
      source: this.gameScene?.player ?? null,
      appliedDamage: 10,
      baseDamage: 10,
      allowChain: true,
    }));
    const applied = results.filter(result => result.applied).length;
    const chained = results.reduce((sum, result) => sum + (result.chainedTargets?.length ?? 0), 0);
    this.notice = `${effectId.toUpperCase()} applied to ${applied}/${targets.length} ${targetDescription}${chained ? `; shock chained to ${chained} nearby target(s)` : ""}.`;
    this.refresh(true);
  }

  createButton(x, y, width, height, label, callback, color = 0x334155, fontSize = 11) {
    const rectangle = this.hudScene.add.rectangle(x, y, width, height, color, 1)
      .setOrigin(0)
      .setStrokeStyle(1, 0x94a3b8, 0.65)
      .setInteractive({ useHandCursor: true });
    const text = this.hudScene.add.text(x + width / 2, y + height / 2, label, {
      fontFamily: "sans-serif", fontSize: `${fontSize}px`, color: "#ffffff", align: "center",
    }).setOrigin(0.5);
    rectangle.on("pointerdown", callback);
    rectangle.on("pointerover", () => rectangle.setAlpha(0.82));
    rectangle.on("pointerout", () => rectangle.setAlpha(1));
    return this.hudScene.add.container(0, 0, [rectangle, text]);
  }

  setButtonLabel(button, label) {
    button?.list?.[1]?.setText?.(label);
  }

  toggle() { this.isOpen ? this.close() : this.open(); }

  open() {
    this.isOpen = true;
    this.container.setVisible(true);
    this.refresh(true);
  }

  close() {
    this.isOpen = false;
    this.container.setVisible(false);
  }

  layout() {
    const width = Math.max(280, this.hudScene.scale.width || 800);
    const height = Math.max(320, this.hudScene.scale.height || 600);
    const scale = Math.min(1, (width - 24) / this.panelWidth, (height - 112) / this.panelHeight);
    const renderedWidth = this.panelWidth * Math.max(0.65, scale);
    const x = Math.max(12, width - renderedWidth - 12);
    this.container.setScale(Math.max(0.65, scale));
    this.container.setPosition(x, 100);
  }

  refresh(force = false) {
    if (!this.isOpen || !this.lab) return;
    const active = this.lab.getLiveSummary();
    const passiveLive = this.lab.getAlwaysOnLiveSummary?.() ?? {
      liveDps: 0, hitsLastSecond: 0, weaponNames: [], lastWeaponName: null,
    };
    const weapon = this.gameScene?.player?.activeWeapon;
    const reports = this.lab.getReports(5);
    const dummyManager = this.gameScene?.trainingDummyManager;
    const dummies = dummyManager?.getDummies?.() ?? [];
    const profile = dummyManager?.currentProfile;
    const dummyDamage = dummies.reduce((sum, dummy) => sum + (dummy.totalDamage ?? 0), 0);
    const latestDummy = [...dummies].sort((a, b) => (b.lastDamageAt ?? 0) - (a.lastDamageAt ?? 0))[0];
    const latestBreakdown = formatLastDamageBreakdown(latestDummy?.lastDamageResolution);
    this.setButtonLabel(this.healthModeButton, `HEALTH MODE: ${(dummyManager?.defaultHealthMode ?? "infinite").toUpperCase()}`);
    this.setButtonLabel(this.damageNumbersButton, `DUMMY DAMAGE NUMBERS: ${(dummyManager?.defaultShowDamageNumbers ?? true) ? "ON" : "OFF"}`);
    this.setButtonLabel(this.lowerHpButton, `MAX HP ÷ 2  (${format((dummyManager?.defaultMaxHealth ?? 1000) / 2, 0)})`);
    this.setButtonLabel(this.raiseHpButton, `MAX HP × 2  (${format((dummyManager?.defaultMaxHealth ?? 1000) * 2, 0)})`);

    const lines = [
      `LIVE DPS (ALL PLAYER WEAPONS): ${format(passiveLive.liveDps, 2)} | ${passiveLive.hitsLastSecond} hit(s) in last second`,
      `ACTIVE WEAPON: ${weapon?.displayName ?? weapon?.name ?? "None"}`,
      `DUMMIES: ${dummies.length} | PROFILE: ${profile?.label ?? "Unarmored"} | MODE: ${dummyManager?.defaultHealthMode ?? "infinite"} | MAX HP: ${format(dummyManager?.defaultMaxHealth ?? 1000, 0)}`,
      `ACTIVE EFFECTS: ${dummies.map(dummy => `${dummy.id}: ${(this.gameScene?.statusEffectSystem?.getActiveEffects?.(dummy) ?? []).map(effect => `${effect.label}${effect.stacks > 1 ? ` x${effect.stacks}` : ""}`).join(", ") || "none"}`).join(" | ") || "none"}`,
      active
        ? `RECORDING: ${active.weaponName} | ${format(active.elapsedMs / 1000, 1)}s | ${format(active.totalDamage, 2)} total\nTEST LIVE DPS ${format(active.liveDps, 2)} | AVG DPS ${format(active.sustainedDps, 2)} | Hits ${active.hits}\nDummy ${format(active.dummyDamage, 1)} | Types: ${Object.entries(active.damageByType ?? {}).map(([type, value]) => `${type} ${format(value, 1)}`).join(" · ") || "none"}`
        : "RECORDING: Off (passive LIVE DPS remains active; start recording to save a report).",
      latestBreakdown,
      this.notice ? `\n${this.notice}` : "",
    ];
    const status = lines.join("\n");
    const reportLines = ["RECENT SAVED REPORTS"];
    if (!reports.length) reportLines.push("No saved reports yet.");
    for (const report of reports) {
      const m = report.metrics;
      const shortName = String(report.weapon.displayName).slice(0, 27);
      reportLines.push(
        `${shortName} | ${format(m.totalDamage, 1)} dmg | ${format(m.sustainedDps, 2)} avg DPS | ${m.kills} kills`
      );
    }
    const recent = reportLines.join("\n");
    const combined = `${status}\n---\n${recent}`;
    if (force || combined !== this.lastRenderedText) {
      this.statusText.setText(status);
      this.reportsText.setText(recent);
      this.lastRenderedText = combined;
    }
  }

  update() { this.refresh(false); }
  destroy() { this.container?.destroy?.(true); }
}
