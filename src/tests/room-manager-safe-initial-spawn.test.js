import assert from "node:assert/strict";
import RoomManager from "../managers/RoomManager.js";
import RoomDefinition from "../world/RoomDefinition.js";
import { isPointInsideRoom } from "../world/RoomGeometry.js";

const room = new RoomDefinition({
  id: "depth-six-start-circle",
  gridPosition: { x: 0, y: 0 },
  type: "start",
  shape: "circle",
  footprint: { width: 2, height: 1 },
  width: 1600,
  height: 800,
});
const positionCalls = [];
const player = {
  x: 400,
  y: 300,
  setPosition(x, y) {
    this.x = x;
    this.y = y;
    positionCalls.push({ x, y });
    return this;
  },
  setVelocity(x, y) {
    this.velocity = { x, y };
    return this;
  },
};
const roomManager = Object.create(RoomManager.prototype);
roomManager.floor = {
  id: "depth-six-floor",
  rooms: new Map([[room.id, room]]),
  getRoomDefinition: id => id === room.id ? room : null,
  getRoomState: () => ({ cleared: false }),
};
roomManager.runState = { setCurrentLocation() {} };
roomManager.scene = {
  player: { sprite: player },
  cameras: { main: { setBackgroundColor() {} } },
  enemies: { clear() {} },
  projectiles: { clear() {} },
};
roomManager.clearDoors = () => {};
roomManager.clearRoomEnvironment = () => {};
roomManager.clearRoomWalls = () => {};
roomManager.clearRoomFloor = () => {};
roomManager.clearRewards = () => {};
roomManager.createRoomFloor = () => {};
roomManager.createRoomBoundary = () => {};
roomManager.createRoomEnvironment = () => {
  roomManager.roomEnvironment = { isPositionClear: () => true };
};
roomManager.configureRoomCamera = currentRoom => {
  assert.equal(currentRoom, room);
  assert.ok(isPointInsideRoom(room, player.x, player.y, 26),
    "camera setup should receive the already-corrected initial player position");
};
roomManager.createExitDoors = () => {};
roomManager.spawnRoomEncounter = () => [];
roomManager.isRoomCleared = false;
roomManager.isDoorOpen = false;
roomManager.isEncounterActive = true;

assert.equal(roomManager.loadRoom(room.id), true);
assert.equal(positionCalls.length, 1, "loadRoom without an entry direction must still position the player");
assert.deepEqual({ x: player.x, y: player.y }, { x: 800, y: 400 });
assert.equal(isPointInsideRoom(room, player.x, player.y, 26), true);
assert.deepEqual(player.velocity, { x: 0, y: 0 });

console.log("RoomManager safe initial spawn integration tests passed (non-square circular footprint reload).");
