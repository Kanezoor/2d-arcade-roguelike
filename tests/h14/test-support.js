export function installPhaserStubs() {
  globalThis.Phaser = {
    Math: {
      Clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
      Angle: {
        Between: (x1, y1, x2, y2) => Math.atan2(y2 - y1, x2 - x1),
      },
      Distance: {
        Between: (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1),
      },
    },
    Geom: {
      Line: class Line {
        constructor(x1, y1, x2, y2) { Object.assign(this, { x1, y1, x2, y2 }); }
      },
      Intersects: {
        LineToRectangle: () => true,
      },
    },
  };
}

export function createFakeScene() {
  const graphics = {
    depth: 0,
    commands: [],
    setDepth(value) { this.depth = value; return this; },
    clear() { this.commands.length = 0; return this; },
    lineStyle(...args) { this.commands.push(["lineStyle", ...args]); return this; },
    beginPath() { this.commands.push(["beginPath"]); return this; },
    moveTo(...args) { this.commands.push(["moveTo", ...args]); return this; },
    lineTo(...args) { this.commands.push(["lineTo", ...args]); return this; },
    strokePath() { this.commands.push(["strokePath"]); return this; },
    strokeCircle(...args) { this.commands.push(["strokeCircle", ...args]); return this; },
    destroy() { this.destroyed = true; },
  };

  const scene = {
    game: { loop: { delta: 1000 / 60 } },
    time: {
      now: 0,
      delayedCall(delay, callback) {
        const event = { delay, callback, removed: false, remove() { this.removed = true; } };
        scene.scheduledEvents.push(event);
        return event;
      },
    },
    scheduledEvents: [],
    add: { graphics: () => graphics },
    enemies: { getChildren: () => scene.enemySprites },
    bosses: { getChildren: () => [] },
    enemySprites: [],
    roomManager: { roomEnvironment: { getGameObjects: () => [] } },
  };
  return { scene, graphics };
}

export function createOwner(scene) {
  const damageContexts = [];
  const owner = {
    scene,
    sprite: { x: 100, y: 100 },
    takeDamage(context) { damageContexts.push(context); return true; },
    damageContexts,
  };
  return owner;
}

export function createEnemySprite() {
  const hits = [];
  const enemy = { isDead: false, takeDamage(context) { hits.push(context); return true; } };
  const sprite = {
    active: true,
    x: 300,
    y: 100,
    enemy,
    getBounds: () => ({ x: 290, y: 90, width: 20, height: 20 }),
  };
  return { sprite, enemy, hits };
}
