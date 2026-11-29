export function createTextures(scene) {
  const g = scene.add.graphics();

  g.fillStyle(0xffff00, 1);
  g.fillRect(0, 0, 30, 30);
  g.generateTexture("playerSquare", 30, 30);
  g.clear();

  g.fillStyle(0xff0000, 1);
  g.fillCircle(5, 5, 5);
  g.generateTexture("bullet", 10, 10);
  g.clear();

  g.fillStyle(0x0000ff, 1);
  g.fillRect(0, 0, 25, 25);
  g.generateTexture("blueEnemy", 25, 25);
  g.clear();

  // A distinct cyan diamond for the fast skirmisher archetype.
  g.fillStyle(0x20c6b8, 1);
  g.fillTriangle(13, 0, 26, 13, 13, 26);
  g.fillTriangle(13, 26, 0, 13, 13, 0);
  g.fillStyle(0xe4fffb, 1);
  g.fillCircle(13, 13, 3);
  g.generateTexture("skirmisherEnemy", 26, 26);
  g.clear();

  g.fillStyle(0x800080, 1);
  g.fillRect(0, 0, 45, 45);
  g.generateTexture("purpleBrute", 45, 45);
  g.clear();

  g.fillStyle(0x444444, 1);
  g.fillEllipse(50, 35, 100, 70);
  g.generateTexture("boss", 100, 70);
  g.clear();

  g.destroy();
}