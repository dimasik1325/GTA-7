import * as T from "three";
import { seededRandom } from "./core.js";
const loader = new T.TextureLoader();
function imageTexture(url, color = true) {
  const t = loader.load(url);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 8;
  if (color) t.colorSpace = T.SRGBColorSpace;
  return t;
}
// Physical metre-scaled coordinates avoid stretching a facade into one huge
// window or repeating an asphalt texture once over a kilometre of road.
export function worldUV(material, scale = 0.25) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 surfaceWorld; varying vec3 surfaceNormal;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
    vec4 surfacePos=vec4(position,1.); vec3 surfaceN=normal;
    #ifdef USE_INSTANCING
    surfacePos=instanceMatrix*surfacePos;surfaceN=mat3(instanceMatrix)*surfaceN;
    #endif
    surfaceWorld=(modelMatrix*surfacePos).xyz;surfaceNormal=normalize(mat3(modelMatrix)*surfaceN);`,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      "#include <common>\nvarying vec3 surfaceWorld;varying vec3 surfaceNormal;",
    );
    const project = `vec3 axis=abs(surfaceNormal);vec2 surfaceUV=axis.y>.6?surfaceWorld.xz:axis.x>.6?surfaceWorld.zy:surfaceWorld.xy;surfaceUV*=float(${scale});`;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `${project}
    #ifdef USE_MAP
    vec4 sampledDiffuseColor=texture2D(map,surfaceUV);diffuseColor*=sampledDiffuseColor;
    #endif`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `float roughnessFactor=roughness;
    #ifdef USE_ROUGHNESSMAP
    roughnessFactor*=texture2D(roughnessMap,surfaceUV).g;
    #endif`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#ifdef USE_EMISSIVEMAP
    totalEmissiveRadiance*=texture2D(emissiveMap,surfaceUV).rgb;
    #endif`,
    );
  };
  material.customProgramCacheKey = () => `world-uv-v2-${scale}`;
  return material;
}
export function createSurfaces() {
  const asphalt = imageTexture("/assets/realism/asphalt.webp"),
    sand = imageTexture("/assets/realism/sand.webp");
  const noise = document.createElement("canvas");
  noise.width = noise.height = 256;
  const g = noise.getContext("2d"),
    data = g.createImageData(256, 256),
    r = seededRandom(321);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = 115 + r() * 100;
    data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
    data.data[i + 3] = 255;
  }
  g.putImageData(data, 0, 0);
  const grain = new T.CanvasTexture(noise);
  grain.wrapS = grain.wrapT = T.RepeatWrapping;
  return {
    asphalt: worldUV(
      new T.MeshStandardMaterial({
        color: "#a6adb4",
        map: asphalt,
        roughnessMap: grain,
        roughness: 0.97,
        metalness: 0.02,
      }),
      0.21,
    ),
    sidewalk: worldUV(
      new T.MeshStandardMaterial({
        color: "#b6b1a8",
        map: grain,
        roughness: 0.92,
      }),
      0.8,
    ),
    sand: worldUV(
      new T.MeshStandardMaterial({
        color: "#e0c9a1",
        map: sand,
        roughness: 0.98,
      }),
      0.16,
    ),
    grain,
  };
}
export function facadeMaterial(base, index) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const g = c.getContext("2d"),
    r = seededRandom(2341 + index);
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 12000; i++) {
    g.fillStyle = r() > 0.5 ? "#ffffff08" : "#00000008";
    g.fillRect(r() * 512, r() * 512, 1 + r() * 3, 1 + r() * 2);
  }
  const mask = document.createElement("canvas");
  mask.width = mask.height = 512;
  const e = mask.getContext("2d");
  e.fillStyle = "#000";
  e.fillRect(0, 0, 512, 512);
  const rough = document.createElement("canvas");
  rough.width = rough.height = 512;
  const rg = rough.getContext("2d");
  rg.fillStyle = "#c8c8c8";
  rg.fillRect(0, 0, 512, 512);
  const cols = index === 2 ? 8 : 4,
    rows = 4,
    step = 512 / cols;
  for (let y = 0; y < 512; y += 128) {
    g.fillStyle = "#00000035";
    g.fillRect(0, y + 120, 512, 7);
    g.fillStyle = "#ffffff35";
    g.fillRect(0, y, 512, 2);
    for (let x = 0; x < 512; x += step) {
      const wx = x + step * 0.13,
        ww = step * 0.72,
        wy = y + 15,
        wh = 86;
      g.fillStyle = "#171e25";
      g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      const gradient = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
      gradient.addColorStop(0, index === 2 ? "#6d8b9b" : "#67818a");
      gradient.addColorStop(0.4, "#364b59");
      gradient.addColorStop(0.42, "#94a4ac");
      gradient.addColorStop(0.46, "#374655");
      gradient.addColorStop(1, "#142d3b");
      g.fillStyle = gradient;
      g.fillRect(wx, wy, ww, wh);
      if (r() > 0.55) {
        g.fillStyle = "#c5bdab77";
        g.fillRect(wx + ww * 0.15, wy, ww * 0.2, wh);
      }
      g.fillStyle = "#c7c7c066";
      g.fillRect(wx + ww * 0.5, wy, 2, wh);
      g.fillRect(wx, wy + wh * 0.5, ww, 2);
      g.fillStyle = "#ddd8cd";
      g.fillRect(wx - 5, wy + wh + 4, ww + 10, 4);
      rg.fillStyle = "#404040";
      rg.fillRect(wx, wy, ww, wh);
      if (r() > 0.67) {
        e.fillStyle = r() > 0.5 ? "#ffcc88" : "#ddd1a3";
        e.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
      }
    }
  }
  const tex = (canvas) => {
    const t = new T.CanvasTexture(canvas);
    t.colorSpace = T.SRGBColorSpace;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const material = new T.MeshStandardMaterial({
    color: "#ffffff",
    map: tex(c),
    roughnessMap: tex(rough),
    emissiveMap: tex(mask),
    emissive: "#ffcf92",
    emissiveIntensity: 0,
    roughness: 0.85,
    metalness: index === 2 ? 0.45 : 0.1,
  });
  return worldUV(material, 1 / 14);
}

export function hotelMaterial(tint = "#ffffff") {
  return worldUV(
    new T.MeshStandardMaterial({
      color: tint,
      map: imageTexture("/assets/realism/ocean-hotel.jpg"),
      roughness: 0.82,
      metalness: 0.02,
    }),
    1 / 14,
  );
}
