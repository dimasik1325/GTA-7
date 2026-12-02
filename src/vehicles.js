import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { trafficTargetSpeed } from "./traffic.js";
import { ROAD_X, ROAD_Z, nearestRoad, distance, seededRandom } from "./core.js";
export const CAR_TYPES = [
  {
    name: "COASTAL GT · GRAPHITE",
    node: "Car03_2_Racing",
    desc: "458 ITALIA · ГРАФИТОВЫЙ ЛАК",
  },
  {
    name: "COASTAL GT · PEARL",
    node: "Car01_1",
    desc: "458 ITALIA · БЕЛЫЙ ПЕРЛАМУТР",
  },
  {
    name: "COASTAL GT · OCEAN",
    node: "Car02_2",
    desc: "458 ITALIA · ГЛУБОКИЙ БИРЮЗОВЫЙ",
  },
];

export class Vehicles {
  constructor(scene) {
    this.scene = scene;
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
    onProgress?.(0.1);
    await this.loadDetailed();
    onProgress?.(1);
  }
  async loadDetailed() {
    const loader = new GLTFLoader();
    const [hero, traffic] = await Promise.all([
      loader.loadAsync("/assets/realism/coastal-gt.glb"),
      loader.loadAsync("/assets/realism/coastal-traffic.glb"),
    ]);
    this.hero = hero.scene;
    this.trafficModel = traffic.scene;
    for (const root of [this.hero, this.trafficModel]) {
      root.rotation.y = Math.PI;
      root.updateMatrixWorld(true);
      const b = new T.Box3().setFromObject(root),
        size = b.getSize(new T.Vector3()),
        center = b.getCenter(new T.Vector3());
      const container = new T.Group();
      container.add(root);
      root.position.set(-center.x, -b.min.y, -center.z);
      container.scale.setScalar(4.8 / size.z);
      if (root === this.hero) this.heroTemplate = container;
      else this.trafficTemplate = container;
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        const name = o.name.toLowerCase();
        if (name === "body")
          o.material = new T.MeshPhysicalMaterial({
            color: "#263e43",
            metalness: 0.72,
            roughness: 0.24,
            clearcoat: 1,
            clearcoatRoughness: 0.13,
          });
        else if (name === "glass")
          o.material = new T.MeshPhysicalMaterial({
            color: "#9cb9c2",
            metalness: 0.08,
            roughness: 0.08,
            transparent: true,
            opacity: 0.28,
            depthWrite: false,
            envMapIntensity: 1.3,
          });
        else {
          o.material = o.material.clone();
          o.material.roughness = /tire|leather|carpet/.test(name)
            ? 0.9
            : /rim|chrome|metal|wheel/.test(name)
              ? 0.3
              : 0.55;
          o.material.metalness = /rim|chrome|metal/.test(name) ? 0.85 : 0.08;
        }
      });
    }
  }
  detailedModel(type, hero = false) {
    const model = (hero ? this.heroTemplate : this.trafficTemplate).clone(true);
    const colors = {
      Car03_2_Racing: "#263c40",
      Car01_1: "#d8d8cf",
      Car02_2: "#075861",
      Car01_2_Taxi: "#c99c35",
      Car03_1_Police: "#151e2a",
    };
    const paint =
      colors[type] ||
      ["#515861", "#652c29", "#b4b4ae", "#233545"][Math.floor(this.rand() * 4)];
    model.getObjectByName("body").material = model
      .getObjectByName("body")
      .material.clone();
    model.getObjectByName("body").material.color.set(paint);
    const lamps = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      if (["lights_red", "leds"].includes(o.name)) {
        o.material = o.material.clone();
        lamps.push(o);
      }
      if (o.name === "lights") {
        o.material = o.material.clone();
        lamps.push(o);
      }
    });
    model.userData.lamps = lamps;
    return model;
  }
  setHero(car) {
    if (!this.heroTemplate || car.hero) return;
    car.model.remove(car.visual);
    car.visual = this.detailedModel(car.type, true);
    car.model.add(car.visual);
    car.hero = true;
    this.setupWheels(car);
  }
  setupWheels(car) {
    car.wheels = ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"]
      .map((n) => car.visual.getObjectByName(n))
      .filter(Boolean);
    car.wheelRest = car.wheels.map((w) => w.quaternion.clone());
  }
  animateCar(car, dt, night, braking, steer = 0, lightsOn = false) {
    car.wheelAngle = (car.wheelAngle || 0) + (car.speed * dt) / 0.34;
    car.wheels?.forEach((w, i) => {
      w.quaternion.copy(car.wheelRest[i]);
      if (i < 2) w.rotateZ(-steer * 0.35);
      w.rotateX(-car.wheelAngle);
    });
    for (const lamp of car.visual.userData.lamps || []) {
      lamp.material.emissive.set(
        lamp.name === "lights" ? "#fff2d0" : "#ff2015",
      );
      lamp.material.emissiveIntensity =
        lamp.name === "lights"
          ? lightsOn || night > 0.2
            ? 3
            : 0
          : braking
            ? 3
            : night > 0.2
              ? 0.6
              : 0.08;
    }
    const acceleration =
      (car.speed - (car.prevSpeed ?? car.speed)) / Math.max(dt, 0.001);
    car.prevSpeed = car.speed;
    car.visual.rotation.x = T.MathUtils.damp(
      car.visual.rotation.x,
      Math.max(-0.025, Math.min(0.025, -acceleration * 0.0015)),
      7,
      dt,
    );
    car.visual.rotation.z = T.MathUtils.damp(
      car.visual.rotation.z,
      steer * Math.min(0.035, Math.abs(car.speed) * 0.0012),
      7,
      dt,
    );
  }
  create(type, x, z, yaw = 0) {
    const model = new T.Group();
    const visual = this.detailedModel(type);
    model.add(visual);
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
      visual,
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
    this.setupWheels(car);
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
  update(dt, player, wanted, activeCar, time = 0, night = 0) {
    for (const c of this.cars) {
      c.hitCooldown = Math.max(0, c.hitCooldown - dt);
      if (c === activeCar || !c.ai) continue;
      if (c.police && !wanted) {
        c.cruise = 11;
      }
      const dx = c.target.x - c.x,
        dz = c.target.z - c.z,
        d = Math.hypot(dx, dz);
      const desired = trafficTargetSpeed(c, this.cars, player, time, wanted);
      c.speed = T.MathUtils.damp(
        c.speed,
        desired,
        desired < c.speed ? 4 : 1.2,
        dt,
      );
      const speed = c.speed;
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
      c.model.visible = distance(c, player) < 230;
      if (c.model.visible) this.animateCar(c, dt, night, desired < c.speed - 1);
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
