import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { launchTestBrowser } from "./browser-setup.mjs";

// Exercise the production bundle with the ACTUAL launcher's security policy.
// In particular GLTFLoader fetches embedded texture blob: URLs; img-src alone
// does not permit those fetches. This catches a desktop-only white-texture bug.
const launcher = fs.readFileSync("native/launcher.c", "utf8");
const csp = launcher.match(/Content-Security-Policy: (.*?)\\r\\n/)?.[1];
assert.ok(csp, "native CSP must be discoverable");
const root = path.resolve("dist");
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const file = path.resolve(
    root,
    "." + (url.pathname === "/" ? "/index.html" : url.pathname),
  );
  if (!file.startsWith(root + path.sep)) {
    res.writeHead(403);
    res.end();
    return;
  }
  try {
    let data = fs.readFileSync(file);
    if (file.endsWith(".html"))
      data = Buffer.from(
        data
          .toString()
          .replace(
            "<head>",
            "<head><script>window.__SUNSET_DESKTOP__=true;</script>",
          ),
      );
    const ext = path.extname(file);
    const type =
      {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".jpg": "image/jpeg",
        ".glb": "model/gltf-binary",
      }[ext] || "application/octet-stream";
    res.setHeader("Content-Type", type);
    res.setHeader("Content-Security-Policy", csp);
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
const browser = await launchTestBrowser();
const page = await browser.newPage({ viewport: { width: 1024, height: 700 } });
const errors = [],
  externalRequests = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("request", (r) => {
  if (
    !r.url().startsWith(base) &&
    !r.url().startsWith("blob:") &&
    !r.url().startsWith("data:")
  )
    externalRequests.push(r.url());
});
try {
  await page.goto(base);
  await page.locator("[data-panel=settings]").click();
  await page.locator("#quality").selectOption("high");
  await page.locator("#weather").selectOption("rain");
  await page.locator("#traffic").selectOption("12");
  await page.locator("[data-panel=home]").click();
  await page.locator("#play").click();
  await page.locator("#hud").waitFor({ state: "visible", timeout: 120000 });
  await page.keyboard.press("KeyP");
  await page.locator("#photo").waitFor({ state: "visible" });
  await page.waitForTimeout(200);
  await page.screenshot({
    path: ".cache/screenshots/production-high.png",
    timeout: 120000,
  });
  assert.deepEqual(
    errors,
    [],
    "no production JavaScript, texture or CSP errors",
  );
  assert.deepEqual(externalRequests, [], "gameplay must be completely offline");
  assert.equal(
    await page.evaluate(() => typeof window.__SUNSET_GAME__),
    "undefined",
    "dev hooks must not ship in production",
  );
  assert.equal(
    await page.locator("#download").getAttribute("href"),
    "https://github.com/dimasik1325/GTA-7/releases",
  );
  console.log(
    "PASS: production build, high-quality shadows, desktop CSP, embedded textures, no external requests, no dev hooks",
  );
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
