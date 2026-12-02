// Shared, deterministic light phases for traffic simulation AND signal bulbs.
export function trafficSignal(time, x, z, direction) {
  const phase = (((time + Math.abs(x / 120 + z / 120) * 1.7) % 28) + 28) % 28;
  if (phase < 12) return direction === "ns" ? "green" : "red";
  if (phase < 14) return "red";
  if (phase < 26) return direction === "ew" ? "green" : "red";
  return "red";
}
export function hasSignal(x, z) {
  return (Math.abs(x / 120) + Math.abs(z / 120)) % 2 === 0;
}
export function trafficTargetSpeed(car, others, player, time, wanted) {
  const dx = car.target.x - car.x,
    dz = car.target.z - car.z,
    d = Math.hypot(dx, dz);
  let speed = car.police && wanted ? 22 + wanted * 2 : car.cruise;
  const dir = Math.abs(dx) > Math.abs(dz) ? "ew" : "ns";
  if (
    !(car.police && wanted) &&
    hasSignal(car.target.x, car.target.z) &&
    d > 12 &&
    d < 43 &&
    trafficSignal(time, car.target.x, car.target.z, dir) === "red"
  ) {
    speed = Math.min(speed, Math.sqrt(Math.max(0, d - 16) * 2 * 4));
  }
  // Slow for corners and queue behind vehicles in our lane, including player.
  if (d < 20) speed = Math.min(speed, Math.max(6, d * 0.65));
  for (const other of others) {
    if (other === car) continue;
    const ownX = car.x + Math.cos(car.yaw) * 3.5,
      ownZ = car.z - Math.sin(car.yaw) * 3.5;
    const otherX = other.model?.position.x ?? other.x,
      otherZ = other.model?.position.z ?? other.z;
    const ox = otherX - ownX,
      oz = otherZ - ownZ;
    const ahead = ox * Math.sin(car.yaw) + oz * Math.cos(car.yaw);
    const lateral = Math.abs(ox * Math.cos(car.yaw) - oz * Math.sin(car.yaw));
    if (ahead > 0 && ahead < 18 && lateral < 2.5)
      speed = Math.min(speed, Math.max(0, (ahead - 5) * 0.85));
  }
  return Math.max(0, speed);
}
