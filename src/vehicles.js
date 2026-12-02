import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ROAD_X, ROAD_Z, nearestRoad, distance, seededRandom } from "./core.js";
export const CAR_TYPES = [
  { name: "COMET GT", node: "Car03_2_Racing", desc: "СПОРТ · МАКС. 274 КМ/Ч" },
  { name: "SENTINEL", node: "Car01_1", desc: "СЕДАН · КЛАССИЧЕСКИЙ СТИЛЬ" },
  { name: "RANGER", node: "Car02_2", desc: "ВНЕДОРОЖНИК · БОЛЬШЕ ХАРАКТЕРА" },
];
export class Vehicles {
  constructor(scene) {
    this.scene = scene;
    this.templates = {};
    this.cars = [];
    this.rand = seededRandom(895);
    this.shadowGeometry = new T.CircleGeometry(1, 24);
    this.shadowMaterial = new T.MeshBasicMaterial({
      color: 0x07151b,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
  }
  async load(onProgress) {
    const gltf = await new GLTFLoader().loadAsync(
      "/assets/models/cars.glb",
      (e) => onProgress?.(e.total ? e.loaded / e.total : 0.5),
    );
    const names = [
      "Car01_1",
      "Car01_2",
      "Car02_1",
      "Car02_2",
      "Car02_3",
      "Car03_1",
      "Car03_2",
      "Car03_1_Police",
      "Car01_2_Taxi",
      "Car03_1_Racing",
      "Car03_2_Racing",
    ];
    for (const name of names) {
      const source = gltf.scene.getObjectByName(name);
      if (!source) throw new Error("Отсутствует модель " + name);
      const root = new T.Group();
      const c = source.clone(true);
      c.position.set(0, 0, 0);
      root.add(c);
      root.rotation.x = -Math.PI / 2;
      root.updateMatrixWorld(true);
      let bounds = new T.Box3().setFromObject(root);
      const size = bounds.getSize(new T.Vector3());
      if (size.x > size.z) {
        root.rotation.z = Math.PI / 2;
        root.updateMatrixWorld(true);
        bounds.setFromObject(root);
      }
      const center = bounds.getCenter(new T.Vector3());
      const sz = bounds.getSize(new T.Vector3());
      const scale = 4.8 / Math.max(sz.x, sz.z);
      const transform = new T.Matrix4()
        .makeScale(scale, scale, scale)
        .multiply(
          new T.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z),
        );
      const parts = new Map();
      root.traverse((o) => {
        if (!o.isMesh) return;
        const key = o.material.uuid;
        if (!parts.has(key)) parts.set(key, { material: o.material, geos: [] });
        const g = o.geometry.clone();
        g.applyMatrix4(
          new T.Matrix4().multiplyMatrices(transform, o.matrixWorld),
        );
        parts.get(key).geos.push(g);
      });
      const model = new T.Group();
      for (const { material, geos } of parts.values()) {
        const m = material.clone();
        m.roughness = 0.45;
        m.metalness = 0.18;
        if (m.transparent) {
          m.opacity = 0.75;
          m.depthWrite = false;
        }
        model.add(new T.Mesh(mergeGeometries(geos), m));
      }
      this.templates[name] = model;
    }
  }
  create(type, x, z, yaw = 0) {
    const model = this.templates[type].clone();
    const shadow = new T.Mesh(this.shadowGeometry, this.shadowMaterial);
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.22, 2.5, 1);
    shadow.position.y = 0.012;
    model.add(shadow);
    model.position.set(x, 0.12, z);
    model.rotation.y = yaw;
    this.scene.add(model);
    const car = {
      model,
      type,
      x,
      z,
      yaw,
      speed: 0,
      nitro: 100,
      health: 100,
      ai: false,
      police: type.includes("Police"),
      target: null,
      hitCooldown: 0,
    };
    this.cars.push(car);
    return car;
  }
  populate(count) {
    const r = this.rand;
    const names = [
      "Car01_1",
      "Car01_2",
      "Car02_1",
      "Car02_2",
      "Car02_3",
      "Car03_1",
      "Car01_2_Taxi",
    ];
    for (let i = 0; i < count; i++) {
      const x = ROAD_X[1 + Math.floor(r() * 8)],
        z = ROAD_Z[1 + Math.floor(r() * 11)];
      const c = this.create(names[i % names.length], x, z);
      c.ai = true;
      c.cruise = 8 + r() * 8;
      c.node = { x, z };
      c.previous = null;
      c.target = this.nextNode(c);
      c.yaw = Math.atan2(c.target.x - c.x, c.target.z - c.z);
    }
    for (let i = 0; i < 9; i++) {
      const c = this.create(
        names[i % names.length],
        480 - 7,
        600 - i * 145,
        Math.PI,
      );
      c.parked = true;
    }
  }
  nextNode(c, player) {
    const n = c.node;
    let options = [
      { x: n.x + 120, z: n.z },
      { x: n.x - 120, z: n.z },
      { x: n.x, z: n.z + 120 },
      { x: n.x, z: n.z - 120 },
    ].filter((p) => p.x >= -600 && p.x <= 480 && p.z >= -720 && p.z <= 720);
    if (c.previous && options.length > 1)
      options = options.filter((p) => distance(p, c.previous) > 2);
    if (c.police && player)
      options.sort((a, b) => distance(a, player) - distance(b, player));
    return c.police && player
      ? options[0]
      : options[Math.floor(this.rand() * options.length)];
  }
  update(dt, player, wanted, activeCar) {
    for (const c of this.cars) {
      c.hitCooldown = Math.max(0, c.hitCooldown - dt);
      if (c === activeCar || !c.ai) continue;
      if (c.police && !wanted) {
        c.cruise = 11;
      }
      const dx = c.target.x - c.x,
        dz = c.target.z - c.z,
        d = Math.hypot(dx, dz);
      const speed = c.police && wanted ? 22 + wanted * 2 : c.cruise;
      const step = Math.min(d, speed * dt);
      if (d > 0.01) {
        c.x += (dx / d) * step;
        c.z += (dz / d) * step;
        const targetYaw = Math.atan2(dx, dz);
        let diff =
          ((targetYaw - c.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        c.yaw += diff * Math.min(1, dt * 6);
        c.speed = speed;
      }
      if (d < 2) {
        c.previous = c.node;
        c.node = c.target;
        c.target = this.nextNode(c, wanted ? player : null);
      }
      // A lane offset keeps the centre of intersections clear and gives opposing traffic room.
      c.model.position.set(
        c.x + Math.cos(c.yaw) * 3.5,
        0.12,
        c.z - Math.sin(c.yaw) * 3.5,
      );
      c.model.rotation.y = c.yaw;
      c.model.visible = distance(c, player) < 620;
    }
  }
  spawnPolice(player, count) {
    const existing = this.cars.filter((c) => c.police);
    for (let i = existing.length; i < count; i++) {
      const n = nearestRoad({
        x: player.x + (i % 2 ? 150 : -180),
        z: player.z + (i % 2 ? -150 : 180),
      });
      const c = this.create("Car03_1_Police", n.x, n.z);
      c.ai = true;
      c.cruise = 18;
      c.node = n;
      c.previous = null;
      c.target = this.nextNode(c, player);
      const lights = new T.Group();
      const colors = ["#ff405c", "#4ba7ff"];
      for (let j = 0; j < 2; j++) {
        let m = new T.Mesh(
          new T.BoxGeometry(0.35, 0.2, 0.4),
          new T.MeshBasicMaterial({ color: colors[j] }),
        );
        m.position.set(j * 0.6 - 0.3, 1.8, 0);
        lights.add(m);
      }
      c.model.add(lights);
      c.lights = lights;
    }
  }
  removePolice() {
    for (const c of this.cars.filter((c) => c.police)) {
      this.scene.remove(c.model);
    }
    this.cars = this.cars.filter((c) => !c.police);
  }
}
