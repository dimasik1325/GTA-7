import {
  ROAD_X,
  ROAD_Z,
  JOBS,
  GARAGES,
  RACE_START,
  nearestRoad,
} from "./core.js";
export class MapView {
  constructor(world) {
    this.world = world;
    this.mini = document.getElementById("minimap");
    this.full = document.getElementById("fullmap");
    this.full.addEventListener("click", (e) => {
      const rect = this.full.getBoundingClientRect();
      const ar = this.full.width / this.full.height;
      let w = rect.width,
        h = rect.height,
        ox = 0,
        oy = 0;
      if (w / h > ar) {
        w = h * ar;
        ox = (rect.width - w) / 2;
      } else {
        h = w / ar;
        oy = (rect.height - h) / 2;
      }
      const px = ((e.clientX - rect.left - ox) / w) * this.full.width,
        py = ((e.clientY - rect.top - oy) / h) * this.full.height;
      if (px < 0 || py < 0 || px > this.full.width || py > this.full.height)
        return;
      const p = this.fromFull(px, py);
      this.onWaypoint?.(p);
    });
  }
  fromFull(x, y) {
    const scale = Math.min(this.full.width / 1390, this.full.height / 1590);
    return {
      x: (x - this.full.width / 2) / scale - 20,
      z: (y - this.full.height / 2) / scale,
    };
  }
  draw(player, target, heading, full = false, cars = []) {
    const canvas = full ? this.full : this.mini,
      ctx = canvas.getContext("2d"),
      w = canvas.width,
      h = canvas.height;
    const scale = full ? Math.min(w / 1390, h / 1590) : 0.67;
    const cx = full ? -20 : player.x,
      cz = full ? 0 : player.z;
    const px = (x) => (x - cx) * scale + w / 2,
      pz = (z) => (z - cz) * scale + h / 2;
    ctx.fillStyle = "#15363b";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#263a37";
    ctx.fillRect(px(-650), pz(-760), 1198 * scale, 1520 * scale);
    ctx.fillStyle = "#4b5444";
    ctx.fillRect(px(530), pz(-760), 100 * scale, 1520 * scale);
    ctx.fillStyle = "#6c6b50";
    ctx.fillRect(px(550), pz(-760), 60 * scale, 1520 * scale);
    ctx.fillStyle = "#45514c";
    for (const b of this.world.colliders)
      ctx.fillRect(
        px(b.x - b.w),
        pz(b.z - b.d),
        b.w * 2 * scale,
        b.d * 2 * scale,
      );
    ctx.strokeStyle = "#788476";
    ctx.lineWidth = (full ? 18 : 20) * scale;
    ctx.beginPath();
    for (const x of ROAD_X) {
      ctx.moveTo(px(x), pz(-740));
      ctx.lineTo(px(x), pz(740));
    }
    for (const z of ROAD_Z) {
      ctx.moveTo(px(-620), pz(z));
      ctx.lineTo(px(510), pz(z));
    }
    ctx.stroke();
    ctx.strokeStyle = "#344743";
    ctx.lineWidth = 12 * scale;
    ctx.stroke();
    if (target) {
      const a = nearestRoad(player),
        b = nearestRoad(target);
      ctx.strokeStyle = "#d9ee8d";
      ctx.lineWidth = full ? 3 : 3.5;
      ctx.lineJoin = "round";
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(px(player.x), pz(player.z));
      ctx.lineTo(px(a.x), pz(a.z));
      ctx.lineTo(px(a.x), pz(b.z));
      ctx.lineTo(px(b.x), pz(b.z));
      ctx.lineTo(px(target.x), pz(target.z));
      ctx.stroke();
    }
    const dot = (p, color, s, label) => {
      const x = px(p.x),
        y = pz(p.z);
      if (x < -10 || x > w + 10 || y < -10 || y > h + 10) return;
      ctx.fillStyle = "#0b2326";
      ctx.beginPath();
      ctx.arc(x, y, s + 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, s, 0, Math.PI * 2);
      ctx.fill();
      if (label && full) {
        ctx.font = "bold 9px Arial";
        ctx.textAlign = "center";
        ctx.fillStyle = "#e5e8d5";
        ctx.fillText(label, x, y + 18);
      }
    };
    for (const p of JOBS) dot(p, "#dfed8b", full ? 5 : 4, full ? "ЗАКАЗ" : "");
    for (const p of GARAGES)
      dot(p, "#67d4d7", full ? 5 : 4, full ? "РЕМОНТ" : "");
    dot(RACE_START, "#ec8ab6", full ? 5 : 4, full ? "ГОНКА" : "");
    for (const c of cars) if (c.police) dot(c, "#f47c91", full ? 4 : 3);
    if (target) dot(target, "#e5ee9c", full ? 7 : 5);
    if (full) {
      ctx.fillStyle = "#dce5c674";
      ctx.font = "bold 14px Arial";
      ctx.textAlign = "center";
      for (const [name, x, z] of [
        ["NORTH HEIGHTS", -60, -645],
        ["DOWNTOWN", -60, -80],
        ["OCEAN DRIVE", 430, -40],
        ["LITTLE HAVANA", -440, -80],
        ["ARTS DISTRICT", -60, 290],
        ["PORT SUNSET", -280, 650],
      ])
        ctx.fillText(name, px(x), pz(z));
      ctx.save();
      ctx.translate(px(695), pz(-100));
      ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = "#8fbdba66";
      ctx.font = "12px Arial";
      ctx.fillText("ATLANTIC OCEAN", 0, 0);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(px(player.x), pz(player.z));
    ctx.rotate(-heading);
    ctx.fillStyle = "#0b2227";
    ctx.beginPath();
    ctx.moveTo(0, 11);
    ctx.lineTo(-8, -8);
    ctx.lineTo(0, -4);
    ctx.lineTo(8, -8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(-5, -6);
    ctx.lineTo(0, -3);
    ctx.lineTo(5, -6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
