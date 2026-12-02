export const GRID = 120;
export const BOUNDS = { minX: -610, maxX: 550, minZ: -735, maxZ: 735 };
export const ROAD_X = Array.from({ length: 10 }, (_, i) => -600 + i * GRID);
export const ROAD_Z = Array.from({ length: 13 }, (_, i) => -720 + i * GRID);
export const GARAGES = [
  { x: 480, z: 480 },
  { x: -240, z: -240 },
  { x: -480, z: 360 },
];
export const JOBS = [
  { x: 480, z: 300 },
  { x: 0, z: -120 },
  { x: -360, z: 240 },
  { x: 360, z: -480 },
];
export const RACE_START = { x: 480, z: 600 };
export const RACE_ROUTE = [
  { x: 480, z: 240 },
  { x: 480, z: -240 },
  { x: 360, z: -240 },
  { x: 0, z: -240 },
  { x: 0, z: 120 },
  { x: 240, z: 120 },
  { x: 240, z: 600 },
  { x: 480, z: 600 },
];
export const SECRETS = [
  { x: 530, z: 50 },
  { x: 530, z: -440 },
  { x: -550, z: 650 },
  { x: -348, z: -550 },
  { x: -60, z: -300 },
  { x: 410, z: 612 },
  { x: -420, z: 420 },
  { x: -468, z: 50 },
  { x: 290, z: -430 },
  { x: 300, z: 180 },
  { x: -588, z: -670 },
  { x: 530, z: 650 },
];
export const CONTRACTS = [
  {
    title: "Первый рейс",
    contact: "ЛУКА",
    text: "Забери конверт и доставь его в Downtown. Без лишнего шума.",
    points: [
      { x: 240, z: 240 },
      { x: 0, z: 0 },
    ],
    reward: 1600,
    time: 160,
  },
  {
    title: "Ночная смена",
    contact: "МИЯ",
    text: "Забери пассажира у набережной и отвези в Arts District.",
    points: [
      { x: 480, z: -120 },
      { x: -240, z: 240 },
    ],
    reward: 2200,
    time: 170,
  },
  {
    title: "Срочная доставка",
    contact: "ЛУКА",
    text: "Посылка из порта. Полиция уже знает маршрут — будь осторожен.",
    points: [
      { x: -480, z: 600 },
      { x: 240, z: -360 },
    ],
    reward: 3400,
    time: 200,
    heat: 2,
  },
  {
    title: "Северный маршрут",
    contact: "МИЯ",
    text: "Через весь город. Довези документы в North Heights.",
    points: [
      { x: 0, z: 360 },
      { x: 0, z: -600 },
    ],
    reward: 2800,
    time: 190,
  },
  {
    title: "Чистый выход",
    contact: "ВИНС",
    text: "Забери груз и оторвись от хвоста. Доставь его на побережье.",
    points: [
      { x: -360, z: -360 },
      { x: 480, z: 480 },
    ],
    reward: 4800,
    time: 220,
    heat: 3,
  },
  {
    title: "Большая петля",
    contact: "ЛУКА",
    text: "Несколько остановок. Один шанс всё успеть.",
    points: [
      { x: -480, z: 0 },
      { x: -240, z: -480 },
      { x: 360, z: -480 },
      { x: 480, z: 240 },
    ],
    reward: 5500,
    time: 240,
  },
  {
    title: "На высокой скорости",
    contact: "ВИНС",
    text: "Срочный заказ. Быстрая машина здесь не роскошь.",
    points: [
      { x: -480, z: -600 },
      { x: 360, z: 600 },
    ],
    reward: 6500,
    time: 200,
    heat: 2,
  },
  {
    title: "Твой город",
    contact: "МИЯ",
    text: "Последнее поручение. Закончи там, где всё началось.",
    points: [
      { x: 0, z: 0 },
      { x: -360, z: 360 },
      { x: 480, z: 300 },
    ],
    reward: 8000,
    time: 240,
    heat: 3,
  },
];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export function seededRandom(seed = 7231) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function districtAt(x, z) {
  if (x > 350) return "OCEAN DRIVE";
  if (z > 390) return "PORT SUNSET";
  if (z < -360) return "NORTH HEIGHTS";
  if (x < -260) return "LITTLE HAVANA";
  if (z > 120) return "ARTS DISTRICT";
  return "DOWNTOWN";
}
export function nearestRoad(p) {
  return {
    x: ROAD_X.reduce((a, b) => (Math.abs(a - p.x) < Math.abs(b - p.x) ? a : b)),
    z: ROAD_Z.reduce((a, b) => (Math.abs(a - p.z) < Math.abs(b - p.z) ? a : b)),
  };
}
export function driveStep(car, input, dt) {
  // Kinematic bicycle steering with speed-sensitive lock and lateral tyre
  // relaxation. This is intentionally a game model, not a rigid-body simulator.
  const throttle = Number(input.forward) - Number(input.backward);
  const demand = Number(input.left) - Number(input.right);
  const wet = clamp(car.wetness || 0, 0, 1);
  const target = demand * (0.48 / (1 + Math.abs(car.speed) * 0.055));
  car.steer =
    (car.steer || 0) + (target - (car.steer || 0)) * (1 - Math.exp(-dt * 8));
  const braking =
    (throttle < 0 && car.speed > 0.5) || (throttle > 0 && car.speed < -0.5);
  const boosting = !!(
    input.boost &&
    car.nitro > 0 &&
    throttle > 0 &&
    car.speed > 5 &&
    !braking
  );
  let force = braking
    ? -Math.sign(car.speed) * 15 * (1 - wet * 0.2)
    : throttle * (boosting ? 23 : car.speed < 0 ? 7 : 10.5);
  const drag = car.speed * Math.abs(car.speed) * 0.0015 + car.speed * 0.065;
  car.speed += (force - drag) * dt;
  car.speed *= Math.exp(-(input.handbrake ? 2.1 : throttle ? 0 : 0.36) * dt);
  car.speed = clamp(car.speed, -13, boosting ? 76 : 65);
  if (Math.abs(car.speed) < 0.05 && !throttle) car.speed = 0;
  const bicycleYaw = (Math.tan(car.steer) * car.speed) / 2.65;
  // Tyres cannot produce an unlimited lateral acceleration at motorway speed.
  const maxYaw =
    (input.handbrake ? 15 : 11.5 * (1 - wet * 0.3)) /
    Math.max(4, Math.abs(car.speed));
  car.yaw += clamp(bicycleYaw, -maxYaw, maxYaw) * dt;
  const grip = input.handbrake ? 1.4 : 10 * (1 - wet * 0.48);
  const fx = Math.sin(car.yaw),
    fz = Math.cos(car.yaw);
  const desiredX = fx * car.speed,
    desiredZ = fz * car.speed;
  const blend = 1 - Math.exp(-grip * dt);
  car.vx = (car.vx ?? desiredX) + (desiredX - (car.vx ?? desiredX)) * blend;
  car.vz = (car.vz ?? desiredZ) + (desiredZ - (car.vz ?? desiredZ)) * blend;
  car.slip = Math.abs(car.vx * fz - car.vz * fx);
  car.nitro = clamp(car.nitro + (boosting ? -29 : 9) * dt, 0, 100);
  car.x += car.vx * dt;
  car.z += car.vz * dt;
  return boosting;
}
export function resetKinetics(car) {
  car.speed = 0;
  car.vx = 0;
  car.vz = 0;
  car.steer = 0;
  car.slip = 0;
}

export function newSave() {
  return {
    version: 1,
    money: 2500,
    completed: 0,
    distance: 0,
    secrets: [],
    selectedCar: 0,
    position: { x: 480, z: 390, yaw: Math.PI },
    health: 100,
  };
}
export function sanitizeSave(data) {
  const save = newSave();
  if (!data || data.version !== 1) return save;
  for (const k of ["money", "completed", "distance"])
    if (Number.isFinite(data[k]))
      save[k] = Math.max(
        0,
        Math.min(data[k], k === "money" ? 999999999 : 10000000),
      );
  save.completed = Math.floor(save.completed);
  if (Array.isArray(data.secrets))
    save.secrets = [
      ...new Set(
        data.secrets.filter(
          (n) => Number.isInteger(n) && n >= 0 && n < SECRETS.length,
        ),
      ),
    ];
  if (Number.isInteger(data.selectedCar))
    save.selectedCar = clamp(data.selectedCar, 0, 2);
  if (
    data.position &&
    ["x", "z", "yaw"].every((k) => Number.isFinite(data.position[k]))
  ) {
    save.position = {
      x: clamp(data.position.x, BOUNDS.minX, BOUNDS.maxX),
      z: clamp(data.position.z, BOUNDS.minZ, BOUNDS.maxZ),
      yaw: data.position.yaw % (Math.PI * 2),
    };
  }
  if (Number.isFinite(data.health)) save.health = clamp(data.health, 1, 100);
  return save;
}
