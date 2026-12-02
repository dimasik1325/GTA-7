import { launchTestBrowser } from "./browser-setup.mjs";
import assert from "node:assert/strict";
const browser = await launchTestBrowser();
const errors = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(60000);
page.on("pageerror", (e) => errors.push(e.message));
const state = () => page.evaluate(() => window.__SUNSET_GAME__.snapshot());
const teleport = (x, z) =>
  page.evaluate(([x, z]) => window.__SUNSET_GAME__.teleport(x, z), [x, z]);
try {
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:5173");
  await page.locator(".menu-art").waitFor();
  await page.screenshot({ path: ".cache/screenshots/menu.png" });
  for (const tab of ["world", "garage", "settings", "credits", "home"]) {
    await page.locator(`[data-panel="${tab}"]`).click();
    assert.ok(await page.locator("#" + tab + "-panel").isVisible());
  }
  await page.locator('[data-panel="settings"]').click();
  await page.locator("#quality").selectOption("low");
  await page.locator("#traffic").selectOption("12");
  await page.setViewportSize({ width: 960, height: 640 });
  await page.locator('[data-panel="home"]').click();
  await page.locator("#play").click();
  await page.waitForFunction(
    () => window.__SUNSET_GAME__?.snapshot().state === "playing",
    null,
    { timeout: 120000 },
  );
  let s = await state();
  assert.equal(s.buildings, 420);
  assert.equal(s.cars, 22);
  assert.ok(s.driving);
  console.log("PASS: assets, 420 buildings, traffic, WebGL rendering");
  const checks = await page.evaluate(() =>
    window.__SUNSET_GAME__.worldChecks(),
  );
  console.log("World checks:", JSON.stringify(checks));
  assert.ok(checks.jobs.every((p) => !p.blocked));
  assert.ok(
    checks.secrets.every((p) => !p.blocked),
    "all secrets must be accessible",
  );
  await page.keyboard.down("KeyW");
  await page.waitForFunction(() => window.__SUNSET_GAME__.snapshot().speed > 8);
  await page.keyboard.up("KeyW");
  s = await state();
  assert.ok(s.position.z < 390);
  console.log("PASS: keyboard driving");
  await page.keyboard.press("Escape");
  assert.equal((await state()).state, "paused");
  const pos = (await state()).position;
  await page.waitForTimeout(800);
  assert.deepEqual((await state()).position, pos);
  await page.locator("#open-map").click();
  assert.equal((await state()).state, "map");
  await page.locator("#fullmap").click({ position: { x: 180, y: 130 } });
  await page.screenshot({ path: ".cache/screenshots/map.png" });
  await page.locator("#close-map").click();
  assert.equal((await state()).state, "paused");
  await page.locator("#resume").click();
  console.log("PASS: pause freezes physics, map, waypoint, resume");
  await teleport(480, 300);
  await page.keyboard.press("KeyE");
  await page.waitForFunction(() => !!window.__SUNSET_GAME__.snapshot().mission);
  assert.equal((await state()).mission.title, "Первый рейс");
  await teleport(240, 240);
  assert.equal((await state()).mission.index, 1);
  await teleport(0, 0);
  assert.equal((await state()).mission, null);
  assert.equal((await state()).money, 4100);
  assert.equal((await state()).completed, 1);
  console.log("PASS: complete delivery, reward, progression");
  await teleport(480, 600);
  await page.keyboard.press("KeyE");
  assert.equal((await state()).mission.title, "Прибрежное кольцо");
  for (const [x, z] of [
    [480, 240],
    [480, -240],
    [360, -240],
    [0, -240],
    [0, 120],
    [240, 120],
    [240, 600],
    [480, 600],
  ])
    await teleport(x, z);
  assert.equal((await state()).money, 7600);
  console.log("PASS: eight-checkpoint race");
  await teleport(480, 390);
  await page.keyboard.press("KeyF");
  assert.equal((await state()).driving, false);
  await page.keyboard.press("KeyF");
  assert.ok((await state()).driving);
  assert.equal((await state()).wanted, 0);
  await page.keyboard.press("KeyF");
  await teleport(473, 455);
  await page.keyboard.press("KeyF");
  assert.equal((await state()).wanted, 1);
  console.log("PASS: exit, re-enter owned car, steal parked car, police spawn");
  await page.keyboard.press("KeyC");
  await page.keyboard.press("KeyC");
  await page.waitForTimeout(300);
  await page.keyboard.press("KeyF");
  assert.equal((await state()).driving, false);
  console.log("PASS: exit bumper camera");
  await page.keyboard.press("KeyF");
  await page.keyboard.press("KeyC");
  await page.screenshot({ path: ".cache/screenshots/game.png" });
  await page.keyboard.press("Escape");
  await page.locator("#back-menu").click();
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("sunset-county-v1")),
  );
  assert.equal(stored.money, 7600);
  assert.equal(stored.completed, 1);
  console.log("PASS: save game");
  await page.reload();
  await page.waitForFunction(() => !!window.__SUNSET_GAME__);
  assert.equal((await state()).money, 7600);
  assert.equal((await state()).completed, 1);
  assert.ok(
    await page
      .locator("#play")
      .innerText()
      .then((t) => t.includes("ПРОДОЛЖИТЬ")),
  );
  console.log("PASS: persistence across reload");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: ".cache/screenshots/mobile-menu.png" });
  assert.deepEqual(errors, []);
  const response = await page.request.get(
    new URL("/downloads/GTA7-SunsetCounty.exe", page.url()).href,
  );
  assert.equal(response.status(), 200);
  assert.equal((await response.body()).subarray(0, 2).toString(), "MZ");
  console.log("PASS: EXE download serves real PE file");
  console.log("ALL BROWSER CHECKS PASSED");
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
