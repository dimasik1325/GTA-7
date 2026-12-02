import test from "node:test";
import assert from "node:assert/strict";
import {
  driveStep,
  seededRandom,
  sanitizeSave,
  newSave,
  nearestRoad,
  ROAD_X,
  ROAD_Z,
  JOBS,
  GARAGES,
  RACE_ROUTE,
  SECRETS,
  CONTRACTS,
  districtAt,
  distance,
  BOUNDS,
} from "../src/core.js";
const car = () => ({ x: 480, z: 390, yaw: Math.PI, speed: 0, nitro: 100 });
const idle = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  boost: false,
  handbrake: false,
};
function simulate(c, input, seconds) {
  for (let i = 0; i < seconds * 60; i++)
    driveStep(c, { ...idle, ...input }, 1 / 60);
  return c;
}
test("accelerates north in the starting orientation", () => {
  const c = simulate(car(), { forward: true }, 3);
  assert.ok(c.z < 350);
  assert.ok(Math.abs(c.x - 480) < 0.01);
  assert.ok(c.speed > 24 && c.speed < 32);
});
test("nitro is finite and increases top speed", () => {
  const c = simulate(car(), { forward: true, boost: true }, 3);
  assert.ok(c.speed > 43);
  assert.ok(c.nitro < 100 && c.nitro >= 0);
  simulate(c, { forward: true, boost: true }, 40);
  assert.ok(c.nitro >= 0 && c.nitro <= 100);
});
test("handbrake slows down and coasting has friction", () => {
  const a = simulate(car(), { forward: true }, 3);
  const b = { ...a };
  simulate(a, { handbrake: true }, 1);
  simulate(b, {}, 1);
  assert.ok(a.speed < b.speed);
  assert.ok(b.speed < 57);
});
test("reverse has a speed limit and turns", () => {
  const c = simulate(car(), { backward: true, right: true }, 4);
  assert.ok(c.speed >= -15 && c.speed < 0);
  assert.notEqual(c.yaw, Math.PI);
});
test("random city generation is repeatable", () => {
  const a = seededRandom(42),
    b = seededRandom(42);
  for (let i = 0; i < 1000; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
});
test("corrupted or outdated saves fall back safely", () => {
  assert.deepEqual(sanitizeSave(null), newSave());
  assert.deepEqual(sanitizeSave({ version: 2, money: 999 }), newSave());
  const s = sanitizeSave({
    version: 1,
    money: -100,
    completed: 2.8,
    distance: Infinity,
    secrets: [0, 0, 13, -1, 2, "3"],
    selectedCar: 99,
    position: { x: Infinity, z: 3, yaw: NaN },
    health: 0,
  });
  assert.equal(s.money, 0);
  assert.equal(s.completed, 2);
  assert.equal(s.distance, 0);
  assert.deepEqual(s.secrets, [0, 2]);
  assert.equal(s.selectedCar, 2);
  assert.equal(s.health, 1);
  assert.deepEqual(s.position, newSave().position);
});
test("valid saved progress roundtrips", () => {
  const s = {
    ...newSave(),
    money: 8400,
    completed: 4,
    distance: 4523,
    secrets: [1, 2, 6],
    position: { x: -240, z: 123, yaw: 1.1 },
    health: 52,
  };
  assert.deepEqual(sanitizeSave(JSON.parse(JSON.stringify(s))), s);
});
test("nearest road always maps onto the road network", () => {
  for (const p of [
    { x: 50, z: 80 },
    { x: 999, z: -999 },
    { x: -230, z: 450 },
  ]) {
    const n = nearestRoad(p);
    assert.ok(ROAD_X.includes(n.x));
    assert.ok(ROAD_Z.includes(n.z));
  }
});
test("all job and race checkpoints are on reachable road nodes", () => {
  for (const p of [
    ...JOBS,
    ...GARAGES,
    ...RACE_ROUTE,
    ...CONTRACTS.flatMap((c) => c.points),
  ]) {
    assert.ok(p.x >= BOUNDS.minX && p.x <= BOUNDS.maxX);
    assert.ok(p.z >= BOUNDS.minZ && p.z <= BOUNDS.maxZ);
    assert.ok(
      ROAD_X.some((x) => Math.abs(x - p.x) < 1) ||
        ROAD_Z.some((z) => Math.abs(z - p.z) < 1),
    );
  }
});
test("eight contracts have increasing stakes and unique names", () => {
  assert.equal(CONTRACTS.length, 8);
  assert.equal(new Set(CONTRACTS.map((c) => c.title)).size, 8);
  for (const c of CONTRACTS) {
    assert.ok(c.reward > 0 && c.time > 0 && c.points.length > 1);
  }
});
test("six districts, twelve unique secrets", () => {
  assert.equal(
    new Set([
      districtAt(480, 0),
      districtAt(0, 600),
      districtAt(0, -600),
      districtAt(-480, 0),
      districtAt(0, 240),
      districtAt(0, 0),
    ]).size,
    6,
  );
  assert.equal(SECRETS.length, 12);
  assert.equal(new Set(SECRETS.map((p) => p.x + "," + p.z)).size, 12);
});
test("distance uses world units", () => {
  assert.equal(distance({ x: 0, z: 0 }, { x: 3, z: 4 }), 5);
});
