export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.volume = 0.35;
    this.beat = 0;
  }
  init() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    this.ctx = new C();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    this.engine = this.ctx.createOscillator();
    this.engine.type = "sawtooth";
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = 220;
    this.engine.connect(this.filter);
    this.filter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engine.start();
    this.enabled = true;
  }
  setVolume(v) {
    this.volume = v;
    if (this.master)
      this.master.gain.setTargetAtTime(
        this.enabled ? v : 0,
        this.ctx.currentTime,
        0.1,
      );
  }
  toggle() {
    if (!this.ctx) {
      this.init();
      return this.enabled;
    }
    this.enabled = !this.enabled;
    this.setVolume(this.volume);
    return this.enabled;
  }
  tone(f, d = 0.15, v = 0.1, type = "sine") {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime,
      o = this.ctx.createOscillator(),
      g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g);
    g.connect(this.master);
    o.start();
    o.stop(t + d);
  }
  horn() {
    this.tone(220, 0.4, 0.17, "sawtooth");
    this.tone(277, 0.4, 0.08, "sawtooth");
  }
  success() {
    [440, 554, 659, 880].forEach((f, i) =>
      setTimeout(() => this.tone(f, 0.3, 0.16), i * 100),
    );
  }
  crash(force) {
    this.tone(45, 0.2, Math.min(0.4, force * 0.01), "triangle");
  }
  update(dt, speed, driving, playing, wanted) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engine.frequency.setTargetAtTime(32 + Math.abs(speed) * 2.4, t, 0.08);
    this.filter.frequency.setTargetAtTime(150 + Math.abs(speed) * 8, t, 0.1);
    this.engineGain.gain.setTargetAtTime(
      driving && playing ? 0.045 + Math.abs(speed) * 0.001 : 0,
      t,
      0.08,
    );
    if (!playing) return;
    this.beat += dt;
    if (this.beat > 0.48) {
      this.beat -= 0.48;
      this.step = (this.step || 0) + 1;
      const bass = [55, 55, 65.41, 49][Math.floor(this.step / 8) % 4];
      this.tone(this.step % 4 === 0 ? bass * 2 : bass, 0.22, 0.08, "triangle");
      if (this.step % 2 === 0) this.tone(70, 0.09, 0.1);
      if (this.step % 4 === 2) this.tone(740, 0.03, 0.025, "triangle");
      if (this.step % 4 === 0)
        this.tone(
          [220, 261.63, 329.63, 293.66][Math.floor(this.step / 4) % 4],
          0.35,
          0.025,
        );
    }
    if (wanted) {
      this.siren = (this.siren || 0) + dt;
      if (this.siren > 0.7) {
        this.siren = 0;
        this.sirenAlt = !this.sirenAlt;
        this.tone(this.sirenAlt ? 660 : 880, 0.6, 0.04);
      }
    }
  }
}
