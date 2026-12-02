import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
function glb(name) {
  const b = fs.readFileSync("public/assets/realism/" + name);
  assert.equal(b.subarray(0, 4).toString(), "glTF");
  assert.equal(b.readUInt32LE(8), b.length);
  const n = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + n).toString());
}
const triangles = (j) =>
  j.meshes.reduce(
    (a, m) =>
      a +
      m.primitives.reduce((a, p) => a + j.accessors[p.indices ?? p.attributes.POSITION].count / 3, 0),
    0,
  );
test("detailed car has attribution, interior and independently animated wheels", () => {
  const j = glb("coastal-gt.glb");
  assert.match(j.asset.copyright, /vicent091036/);
  assert.match(j.asset.copyright, /CC BY 4.0/);
  const names = j.nodes.map((n) => n.name);
  for (const name of [
    "wheel_fl",
    "wheel_fr",
    "wheel_rl",
    "wheel_rr",
    "body",
    "glass",
    "interior_light",
  ])
    assert.ok(names.includes(name));
  assert.ok(triangles(j) > 100000);
  assert.ok(!j.extensionsRequired?.includes("KHR_draco_mesh_compression"));
  assert.ok(
    j.buffers.every((b) => !b.uri),
    "model must be self-contained",
  );
});
test("traffic uses a genuinely simplified self-contained model", () => {
  const hero = glb("coastal-gt.glb"),
    traffic = glb("coastal-traffic.glb");
  assert.ok(triangles(traffic) < triangles(hero) * 0.25);
  assert.match(traffic.asset.copyright, /CC BY/);
  assert.ok(traffic.buffers.every((b) => !b.uri));
});
test("HDR and photographic textures match pinned public source checksums", () => {
  const sources = JSON.parse(
    fs.readFileSync("public/assets/realism/sources.json", "utf8"),
  );
  for (const source of sources.filter((s) => s.local.startsWith("public/"))) {
    const data = fs.readFileSync(source.local);
    assert.equal(
      createHash("sha256").update(data).digest("hex"),
      source.sha256,
    );
    assert.ok(source.gitBlob.length === 40);
  }
});
