import { chromium } from "@playwright/test";
import sp from "@sparticuz/chromium";
import fs from "node:fs";
import path from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { execFileSync } from "node:child_process";
// Sparticuz contains the three NSS/NSPR libraries missing in minimal Linux images.
if (process.platform === "linux") {
  const libDir = path.resolve(".cache/chromium-libs");
  fs.mkdirSync(libDir, { recursive: true });
  const archive = path.resolve(
    "node_modules/@sparticuz/chromium/bin/al2023.tar.br",
  );
  if (!fs.existsSync(libDir + "/lib/libnspr4.so") && fs.existsSync(archive)) {
    fs.writeFileSync(
      ".cache/libs.tar",
      brotliDecompressSync(fs.readFileSync(archive)),
    );
    execFileSync("tar", ["-xf", ".cache/libs.tar", "-C", libDir]);
  }
  process.env.LD_LIBRARY_PATH =
    libDir +
    "/lib" +
    (process.env.LD_LIBRARY_PATH ? ":" + process.env.LD_LIBRARY_PATH : "");
}
fs.mkdirSync(".cache/screenshots", { recursive: true });
export async function launchTestBrowser() {
  return chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (await sp.executablePath()),
    args: [...sp.args, "--enable-unsafe-swiftshader"],
    headless: true,
  });
}
