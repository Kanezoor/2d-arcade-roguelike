export function layoutUI(hudScene) {
  if (!hudScene?.scoreText || !hudScene?.weaponNameText) {
    return;
  }

  const width = hudScene.scale.width;
  const height = hudScene.scale.height;
  const panelWidth = 190;
  const panelHeight = 85;
  const rightMargin = 35;
  const bottomMargin = 25;
  const panelX = Math.max(12, width - rightMargin - panelWidth);
  const panelY = Math.max(12, height - bottomMargin - panelHeight);
  const textX = Math.min(width - 12, panelX + panelWidth - 12);

  hudScene.weaponPanelBounds = {
    x: panelX,
    y: panelY,
    width: Math.min(panelWidth, Math.max(0, width - panelX - 8)),
    height: Math.min(panelHeight, Math.max(0, height - panelY - 8)),
  };

  hudScene.weaponNameText.setPosition(textX, panelY + 22);
  hudScene.weaponAmmoText.setPosition(textX, panelY + 50);
  hudScene.weaponReloadText.setPosition(textX, panelY + 72);
  hudScene.scoreText.setPosition(20, 20);
  const centerX = width / 2;
  hudScene.bossTitleText?.setPosition(centerX, 8);
  hudScene.bossHealthText?.setPosition(centerX, 29);
  hudScene.bossPoiseText?.setPosition(centerX, 58);
}


function finiteUiTime(value) {
  return Number.isFinite(value) ? value : 0;
}

export function drawUI(gameScene, hudScene) {
  if (!gameScene || !hudScene?.uiGraphics || !gameScene.player) {
    return;
  }

  const graphics = hudScene.uiGraphics;
  graphics.clear();

  const panel = hudScene.weaponPanelBounds;
  if (panel) {
    graphics.fillStyle(0xffffff, 0.75);
    graphics.fillRect(panel.x, panel.y, panel.width, panel.height);
    graphics.lineStyle(2, 0x555555, 0.8);
    graphics.strokeRect(panel.x, panel.y, panel.width, panel.height);
  }

  const weapon = gameScene.player.activeWeapon;
  if (weapon) {
    hudScene.weaponNameText.setText(weapon.displayName ?? weapon.name);
    if (typeof weapon.getHudState === "function") {
      const state = weapon.getHudState();
      hudScene.weaponAmmoText.setText(state.primary ?? "");
      hudScene.weaponReloadText.setText(state.secondary ?? "");
      hudScene.weaponReloadText.setColor(state.warning ? "#b45309" : "#555555");
    } else {
      hudScene.weaponAmmoText.setText(
        weapon.currentAmmo === Infinity
          ? "READY"
          : `${weapon.currentAmmo} / ${weapon.stats.magazineSize}`
      );
      hudScene.weaponReloadText.setText(weapon.isReloading ? "RELOADING..." : "");
      hudScene.weaponReloadText.setColor("#555555");
    }
  } else {
    hudScene.weaponNameText.setText("No weapon");
    hudScene.weaponAmmoText.setText("");
    hudScene.weaponReloadText.setText("");
  }

  const barX = 20;
  const barY = 55;
  const barWidth = Math.min(200, Math.max(80, hudScene.scale.width - 40));
  const barHeight = 20;
  const hpPercentage = Phaser.Math.Clamp(
    gameScene.player.health / Math.max(1, gameScene.player.maxHealth),
    0,
    1
  );

  graphics.fillStyle(0x323232, 0.5);
  graphics.fillRect(barX, barY, barWidth, barHeight);
  graphics.fillStyle(
    gameScene.time.now - gameScene.player.lastDamageTime < gameScene.player.damageCooldown
      ? 0xffff00
      : 0xff0000,
    1
  );
  graphics.fillRect(barX, barY, barWidth * hpPercentage, barHeight);
  graphics.lineStyle(2, 0xffa500, 1);
  graphics.strokeRect(barX, barY, barWidth, barHeight);

  // Boss bars are screen-space and intentionally separate from the player's
  // own HP bar. Poise is a distinct resource rendered directly beneath HP.
  const boss = gameScene.roomManager?.boss ?? null;
  const bossVisible = Boolean(boss && !boss.isDead && boss.sprite?.active !== false);
  hudScene.bossTitleText?.setVisible?.(bossVisible);
  hudScene.bossHealthText?.setVisible?.(bossVisible);
  hudScene.bossPoiseText?.setVisible?.(bossVisible && boss.hasPoise === true);
  if (bossVisible) {
    const bossBarWidth = Math.min(520, Math.max(200, hudScene.scale.width * 0.46));
    const bossBarX = (hudScene.scale.width - bossBarWidth) / 2;
    const bossHealthY = 22;
    const bossHealthHeight = 14;
    const bossHealthRatio = Phaser.Math.Clamp(boss.health / Math.max(1, boss.maxHealth), 0, 1);
    hudScene.bossTitleText?.setText?.(boss.displayName ?? boss.name ?? "BOSS");
    hudScene.bossHealthText?.setText?.(`${Math.ceil(boss.health)} / ${Math.ceil(boss.maxHealth)}`);

    graphics.fillStyle(0x171b22, 0.94);
    graphics.fillRect(bossBarX, bossHealthY, bossBarWidth, bossHealthHeight);
    graphics.fillStyle(0xc73535, 1);
    graphics.fillRect(bossBarX, bossHealthY, bossBarWidth * bossHealthRatio, bossHealthHeight);
    graphics.lineStyle(1.5, 0xffffff, 0.9);
    graphics.strokeRect(bossBarX, bossHealthY, bossBarWidth, bossHealthHeight);

    if (boss.hasPoise === true && boss.maxPoise > 0) {
      const poiseWidth = bossBarWidth * 0.72;
      const poiseX = (hudScene.scale.width - poiseWidth) / 2;
      const poiseY = 47;
      const poiseHeight = 5;
      const poiseRatio = boss.isPoiseBroken
        ? 0
        : Phaser.Math.Clamp(boss.poise / Math.max(1, boss.maxPoise), 0, 1);
      graphics.fillStyle(0x252525, 0.9);
      graphics.fillRect(poiseX, poiseY, poiseWidth, poiseHeight);
      graphics.fillStyle(boss.isPoiseBroken ? 0xff754f : 0x31c6d5, 1);
      graphics.fillRect(poiseX, poiseY, poiseWidth * poiseRatio, poiseHeight);
      graphics.lineStyle(1, 0xd8f7fa, 0.85);
      graphics.strokeRect(poiseX, poiseY, poiseWidth, poiseHeight);
    }
  }

  if (hudScene.scoreText) {
    hudScene.scoreText.setText(`Score: ${gameScene.score ?? 0}`);
  }

  // Ordinary enemy health bars are temporary and appear after damage. A future
  // special/elite can opt into a persistent bar with healthBarMode: "always".
  // Read health from sprite.enemy (the old code incorrectly read it from the
  // Phaser sprite itself, producing a permanently red full-width bar).
  const enemyGraphics = gameScene.enemyHpGraphics;
  if (enemyGraphics) {
    enemyGraphics.clear();
    const now = finiteUiTime(gameScene.time?.now);
    gameScene.enemies?.getChildren().forEach(enemySprite => {
      const enemy = enemySprite?.enemy;
      if (!enemySprite?.active || !enemy || enemy.isDead || enemy.health <= 0) return;

      const mode = enemy.healthBarMode ?? "on-damage";
      const showHealthBar = mode === "always" || (mode === "on-damage" && now < (enemy.healthBarVisibleUntil ?? 0));
      const spriteHeight = Math.max(16, enemySprite.displayHeight ?? enemySprite.height ?? 32);
      const spriteWidth = Math.max(16, enemySprite.displayWidth ?? enemySprite.width ?? 32);
      const barWidth = Math.max(18, Math.min(76, spriteWidth * 0.88));
      const barHeight = Math.max(3, Math.min(5, spriteHeight * 0.1));
      const barX = enemySprite.x - barWidth / 2;
      const barY = enemySprite.y - spriteHeight / 2 - 8;
      const ratio = Phaser.Math.Clamp(enemy.health / Math.max(1, enemy.maxHealth), 0, 1);

      if (showHealthBar) {
        enemyGraphics.fillStyle(0x151b22, 0.88);
        enemyGraphics.fillRect(barX, barY, barWidth, barHeight);
        enemyGraphics.fillStyle(0xe34b4b, 1);
        enemyGraphics.fillRect(barX, barY, barWidth * ratio, barHeight);
        enemyGraphics.lineStyle(0.75, 0xffffff, 0.65);
        enemyGraphics.strokeRect(barX, barY, barWidth, barHeight);
      }

      if (enemy.hasPoise === true && enemy.maxPoise > 0) {
        const poiseWidth = barWidth * 0.8;
        const poiseX = enemySprite.x - poiseWidth / 2;
        const poiseY = barY + (showHealthBar ? barHeight + 2 : 0);
        const poiseRatio = enemy.isPoiseBroken
          ? 0
          : Phaser.Math.Clamp(enemy.poise / Math.max(1, enemy.maxPoise), 0, 1);
        enemyGraphics.fillStyle(0x202a32, 0.9);
        enemyGraphics.fillRect(poiseX, poiseY, poiseWidth, 3);
        enemyGraphics.fillStyle(enemy.isPoiseBroken ? 0xff754f : 0x31c6d5, 1);
        enemyGraphics.fillRect(poiseX, poiseY, poiseWidth * poiseRatio, 3);
        enemyGraphics.lineStyle(0.75, 0xd8f7fa, 0.75);
        enemyGraphics.strokeRect(poiseX, poiseY, poiseWidth, 3);
      }
    });
  }
}

export function createUI(hudScene) {
  hudScene.scoreText = hudScene.add.text(20, 20, "Score: 0", {
    fontFamily: "sans-serif",
    fontSize: "24px",
    color: "#ffa500",
  }).setScrollFactor(0).setDepth(100);

  hudScene.uiGraphics = hudScene.add.graphics()
    .setScrollFactor(0)
    .setDepth(99);

  hudScene.weaponNameText = hudScene.add.text(0, 0, "", {
    fontFamily: "sans-serif",
    fontSize: "20px",
    color: "#000000",
    align: "right",
  }).setOrigin(1, 0.5).setScrollFactor(0).setDepth(100);

  hudScene.weaponAmmoText = hudScene.add.text(0, 0, "", {
    fontFamily: "sans-serif",
    fontSize: "18px",
    color: "#000000",
    align: "right",
  }).setOrigin(1, 0.5).setScrollFactor(0).setDepth(100);

  hudScene.weaponReloadText = hudScene.add.text(0, 0, "", {
    fontFamily: "sans-serif",
    fontSize: "14px",
    color: "#555555",
    align: "right",
  }).setOrigin(1, 0.5).setScrollFactor(0).setDepth(100);

  hudScene.bossTitleText = hudScene.add.text(0, 0, "BOSS", {
    fontFamily: "sans-serif",
    fontSize: "13px",
    color: "#ffffff",
    align: "center",
    stroke: "#202020",
    strokeThickness: 3,
  }).setOrigin(0.5).setScrollFactor(0).setDepth(100).setVisible(false);

  hudScene.bossHealthText = hudScene.add.text(0, 0, "", {
    fontFamily: "sans-serif",
    fontSize: "10px",
    color: "#ffffff",
    align: "center",
    stroke: "#202020",
    strokeThickness: 2,
  }).setOrigin(0.5).setScrollFactor(0).setDepth(101).setVisible(false);

  hudScene.bossPoiseText = hudScene.add.text(0, 0, "POISE", {
    fontFamily: "sans-serif",
    fontSize: "9px",
    color: "#b8eef2",
    align: "center",
    stroke: "#202020",
    strokeThickness: 2,
  }).setOrigin(0.5).setScrollFactor(0).setDepth(100).setVisible(false);

  layoutUI(hudScene);
}

function getScreenScene(gameScene) {
  return gameScene.hudScene ?? gameScene;
}

function layoutEndScreen(gameScene) {
  const screen = getScreenScene(gameScene);
  const objects = gameScene.endScreenObjects;
  if (!objects) return;

  const width = screen.scale.width;
  const height = screen.scale.height;
  const centerX = width / 2;
  const centerY = height / 2;

  objects.overlay.setPosition(centerX, centerY).setSize(width, height);
  objects.title.setPosition(centerX, centerY - 80);
  objects.score.setPosition(centerX, centerY - 20);
  objects.restart.setPosition(centerX, centerY + 45);
}

export function refreshEndScreenLayout(gameScene) {
  layoutEndScreen(gameScene);
}

function showEndScreen(gameScene, titleText, restartText) {
  if (gameScene.endScreenObjects) return;

  const screen = getScreenScene(gameScene);
  const width = screen.scale.width;
  const height = screen.scale.height;
  const centerX = width / 2;
  const centerY = height / 2;

  const overlay = screen.add.rectangle(centerX, centerY, width, height, 0x000000, 0.7)
    .setScrollFactor(0)
    .setDepth(5000);

  const title = screen.add.text(centerX, centerY - 80, titleText, {
    fontFamily: "sans-serif",
    fontSize: "48px",
    color: "#ffffff",
    align: "center",
  }).setOrigin(0.5).setScrollFactor(0).setDepth(5001);

  const score = screen.add.text(centerX, centerY - 20, `Final Score: ${gameScene.score}`, {
    fontFamily: "sans-serif",
    fontSize: "24px",
    color: "#ffffff",
    align: "center",
  }).setOrigin(0.5).setScrollFactor(0).setDepth(5001);

  const restart = screen.add.text(centerX, centerY + 45, restartText, {
    fontFamily: "sans-serif",
    fontSize: "20px",
    color: "#ffa500",
    align: "center",
  }).setOrigin(0.5).setScrollFactor(0).setDepth(5001);

  gameScene.endScreenObjects = { overlay, title, score, restart };

  screen.tweens.add({
    targets: restart,
    alpha: 0.3,
    duration: 800,
    yoyo: true,
    loop: -1,
  });

  screen.input.once("pointerdown", () => {
    gameScene.scene.restart();
  });
}

export function showGameOverScreen(scene) {
  showEndScreen(scene, "Game Over", "Click anywhere to restart");
}

export function showVictoryScreen(scene) {
  showEndScreen(scene, "Victory", "Click anywhere to play again");
}
