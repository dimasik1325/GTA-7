import "./style.css";
import * as T from "three";
import { CinematicRenderer, WEATHER } from "./rendering.js";
import { World } from "./world.js";
import { Vehicles, CAR_TYPES } from "./vehicles.js";
import { AudioSystem } from "./audio.js";
import { MapView } from "./map.js";
import {
  driveStep,
  resetKinetics,
  clamp,
  distance,
  districtAt,
  nearestRoad,
  newSave,
  sanitizeSave,
  JOBS,
  GARAGES,
  RACE_START,
  RACE_ROUTE,
  SECRETS,
  CONTRACTS,
  BOUNDS,
  seededRandom,
} from "./core.js";

const $ = (id) => document.getElementById(id),
  show = (id, on = true) => ($(id).hidden = !on);
const SAVE_KEY = "sunset-county-v1";
let save;
try {
  save = sanitizeSave(JSON.parse(localStorage.getItem(SAVE_KEY)));
} catch {
  save = newSave();
}
let settings = {
  quality: "medium",
  volume: 0.35,
  dayCycle: true,
  traffic: 28,
  weather: "sunset",
};
try {
  const s = JSON.parse(localStorage.getItem("sunset-settings"));
  if (s) {
    settings.quality = ["low", "medium", "high"].includes(s.quality)
      ? s.quality
      : "medium";
    settings.volume = clamp(Number(s.volume) || 0, 0, 1);
    settings.weather = Object.hasOwn(WEATHER, s.weather) ? s.weather : "sunset";
    settings.dayCycle = s.dayCycle !== false;
    settings.traffic = [12, 28, 44].includes(s.traffic) ? s.traffic : 28;
  }
} catch {}
let state = "menu",
  engineReady = false,
  starting = false,
  scene,
  renderer,
  camera,
  world,
  vehicles,
  map,
  activeCar,
  avatar,
  cinematic;
let headlightsOn = false,
  cleanHUD = false,
  nightAmount = 0,
  renderDirty = false;
let time = 0,
  dayTime = WEATHER[settings.weather].hour,
  cameraMode = 0,
  cameraYaw = 0,
  cameraDrag = false,
  lastPointerX = 0,
  footYaw = Math.PI,
  health = 100;
let player = { x: save.position.x, z: save.position.z, yaw: save.position.yaw };
let wanted = 0,
  heatTimer = 0,
  arrest = 0,
  mission = null,
  missionMesh = null,
  waypoint = null,
  nearbyAction = null,
  toastTimer = 0,
  saveTimer = 0,
  hudTimer = 0,
  damageTimer = 0;
let mapFrom = "playing",
  lastVehicleType = CAR_TYPES[save.selectedCar].node;
const keys = new Set(),
  audio = new AudioSystem();
audio.volume = settings.volume;
const scratch = new T.Vector3(),
  lookAt = new T.Vector3(),
  peds = [],
  sparks = [];
const input = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  boost: false,
  handbrake: false,
};
const setState = (s) => {
  state = s;
  keys.clear();
  show("menu", s === "menu");
  show("hud", s === "playing" || s === "paused" || s === "map");
  show("pause", s === "paused");
  show("map-screen", s === "map");
  show("loading", s === "loading");
  show("photo", s === "photo");
  document.body.classList.toggle("photo-mode", s === "photo");
};
function notify(text, duration = 4) {
  $("toast").textContent = text;
  show("toast");
  toastTimer = duration;
}
function saveSettings() {
  try {
    localStorage.setItem("sunset-settings", JSON.stringify(settings));
  } catch {}
}
function persist() {
  if (engineReady) {
    save.position = {
      x: player.x,
      z: player.z,
      yaw: activeCar ? activeCar.yaw : footYaw,
    };
    save.health = activeCar ? activeCar.health : 100;
  }
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {}
}
function updateCarOptions() {
  const wrap = $("car-options");
  wrap.replaceChildren();
  CAR_TYPES.forEach((c, i) => {
    const b = document.createElement("button");
    b.className = "car-option" + (save.selectedCar === i ? " selected" : "");
    b.innerHTML = `<div class="car-line">${["▰", "▱", "▰"][i]}</div><strong>${c.name}</strong><small>${c.desc}</small>`;
    b.addEventListener("click", () => {
      save.selectedCar = i;
      updateCarOptions();
      persist();
    });
    wrap.appendChild(b);
  });
}
updateCarOptions();
if (save.distance > 20 || save.completed)
  $("play").firstElementChild.textContent = "ПРОДОЛЖИТЬ ИГРУ";
document.querySelectorAll(".nav-item").forEach((b) =>
  b.addEventListener("click", () => {
    document
      .querySelectorAll(".nav-item")
      .forEach((n) => n.classList.toggle("active", n === b));
    for (const id of ["home", "world", "garage", "settings", "credits"])
      show(id + "-panel", b.dataset.panel === id);
    audio.tone(450, 0.05, 0.04);
  }),
);
$("weather").value = settings.weather;
$("weather").onchange = (e) => setWeather(e.target.value);
function setWeather(value) {
  if (!Object.hasOwn(WEATHER, value)) return;
  settings.weather = value;
  dayTime = WEATHER[value].hour;
  $("weather").value = value;
  saveSettings();
  if (engineReady) {
    updateAtmosphere(0);
    renderDirty = true;
    if (state !== "photo")
      notify(WEATHER[value].name + " · T — сменить погоду", 3);
  }
}
function cycleWeather() {
  const modes = Object.keys(WEATHER);
  setWeather(modes[(modes.indexOf(settings.weather) + 1) % modes.length]);
}
function togglePhoto() {
  if (state === "playing") {
    setState("photo");
    cameraYaw = 0;
    $("photo-fov").value = 55;
    updateCamera(0.1, true);
    camera.fov = 55;
    camera.updateProjectionMatrix();
    renderDirty = true;
  } else if (state === "photo") {
    cameraYaw = 0;
    setState("playing");
  }
}
$("photo-close").onclick = togglePhoto;
$("photo-weather").onclick = cycleWeather;
$("photo-fov").oninput = (e) => {
  camera.fov = +e.target.value;
  camera.updateProjectionMatrix();
  renderDirty = true;
};
$("photo-save").onclick = () => {
  cinematic.render();
  $("game").toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a"),
      url = URL.createObjectURL(blob);
    a.href = url;
    a.download = "Sunset-County-" + settings.weather + ".png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
};

$("quality").value = settings.quality;
$("volume").value = settings.volume * 100;
$("day-cycle").checked = settings.dayCycle;
$("traffic").value = settings.traffic;
$("quality").onchange = (e) => {
  settings.quality = e.target.value;
  applyQuality();
  saveSettings();
};
$("volume").oninput = (e) => {
  settings.volume = +e.target.value / 100;
  audio.setVolume(settings.volume);
  saveSettings();
};
$("day-cycle").onchange = (e) => {
  settings.dayCycle = e.target.checked;
  saveSettings();
};
$("traffic").onchange = (e) => {
  settings.traffic = +e.target.value;
  saveSettings();
  if (engineReady) {
    for (const c of [...vehicles.cars])
      if (c.ai && !c.police && c !== activeCar) {
        scene.remove(c.model);
        vehicles.cars.splice(vehicles.cars.indexOf(c), 1);
      } // Recreate ambient traffic only, not the parked cars.
    const before = vehicles.cars.length;
    vehicles.populate(settings.traffic);
    const addedParked = vehicles.cars.slice(before).filter((c) => c.parked);
    for (const c of addedParked) {
      scene.remove(c.model);
      vehicles.cars.splice(vehicles.cars.indexOf(c), 1);
    }
  }
};
$("sound-top").onclick = () => {
  const enabled = audio.toggle();
  $("sound-top").textContent = enabled ? "♫" : "♪";
  $("sound-top").title = enabled ? "Выключить звук" : "Включить звук";
};
$("reset-save").onclick = () => {
  if (confirm("Сбросить деньги, заказы и найденные секреты?")) {
    save = newSave();
    engineReady = false;
    persistReset();
    location.reload();
  }
};
function persistReset() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {}
}
for (const id of ["play", "world-play", "garage-play"]) $(id).onclick = start;
$("resume").onclick = resume;
$("pause-button").onclick = pause;
$("back-menu").onclick = () => {
  persist();
  setState("menu");
};
$("open-map").onclick = () => openMap("paused");
$("close-map").onclick = closeMap;
$("clear-waypoint").onclick = () => {
  waypoint = null;
  drawMaps();
};
$("mobile-dismiss").onclick = () => show("mobile-note", false);
if (matchMedia("(pointer:coarse)").matches) show("mobile-note");
// A built-in copy has no nested download; release downloads are supplied by the website.
if (window.__SUNSET_DESKTOP__) {
  $("download").href = "https://github.com/dimasik1325/GTA-7/releases";
  $("download").removeAttribute("download");
  $("download").querySelector("small").innerHTML =
    "Страница обновлений <b>↗</b>";
}
function applyQuality() {
  if (!renderer) return;
  renderer.shadowMap.enabled = settings.quality !== "low";
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.setPixelRatio(
    Math.min(
      devicePixelRatio,
      settings.quality === "high"
        ? 1.8
        : settings.quality === "medium"
          ? 1.25
          : 0.8,
    ),
  );
  renderer.setSize(innerWidth, innerHeight);
  cinematic?.resize(settings.quality);
  renderDirty = true;
  if (world) {
    const size = settings.quality === "high" ? 2048 : 1024;
    if (world.sun.shadow.mapSize.x !== size) {
      world.sun.shadow.map?.dispose();
      world.sun.shadow.map = null;
      world.sun.shadow.mapSize.set(size, size);
    }
  }
}
async function start() {
  if (starting) return;
  starting = true;
  audio.init();
  setState("loading");
  $("load-progress").style.width = "5%";
  try {
    if (!engineReady) {
      renderer = new T.WebGLRenderer({
        canvas: $("game"),
        antialias: settings.quality !== "low",
        powerPreference: "high-performance",
      });
      renderer.outputColorSpace = T.SRGBColorSpace;
      renderer.toneMapping = T.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.1;
      applyQuality();
      scene = new T.Scene();
      camera = new T.PerspectiveCamera(
        61,
        innerWidth / innerHeight,
        0.2,
        12000,
      );
      $("load-text").textContent = "Прокладываем улицы…";
      await new Promise((r) => setTimeout(r, 50));
      world = new World(scene);
      cinematic = new CinematicRenderer(renderer, scene, camera);
      cinematic.resize(settings.quality);
      await cinematic.loadEnvironment();
      applyQuality();
      map = new MapView(world);
      map.onWaypoint = (p) => {
        waypoint = { x: clamp(p.x, -600, 535), z: clamp(p.z, -720, 720) };
        drawMaps();
      };
      $("load-progress").style.width = "35%";
      $("load-text").textContent = "Доставляем машины со Sketchfab…";
      vehicles = new Vehicles(scene);
      await vehicles.load(
        (v) => ($("load-progress").style.width = 35 + v * 50 + "%"),
      );
      vehicles.populate(settings.traffic);
      createPeople();
      avatar = createPerson("#e0bc8d", "#1c4546", "#293444");
      avatar.visible = false;
      scene.add(avatar);
      missionMesh = world.createMarker({ x: 0, z: 0 }, "#e2f28b", "target");
      missionMesh.visible = false;
      const point = save.position;
      if (world.collides(point.x, point.z, 3)) {
        const p = nearestRoad(point);
        point.x = p.x;
        point.z = p.z;
      }
      activeCar = vehicles.create(
        CAR_TYPES[save.selectedCar].node,
        point.x,
        point.z,
        point.yaw,
      );
      vehicles.setHero(activeCar);
      activeCar.health = save.health;
      activeCar.owned = true;
      player = activeCar;
      lastVehicleType = activeCar.type;
      health = 100;
      camera.position.set(player.x, 9, player.z + 15);
      engineReady = true;
      $("load-progress").style.width = "100%";
      $("load-text").textContent = "Добро пожаловать в Sunset County";
      await new Promise((r) => setTimeout(r, 250));
    } else if (CAR_TYPES[save.selectedCar].node !== lastVehicleType) {
      if (activeCar) {
        scene.remove(activeCar.model);
        vehicles.cars.splice(vehicles.cars.indexOf(activeCar), 1);
      }
      activeCar = vehicles.create(
        CAR_TYPES[save.selectedCar].node,
        player.x,
        player.z,
        player.yaw || footYaw,
      );
      vehicles.setHero(activeCar);
      activeCar.owned = true;
      player = activeCar;
      avatar.visible = false;
      lastVehicleType = activeCar.type;
    }
    setState("playing");
    notify("Добро пожаловать. WASD — ехать · F — выйти · E — взять заказ", 7);
    updateHUD();
  } catch (e) {
    console.error(e);
    setState("error");
    show("error");
    $("error-text").textContent =
      "Нужен современный браузер с WebGL 2. " + e.message;
  } finally {
    starting = false;
  }
}
function pause() {
  if (state !== "playing") return;
  persist();
  setState("paused");
  $("stat-distance").textContent = (save.distance / 1000).toFixed(1) + " км";
  $("stat-missions").textContent = save.completed;
  $("stat-secrets").textContent = save.secrets.length + " / 12";
}
function resume() {
  if (state === "paused") setState("playing");
}
function openMap(from = state) {
  if (!engineReady) return;
  mapFrom = from;
  setState("map");
  drawMaps();
}
function closeMap() {
  if (state === "map") setState(mapFrom === "paused" ? "paused" : "playing");
}
function createPerson(skin, shirt, pants) {
  const g = new T.Group();
  const skinM = new T.MeshStandardMaterial({ color: skin }),
    shirtM = new T.MeshStandardMaterial({ color: shirt }),
    pantsM = new T.MeshStandardMaterial({ color: pants });
  const body = new T.Mesh(new T.CapsuleGeometry(0.22, 0.38, 4, 10), shirtM);
  body.position.y = 1.12;
  g.add(body);
  const head = new T.Mesh(new T.SphereGeometry(0.17, 12, 10), skinM);
  head.position.y = 1.64;
  g.add(head);
  const hair = new T.Mesh(
    new T.SphereGeometry(0.175, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new T.MeshStandardMaterial({ color: "#332a2b" }),
  );
  hair.position.y = 1.83;
  g.add(hair);
  g.userData.limbs = [];
  for (let i = 0; i < 4; i++) {
    const limb = new T.Group(),
      mesh = new T.Mesh(
        new T.CapsuleGeometry(i < 2 ? 0.085 : 0.065, i < 2 ? 0.5 : 0.42, 3, 8),
        i < 2 ? pantsM : shirtM,
      );
    mesh.position.y = -0.26;
    limb.add(mesh);
    limb.position.set(i % 2 === 0 ? -0.17 : 0.17, i < 2 ? 0.75 : 1.37, 0);
    if (i >= 2) limb.position.x *= 2;
    g.add(limb);
    g.userData.limbs.push(limb);
  }
  return g;
}
function createPeople() {
  const r = seededRandom(911);
  for (let i = 0; i < 32; i++) {
    const g = createPerson(
      ["#d9ac88", "#a36f4e", "#edc5a8"][i % 3],
      ["#af7d8b", "#657c85", "#e0ce9d", "#588b89"][i % 4],
      "#34414d",
    );
    const x = i < 16 ? 505 : [-345, -225, 15, 255][i % 4],
      z = -650 + r() * 1300;
    g.position.set(x, 0.16, z);
    scene.add(g);
    peds.push({
      g,
      x,
      z,
      baseX: x,
      dir: i % 2 ? 1 : -1,
      speed: 0.7 + r() * 0.6,
    });
  }
}
function animatePerson(g, t, moving) {
  g.userData.limbs.forEach(
    (l, i) =>
      (l.rotation.x = moving
        ? Math.sin(t * 9 + (i % 2) * Math.PI) * (i < 2 ? 0.55 : 0.4)
        : Math.sin(t * 2) * 0.025),
  );
}
function nearestCar() {
  let best = null,
    d = 7;
  for (const c of vehicles.cars) {
    if (c.police || (Math.abs(c.speed) > 4 && c.ai)) continue;
    const dist = distance(player, c);
    if (dist < d) {
      best = c;
      d = dist;
    }
  }
  return best;
}
function toggleCar() {
  if (state !== "playing") return;
  if (activeCar) {
    if (Math.abs(activeCar.speed) > 8) {
      notify("Сначала притормози.");
      return;
    }
    let p = {
      x: activeCar.x + Math.cos(activeCar.yaw) * 3.2,
      z: activeCar.z - Math.sin(activeCar.yaw) * 3.2,
    };
    if (world.collides(p.x, p.z, 0.5)) {
      p = {
        x: activeCar.x - Math.cos(activeCar.yaw) * 3.2,
        z: activeCar.z + Math.sin(activeCar.yaw) * 3.2,
      };
      if (world.collides(p.x, p.z, 0.5)) {
        notify("Нет места для выхода.");
        return;
      }
    }
    resetKinetics(activeCar);
    activeCar.ai = false;
    activeCar.model.visible = true;
    footYaw = activeCar.yaw;
    player = { ...p, yaw: footYaw };
    activeCar = null;
    avatar.visible = true;
    avatar.position.set(p.x, 0.15, p.z);
    notify("Пешком: WASD · SHIFT — бег · F — сесть в ближайшую машину");
  } else {
    const c = nearestCar();
    if (!c) {
      notify("Подойди ближе к припаркованной машине.");
      return;
    }
    const stolen = !c.owned;
    c.owned = true;
    c.ai = false;
    c.parked = false;
    vehicles.setHero(c);
    activeCar = c;
    player = c;
    lastVehicleType = c.type;
    avatar.visible = false;
    notify(
      stolen
        ? "Чужая машина. Полиция получила сигнал."
        : "С возвращением. Поехали.",
    );
    if (stolen) addHeat(1);
  }
}
function addHeat(level) {
  wanted = clamp(Math.max(wanted, level), 0, 5);
  heatTimer = 32;
  vehicles.spawnPolice(player, Math.min(5, wanted + 1));
}
function interact() {
  if (state !== "playing" || !nearbyAction) return;
  if (nearbyAction.type === "garage") {
    if (!activeCar) {
      notify("Подъедь на машине, чтобы выполнить ремонт.");
      return;
    }
    if (activeCar.health >= 99) {
      notify("Машина уже в отличном состоянии.");
      return;
    }
    if (save.money < 250) {
      notify("Нужно $250 на ремонт.");
      return;
    }
    save.money -= 250;
    activeCar.health = 100;
    health = 100;
    notify("Машина как новая. −$250");
    audio.success();
    persist();
    return;
  }
  if (mission) {
    notify("Сначала закончи текущее задание.");
    return;
  }
  if (!activeCar) {
    notify("Сначала сядь в машину — F.");
    return;
  }
  if (nearbyAction.type === "race") {
    mission = {
      kind: "race",
      title: "Прибрежное кольцо",
      points: RACE_ROUTE,
      index: 0,
      remaining: 150,
      total: 150,
      reward: 3500,
    };
    notify("Гонка началась! Проезжай через розовые ворота.", 5);
  } else {
    const c = CONTRACTS[save.completed % CONTRACTS.length];
    mission = {
      ...c,
      kind: "job",
      index: 0,
      remaining: c.time,
      total: c.time,
      points: c.points.map((p) => ({ ...p })),
    };
    notify(`${c.contact}: ${c.text}`, 7);
    if (c.heat) addHeat(c.heat);
  }
  missionMesh.visible = true;
  moveMissionMarker();
  audio.tone(620, 0.25, 0.12);
}
function moveMissionMarker() {
  if (!mission) return;
  const p = mission.points[mission.index];
  missionMesh.position.set(p.x, 0.17, p.z);
  missionMesh.children.forEach((o) => {
    if (o.material)
      o.material.color.set(mission.kind === "race" ? "#ef8db5" : "#dfed8b");
  });
}
function finishMission(success) {
  if (!mission) return;
  if (success) {
    save.money += mission.reward;
    save.completed += mission.kind === "job" ? 1 : 0;
    notify(
      `ВЫПОЛНЕНО · ${mission.title} · +$${mission.reward.toLocaleString("ru-RU")}`,
      7,
    );
    audio.success();
  } else {
    notify("Время вышло. Попробуй снова — город даёт второй шанс.", 6);
    audio.tone(140, 0.4, 0.1);
  }
  mission = null;
  missionMesh.visible = false;
  persist();
}
function resetToRoad(charge = false) {
  const n = nearestRoad(player);
  if (activeCar) {
    activeCar.x = n.x;
    activeCar.z = n.z;
    resetKinetics(activeCar);
    activeCar.yaw = Math.PI;
    activeCar.health = Math.max(50, activeCar.health);
    activeCar.model.position.set(n.x, 0.15, n.z);
  } else {
    player.x = n.x;
    player.z = n.z;
  }
  if (charge) save.money = Math.max(0, save.money - 500);
  cameraYaw = 0;
  notify(charge ? "Эвакуация и ремонт. −$500" : "Ты снова на дороге.");
}
window.addEventListener("keydown", (e) => {
  if (
    ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName) &&
    e.code !== "Escape" &&
    !(state === "photo" && e.code === "KeyP")
  )
    return;
  if (
    [
      "Space",
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "Tab",
    ].includes(e.code) &&
    state !== "menu"
  )
    e.preventDefault();
  if (e.repeat) {
    keys.add(e.code);
    return;
  }
  keys.add(e.code);
  if (e.code === "Escape") {
    if (state === "photo") togglePhoto();
    else if (state === "map") closeMap();
    else if (state === "paused") resume();
    else pause();
  }
  if (e.code === "KeyM") {
    if (state === "photo") togglePhoto();
    else if (state === "map") closeMap();
    else if (state === "playing" || state === "paused") openMap();
  }
  if (e.code === "KeyP") {
    togglePhoto();
    return;
  }
  if (state !== "playing") return;
  if (e.code === "KeyF") toggleCar();
  if (e.code === "KeyE") interact();
  if (e.code === "KeyC") {
    cameraMode = (cameraMode + 1) % 3;
    notify(
      ["Камера: погоня", "Камера: дальний план", "Камера: бампер"][cameraMode],
      2,
    );
  }
  if (e.code === "KeyL") {
    headlightsOn = !headlightsOn;
    notify(headlightsOn ? "Фары включены" : "Фары: автоматический режим", 2);
  }
  if (e.code === "KeyT") cycleWeather();
  if (e.code === "KeyB") {
    cleanHUD = !cleanHUD;
    $("hud").classList.toggle("clean-hud", cleanHUD);
  }
  if (e.code === "KeyH") audio.horn();
  if (e.code === "KeyR") resetToRoad();
  if (e.code === "KeyV") {
    const on = audio.toggle();
    notify(on ? "Sunset FM · в эфире" : "Звук выключен", 2);
  }
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", () => {
  keys.clear();
  pause();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    keys.clear();
    pause();
  }
});
$("game").addEventListener("pointerdown", (e) => {
  if (state === "playing" || state === "photo") {
    cameraDrag = true;
    lastPointerX = e.clientX;
    $("game").setPointerCapture(e.pointerId);
  }
});
$("game").addEventListener("pointermove", (e) => {
  if (cameraDrag) {
    cameraYaw -= (e.clientX - lastPointerX) * 0.006;
    lastPointerX = e.clientX;
    if (state === "photo") {
      const fov = camera.fov;
      updateCamera(0.1, true);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      renderDirty = true;
    }
  }
});
window.addEventListener("pointerup", () => (cameraDrag = false));
$("game").addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("resize", () => {
  if (!renderer) return;
  applyQuality();
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (state === "map") drawMaps();
});
window.addEventListener("beforeunload", persist);

function updatePhysics(dt) {
  input.forward = keys.has("KeyW") || keys.has("ArrowUp");
  input.backward = keys.has("KeyS") || keys.has("ArrowDown");
  input.left = keys.has("KeyA") || keys.has("ArrowLeft");
  input.right = keys.has("KeyD") || keys.has("ArrowRight");
  input.boost = keys.has("ShiftLeft") || keys.has("ShiftRight");
  input.handbrake = keys.has("Space");
  const oldX = player.x,
    oldZ = player.z;
  if (activeCar) {
    const c = activeCar,
      boost = driveStep(
        Object.assign(c, { wetness: WEATHER[settings.weather].wet }),
        input,
        dt,
      );
    const invalid =
      c.x < BOUNDS.minX ||
      c.x > BOUNDS.maxX ||
      c.z < BOUNDS.minZ ||
      c.z > BOUNDS.maxZ;
    if (world.collides(c.x, c.z, 1.5) || invalid) {
      const impact = Math.abs(c.speed);
      c.x = oldX;
      c.z = oldZ;
      c.speed *= -0.28;
      c.vx = 0;
      c.vz = 0;
      if (impact > 5 && c.hitCooldown <= 0) {
        const damage = Math.max(2, (impact - 4) * 0.5);
        c.health -= damage;
        c.hitCooldown = 0.7;
        damageTimer = 0.25;
        audio.crash(impact);
        if (c.health < 25) notify("Машина повреждена. Голубая метка — ремонт.");
      }
    }
    for (const o of vehicles.cars) {
      if (o === c || c.hitCooldown > 0) continue;
      const ox = o.model.position.x,
        oz = o.model.position.z;
      const d = Math.hypot(c.x - ox, c.z - oz);
      if (d < 3.3) {
        const force = Math.abs(c.speed - (o.ai ? o.speed * 0.4 : 0));
        if (force > 3) {
          c.x = oldX;
          c.z = oldZ;
          c.speed *= -0.35;
          c.vx = 0;
          c.vz = 0;
          c.health -= Math.min(14, force * 0.4);
          c.hitCooldown = 1.1;
          o.hitCooldown = 1.1;
          damageTimer = 0.25;
          audio.crash(force);
          if (!o.police) addHeat(Math.max(1, Math.min(5, wanted + 1)));
          else heatTimer = 32;
        }
      }
    }
    c.health = clamp(c.health, 0, 100);
    if (c.health <= 0) {
      resetToRoad(true);
      c.health = 75;
    }
    c.model.position.set(
      c.x,
      0.15 + Math.sin(time * 8) * Math.min(0.025, Math.abs(c.speed) * 0.001),
      c.z,
    );
    c.model.rotation.y = c.yaw;
    c.model.rotation.z = T.MathUtils.lerp(
      c.model.rotation.z,
      (Number(input.right) - Number(input.left)) *
        Math.min(0.06, Math.abs(c.speed) * 0.002),
      dt * 6,
    );
    c.model.visible = !(cameraMode === 2);
    vehicles.animateCar(
      c,
      dt,
      nightAmount,
      input.backward || input.handbrake,
      c.steer || 0,
      headlightsOn,
    );
    if (boost && Math.random() < 0.65) spawnSpark(c);
    player = c;
  } else {
    let x = Number(input.right) - Number(input.left),
      z = Number(input.backward) - Number(input.forward);
    const len = Math.hypot(x, z);
    if (len) {
      x /= len;
      z /= len;
      const moveYaw = cameraMode === 2 ? footYaw : 0;
      const sx = x * Math.cos(moveYaw) + z * Math.sin(moveYaw),
        sz = -x * Math.sin(moveYaw) + z * Math.cos(moveYaw);
      const speed = input.boost ? 9 : 4.5;
      const nx = player.x + sx * speed * dt,
        nz = player.z + sz * speed * dt;
      if (!world.collides(nx, player.z, 0.4))
        player.x = clamp(nx, BOUNDS.minX, BOUNDS.maxX);
      if (!world.collides(player.x, nz, 0.4))
        player.z = clamp(nz, BOUNDS.minZ, BOUNDS.maxZ);
      const target = Math.atan2(sx, sz);
      footYaw +=
        Math.atan2(Math.sin(target - footYaw), Math.cos(target - footYaw)) *
        Math.min(1, dt * 12);
    }
    avatar.position.set(player.x, 0.15, player.z);
    avatar.rotation.y = footYaw;
    animatePerson(avatar, time, len > 0);
    player.yaw = footYaw;
  }
  save.distance += Math.hypot(player.x - oldX, player.z - oldZ);
}
function spawnSpark(car) {
  if (sparks.length > 40) return;
  const m = new T.Mesh(
    new T.SphereGeometry(0.13, 4, 3),
    new T.MeshBasicMaterial({ color: "#b6f5ee", transparent: true }),
  );
  m.position.set(
    car.x - Math.sin(car.yaw) * 2.3,
    0.4,
    car.z - Math.cos(car.yaw) * 2.3,
  );
  scene.add(m);
  sparks.push({ m, life: 0.4 });
}
function updateGameplay(dt) {
  if (mission) {
    mission.remaining -= dt;
    if (mission.remaining <= 0) finishMission(false);
    else if (
      activeCar &&
      distance(player, mission.points[mission.index]) <
        (mission.kind === "race" ? 17 : 14)
    ) {
      mission.index++;
      if (mission.index >= mission.points.length) finishMission(true);
      else {
        moveMissionMarker();
        audio.tone(740, 0.18, 0.13);
        notify(
          mission.kind === "race"
            ? `КОНТРОЛЬНАЯ ТОЧКА ${mission.index} / ${mission.points.length}`
            : "Груз получен. Следуй к следующей метке.",
          3,
        );
      }
    }
  }
  if (waypoint && distance(player, waypoint) < 12) {
    waypoint = null;
    notify("Ты на месте.", 2);
  }
  if (wanted) {
    const close = vehicles.cars.some(
      (c) => c.police && distance(c, player) < 80,
    );
    heatTimer -= dt * (close ? 0.15 : 1);
    if (heatTimer <= 0) {
      wanted--;
      heatTimer = 20;
      if (!wanted) {
        vehicles.removePolice();
        arrest = 0;
        notify("РОЗЫСК СНЯТ · Ты оторвался от хвоста.", 5);
        audio.success();
      }
    }
    const caught =
      vehicles.cars.some((c) => c.police && distance(c, player) < 8) &&
      (!activeCar || Math.abs(activeCar.speed) < 3);
    arrest = caught ? arrest + dt : Math.max(0, arrest - dt * 2);
    if (arrest > 5) {
      save.money = Math.max(0, save.money - 800);
      wanted = 0;
      arrest = 0;
      vehicles.removePolice();
      resetToRoad();
      notify("ЗАДЕРЖАН · Штраф $800.");
    }
  }
  for (let i = 0; i < SECRETS.length; i++) {
    if (save.secrets.includes(i)) {
      world.secrets[i].visible = false;
      continue;
    }
    if (distance(player, SECRETS[i]) < 4) {
      save.secrets.push(i);
      world.secrets[i].visible = false;
      save.money += 500;
      notify(`СЕКРЕТ НАЙДЕН · ${save.secrets.length} / 12 · +$500`, 5);
      audio.success();
      persist();
    }
  }
  nearbyAction = null;
  for (const p of GARAGES)
    if (distance(player, p) < 11) nearbyAction = { type: "garage", p };
  if (!mission) {
    for (const p of JOBS)
      if (distance(player, p) < 13) nearbyAction = { type: "job", p };
    if (distance(player, RACE_START) < 14)
      nearbyAction = { type: "race", p: RACE_START };
  }
  for (const p of peds) {
    p.z += p.dir * p.speed * dt;
    if (p.z > 710 || p.z < -710) p.dir *= -1;
    p.g.position.z = p.z;
    p.g.rotation.y = p.dir > 0 ? 0 : Math.PI;
    p.g.visible = distance(p, player) < 240;
    if (p.g.visible) animatePerson(p.g, time + p.x, true);
  }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const p = sparks[i];
    p.life -= dt;
    p.m.position.y += dt * 0.5;
    p.m.material.opacity = p.life / 0.4;
    if (p.life <= 0) {
      scene.remove(p.m);
      p.m.geometry.dispose();
      p.m.material.dispose();
      sparks.splice(i, 1);
    }
  }
  for (const c of vehicles.cars)
    if (c.lights)
      c.lights.children.forEach(
        (l, i) => (l.visible = Math.sin(time * 14 + i * Math.PI) > 0),
      );
  if (missionMesh.visible) {
    missionMesh.children[2].rotation.y = time * 2;
    missionMesh.children[2].position.y = 4 + Math.sin(time * 2) * 0.5;
  }
  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) show("toast", false);
  }
  damageTimer = Math.max(0, damageTimer - dt);
  $("damage-flash").style.opacity = damageTimer > 0 ? ".6" : "0";
  saveTimer += dt;
  if (saveTimer > 10) {
    persist();
    saveTimer = 0;
  }
}
function updateCamera(dt, instant = false) {
  const yaw = (activeCar ? activeCar.yaw : footYaw) + cameraYaw;
  if (!cameraDrag) cameraYaw = T.MathUtils.damp(cameraYaw, 0, 1.8, dt);
  let follow = activeCar ? (cameraMode === 1 ? 18 : 7.8) : 7,
    height = activeCar ? (cameraMode === 1 ? 10 : 3.6) : 4;
  if (activeCar && cameraMode === 2) {
    follow = -1.25;
    height = 1.25;
  }
  const speed = activeCar ? Math.abs(activeCar.speed) : 0;
  follow += cameraMode !== 2 ? speed * 0.055 : 0;
  scratch.set(
    player.x - Math.sin(yaw) * follow,
    height,
    player.z - Math.cos(yaw) * follow,
  );
  // Avoid placing the chase camera in an adjacent building.
  if (cameraMode !== 2 && world.collides(scratch.x, scratch.z, 0.5))
    scratch.y = Math.max(scratch.y, 20);
  camera.position.lerp(scratch, instant ? 1 : 1 - Math.exp(-dt * 7));
  const ahead = cameraMode === 2 ? 25 : 5;
  lookAt.set(
    player.x + Math.sin(yaw) * ahead,
    cameraMode === 2 ? 1.05 : 1.4,
    player.z + Math.cos(yaw) * ahead,
  );
  camera.lookAt(lookAt);
  const fov = 61 + (cameraMode !== 2 ? speed * 0.12 : 7);
  camera.fov = T.MathUtils.damp(camera.fov, fov, 3, dt);
  camera.updateProjectionMatrix();
}
function getTarget() {
  return waypoint || (mission ? mission.points[mission.index] : JOBS[0]);
}
function drawMaps() {
  if (!map) return;
  map.draw(
    player,
    getTarget(),
    activeCar ? activeCar.yaw : footYaw,
    false,
    vehicles.cars,
  );
  if (state === "map")
    map.draw(
      player,
      getTarget(),
      activeCar ? activeCar.yaw : footYaw,
      true,
      vehicles.cars,
    );
}
function updateHUD() {
  $("district-name").textContent = districtAt(player.x, player.z);
  const h = Math.floor(dayTime),
    m = Math.floor((dayTime % 1) * 60);
  $("world-time").textContent =
    `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} · ${WEATHER[settings.weather].name.toUpperCase()}`;
  $("street-name").textContent =
    player.x > 350
      ? "OCEAN BOULEVARD"
      : player.z > 390
        ? "HARBOR AVENUE"
        : player.z < -360
          ? "NORTH HIGHWAY"
          : "SUNSET AVENUE";
  $("money").textContent =
    "$ " + Math.floor(save.money).toLocaleString("ru-RU");
  $("wanted").textContent = "★".repeat(wanted) + "☆".repeat(5 - wanted);
  $("wanted").style.opacity = wanted && Math.sin(time * 4) > 0 ? ".7" : "1";
  const kmh = activeCar ? Math.round(Math.abs(activeCar.speed) * 3.6) : 0;
  $("speed").textContent = String(kmh).padStart(3, "0");
  $("gear").textContent = activeCar
    ? activeCar.speed < -1
      ? "R"
      : kmh < 2
        ? "N"
        : String(Math.min(6, 1 + Math.floor(kmh / 43)))
    : "—";
  const name = activeCar
    ? CAR_TYPES.find((c) => c.node === activeCar.type)?.name ||
      {
        Car01_2_Taxi: "YELLOW CAB",
        Car02_1: "TRAILER",
        Car03_1: "COMET",
        Car01_2: "SENTINEL XL",
        Car02_3: "RANGER XL",
      }[activeCar.type] ||
      "COUNTY CUSTOM"
    : "ПЕШКОМ";
  $("vehicle-name").textContent = name;
  $("nitro-bar").style.width = (activeCar ? activeCar.nitro : 100) + "%";
  $("health-bar").style.width = health + "%";
  $("car-bar").style.width = (activeCar ? activeCar.health : 100) + "%";
  $("enter-hint").textContent = activeCar ? "Выйти" : "Сесть в машину";
  $("radio-label").textContent = audio.enabled ? "♫ SUNSET FM" : "♫ OFF";
  if (mission) {
    $("mission-type").textContent =
      mission.kind === "race" ? "ГОНКА НА ВРЕМЯ" : mission.contact + " / ЗАКАЗ";
    $("mission-title").textContent = mission.title;
    $("mission-desc").textContent =
      mission.kind === "race"
        ? "Проезжай контрольные точки по порядку."
        : mission.index === 0
          ? "Забери груз в отмеченной точке."
          : "Следуй к точке доставки.";
    $("mission-extra").textContent =
      `${Math.floor(mission.remaining / 60)}:${String(Math.floor(mission.remaining % 60)).padStart(2, "0")} · ${mission.index + 1}/${mission.points.length} · ${Math.round(distance(player, mission.points[mission.index]))} м`;
  } else {
    $("mission-type").textContent = save.completed
      ? "СВОБОДНЫЙ РЕЖИМ"
      : "НОВОЕ НАЧАЛО";
    $("mission-title").textContent = save.completed
      ? "Город знает твоё имя"
      : "Город у твоих ног";
    $("mission-desc").textContent =
      "Жёлтая метка — заказ. Розовая — гонка. Голубая — ремонт.";
    $("mission-extra").textContent = waypoint
      ? `${Math.round(distance(player, waypoint))} м до твоей метки`
      : wanted
        ? `Розыск: ${wanted} · Скройся от патруля`
        : `${Math.round(distance(player, JOBS[0]))} м до первого заказа`;
  }
  if (arrest > 0)
    $("mission-extra").textContent =
      `ЗАДЕРЖАНИЕ · ${Math.round((arrest / 5) * 100)}% — УЕЗЖАЙ!`;
  show("interaction", !!nearbyAction);
  if (nearbyAction)
    $("interaction").lastElementChild.textContent = {
      garage: "Починить машину · $250",
      job: "Взять заказ",
      race: "Начать гонку · приз $3 500",
    }[nearbyAction.type];
  drawMaps();
}
function updateAtmosphere(dt) {
  nightAmount =
    dayTime > 19
      ? clamp((dayTime - 19) / 2, 0, 1)
      : dayTime < 5
        ? 1
        : dayTime < 7
          ? 1 - (dayTime - 5) / 2
          : 0;
  world.update(time, nightAmount, player, settings.weather);
  if (dt === 0 && vehicles) {
    for (const c of vehicles.cars)
      if (c.model.visible)
        vehicles.animateCar(c, 0, nightAmount, false, 0, headlightsOn);
  }
  cinematic.update(
    dt,
    time,
    player,
    activeCar,
    nightAmount,
    settings.weather,
    headlightsOn,
  );
}
let previous = performance.now(),
  accumulator = 0,
  previousRenderState = "";
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - previous) / 1000, 0.1);
  previous = now;
  if (engineReady) {
    if (state === "playing") {
      time += dt;
      if (settings.dayCycle) dayTime = (dayTime + dt * 0.012) % 24;
      accumulator += dt;
      let steps = 0;
      while (accumulator >= 1 / 60 && steps < 6) {
        updatePhysics(1 / 60);
        vehicles.update(1 / 60, player, wanted, activeCar, time, nightAmount);
        updateGameplay(1 / 60);
        accumulator -= 1 / 60;
        steps++;
      }
      updateAtmosphere(dt);
      updateCamera(dt);
      hudTimer += dt;
      if (hudTimer > 0.09) {
        updateHUD();
        hudTimer = 0;
      }
    } else accumulator = 0;
    if (
      state !== "menu" &&
      state !== "loading" &&
      (state === "playing" || state !== previousRenderState || renderDirty)
    )
      cinematic.render();
    previousRenderState = state;
    renderDirty = false;
  }
  audio.update(
    dt,
    activeCar?.speed || 0,
    !!activeCar,
    state === "playing",
    wanted,
  );
}
requestAnimationFrame(frame);
if (import.meta.env.DEV) {
  window.__SUNSET_GAME__ = {
    snapshot: () => ({
      state,
      position: { x: player.x, z: player.z },
      driving: !!activeCar,
      speed: activeCar?.speed || 0,
      health: activeCar?.health || health,
      wanted,
      mission: mission
        ? {
            title: mission.title,
            index: mission.index,
            remaining: mission.remaining,
          }
        : null,
      money: save.money,
      completed: save.completed,
      secrets: save.secrets.length,
      cars: vehicles?.cars.length,
      buildings: world?.colliders.length,
      renderer: renderer?.info.render,
      weather: settings.weather,
      hero: activeCar?.hero,
      wheels: activeCar?.wheels?.length,
      steer: activeCar?.steer || 0,
      night: nightAmount,
    }),
    teleport: (x, z) => {
      if (!engineReady) return;
      player.x = x;
      player.z = z;
      if (activeCar) resetKinetics(activeCar);
      updateCamera(0.1, true);
      updateGameplay(0);
      updateHUD();
    },
    setWeather,
    addHeat,
    interact,
    finishMission,
    worldChecks: () => ({
      secrets: SECRETS.map((p) => ({
        ...p,
        blocked: world.collides(p.x, p.z, 0.6),
      })),
      jobs: JOBS.map((p) => ({ ...p, blocked: world.collides(p.x, p.z, 2) })),
    }),
  };
}
