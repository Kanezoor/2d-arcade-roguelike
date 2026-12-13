const ALL_TEST_ENEMIES_SELECTION = "__all_test_enemies__";
const ALL_TEST_ENTITIES_SELECTION = "__all_test_entities__";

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
    this.panelHeight = 972;
    this.activeTab = "weapons";
    this.spawnCategory = "enemy";
    this.spawnEnemyType = "blue";
    this.spawnObstacleType = "wooden_barricade";
    this.spawnQuantity = 1;
    this.spawnLayout = "near-player";
    this.spawnBehaviorMode = "full-ai";
    this.spawnHealthMode = "normal";
    this.selectedSpawnEntityId = null;
    this.multiSelectEnabled = false;
    this.selectedSpawnEntityIds = new Set();
    this.batchStatusEffectId = "burn";
    this.spawnDropdownControls = {};
    this.dropdownPageIndices = new Map();
    this.activeDropdownBounds = null;
    this.activeDropdownTriggerBounds = null;
    this.activeDropdownId = null;

    this.container = hudScene.add.container(0, 0).setScrollFactor(0).setDepth(6000);
    this.background = hudScene.add.rectangle(0, 0, this.panelWidth, this.panelHeight, 0x111827, 0.96)
      .setOrigin(0)
      .setStrokeStyle(2, 0x38bdf8, 0.9);
    this.title = hudScene.add.text(16, 12, "COMBAT TEST LAB  [SHIFT+L]", {
      fontFamily: "sans-serif", fontSize: "18px", color: "#7dd3fc", fontStyle: "bold",
    });
    this.subtitle = hudScene.add.text(16, 39, "Weapon analytics, real enemy and obstacle spawning", {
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

    this.weaponContent = hudScene.add.container(0, 0, [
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
    this.spawnContent = hudScene.add.container(0, 0);
    this.dropdownOverlay = hudScene.add.container(0, 0).setDepth(100);
    this.dropdownOutsidePointerHandler = pointer => {
      if (!this.isOpen || !this.activeDropdownBounds || !this.dropdownOverlay?.list?.length) return;
      const scaleX = Number(this.container?.scaleX) || 1;
      const scaleY = Number(this.container?.scaleY) || 1;
      const localX = (Number(pointer?.x) - (Number(this.container?.x) || 0)) / scaleX;
      const localY = (Number(pointer?.y) - (Number(this.container?.y) || 0)) / scaleY;
      const bounds = this.activeDropdownBounds;
      const trigger = this.activeDropdownTriggerBounds;
      const isInside = rect => rect &&
        localX >= rect.x && localX <= rect.x + rect.width &&
        localY >= rect.y && localY <= rect.y + rect.height;
      // Phaser can emit the Scene-level pointerdown after the GameObject's
      // pointerdown callback. In that ordering the trigger has already opened
      // the list, so treat that trigger as part of the active dropdown rather
      // than immediately dismissing the list on the same physical click.
      const inside = Number.isFinite(localX) && Number.isFinite(localY) &&
        (isInside(bounds) || isInside(trigger));
      if (!inside) this.closeDropdown();
    };
    this.hudScene.input?.on?.("pointerdown", this.dropdownOutsidePointerHandler);
    this.initSpawnTab();
    this.weaponsTabButton = this.createButton(258, 10, 92, 26, "WEAPONS", () => this.setActiveTab("weapons"), 0x155e75, 9);
    this.spawnTabButton = this.createButton(356, 10, 98, 26, "SPAWN", () => this.setActiveTab("spawn"), 0x334155, 9);

    this.container.add([
      this.background,
      this.title,
      this.subtitle,
      this.weaponsTabButton,
      this.spawnTabButton,
      this.weaponContent,
      this.spawnContent,
      this.dropdownOverlay,
    ]);
    this.setActiveTab("weapons");
    this.container.setVisible(false);
    this.layout();
  }

  setActiveTab(tab) {
    this.activeTab = tab === "spawn" ? "spawn" : "weapons";
    this.weaponContent?.setVisible?.(this.activeTab === "weapons");
    this.spawnContent?.setVisible?.(this.activeTab === "spawn");
    this.closeDropdown();
    this.weaponsTabButton?.list?.[0]?.setFillStyle?.(this.activeTab === "weapons" ? 0x155e75 : 0x334155, 1);
    this.spawnTabButton?.list?.[0]?.setFillStyle?.(this.activeTab === "spawn" ? 0x155e75 : 0x334155, 1);
    this.title?.setText?.(this.activeTab === "spawn" ? "COMBAT TEST LAB  /  SPAWN" : "COMBAT TEST LAB  [SHIFT+L]");
    if (this.activeTab === "spawn") this.refreshSpawnTab();
  }

  closeDropdown() {
    this.dropdownOverlay?.removeAll?.(true);
    this.activeDropdownBounds = null;
    this.activeDropdownTriggerBounds = null;
    this.activeDropdownId = null;
  }

  createDropdownControl(id, x, y, width, title, getOptions, getValue, onSelect) {
    const label = this.hudScene.add.text(x, y, title, {
      fontFamily: "sans-serif", fontSize: "10px", color: "#94a3b8", fontStyle: "bold",
    });
    const button = this.createButton(x, y + 15, width, 27, "", () => {
      const options = getOptions() ?? [];
      if (!options.length) return;
      this.openDropdown(id, x, y + 44, width, options, onSelect, { x, y: y + 15, width, height: 27 }, getOptions);
    }, 0x334155, 10);
    const root = this.hudScene.add.container(0, 0, [label, button]);
    this.spawnContent.add(root);
    const control = {
      root,
      button,
      setLabel: value => this.setButtonLabel(button, value),
      getValue,
      getOptions,
      onSelect,
      x,
      y: y + 44,
      width,
    };
    this.spawnDropdownControls[id] = control;
    return control;
  }

  openDropdown(id, x, y, width, options, onSelect, triggerBounds = null, optionsProvider = null) {
    this.closeDropdown();
    this.activeDropdownTriggerBounds = triggerBounds;
    const pageSize = 12;
    const hasPages = options.length > pageSize;
    const pageCount = Math.max(1, Math.ceil(options.length / pageSize));
    let page = Math.max(0, Math.min(this.dropdownPageIndices.get(id) ?? 0, pageCount - 1));
    const rowHeight = 23;

    const renderPage = () => {
      this.dropdownOverlay.removeAll(true);
      const startIndex = page * pageSize;
      const visibleOptions = options.slice(startIndex, startIndex + pageSize);
      const footerHeight = hasPages ? 31 : 8;
      const menuHeight = visibleOptions.length * rowHeight + footerHeight;
      const menuY = y + menuHeight > this.panelHeight - 34
        ? Math.max(58, y - menuHeight - 5)
        : y;
      const menuX = Math.max(12, Math.min(x, this.panelWidth - width - 12));
      this.activeDropdownId = id;
      this.activeDropdownBounds = { x: menuX, y: menuY, width, height: menuHeight };
      const background = this.hudScene.add.rectangle(menuX, menuY, width, menuHeight, 0x0b1220, 0.99)
        .setOrigin(0)
        .setStrokeStyle(1, 0x38bdf8, 0.9);
      this.dropdownOverlay.add(background);
      visibleOptions.forEach((option, index) => {
        const value = typeof option === "string" ? option : option.value;
        const label = typeof option === "string" ? option : option.label;
        const button = this.createButton(menuX + 4, menuY + 4 + index * rowHeight, width - 8, rowHeight - 1,
          String(label).slice(0, 48), () => {
            this.dropdownPageIndices.set(id, page);
            const keepOpen = onSelect(value) === true;
            if (!keepOpen) this.closeDropdown();
            this.refreshSpawnTab();
            if (keepOpen && this.isOpen && this.activeTab === "spawn") {
              this.openDropdown(id, x, y, width, optionsProvider?.() ?? options, onSelect, triggerBounds, optionsProvider);
            }
          }, 0x1e293b, 9);
        this.dropdownOverlay.add(button);
      });

      if (hasPages) {
        const footerY = menuY + 4 + visibleOptions.length * rowHeight;
        const navWidth = Math.max(76, Math.floor((width - 24) / 2));
        const previousButton = this.createButton(menuX + 4, footerY, navWidth, 23, "‹ PREVIOUS", () => {
          page = Math.max(0, page - 1);
          this.dropdownPageIndices.set(id, page);
          renderPage();
        }, page > 0 ? 0x334155 : 0x1f2937, 8);
        const nextButton = this.createButton(menuX + width - navWidth - 4, footerY, navWidth, 23, "NEXT ›", () => {
          page = Math.min(pageCount - 1, page + 1);
          this.dropdownPageIndices.set(id, page);
          renderPage();
        }, page < pageCount - 1 ? 0x334155 : 0x1f2937, 8);
        if (page === 0) previousButton.list?.[0]?.disableInteractive?.();
        if (page >= pageCount - 1) nextButton.list?.[0]?.disableInteractive?.();
        this.dropdownOverlay.add([previousButton, nextButton]);
        const pageLabel = this.hudScene.add.text(menuX + width / 2, footerY + 11, `${page + 1}/${pageCount}`, {
          fontFamily: "monospace", fontSize: "8px", color: "#cbd5e1", backgroundColor: "#0b1220",
        }).setOrigin(0.5);
        this.dropdownOverlay.add(pageLabel);
      }
    };

    renderPage();
  }

  initSpawnTab() {
    this.spawnHeading = this.hudScene.add.text(16, 67, "SPAWN REAL GAME ENTITIES", {
      fontFamily: "sans-serif", fontSize: "13px", color: "#7dd3fc", fontStyle: "bold",
    });
    this.spawnHint = this.hudScene.add.text(16, 84, "Spawned enemies use normal AI, damage, score and XP rewards.", {
      fontFamily: "sans-serif", fontSize: "9px", color: "#cbd5e1",
    });
    this.spawnContent.add([this.spawnHeading, this.spawnHint]);

    this.createDropdownControl("category", 16, 104, 438, "CATEGORY", () => [
      { value: "enemy", label: "ENEMIES" },
      { value: "obstacle", label: "OBSTACLES" },
    ], () => this.spawnCategory, value => {
      this.spawnCategory = value;
      this.spawnQuantity = 1;
      this.spawnEnemyType = "blue";
      this.spawnObstacleType = "wooden_barricade";
      if (this.spawnCategory === "obstacle" && this.spawnLayout === "formation") this.spawnLayout = "near-player";
      this.refreshSpawnTab();
    });
    this.createDropdownControl("type", 16, 164, 438, "ENEMY / OBSTACLE TYPE", () => this.getSpawnTypeOptions(),
      () => this.spawnCategory === "enemy" ? this.spawnEnemyType : this.spawnObstacleType,
      value => {
        if (this.spawnCategory === "enemy") this.spawnEnemyType = value;
        else this.spawnObstacleType = value;
      });
    this.createDropdownControl("quantity", 16, 212, 210, "QUANTITY", () => {
      if (this.spawnCategory === "obstacle" || this.spawnEnemyType === "boss") {
        return [{ value: 1, label: "1 (SINGLE ENTITY)" }];
      }
      return [1, 3, 5, 10].map(value => ({ value, label: String(value) }));
    },
      () => this.spawnCategory === "enemy" && this.spawnEnemyType !== "boss" ? this.spawnQuantity : 1,
      value => { this.spawnQuantity = value; });
    this.createDropdownControl("layout", 242, 212, 212, "PLACEMENT", () => this.spawnCategory === "enemy" ? [
      { value: "near-player", label: "NEAR PLAYER" },
      { value: "formation", label: "WIDE FORMATION" },
      { value: "at-cursor", label: "AT CURSOR" },
    ] : [
      { value: "near-player", label: "NEAR PLAYER" },
      { value: "at-cursor", label: "AT CURSOR" },
    ], () => this.spawnLayout, value => { this.spawnLayout = value; });

    this.spawnActorDefaultsHeading = this.hudScene.add.text(16, 260, "NEW ENEMY DEFAULTS", {
      fontFamily: "sans-serif", fontSize: "11px", color: "#7dd3fc", fontStyle: "bold",
    });
    this.spawnContent.add(this.spawnActorDefaultsHeading);
    this.createDropdownControl("spawnBehavior", 16, 274, 438, "BEHAVIOR ON SPAWN", () => this.getActorBehaviorModeOptions(),
      () => this.spawnBehaviorMode,
      value => { this.spawnBehaviorMode = value; });
    this.createDropdownControl("spawnHealth", 16, 328, 438, "HEALTH ON SPAWN", () => this.getActorHealthModeOptions(),
      () => this.spawnHealthMode,
      value => { this.spawnHealthMode = value; });

    this.spawnButton = this.createButton(16, 382, 438, 30, "SPAWN SELECTED ENTITY  [SHIFT+B]", () => this.spawnSelected(), 0x155e75, 11);
    this.spawnContent.add(this.spawnButton);
    this.spawnResultText = this.hudScene.add.text(16, 418, "No test entities spawned in this room.", {
      fontFamily: "monospace", fontSize: "10px", color: "#cbd5e1", lineSpacing: 3,
      wordWrap: { width: this.panelWidth - 32 },
    });
    this.spawnContent.add(this.spawnResultText);

    this.selectedEntityLabel = this.hudScene.add.text(16, 456, "CURRENT TEST ENTITIES", {
      fontFamily: "sans-serif", fontSize: "11px", color: "#7dd3fc", fontStyle: "bold",
    });
    this.spawnContent.add(this.selectedEntityLabel);
    this.createDropdownControl("selected", 16, 470, 438, "SELECTED ENTITY / GROUP", () => this.getSelectableTestEntities(),
      () => this.multiSelectEnabled ? [...this.selectedSpawnEntityIds] : this.selectedSpawnEntityId,
      value => this.selectTestEntityOption(value));
    this.multiSelectButton = this.createButton(16, 514, 438, 24, "MULTI-SELECTION: OFF", () => this.toggleMultiSelection(), 0x334155, 9);
    this.spawnContent.add(this.multiSelectButton);

    this.actorControlsHeading = this.hudScene.add.text(16, 546, "SELECTED ENEMY / BOSS CONTROLS", {
      fontFamily: "sans-serif", fontSize: "11px", color: "#7dd3fc", fontStyle: "bold",
    });
    this.spawnContent.add(this.actorControlsHeading);
    this.createDropdownControl("actorBehavior", 16, 560, 438, "BEHAVIOR MODE", () => this.getActorBehaviorOptions(),
      () => this.getSelectedActorControlState()?.behaviorMode ?? "full-ai",
      value => this.setSelectedActorBehavior(value));
    this.createDropdownControl("actorHealth", 16, 614, 438, "HEALTH MODE", () => this.getActorHealthOptions(),
      () => this.getSelectedActorControlState()?.healthMode ?? "normal",
      value => this.setSelectedActorHealth(value));

    this.batchStatusHeading = this.hudScene.add.text(16, 665, "BATCH STATUS EFFECTS", {
      fontFamily: "sans-serif", fontSize: "11px", color: "#7dd3fc", fontStyle: "bold",
    });
    this.spawnContent.add(this.batchStatusHeading);
    this.createDropdownControl("batchStatus", 16, 678, 438, "APPLY STATUS TO SELECTED ENEMIES / BOSSES", () => this.getBatchStatusOptions(),
      () => this.batchStatusEffectId,
      value => { this.batchStatusEffectId = value; });
    this.applyStatusButton = this.createButton(16, 732, 210, 26, "APPLY TO SELECTED", () => this.applyStatusToSelected(), 0x155e75, 9);
    this.clearStatusesButton = this.createButton(230, 732, 224, 26, "CLEAR SELECTED STATUSES", () => this.clearStatusesFromSelected(), 0x7f1d1d, 9);
    this.batchStatusResultText = this.hudScene.add.text(16, 764, "Statuses affect selected enemies and bosses; obstacles are ignored.", {
      fontFamily: "monospace", fontSize: "9px", color: "#cbd5e1", lineSpacing: 2,
      wordWrap: { width: this.panelWidth - 32 },
    });
    this.spawnContent.add([this.applyStatusButton, this.clearStatusesButton, this.batchStatusResultText]);

    this.removeSelectedButton = this.createButton(16, 806, 210, 26, "REMOVE SELECTED", () => {
      const entries = this.getSelectedTestEntityEntries();
      const manager = this.gameScene?.testLabSpawnManager;
      let removed = 0;
      for (const entry of entries) if (manager?.remove?.(entry.id)) removed += 1;
      if (this.multiSelectEnabled) this.selectedSpawnEntityIds.clear();
      else this.selectedSpawnEntityId = null;
      this.notice = removed ? `Removed ${removed} selected test entity/entities.` : "Select a live test entity first.";
      this.refreshSpawnTab();
    }, 0x7f1d1d, 9);
    this.removeAllTestButton = this.createButton(230, 806, 224, 26, "REMOVE ALL TEST ENTITIES", () => {
      const removed = this.gameScene?.testLabSpawnManager?.removeAll?.() ?? 0;
      this.selectedSpawnEntityId = null;
      this.selectedSpawnEntityIds.clear();
      this.notice = `Removed ${removed} test entity/entities.`;
      this.refreshSpawnTab();
    }, 0x7f1d1d, 9);
    this.spawnedListText = this.hudScene.add.text(16, 840, "", {
      fontFamily: "monospace", fontSize: "8px", color: "#94a3b8", lineSpacing: 2,
      wordWrap: { width: this.panelWidth - 32 },
    });
    this.spawnContent.add([this.removeSelectedButton, this.removeAllTestButton, this.spawnedListText]);
    this.spawnCloseButton = this.createButton(230, 936, 224, 22, "CLOSE  [SHIFT+L]", () => this.close(), 0x334155, 10);
    this.spawnContent.add(this.spawnCloseButton);
  }

  getSpawnTypeOptions() {
    const manager = this.gameScene?.testLabSpawnManager;
    return this.spawnCategory === "enemy"
      ? (manager?.getEnemyTypes?.() ?? []).map(item => ({ value: item.id, label: item.label }))
      : (manager?.getObstacleTypes?.() ?? []).map(item => ({ value: item.id, label: item.label }));
  }

  getSelectedTestEntityEntries() {
    const entries = this.gameScene?.testLabSpawnManager?.getEntries?.() ?? [];
    if (this.multiSelectEnabled) return entries.filter(entry => this.selectedSpawnEntityIds.has(entry.id));
    if (this.selectedSpawnEntityId === ALL_TEST_ENTITIES_SELECTION) return entries;
    if (this.selectedSpawnEntityId === ALL_TEST_ENEMIES_SELECTION) {
      return entries.filter(entry => entry.kind === "enemy" || entry.kind === "boss");
    }
    const selected = entries.find(entry => entry.id === this.selectedSpawnEntityId);
    return selected ? [selected] : [];
  }

  getSelectedTestEntityEntry() {
    const entries = this.getSelectedTestEntityEntries();
    return entries.length === 1 ? entries[0] : null;
  }

  getSelectedActorEntries() {
    return this.getSelectedTestEntityEntries().filter(entry => entry.kind === "enemy" || entry.kind === "boss");
  }

  getSelectedActorControlState() {
    const manager = this.gameScene?.testLabSpawnManager;
    const entries = this.getSelectedActorEntries();
    if (!entries.length) return null;
    const states = entries.map(entry => manager?.getActorControlState?.(entry.id) ?? entry);
    const summarize = key => {
      const values = [...new Set(states.map(state => state?.[key] ?? (key === "behaviorMode" ? "full-ai" : "normal")))];
      return values.length === 1 ? values[0] : "mixed";
    };
    return {
      behaviorMode: summarize("behaviorMode"),
      healthMode: summarize("healthMode"),
      selectedCount: entries.length,
    };
  }

  toggleMultiSelection() {
    const entries = this.gameScene?.testLabSpawnManager?.getEntries?.() ?? [];
    if (!this.multiSelectEnabled) {
      this.selectedSpawnEntityIds.clear();
      if (this.selectedSpawnEntityId === ALL_TEST_ENTITIES_SELECTION) {
        for (const entry of entries) this.selectedSpawnEntityIds.add(entry.id);
      } else if (this.selectedSpawnEntityId === ALL_TEST_ENEMIES_SELECTION) {
        for (const entry of entries) if (entry.kind === "enemy" || entry.kind === "boss") this.selectedSpawnEntityIds.add(entry.id);
      } else if (this.selectedSpawnEntityId) {
        this.selectedSpawnEntityIds.add(this.selectedSpawnEntityId);
      }
      this.selectedSpawnEntityId = null;
      this.multiSelectEnabled = true;
    } else {
      const selected = [...this.selectedSpawnEntityIds];
      const actorEntries = entries.filter(entry => entry.kind === "enemy" || entry.kind === "boss");
      if (entries.length && selected.length === entries.length) this.selectedSpawnEntityId = ALL_TEST_ENTITIES_SELECTION;
      else if (actorEntries.length && actorEntries.every(entry => this.selectedSpawnEntityIds.has(entry.id)) && selected.length === actorEntries.length) {
        this.selectedSpawnEntityId = ALL_TEST_ENEMIES_SELECTION;
      } else this.selectedSpawnEntityId = selected[0] ?? null;
      this.selectedSpawnEntityIds.clear();
      this.multiSelectEnabled = false;
    }
    this.closeDropdown();
    this.refreshSpawnTab();
  }

  selectTestEntityOption(value) {
    const entries = this.gameScene?.testLabSpawnManager?.getEntries?.() ?? [];
    if (!this.multiSelectEnabled) {
      this.selectedSpawnEntityId = value;
      this.selectedSpawnEntityIds.clear();
      return false;
    }
    const toggleEntries = selectedEntries => {
      const ids = selectedEntries.map(entry => entry.id);
      const allSelected = ids.length > 0 && ids.every(id => this.selectedSpawnEntityIds.has(id));
      for (const id of ids) {
        if (allSelected) this.selectedSpawnEntityIds.delete(id);
        else this.selectedSpawnEntityIds.add(id);
      }
    };
    if (value === ALL_TEST_ENTITIES_SELECTION) toggleEntries(entries);
    else if (value === ALL_TEST_ENEMIES_SELECTION) toggleEntries(entries.filter(entry => entry.kind === "enemy" || entry.kind === "boss"));
    else {
      const entry = entries.find(candidate => candidate.id === value);
      if (entry) {
        if (this.selectedSpawnEntityIds.has(value)) this.selectedSpawnEntityIds.delete(value);
        else this.selectedSpawnEntityIds.add(value);
      }
    }
    return true;
  }

  getActorBehaviorModeOptions() {
    return [
      { value: "full-ai", label: "FULL AI" },
      { value: "passive-target", label: "PASSIVE TARGET" },
      { value: "stationary-attacker", label: "STATIONARY ATTACKER" },
      { value: "immobile-ai", label: "IMMOBILE AI" },
    ];
  }

  getActorHealthModeOptions() {
    return [
      { value: "normal", label: "NORMAL (CAN DIE)" },
      { value: "immortal", label: "IMMORTAL (CANNOT DIE)" },
    ];
  }

  getActorBehaviorOptions() {
    return this.getSelectedActorControlState() ? this.getActorBehaviorModeOptions() : [];
  }

  getActorHealthOptions() {
    return this.getSelectedActorControlState() ? this.getActorHealthModeOptions() : [];
  }

  setSelectedActorBehavior(mode) {
    const manager = this.gameScene?.testLabSpawnManager;
    const entries = this.getSelectedActorEntries();
    let count = 0;
    if (!entries.length) {
      this.notice = "Select at least one spawned enemy or boss first.";
    } else if (!this.multiSelectEnabled && this.selectedSpawnEntityId === ALL_TEST_ENEMIES_SELECTION) {
      const result = manager?.setActorBehaviorModeAll?.(mode);
      count = result?.count ?? 0;
      this.notice = result?.ok ? `Set ${mode.replaceAll("-", " ")} for ${count} test enemy/enemy(ies).` : (result?.reason ?? "No test actors were updated.");
    } else {
      for (const entry of entries) if (manager?.setActorBehaviorMode?.(entry.id, mode)?.ok) count += 1;
      this.notice = `Set ${mode.replaceAll("-", " ")} for ${count} test enemy/enemy(ies).`;
    }
    this.refreshSpawnTab();
  }

  setSelectedActorHealth(mode) {
    const manager = this.gameScene?.testLabSpawnManager;
    const entries = this.getSelectedActorEntries();
    let count = 0;
    if (!entries.length) {
      this.notice = "Select at least one spawned enemy or boss first.";
    } else if (!this.multiSelectEnabled && this.selectedSpawnEntityId === ALL_TEST_ENEMIES_SELECTION) {
      const result = manager?.setActorHealthModeAll?.(mode);
      count = result?.count ?? 0;
      this.notice = result?.ok ? `Set ${mode} health for ${count} test enemy/enemy(ies).` : (result?.reason ?? "No test actors were updated.");
    } else {
      for (const entry of entries) if (manager?.setActorHealthMode?.(entry.id, mode)?.ok) count += 1;
      this.notice = `Set ${mode} health for ${count} test enemy/enemy(ies).`;
    }
    this.refreshSpawnTab();
  }

  getSelectableTestEntities() {
    const entries = this.gameScene?.testLabSpawnManager?.getEntries?.() ?? [];
    const actorEntries = entries.filter(entry => entry.kind === "enemy" || entry.kind === "boss");
    const selectedIds = this.multiSelectEnabled ? this.selectedSpawnEntityIds : new Set();
    const allActorsSelected = actorEntries.length > 0 && actorEntries.every(entry => selectedIds.has(entry.id));
    const allEntitiesSelected = entries.length > 0 && entries.every(entry => selectedIds.has(entry.id));
    const marker = value => this.multiSelectEnabled && value ? "✓ " : "";
    return [
      { value: ALL_TEST_ENEMIES_SELECTION, label: `${marker(allActorsSelected || (!this.multiSelectEnabled && this.selectedSpawnEntityId === ALL_TEST_ENEMIES_SELECTION))}ALL ENEMIES / BOSSES (${actorEntries.length})` },
      { value: ALL_TEST_ENTITIES_SELECTION, label: `${marker(allEntitiesSelected || (!this.multiSelectEnabled && this.selectedSpawnEntityId === ALL_TEST_ENTITIES_SELECTION))}ALL TEST ENTITIES (${entries.length})` },
      ...entries.map(entry => ({
        value: entry.id,
        label: `${marker(selectedIds.has(entry.id))}${entry.kind.toUpperCase()}: ${entry.label}${entry.destroyed ? " (DESTROYED)" : ""}`,
      })),
    ];
  }

  getBatchStatusOptions() {
    const registry = this.gameScene?.statusEffectSystem?.registry;
    const definitions = registry?.list?.() ?? [
      { id: "burn", label: "Burn" },
      { id: "radiation", label: "Radiation" },
      { id: "corrosion", label: "Corrosion" },
      { id: "shock", label: "Shock" },
    ];
    return definitions.map(definition => ({ value: definition.id, label: String(definition.label ?? definition.id).toUpperCase() }));
  }

  applyStatusToSelected() {
    const system = this.gameScene?.statusEffectSystem;
    const entries = this.getSelectedActorEntries();
    if (!system || !entries.length) {
      this.batchStatusResultText?.setText?.("Select at least one test enemy or boss. Obstacles do not receive actor status effects.");
      return;
    }
    let applied = 0;
    let rejected = 0;
    const source = this.gameScene?.player ?? null;
    for (const entry of entries) {
      const result = system.apply(entry.entity, this.batchStatusEffectId, {
        source,
        appliedDamage: 10,
        baseDamage: 10,
        allowChain: false,
        metadata: { origin: "combat-test-lab-batch" },
      });
      if (result?.applied) applied += 1;
      else rejected += 1;
    }
    const ignored = this.getSelectedTestEntityEntries().filter(entry => entry.kind === "obstacle").length;
    this.batchStatusResultText?.setText?.(`${this.batchStatusEffectId.toUpperCase()}: applied to ${applied}/${entries.length}; rejected ${rejected}${ignored ? `; ${ignored} obstacle(s) ignored` : ""}.`);
  }

  clearStatusesFromSelected() {
    const system = this.gameScene?.statusEffectSystem;
    const entries = this.getSelectedActorEntries();
    if (!system || !entries.length) {
      this.batchStatusResultText?.setText?.("Select at least one test enemy or boss. Obstacles do not receive actor status effects.");
      return;
    }
    let cleared = 0;
    let targets = 0;
    for (const entry of entries) {
      const effects = system.getActiveEffects?.(entry.entity) ?? [];
      if (effects.length) targets += 1;
      cleared += effects.length;
      system.clearTarget?.(entry.entity);
    }
    this.batchStatusResultText?.setText?.(`Cleared ${cleared} active status effect(s) from ${entries.length} selected actor(s); ${targets} had active effects.`);
  }

  spawnSelectedFromHotkey() {
    // Shift+B is deliberately scoped to the visible Spawn tab so it cannot
    // create entities unexpectedly while the lab is closed or on Weapons.
    if (!this.isOpen || this.activeTab !== "spawn") return false;
    this.spawnSelected();
    return true;
  }

  spawnSelected() {
    const manager = this.gameScene?.testLabSpawnManager;
    const typeId = this.spawnCategory === "enemy" ? this.spawnEnemyType : this.spawnObstacleType;
    const selectedLayout = this.spawnCategory === "obstacle" && this.spawnLayout === "formation"
      ? "near-player"
      : this.spawnLayout;
    const result = manager?.spawn?.(this.spawnCategory, typeId, {
      quantity: this.spawnCategory === "enemy" ? this.spawnQuantity : 1,
      layout: selectedLayout,
      behaviorMode: this.spawnBehaviorMode,
      healthMode: this.spawnHealthMode,
    });
    if (!result?.ok) {
      this.notice = result?.reason ?? "Unable to spawn the selected test entity.";
    } else {
      if (this.multiSelectEnabled) {
        for (const entry of result.entries ?? []) this.selectedSpawnEntityIds.add(entry.id);
      } else {
        this.selectedSpawnEntityId = result.entries?.[0]?.id ?? this.selectedSpawnEntityId;
      }
      const failed = result.failedCount ? `; ${result.failedCount} could not be placed` : "";
      this.notice = `Spawned ${result.spawnedCount} ${this.spawnCategory === "enemy" ? "enemy/enemies" : "obstacle"}${failed}. Normal enemy rewards remain enabled.`;
    }
    this.refreshSpawnTab();
  }

  refreshSpawnTab() {
    const category = this.spawnCategory === "enemy" ? "ENEMIES" : "OBSTACLES";
    const selectedType = this.getSpawnTypeOptions().find(option => option.value ===
      (this.spawnCategory === "enemy" ? this.spawnEnemyType : this.spawnObstacleType));
    this.spawnDropdownControls.category?.setLabel(`CATEGORY: ${category}`);
    this.spawnDropdownControls.type?.setLabel(`TYPE: ${selectedType?.label ?? "SELECT TYPE"}`);
    const singleEntity = this.spawnCategory === "obstacle" || this.spawnEnemyType === "boss";
    this.spawnDropdownControls.quantity?.setLabel(`QUANTITY: ${singleEntity ? 1 : this.spawnQuantity}`);
    const placementLabel = this.spawnLayout === "formation" ? "WIDE FORMATION"
      : this.spawnLayout === "at-cursor" ? "AT CURSOR" : "NEAR PLAYER";
    this.spawnDropdownControls.layout?.setLabel(`PLACEMENT: ${placementLabel}`);

    const entries = this.gameScene?.testLabSpawnManager?.getEntries?.() ?? [];
    if (this.multiSelectEnabled) {
      for (const id of [...this.selectedSpawnEntityIds]) if (!entries.some(entry => entry.id === id)) this.selectedSpawnEntityIds.delete(id);
    } else if (this.selectedSpawnEntityId !== ALL_TEST_ENEMIES_SELECTION && this.selectedSpawnEntityId !== ALL_TEST_ENTITIES_SELECTION && !entries.some(entry => entry.id === this.selectedSpawnEntityId)) {
      this.selectedSpawnEntityId = entries[0]?.id ?? null;
    }
    const selectedEntries = this.getSelectedTestEntityEntries();
    const selectedActorEntries = selectedEntries.filter(entry => entry.kind === "enemy" || entry.kind === "boss");
    const selectedLabel = this.multiSelectEnabled
      ? `SELECTED: ${selectedEntries.length} TEST ENTITY/ENTITIES`
      : this.selectedSpawnEntityId === ALL_TEST_ENEMIES_SELECTION
        ? `SELECTED: ALL ENEMIES / BOSSES (${selectedActorEntries.length})`
        : this.selectedSpawnEntityId === ALL_TEST_ENTITIES_SELECTION
          ? `SELECTED: ALL TEST ENTITIES (${selectedEntries.length})`
          : selectedEntries.length
            ? `SELECTED: ${selectedEntries[0].kind.toUpperCase()} / ${selectedEntries[0].label}`
            : "SELECTED: NONE";
    this.spawnDropdownControls.selected?.setLabel(selectedLabel);
    this.setButtonLabel(this.multiSelectButton, `MULTI-SELECTION: ${this.multiSelectEnabled ? "ON" : "OFF"} · ${this.multiSelectEnabled ? selectedEntries.length : 0} SELECTED`);
    const actorControlState = this.getSelectedActorControlState();
    const behaviorLabels = {
      "full-ai": "FULL AI",
      "passive-target": "PASSIVE TARGET",
      "stationary-attacker": "STATIONARY ATTACKER",
      "immobile-ai": "IMMOBILE AI",
    };
    const healthLabels = { normal: "NORMAL", immortal: "IMMORTAL" };
    this.spawnDropdownControls.actorBehavior?.setLabel(actorControlState
      ? `BEHAVIOR: ${behaviorLabels[actorControlState.behaviorMode] ?? (actorControlState.behaviorMode === "mixed" ? "MIXED" : "FULL AI")}`
      : "BEHAVIOR: SELECT ENEMY / BOSS");
    this.spawnDropdownControls.actorHealth?.setLabel(actorControlState
      ? `HEALTH: ${healthLabels[actorControlState.healthMode] ?? (actorControlState.healthMode === "mixed" ? "MIXED" : "NORMAL")}`
      : "HEALTH: SELECT ENEMY / BOSS");
    const spawnActorDefaultsVisible = this.spawnCategory === "enemy";
    this.spawnActorDefaultsHeading?.setVisible?.(spawnActorDefaultsVisible);
    this.spawnDropdownControls.spawnBehavior?.root?.setVisible?.(spawnActorDefaultsVisible);
    this.spawnDropdownControls.spawnHealth?.root?.setVisible?.(spawnActorDefaultsVisible);
    this.spawnDropdownControls.spawnBehavior?.setLabel(`NEW ENEMY BEHAVIOR: ${behaviorLabels[this.spawnBehaviorMode] ?? "FULL AI"}`);
    this.spawnDropdownControls.spawnHealth?.setLabel(`NEW ENEMY HEALTH: ${healthLabels[this.spawnHealthMode] ?? "NORMAL"}`);
    const statusTargets = selectedActorEntries.length;
    this.batchStatusHeading?.setText?.(`BATCH STATUS EFFECTS  ·  ${statusTargets} ACTOR TARGET(S)`);
    this.batchStatusResultText?.setText?.(statusTargets
      ? `Selected ${statusTargets} enemy/boss target(s). Obstacles are ignored by actor status controls.`
      : "Select one or more enemies or bosses to apply or clear statuses.");
    this.applyStatusButton?.setAlpha?.(statusTargets ? 1 : 0.55);
    this.clearStatusesButton?.setAlpha?.(statusTargets ? 1 : 0.55);
    const visibleEntries = entries.slice(-3);
    const hiddenCount = entries.length - visibleEntries.length;
    const summary = entries.length
      ? [
          ...(hiddenCount > 0 ? [`+ ${hiddenCount} earlier test entity/entities`] : []),
          ...visibleEntries.map(entry => `${entry.id} · ${entry.kind.toUpperCase()} · ${entry.label}${entry.destroyed ? " · DESTROYED" : ""}`),
        ].join("\n")
      : "No test entities spawned in this room.";
    this.spawnedListText?.setText?.(summary);
    this.spawnResultText?.setText?.(`${entries.length} active test entity/entities. ${this.notice ?? "Spawned enemies use normal score and XP rewards."}`);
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
    this.closeDropdown();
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
    if (this.activeTab === "spawn") this.refreshSpawnTab();
  }

  update() { this.refresh(false); }
  destroy() {
    this.closeDropdown();
    this.hudScene.input?.off?.("pointerdown", this.dropdownOutsidePointerHandler);
    this.container?.destroy?.(true);
  }
}
