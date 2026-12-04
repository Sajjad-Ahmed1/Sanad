// Cymatic sand — particles settle on the nodal lines of a vibrating plate (Chladni figures).
// The voice drives the vibration: louder = more energy, syllable peaks = new pattern.
const MODES = [[1, 2, -1], [2, 3, 1], [1, 4, -1], [3, 5, 1], [2, 5, -1], [4, 5, 1], [3, 7, -1], [5, 6, 1], [4, 7, 1], [2, 7, -1], [5, 8, 1], [6, 7, -1], [3, 4, 1], [1, 6, 1]];
const TAU = Math.PI;

export class Sand {
  constructor(canvas) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    const small = Math.min(innerWidth, innerHeight) < 700;
    this.N = small ? 7000 : 13000;
    this.x = new Float32Array(this.N); this.y = new Float32Array(this.N);
    this.tx = new Float32Array(this.N); this.ty = new Float32Array(this.N);
    this.hasT = new Uint8Array(this.N); this.hue = new Uint8Array(this.N);
    for (let i = 0; i < this.N; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 0.98;
      this.x[i] = Math.cos(a) * r; this.y[i] = Math.sin(a) * r;
      this.hue[i] = Math.random() < 0.09 ? 1 : 0;
    }
    this.a = MODES[1]; this.b = MODES[1]; this.mix = 1; // current pattern blends a→b
    this.energy = 0.3; this.targetEnergy = 0.3;
    this.textK = 0; this.textTarget = 0;
    this.pulse = 0; this.t = 0;
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = this.c.clientWidth, h = this.c.clientHeight;
    this.c.width = w * dpr; this.c.height = h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.W = w; this.H = h; this.R = Math.min(w, h) * 0.31; this.cx = w / 2; this.cy = h * 0.43;
  }
  mode(i) { const m = MODES[((i % MODES.length) + MODES.length) % MODES.length]; if (m === this.b) return; this.a = this.b; this.b = m; this.mix = 0; }
  nextMode() { this.mode(MODES.indexOf(this.b) + 1 + Math.floor(Math.random() * 3)); }
  kick(v = 1) { this.pulse = Math.min(1.5, this.pulse + v); }

  // Form text from sand (e.g. "هلا سجاد")
  formText(str, font = '700 160px "Aref Ruqaa"') {
    const oc = document.createElement('canvas'); oc.width = 900; oc.height = 420;
    const o = oc.getContext('2d'); o.fillStyle = '#fff'; o.textAlign = 'center'; o.textBaseline = 'middle'; o.direction = 'rtl';
    o.font = font; o.fillText(str, 450, 210);
    const d = o.getImageData(0, 0, 900, 420).data, pts = [];
    for (let y = 0; y < 420; y += 2) for (let x = 0; x < 900; x += 2) if (d[(y * 900 + x) * 4 + 3] > 140) pts.push([(x - 450) / 450 * 0.95, (y - 210) / 450 * 0.95]);
    if (!pts.length) return;
    for (let i = 0; i < this.N; i++) {
      if (i % 10 < 8) { const p = pts[(i * 7919) % pts.length]; this.tx[i] = p[0] + (Math.random() - .5) * .004; this.ty[i] = p[1] + (Math.random() - .5) * .004; this.hasT[i] = 1; }
      else this.hasT[i] = 0;
    }
    this.textTarget = 1;
  }
  releaseText() { this.textTarget = 0; }

  field(x, y, m) { // Chladni: cos(nπx)cos(mπy) − cos(mπx)cos(nπy)
    const [n, k, sg] = m, u = (x + 1) * 0.5, v = (y + 1) * 0.5;
    return Math.cos(n * TAU * u) * Math.cos(k * TAU * v) + sg * Math.cos(k * TAU * u) * Math.cos(n * TAU * v);
  }
  step(dt) {
    this.t += dt;
    this.mix = Math.min(1, this.mix + dt * 0.9);
    this.energy += (this.targetEnergy - this.energy) * Math.min(1, dt * 6);
    this.textK += (this.textTarget - this.textK) * Math.min(1, dt * 2.2);
    this.pulse *= Math.pow(0.08, dt);
    const E = (this.energy + this.pulse) * (1 - this.textK * 0.92);
    const mA = this.a, mB = this.b, w = this.mix * this.mix * (3 - 2 * this.mix);
    const jit = 0.05 * E, grad = 0.0016 + 0.004 * E, eps = 0.003, tk = this.textK;
    for (let i = 0; i < this.N; i++) {
      let x = this.x[i], y = this.y[i];
      const f = (X, Y) => this.field(X, Y, mA) * (1 - w) + this.field(X, Y, mB) * w;
      const v = f(x, y), av = Math.abs(v);
      // shake proportional to displacement (antinodes shake, nodes stay still)
      const sh = jit * (av * av * 0.8 + av * 0.4 + 0.07);
      x += (Math.random() - 0.5) * sh;
      y += (Math.random() - 0.5) * sh;
      // slide down |v| toward nodal lines
      const gx = (Math.abs(f(x + eps, y)) - av) / eps, gy = (Math.abs(f(x, y + eps)) - av) / eps;
      const gl = Math.hypot(gx, gy) + 1e-6, st = Math.min(0.012, grad * av);
      x -= gx / gl * st; y -= gy / gl * st;
      if (tk > 0.01 && this.hasT[i]) { x += (this.tx[i] - x) * tk * 0.12; y += (this.ty[i] - y) * tk * 0.12; }
      const r2 = x * x + y * y; if (r2 > 0.97) { const s = 0.985 / Math.sqrt(r2); x *= s; y *= s; }
      this.x[i] = x; this.y[i] = y;
    }
  }
  draw() {
    const { ctx, W, H, R, cx, cy } = this;
    ctx.clearRect(0, 0, W, H);
    // plate
    const g = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.08);
    g.addColorStop(0, 'rgba(46,40,33,0.55)'); g.addColorStop(1, 'rgba(20,18,15,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.08, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(233,220,192,0.08)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, R * 1.03, 0, Math.PI * 2); ctx.stroke();
    const s = R < 220 ? 1.2 : 1.6;
    for (const [hue, col] of [[0, 'rgba(236,224,198,0.86)'], [1, 'rgba(214,138,88,0.95)']]) {
      ctx.fillStyle = col; ctx.beginPath();
      for (let i = 0; i < this.N; i++) if (this.hue[i] === hue) ctx.rect(cx + this.x[i] * R, cy + this.y[i] * R, s, s);
      ctx.fill();
    }
  }
}
