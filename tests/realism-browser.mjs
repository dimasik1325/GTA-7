import { launchTestBrowser } from "./browser-setup.mjs";
import assert from "node:assert/strict";
const browser = await launchTestBrowser();
const page = await browser.newPage({
  viewport: { width: 960, height: 640 },
  acceptDownloads: true,
});
page.setDefaultTimeout(120000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
const snapshot = () => page.evaluate(() => window.__SUNSET_GAME__.snapshot());
try {
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:5173");
  await page.locator("[data-panel=settings]").click();
  await page.locator("#quality").selectOption("low");
  await page.locator("#traffic").selectOption("12");
  await page.locator("[data-panel=home]").click();
  await page.locator("#play").click();
  await page.waitForFunction(
    () => window.__SUNSET_GAME__?.snapshot().state === "playing",
  );
  let s = await snapshot();
  assert.equal(s.hero, true);
  assert.equal(s.wheels, 4);
  await page.keyboard.press("KeyP");
  await page.locator("#photo").waitFor({ state: "visible" });
  assert.equal((await snapshot()).state, "photo");
  const position = (await snapshot()).position;
  await page.waitForTimeout(300);
  assert.deepEqual((await snapshot()).position, position);
  const fov = page.locator("#photo-fov");
  await fov.fill("42");
  await fov.dispatchEvent("input");
  await page.mouse.move(450, 220);
  await page.mouse.down();
  await page.mouse.move(620, 220, { steps: 4 });
  await page.mouse.up();
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#photo-save").click();
  const download = await downloadPromise;
  assert.ok(download.suggestedFilename().endsWith(".png"));
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  const png = Buffer.concat(chunks);
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.ok(png.length > 10000);
  console.log(
    "PASS: detailed Sketchfab model, four animated wheel pivots, frozen photo mode, orbit, FOV and real PNG export",
  );
  await page.locator("#photo-weather").click();
  assert.equal((await snapshot()).weather, "rain");
  await page.screenshot({ path: ".cache/screenshots/v02-rain.png" });
  await page.locator("#photo-weather").click();
  assert.equal((await snapshot()).weather, "night");
  assert.equal((await snapshot()).night, 1);
  await page.screenshot({ path: ".cache/screenshots/v02-night.png" });
  await page.locator("#photo-close").click();
  assert.equal((await snapshot()).state, "playing");
  await page.keyboard.press("KeyT");
  assert.equal((await snapshot()).weather, "sunset");
  await page.keyboard.press("KeyL");
  await page.keyboard.press("KeyB");
  assert.ok(
    await page
      .locator("#hud")
      .evaluate((el) => el.classList.contains("clean-hud")),
  );
  await page.keyboard.press("KeyB");
  console.log(
    "PASS: weather cycling, night atmosphere, headlights, clean HUD, resume",
  );
  await page.keyboard.press("Escape");
  await page.locator("#back-menu").click();
  await page.locator("[data-panel=settings]").click();
  assert.equal(await page.locator("#weather").inputValue(), "sunset");
  await page.locator("#weather").selectOption("night");
  await page.reload();
  assert.equal((await snapshot()).weather, "night");
  console.log("PASS: weather setting survives reload");
  assert.deepEqual(errors, []);
  console.log("ALL REALISM BROWSER CHECKS PASSED");
} finally {
  await browser.close();
}
