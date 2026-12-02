import * as T from "three";
import { ROAD_X, ROAD_Z, seededRandom } from "./core.js";
import { trafficSignal } from "./traffic.js";
const material = (color, extra = {}) =>
  new T.MeshStandardMaterial({ color, roughness: 0.7, ...extra });
export function buildStreetLife(world) {
  const metal = material("#29383b", { metalness: 0.65, roughness: 0.36 }),
    stone = material("#bdb8ab"),
    glass = material("#6e9299", { metalness: 0.6, roughness: 0.15 }),
    wood = material("#7a5b43"),
    dark = material("#141c20"),
    trim = material("#ece3ce");
  const add = (name, m, x, y, z, w, h, d, rot = 0) =>
    world.add("detail-" + name, m, x, y, z, w, h, d, rot);
  const r = seededRandom(671);
  world.signalMaterials = [
    new T.MeshBasicMaterial({ color: "#ff4036" }),
    new T.MeshBasicMaterial({ color: "#96ffb5" }),
  ];
  world.signals = [];
  world.windowMaterials ||= [];
  // Objects are deliberately outside the 23 m carriageway. Their rendering
  // batches do not alter the established building-collision/save geometry.
  for (let z = -660; z < 720; z += 120) {
    for (const x of [498, -102]) {
      add("bench", wood, x, 0.7, z, 2.8, 0.16, 0.65);
      add("bench", wood, x, 1.15, z + 0.35, 2.8, 0.7, 0.12);
      for (const d of [-1, 1])
        add("legs", metal, x + d, 0.35, z, 0.12, 0.7, 0.5);
      add("bin", metal, x + 5, 0.58, z, 0.65, 1.15, 0.65);
      add("binlid", dark, x + 5, 1.17, z, 0.7, 0.12, 0.7);
    }
    // Bus shelter with a translucent-looking physical glass panel.
    if (z % 240 === 60) {
      add("shelter", metal, 504, 2, z + 35, 0.12, 4, 5);
      add("shelter", metal, 500, 2, z + 35, 0.12, 4, 5);
      add("shelter-roof", metal, 502, 4, z + 35, 5, 0.15, 6);
      add("shelter-glass", glass, 504, 2, z + 35, 0.08, 3.7, 4.7);
      add("bench", wood, 502, 0.65, z + 35, 2.8, 0.2, 1);
    }
  }
  for (const x of ROAD_X)
    for (const z of ROAD_Z) {
      if ((Math.abs(x / 120) + Math.abs(z / 120)) % 2) continue;
      for (const direction of ["ns", "ew"]) {
        const sx = x + (direction === "ns" ? 10 : 16),
          sz = z + (direction === "ns" ? 16 : -10);
        add("signalpole", metal, sx, 2.7, sz, 0.16, 5.4, 0.16);
        add("signalbox", dark, sx, 5.1, sz, 0.5, 1.2, 0.3);
        const bulb = new T.Mesh(
          new T.SphereGeometry(0.14, 8, 6),
          world.signalMaterials[1],
        );
        bulb.position.set(sx, 5.25, sz - 0.2);
        world.scene.add(bulb);
        world.signals.push({ bulb, x, z, direction });
      }
      // Rounded hydrants / bollards and drains at pavement corners.
      add("hydrant", material("#aa4b32"), x + 14, 0.6, z - 17, 0.45, 1.2, 0.45);
      add("drain", dark, x + 9, 0.042, z + 21, 1.4, 0.015, 0.5);
    }
  const signs = [
    "OCEAN HOUSE",
    "SUNSET COFFEE",
    "PALM & CO.",
    "MARINA HOTEL",
  ].map((name, i) => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 96;
    const g = c.getContext("2d");
    g.fillStyle = ["#173a3b", "#d4c7af", "#673b37", "#182a38"][i];
    g.fillRect(0, 0, 512, 96);
    g.fillStyle = i === 1 ? "#303833" : "#e4d9b8";
    g.font = "500 34px Arial";
    g.textAlign = "center";
    g.fillText(name, 256, 61);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return new T.MeshStandardMaterial({
      map: t,
      roughness: 0.6,
      emissiveMap: t,
      emissive: "#ddba85",
      emissiveIntensity: 0.2,
    });
  });
  const awnings = ["#b27c69", "#537d72", "#b4a178"].map((c) => material(c));
  for (const b of world.colliders) {
    const height = b.h || 20;
    const front = b.z + b.d;
    add("plinth", stone, b.x, 0.5, front + 0.08, b.w * 2, 1, 0.16);
    const doorX = b.x - b.w * 0.5;
    add("shop", glass, b.x, 2, front + 0.12, b.w * 1.55, 3.2, 0.12);
    for (let j = -1; j <= 1; j++)
      add(
        "frames",
        metal,
        b.x + j * b.w * 0.65,
        2,
        front + 0.23,
        0.09,
        3.4,
        0.12,
      );
    add("door", metal, doorX, 1.8, front + 0.27, 1.5, 3.6, 0.12);
    add("door-glass", glass, doorX, 1.9, front + 0.36, 1.25, 3.1, 0.06);
    if (height < 55) {
      add(
        "awning",
        awnings[Math.floor(r() * 3)],
        b.x,
        4.3,
        front + 0.8,
        b.w * 1.8,
        0.23,
        1.7,
      );
    } else {
      // Structural mullions break up the skyline silhouette and catch light.
      for (let j = -1; j <= 1; j++)
        add(
          "vertical",
          metal,
          b.x + j * b.w * 0.65,
          height * 0.5,
          front + 0.2,
          0.18,
          height,
          0.32,
        );
      for (let y = 7; y < height; y += 7)
        add("floor-line", stone, b.x, y, front + 0.12, b.w * 2, 0.15, 0.25);
    }
    if (b.x > 340 && height < 65) {
      for (let y = 7; y < height - 2; y += 7) {
        add("balcony", trim, b.x, y, front + 0.9, b.w * 1.8, 0.22, 1.7);
        add("railing", metal, b.x, y + 0.9, front + 1.7, b.w * 1.8, 0.12, 0.08);
        for (let j = -3; j <= 3; j++)
          add(
            "balusters",
            metal,
            b.x + j * b.w * 0.27,
            y + 0.5,
            front + 1.7,
            0.05,
            0.9,
            0.05,
          );
      }
    }
    if (b.x > 340) {
      const side = b.x + b.w;
      add("shop-side", glass, side + 0.15, 2, b.z, 0.12, 3.3, b.d * 1.6);
      for (let j = -1; j <= 1; j++)
        add(
          "frame-side",
          metal,
          side + 0.25,
          2,
          b.z + j * b.d * 0.65,
          0.12,
          3.4,
          0.1,
        );
      add(
        "awning-side",
        awnings[1],
        side + 0.75,
        4.1,
        b.z,
        1.6,
        0.2,
        b.d * 1.75,
      );
      const si = Math.floor(r() * 4);
      add(
        "sign-" + si,
        signs[si],
        side + 0.21,
        4.9,
        b.z,
        Math.min(12, b.d * 1.6),
        1.4,
        0.1,
        Math.PI / 2,
      );
      for (let y = 8; y < Math.min(height - 2, 50); y += 7) {
        add("side-balcony", trim, side + 0.7, y, b.z, 1.5, 0.18, b.d * 1.7);
        add("side-rail", metal, side + 1.4, y + 0.8, b.z, 0.07, 0.1, b.d * 1.7);
        for (let j = -3; j <= 3; j++)
          add(
            "side-railpole",
            metal,
            side + 1.4,
            y + 0.4,
            b.z + j * b.d * 0.25,
            0.045,
            0.8,
            0.05,
          );
      }
    }
    if (r() > 0.45) add("ac", metal, b.x + 3, height + 1.3, b.z, 3.5, 2.6, 2.2);
  }
  // Beach parasols and segmented palm fronds give the shoreline a silhouette
  // independent of the street grid, without decorative traffic collisions.
  const fabric = [
    material("#ce9b73", { side: T.DoubleSide }),
    material("#597c76", { side: T.DoubleSide }),
    material("#ded3ad", { side: T.DoubleSide }),
  ];
  const canopy = new T.ConeGeometry(2.6, 0.9, 24, 1, true);
  for (let z = -650; z < 710; z += 34) {
    const x = 559 + r() * 35;
    world.add(
      "parasol-" + (Math.floor((z + 650) / 34) % 3),
      fabric[Math.floor((z + 650) / 34) % 3],
      x,
      2.8,
      z,
      1,
      1,
      1,
      0,
      canopy,
    );
    add("parasolpole", wood, x, 1.4, z, 0.08, 2.8, 0.08);
    add("lounger", trim, x + 3, 0.3, z, 1, 0.12, 2.3);
  }
  // Soft, inexpensive pools of light. They are only visible at night; unlike
  // dozens of point lights, these do not multiply every material's light loop.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d"),
    grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "#ffdf9c90");
  grad.addColorStop(0.45, "#ffdf9c35");
  grad.addColorStop(1, "#ffdf9c00");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  world.lightPoolMaterial = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(canvas),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const circle = new T.PlaneGeometry(14, 19);
  circle.rotateX(-Math.PI / 2);
  for (let z = -700; z < 720; z += 60)
    world.add(
      "light-pools",
      world.lightPoolMaterial,
      490,
      0.065,
      z,
      1,
      1,
      1,
      0,
      circle,
    );
}
export function updateStreetLife(world, time, night) {
  for (const s of world.signals) {
    const green = trafficSignal(time, s.x, s.z, s.direction) === "green";
    s.bulb.material = world.signalMaterials[green ? 1 : 0];
  }
  for (const m of world.windowMaterials) m.emissiveIntensity = night * 0.7;
  world.lightPoolMaterial.opacity = night * 0.7;
}
