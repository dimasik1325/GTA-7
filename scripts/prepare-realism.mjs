// Optional asset preparation, NOT needed to build or play: prepared files are
// committed. Uses pinned public Git blobs via the already-authenticated gh CLI.
// No Sketchfab credentials, viewer scraping or runtime network dependencies.
import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { NodeIO } from "@gltf-transform/core";
import { KHRDracoMeshCompression } from "@gltf-transform/extensions";
import {
  weld,
  simplify,
  dedup,
  prune,
  normals,
} from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import draco from "draco3dgltf";
const dir = "public/assets/realism";
const sources = JSON.parse(await fs.readFile(dir + "/sources.json", "utf8"));
for (const source of sources) {
  const blob = JSON.parse(
    execFileSync(
      "gh",
      ["api", `repos/${source.repository}/git/blobs/${source.gitBlob}`],
      { maxBuffer: 32 * 1024 * 1024, encoding: "utf8" },
    ),
  );
  const data = Buffer.from(blob.content, "base64");
  if (createHash("sha256").update(data).digest("hex") !== source.sha256)
    throw Error("Asset checksum mismatch: " + source.path);
  await fs.mkdir(path.dirname(source.local), { recursive: true });
  await fs.writeFile(source.local, data);
}
await MeshoptSimplifier.ready;
const io = new NodeIO()
  .registerExtensions([KHRDracoMeshCompression])
  .registerDependencies({
    "draco3d.decoder": await draco.createDecoderModule(),
  });
const hero = await io.read(".cache/source-assets/ferrari.glb");
hero
  .getRoot()
  .listExtensionsUsed()
  .forEach((e) => e.dispose());
const copyright =
  "Ferrari 458 Italia by vicent091036, Sketchfab 57bf6cc56931426e87494f554df1dab6. CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ . Adapted for Sunset County. Source distribution: mrdoob/three.js. See CREDITS.md.";
hero.getRoot().getAsset().copyright = copyright;
await hero.transform(
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: 0.55, error: 0.001 }),
  dedup(),
  prune(),
);
await io.write(dir + "/coastal-gt.glb", hero);
const traffic = await io.read(dir + "/coastal-gt.glb");
for (const mesh of traffic.getRoot().listMeshes())
  for (const p of mesh.listPrimitives()) {
    p.setAttribute("NORMAL", null);
    p.setAttribute("TEXCOORD_0", null);
  }
await traffic.transform(
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: 0.1, error: 0.015 }),
  normals(),
  dedup(),
  prune(),
);
await io.write(dir + "/coastal-traffic.glb", traffic);
for (const name of ["coastal-gt.glb", "coastal-traffic.glb"]) {
  const data = await fs.readFile(dir + "/" + name);
  console.log(
    name,
    data.length,
    createHash("sha256").update(data).digest("hex"),
  );
}
