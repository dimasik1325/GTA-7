import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  seededRandom,
  ROAD_X,
  ROAD_Z,
  GRID,
  GARAGES,
  JOBS,
  RACE_START,
  SECRETS,
} from "./core.js";
const box = new T.BoxGeometry(1, 1, 1),
  dummy = new T.Object3D();
const mat = (color, extra = {}) =>
  new T.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
export class World {
  constructor(scene) {
    this.scene = scene;
    this.rand = seededRandom();
    this.colliders = [];
    this.cells = new Map();
    this.batches = new Map();
    this.markers = [];
    this.secrets = [];
    this.sunset = 0;
    this.build();
  }
  batch(name, material, geometry = box) {
    if (!this.batches.has(name))
      this.batches.set(name, { material, geometry, items: [] });
    return this.batches.get(name).items;
  }
  add(name, material, x, y, z, sx, sy, sz, ry = 0, geometry = box) {
    this.batch(name, material, geometry).push({ x, y, z, sx, sy, sz, ry });
  }
  solid(x, z, w, d) {
    const b = { x, z, w: w / 2, d: d / 2 };
    this.colliders.push(b);
    const key = `${Math.floor((x + 660) / GRID)},${Math.floor((z + 780) / GRID)}`;
    if (!this.cells.has(key)) this.cells.set(key, []);
    this.cells.get(key).push(b);
  }
  collides(x, z, r = 1.6) {
    const ix = Math.floor((x + 660) / GRID),
      iz = Math.floor((z + 780) / GRID);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const c of this.cells.get(`${ix + a},${iz + b}`) || [])
          if (Math.abs(x - c.x) < c.w + r && Math.abs(z - c.z) < c.d + r)
            return true;
    return false;
  }
  build() {
    const s = this.scene,
      r = this.rand;
    s.background = new T.Color("#e9a5aa");
    s.fog = new T.FogExp2("#d7aab2", 0.00115);
    this.hemi = new T.HemisphereLight("#b7cce2", "#b08c7c", 2.25);
    s.add(this.hemi);
    this.sun = new T.DirectionalLight("#ffd3a1", 3.4);
    this.sun.position.set(-240, 340, -460);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, {
      left: -135,
      right: 135,
      top: 135,
      bottom: -135,
      near: 1,
      far: 850,
    });
    this.sun.shadow.bias = -0.001;
    this.sun.shadow.normalBias = 0.35;
    this.sun.shadow.camera.updateProjectionMatrix();
    s.add(this.sun, this.sun.target);
    const skyGeo = new T.SphereGeometry(4400, 32, 16);
    this.skyMat = new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { night: { value: 0 } },
      vertexShader:
        "varying vec3 vPos; void main(){vPos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:
        "varying vec3 vPos;uniform float night;void main(){float h=normalize(vPos).y;vec3 horizon=mix(vec3(.97,.65,.57),vec3(.16,.17,.29),night);vec3 top=mix(vec3(.34,.43,.65),vec3(.025,.04,.11),night);vec3 c=mix(horizon,top,smoothstep(0.,.85,h));vec3 dir=normalize(vPos);float sun=pow(max(dot(dir,normalize(vec3(-.5,.17,-1.))),0.),1300.);c+=vec3(1.,.73,.43)*sun*(1.-night);gl_FragColor=vec4(c,1.);}",
    });
    s.add(new T.Mesh(skyGeo, this.skyMat));
    const asphalt = mat("#343b48"),
      sidewalk = mat("#bdada6"),
      grass = mat("#6e8d76"),
      sand = mat("#e6c59d"),
      line = mat("#e3d7bc"),
      yellow = mat("#dab771"),
      trunk = mat("#88715c"),
      leaf = mat("#376d5d");
    this.add("land", grass, -50, -0.6, 0, 1190, 1, 1520);
    this.add("beach", sand, 575, -0.35, 0, 150, 0.6, 1900);
    this.add("walk", sidewalk, 518, 0.06, 0, 20, 0.2, 1500);
    for (const x of ROAD_X) {
      this.add("roads", asphalt, x, -0.04, 0, 23, 0.1, 1470);
      for (let z = -720; z <= 720; z += 15) {
        if (Math.abs(z % GRID) < 17) continue;
        this.add("lane", yellow, x, 0.025, z, 0.18, 0.025, 6);
        if (x < 480) {
          this.add("edge", line, x - 10, 0.03, z, 0.15, 0.03, 10);
          this.add("edge", line, x + 10, 0.03, z, 0.15, 0.03, 10);
        }
      }
    }
    for (const z of ROAD_Z) {
      this.add("roads", asphalt, -60, -0.025, z, 1103, 0.12, 23);
      for (let x = -600; x <= 480; x += 15) {
        if (Math.abs(x % GRID) < 17) continue;
        this.add("lane", yellow, x, 0.03, z, 6, 0.025, 0.18);
      }
      for (const x of ROAD_X)
        for (let i = 0; i < 6; i++) {
          this.add(
            "crosswalk",
            line,
            x - 8 + i * 3,
            0.05,
            z + 15,
            1.5,
            0.02,
            4,
          );
          this.add(
            "crosswalk",
            line,
            x + 15,
            0.05,
            z - 8 + i * 3,
            4,
            0.02,
            1.5,
          );
        }
    }
    const styles = [
      ["#c9a7a8", "#7c8597"],
      ["#e6d8bd", "#a4b4b6"],
      ["#8fa9b8", "#4d6579"],
      ["#b5c3bb", "#6b8c8f"],
      ["#ddaea4", "#9b7d87"],
      ["#e5cea5", "#9c9290"],
    ].map(([c, w], i) =>
      mat(c, { map: this.facade(c, w, i), roughness: 0.7, metalness: 0.12 }),
    );
    const roofMat = mat("#8c8f91"),
      neon = mat("#a5e3d2", { emissive: "#54bfa5", emissiveIntensity: 0.4 }),
      pink = mat("#e7a6bb", { emissive: "#d66d97", emissiveIntensity: 0.25 });
    for (let xi = 0; xi < ROAD_X.length - 1; xi++)
      for (let zi = 0; zi < ROAD_Z.length - 1; zi++) {
        const cx = ROAD_X[xi] + 60,
          cz = ROAD_Z[zi] + 60;
        this.add("sidewalk", sidewalk, cx, 0.03, cz, 97, 0.25, 97);
        const park =
          (xi === 7 && zi === 7) ||
          (xi === 4 && zi === 3) ||
          (xi === 1 && zi === 9);
        if (park) {
          this.add("park", grass, cx, 0.22, cz, 86, 0.2, 86);
          this.add("path", sand, cx, 0.35, cz, 6, 0.1, 86);
          this.add("path", sand, cx, 0.35, cz, 86, 0.1, 6);
          for (let i = 0; i < 12; i++)
            this.palm(
              cx + (r() - 0.5) * 75,
              cz + (r() - 0.5) * 75,
              8 + r() * 5,
              trunk,
              leaf,
            );
          continue;
        }
        const downtown = Math.abs(cx) < 230 && cz < 160 && cz > -360;
        for (let a = 0; a < 2; a++)
          for (let b = 0; b < 2; b++) {
            const x = cx - 24 + a * 48 + (r() - 0.5) * 6,
              z = cz - 24 + b * 48 + (r() - 0.5) * 6;
            let w = 25 + r() * 15,
              d = 25 + r() * 14,
              h = downtown
                ? 45 + r() * 125
                : xi > 7
                  ? 20 + r() * 38
                  : 9 + r() * 32;
            if (cz > 400 && xi < 6) h = 7 + r() * 12;
            const style = Math.floor(r() * styles.length);
            this.add(
              "buildings" + style,
              styles[style],
              x,
              h / 2 + 0.25,
              z,
              w,
              h,
              d,
            );
            this.solid(x, z, w, d);
            this.add("roof", roofMat, x, h + 0.5, z, w + 1, 0.7, d + 1);
            if (h > 50) {
              this.add("roof", roofMat, x, h + 3, z, w * 0.48, 5, d * 0.48);
              this.add("trim", neon, x, h - 2, z, w + 0.15, 0.65, d + 0.15);
            } else if (xi > 7) {
              this.add("pink", pink, x, h * 0.7, z, w + 0.3, 0.45, d + 0.3);
              this.add("pink", pink, x, h * 0.7 - 2, z, w + 0.3, 0.25, d + 0.3);
            }
            if (r() < 0.4)
              this.add("rooftop", roofMat, x + 3, h + 2, z + 3, 4, 3, 5);
          }
        if (xi % 2 === 0 && zi % 2 === 0)
          for (let i = 0; i < 3; i++)
            this.palm(cx - 42, cz - 30 + i * 30, 9 + r() * 5, trunk, leaf);
      }
    for (let z = -710; z < 725; z += 23) {
      this.palm(508, z, 11 + r() * 4, trunk, leaf);
      if (z % 46 === 0) this.palm(538, z, 10 + r() * 3, trunk, leaf);
    }
    const pole = mat("#4f5d65"),
      lamp = mat("#ffe1a7", { emissive: "#ffd898", emissiveIntensity: 1.5 });
    for (const x of ROAD_X)
      for (const z of ROAD_Z) {
        this.add("poles", pole, x + 14, 4.5, z + 20, 0.22, 9, 0.22);
        this.add("poles", pole, x + 12, 8.8, z + 20, 4, 0.16, 0.2);
        this.add("lamps", lamp, x + 10, 8.65, z + 20, 1.1, 0.2, 0.6);
      }
    this.waterMat = new T.ShaderMaterial({
      uniforms: { time: { value: 0 }, night: { value: 0 } },
      vertexShader:
        "varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:
        "varying vec3 p;uniform float time;uniform float night;void main(){float w=sin(p.x*.09+time*.5)*sin(p.y*.1+time*.3)+sin(p.x*.19-p.y*.07+time)*.3;vec3 c=mix(vec3(.14,.39,.45),vec3(.32,.61,.62),w*.2+.4);c+=pow(max(sin(p.x*.006+p.y*.014+time*.15),0.),12.)*.10;c=mix(c,c*.26,night);gl_FragColor=vec4(c,1.);}",
    });
    let water = new T.Mesh(new T.PlaneGeometry(6500, 6500), this.waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(3200, -0.28, 0);
    s.add(water);
    for (let z = -700; z < 720; z += 11)
      this.add("surf", mat("#e2e7d4"), 637, -0.15, z, 2.4, 0.1, 7, 0);
    // Boardwalk, marina, containers and an observation wheel.
    const wood = mat("#ac8872"),
      rail = mat("#ddd3be");
    this.add("pier", wood, 690, 0.45, 360, 260, 0.8, 13);
    for (let x = 570; x < 820; x += 15) {
      this.add("pierLeg", pole, x, -1, 355, 0.7, 4, 0.7);
      this.add("pierLeg", pole, x, -1, 365, 0.7, 4, 0.7);
      this.add("rail", rail, x, 1.6, 354, 0.15, 2, 1);
      this.add("rail", rail, x, 1.6, 366, 0.15, 2, 1);
    }
    for (let i = 0; i < 6; i++) {
      const z = -500 + i * 30;
      this.add("dock", wood, 668, 0.35, z, 110, 0.5, 5);
      this.add("boat", mat("#d9e5df"), 697, 0.8, z + 10, 22, 2.3, 7);
      this.add("boatTop", mat("#b9d4d8"), 695, 3, z + 10, 9, 3, 5);
    }
    for (let i = 0; i < 32; i++) {
      const x = -570 + (i % 8) * 10,
        z = 640 + Math.floor(i / 8) * 13;
      const c = [pink, neon, mat("#bc895a")][i % 3];
      this.add("container" + (i % 3), c, x, 2.5, z, 8, 5, 11);
    }
    const wheel = new T.Group();
    const ring = new T.Mesh(new T.TorusGeometry(20, 0.45, 6, 60), rail);
    wheel.add(ring);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const spoke = new T.Mesh(new T.CylinderGeometry(0.12, 0.12, 40, 5), pole);
      spoke.rotation.z = a;
      wheel.add(spoke);
      const pod = new T.Mesh(new T.BoxGeometry(3, 3, 3), i % 2 ? pink : neon);
      pod.position.set(Math.sin(a) * 20, Math.cos(a) * 20, 0);
      wheel.add(pod);
    }
    wheel.position.set(575, 25, -240);
    s.add(wheel);
    this.wheel = wheel;
    this.add("wheelBase", rail, 575, 10, -241, 3, 20, 3);
    const poster = new T.TextureLoader().load("/assets/vice-poster.jpg");
    poster.colorSpace = T.SRGBColorSpace;
    const posterMesh = new T.Mesh(
      new T.PlaneGeometry(22, 12.4),
      new T.MeshStandardMaterial({
        map: poster,
        side: T.DoubleSide,
        roughness: 0.6,
      }),
    );
    posterMesh.position.set(453, 26, 380);
    posterMesh.rotation.y = Math.PI / 2;
    s.add(posterMesh);
    this.billboard(
      "SUNSET\nIS A STATE OF MIND",
      455,
      17,
      425,
      "#d9f18a",
      "#163a39",
      -Math.PI / 2,
    );
    this.billboard(
      "COUNTY\n07",
      455,
      15,
      -175,
      "#f1a5a4",
      "#4b323f",
      -Math.PI / 2,
    );
    this.billboard(
      "NO RUSH.\nJUST DRIVE.",
      -35,
      13,
      100,
      "#ddd7b0",
      "#2c424e",
      Math.PI,
    );
    for (const p of JOBS) this.createMarker(p, "#dfed8b", "job");
    for (const p of GARAGES) this.createMarker(p, "#69dadc", "garage");
    this.createMarker(RACE_START, "#ef8db5", "race");
    SECRETS.forEach((p, i) => {
      const mesh = new T.Mesh(
        new T.OctahedronGeometry(1.1),
        new T.MeshStandardMaterial({
          color: "#dcf18d",
          emissive: "#a5c048",
          emissiveIntensity: 0.7,
          metalness: 0.5,
          roughness: 0.2,
        }),
      );
      mesh.position.set(p.x, 2, p.z);
      s.add(mesh);
      this.secrets.push(mesh);
    });
    this.flush();
  }
  facade(base, window, index) {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = base;
    g.fillRect(0, 0, 128, 256);
    for (let y = 6; y < 252; y += 18) {
      g.fillStyle = "#00000014";
      g.fillRect(0, y + 13, 128, 2);
      for (let x = 7; x < 125; x += 24) {
        g.fillStyle = this.rand() < 0.15 ? "#eacda7" : window;
        g.fillRect(x, y, 13, 10);
        g.fillStyle = "#ffffff24";
        g.fillRect(x, y, 2, 10);
      }
    }
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 2;
    return t;
  }
  palm(x, z, h, trunk, leaf) {
    if (!this.palmTrunk)
      this.palmTrunk = new T.CylinderGeometry(0.16, 0.42, 1, 6);
    this.add("trunks", trunk, x, h / 2, z, 1, h, 1, 0, this.palmTrunk);
    if (!this.palmLeaves) {
      const vertices = [];
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        const lengths = [0, 1.5, 3.5, 5.3, 6.5],
          heights = [0, 0.9, 0.7, -0.1, -1.2],
          widths = [0, 0.65, 0.75, 0.5, 0];
        const pts = [];
        for (let j = 0; j < 5; j++) {
          const x = lengths[j],
            y = heights[j],
            w = widths[j];
          for (const side of [-1, 1])
            pts.push([
              Math.cos(angle) * x - Math.sin(angle) * w * side,
              y,
              Math.sin(angle) * x + Math.cos(angle) * w * side,
            ]);
        }
        for (let j = 0; j < 4; j++) {
          const a = j * 2;
          for (const k of [a, a + 1, a + 2, a + 1, a + 3, a + 2])
            vertices.push(...pts[k]);
        }
      }
      this.palmLeaves = new T.BufferGeometry();
      this.palmLeaves.setAttribute(
        "position",
        new T.Float32BufferAttribute(vertices, 3),
      );
      this.palmLeaves.computeVertexNormals();
      leaf.side = T.DoubleSide;
    }
    this.add(
      "leaves",
      leaf,
      x,
      h,
      z,
      1,
      1,
      1,
      this.rand() * 6.28,
      this.palmLeaves,
    );
  }
  billboard(text, x, y, z, fg, bg, angle) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = fg;
    ctx.font = "900 54px Arial";
    ctx.textAlign = "center";
    text.split("\n").forEach((l, i) => ctx.fillText(l, 256, 110 + i * 64));
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    const m = new T.Mesh(
      new T.PlaneGeometry(15, 7.5),
      new T.MeshStandardMaterial({
        map: t,
        side: T.DoubleSide,
        roughness: 0.7,
      }),
    );
    m.position.set(x, y, z);
    m.rotation.y = angle;
    this.scene.add(m);
    this.add("signpole", mat("#777b7e"), x, y / 2, z, 0.4, y, 0.4);
  }
  createMarker(p, color, type) {
    const g = new T.Group();
    const ring = new T.Mesh(
      new T.TorusGeometry(5, 0.14, 6, 48),
      new T.MeshBasicMaterial({ color }),
    );
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    const glow = new T.Mesh(
      new T.CylinderGeometry(5, 5, 5, 24, 1, true),
      new T.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.085,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    );
    glow.position.y = 2.5;
    g.add(glow);
    const gem = new T.Mesh(
      type === "garage"
        ? new T.BoxGeometry(1.3, 1.3, 1.3)
        : new T.OctahedronGeometry(1.2),
      new T.MeshBasicMaterial({ color }),
    );
    gem.position.y = 4;
    g.add(gem);
    g.position.set(p.x, 0.16, p.z);
    this.scene.add(g);
    this.markers.push({ g, gem, p, type });
    return g;
  }
  flush() {
    for (const [name, { material, geometry, items }] of this.batches) {
      const mesh = new T.InstancedMesh(geometry, material, items.length);
      items.forEach((v, i) => {
        dummy.position.set(v.x, v.y, v.z);
        dummy.scale.set(v.sx, v.sy, v.sz);
        dummy.rotation.set(0, v.ry, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.computeBoundingSphere();
      mesh.castShadow =
        name.startsWith("buildings") ||
        ["roof", "trunks", "leaves"].includes(name);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    this.batches.clear();
  }
  update(time, night, player) {
    if (player) {
      this.sun.position.set(player.x - 240, 340, player.z - 460);
      this.sun.target.position.set(player.x, 0, player.z);
    }
    this.waterMat.uniforms.time.value = time;
    this.waterMat.uniforms.night.value = night;
    this.skyMat.uniforms.night.value = night;
    this.hemi.intensity = 2.25 - night * 1.45;
    this.sun.intensity = 3.4 - night * 3;
    this.scene.fog.color.setRGB(
      0.7 - night * 0.53,
      0.52 - night * 0.35,
      0.56 - night * 0.3,
    );
    this.wheel.rotation.z = time * 0.035;
    for (const m of this.markers) {
      m.gem.rotation.y = time;
      m.gem.position.y = 4 + Math.sin(time * 2) * 0.45;
    }
    for (const m of this.secrets) {
      m.rotation.y = time;
      m.position.y = 2 + Math.sin(time * 2) * 0.25;
    }
  }
}
