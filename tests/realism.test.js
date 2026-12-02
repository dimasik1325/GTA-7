import test from "node:test";
import assert from "node:assert/strict";
import { driveStep, resetKinetics } from "../src/core.js";
import {
  trafficSignal,
  hasSignal,
  trafficTargetSpeed,
} from "../src/traffic.js";
const input = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  boost: false,
  handbrake: false,
};
const car = () => ({ x: 0, z: 0, speed: 0, yaw: 0, nitro: 100 });
function run(c, i, seconds, step = 1 / 60) {
  for (let t = 0; t < seconds - 1e-8; t += step)
    driveStep(c, { ...input, ...i }, step);
  return c;
}
test("lights never grant both approaches green, and repeat every 28 seconds", () => {
  for (const x of [-480, 0, 480])
    for (const z of [-600, 0, 600])
      for (let t = 0; t < 56; t += 0.25) {
        const ns = trafficSignal(t, x, z, "ns"),
          ew = trafficSignal(t, x, z, "ew");
        assert.ok(!(ns === "green" && ew === "green"));
        assert.equal(ns, trafficSignal(t + 28, x, z, "ns"));
      }
});
test("red light stopping distance ramps down before the stop line", () => {
  const c = {
    ...car(),
    x: 0,
    z: -18,
    yaw: 0,
    cruise: 14,
    target: { x: 0, z: 0 },
    model: { position: { x: 3.5, z: -18 } },
  };
  assert.ok(hasSignal(0, 0));
  assert.equal(trafficSignal(20, 0, 0, "ns"), "red");
  assert.ok(trafficTargetSpeed(c, [], null, 20, 0) < 5);
  assert.ok(trafficTargetSpeed({ ...c, z: -35 }, [], null, 20, 0) > 10);
  assert.equal(trafficTargetSpeed({ ...c, z: -16 }, [], null, 20, 0), 0);
});
test("queues brake for a vehicle ahead, not for the opposing lane", () => {
  const c = { ...car(), cruise: 14, target: { x: 0, z: 120 } };
  assert.equal(trafficTargetSpeed(c, [{ x: 3.5, z: 4 }], null, 0, 0), 0);
  assert.equal(trafficTargetSpeed(c, [{ x: -3.5, z: 4 }], null, 0, 0), 14);
});
test("emergency police may cross a red signal", () => {
  const c = {
    ...car(),
    z: -17,
    cruise: 14,
    police: true,
    target: { x: 0, z: 0 },
  };
  assert.ok(
    trafficTargetSpeed(c, [], null, 20, 2) >
      trafficTargetSpeed({ ...c, police: false }, [], null, 20, 0),
  );
});
test("brake input stops forward travel before engaging reverse", () => {
  const c = car();
  run(c, { forward: true }, 2);
  const before = c.speed;
  run(c, { backward: true }, 0.5);
  assert.ok(c.speed > 0 && c.speed < before);
  run(c, { backward: true }, 5);
  assert.ok(c.speed < 0 && c.speed >= -13);
});
test("steering builds gradually and uses less lock at high speeds", () => {
  const slow = { ...car(), speed: 8 },
    fast = { ...car(), speed: 50 };
  run(slow, { left: true }, 0.1);
  run(fast, { left: true }, 0.1);
  assert.ok(slow.steer > 0 && slow.steer < 0.4);
  assert.ok(fast.steer < slow.steer);
});
test("wet roads retain more lateral slip than dry roads", () => {
  const dry = { ...car(), speed: 28 },
    wet = { ...car(), speed: 28, wetness: 1 };
  run(dry, { forward: true, left: true }, 0.8);
  run(wet, { forward: true, left: true }, 0.8);
  assert.ok(wet.slip > dry.slip);
});
test("reset clears all momentum, including lateral drift", () => {
  const c = run(car(), { forward: true, left: true }, 2);
  resetKinetics(c);
  assert.equal(c.speed, 0);
  assert.equal(c.vx, 0);
  assert.equal(c.vz, 0);
  assert.equal(c.steer, 0);
  assert.equal(c.slip, 0);
});
test("fixed time-step motion is consistent at 60 and 120 Hz", () => {
  const a = run(car(), { forward: true }, 3),
    b = run(car(), { forward: true }, 3, 1 / 120);
  assert.ok(Math.abs(a.speed - b.speed) < 0.1);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.4);
});
test("motorway steering is limited by lateral acceleration, not instant yaw", () => {
  const c = { ...car(), speed: 60 };
  run(c, { forward: true, left: true }, 1);
  assert.ok(c.yaw > 0 && c.yaw < 0.3);
});
