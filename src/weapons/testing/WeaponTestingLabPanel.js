function format(value, digits = 1) {
  return Number.isFinite(value) ? Number(value.toFixed(digits)).toString() : "—";
}

/** Small developer-only HUD panel for recording and reviewing weapon tests. */
export default class WeaponTestingLabPanel {
  constructor(hudScene, lab) {
    this.hudScene = hudScene;
    this.gameScene = hudScene.gameScene;
    this.lab = lab;
    this.isOpen = false;
    this.lastRenderedText = "";
    this.panelWidth = 410;
    this.panelHeight = 350;

    this.container = hudScene.add.container(0, 0).setScrollFactor(0).setDepth(6000);
    this.background = hudScene.add.rectangle(0, 0, this.panelWidth, this.panelHeight, 0x111827, 0.96)
      .setOrigin(0)
      .setStrokeStyle(2, 0x38bdf8, 0.9);
    this.title = hudScene.add.text(16, 12, "WEAPON TEST LAB  [F2]", {
      fontFamily: "sans-serif", fontSize: "18px", color: "#7dd3fc", fontStyle: "bold",
    });
    this.subtitle = hudScene.add.text(16, 39, "Record actual applied damage and resource use", {
      fontFamily: "sans-serif", fontSize: "11px", color: "#cbd5e1",
    });

    this.statusText = hudScene.add.text(16, 70, "", {
      fontFamily: "monospace", fontSize: "12px", color: "#f8fafc", lineSpacing: 4,
      wordWrap: { width: this.panelWidth - 32 },
    });
    this.reportsText = hudScene.add.text(16, 205, "", {
      fontFamily: "monospace", fontSize: "11px", color: "#cbd5e1", lineSpacing: 4,
      wordWrap: { width: this.panelWidth - 32 },
    });

    this.startButton = this.createButton(16, 165, 175, 28, "START ACTIVE WEAPON", () => {
      const weapon = this.gameScene?.player?.activeWeapon;
      const result = this.lab?.startRecording(weapon);
      if (!result?.ok) this.notice = result?.reason ?? "No active weapon.";
      else this.notice = `Recording ${weapon.displayName ?? weapon.name}.`;
      this.refresh(true);
    }, 0x155e75);
    this.stopButton = this.createButton(201, 165, 190, 28, "STOP & SAVE REPORT", () => {
      const result = this.lab?.stopRecording();
      this.notice = result?.ok ? `Saved report ${result.report.id}.` : (result?.reason ?? "No active test.");
      this.refresh(true);
    }, 0x166534);
    this.clearButton = this.createButton(16, 318, 175, 22, "CLEAR HISTORY", () => {
      const cleared = this.lab?.clearReports();
      this.notice = cleared ? "Saved report history cleared." : "Stop the active test before clearing history.";
      this.refresh(true);
    }, 0x7f1d1d, 10);
    this.closeButton = this.createButton(201, 318, 190, 22, "CLOSE  [F2]", () => this.close(), 0x334155, 10);

    this.container.add([
      this.background,
      this.title,
      this.subtitle,
      this.statusText,
      this.reportsText,
      this.startButton,
      this.stopButton,
      this.clearButton,
      this.closeButton,
    ]);
    this.container.setVisible(false);
    this.layout();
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
    // Return a container-like object so the label follows the button and can be
    // managed by the parent HUD layer as one logical child.
    return this.hudScene.add.container(0, 0, [rectangle, text]);
  }

  toggle() {
    this.isOpen ? this.close() : this.open();
  }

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
    const weapon = this.gameScene?.player?.activeWeapon;
    const reports = this.lab.getReports(5);
    const lines = [
      `ACTIVE WEAPON: ${weapon?.displayName ?? weapon?.name ?? "None"}`,
      active
        ? `RECORDING: ${active.weaponName}\nElapsed ${format(active.elapsedMs / 1000, 1)}s  |  Damage ${format(active.totalDamage, 2)}\nDPS ${format(active.dps, 2)}  |  Hits ${active.hits}  |  Kills ${active.kills}\nAmmo / cells used: ${format(active.ammoConsumed, 1)}`
        : "STATUS: Not recording. Start a test with the active weapon.",
      this.notice ? `\n${this.notice}` : "",
    ];
    const status = lines.join("\n");
    const reportLines = ["RECENT SAVED REPORTS"];
    if (!reports.length) reportLines.push("No saved reports yet.");
    for (const report of reports) {
      const m = report.metrics;
      const shortName = String(report.weapon.displayName).slice(0, 27);
      reportLines.push(
        `${shortName} | ${format(m.totalDamage, 1)} dmg | ${format(m.sustainedDps, 2)} DPS | ${m.kills} kills`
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

  update() {
    this.refresh(false);
  }

  destroy() {
    this.container?.destroy?.(true);
  }
}
