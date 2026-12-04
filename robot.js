// The robot's face lives inside its visor: two copper eyes that blink, follow you,
// listen, think and turn into a voice meter when it speaks.
export class Robot {
  constructor(stage) {
    this.stage = stage;
    this.img = stage.querySelector('.r-img');
    this.cv = stage.querySelector('.visor canvas');
    this.ctx = this.cv.getContext('2d');
    this.glow = stage.querySelector('.r-glow');
    this.ears = stage.querySelectorAll('.ear');
    this.state = 'idle'; this.level = 0; this.lv = 0;
    this.look = { x: 0, y: 0 }; this.lookT = { x: 0, y: 0 };
    this.blink = 0; this.nextBlink = 2; this.t = 0; this.text = null; this.kickV = 0;
    this.bars = new Float32Array(14);
    addEventListener('pointermove', (e) => {
      const r = this.stage.getBoundingClientRect();
      this.lookT.x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width * 0.9)));
      this.lookT.y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height * 0.4)) / (r.height * 0.9)));
    });
    new ResizeObserver(() => this.resize()).observe(this.cv);
    this.resize();
    let last = performance.now();
    const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; this.step(dt); this.draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  resize() {
    const d = Math.min(devicePixelRatio || 1, 2), w = this.cv.clientWidth, h = this.cv.clientHeight;
    this.cv.width = Math.max(1, w * d); this.cv.height = Math.max(1, h * d); this.ctx.setTransform(d, 0, 0, d, 0, 0); this.W = w; this.H = h;
  }
  setState(s) { this.state = s; this.stage.dataset.state = s; }
  kick(v = 0.5) { this.kickV = Math.min(1, this.kickV + v); }
  showText(str, ms = 2600) { this.text = { str, until: this.t + ms / 1000, start: this.t }; }

  step(dt) {
    this.t += dt; const t = this.t;
    this.lv += (this.level - this.lv) * Math.min(1, dt * 18);
    this.kickV *= Math.pow(0.05, dt);
    // idle wander when the pointer is still
    const wander = this.state === 'idle' ? { x: Math.sin(t * 0.37) * 0.35, y: Math.sin(t * 0.23) * 0.2 } : { x: 0, y: 0 };
    let tx = this.lookT.x * 0.7 + wander.x, ty = this.lookT.y * 0.5 + wander.y;
    if (this.state === 'thinking') { tx = Math.sin(t * 2.2) * 0.8; ty = -0.5; }
    this.look.x += (tx - this.look.x) * Math.min(1, dt * 6); this.look.y += (ty - this.look.y) * Math.min(1, dt * 6);
    // blink
    this.nextBlink -= dt;
    if (this.nextBlink <= 0) { this.blink = 1; this.nextBlink = 2.5 + Math.random() * 4; if (Math.random() < 0.2) this.nextBlink = 0.25; }
    this.blink = Math.max(0, this.blink - dt * 7);
    // meter bars
    for (let i = 0; i < this.bars.length; i++) {
      const c = 1 - Math.abs(i - (this.bars.length - 1) / 2) / (this.bars.length / 2);
      const target = this.state === 'speaking' ? Math.min(1, this.lv * 5 * (0.45 + c * 0.8) * (0.6 + 0.4 * Math.sin(t * 23 + i * 1.7))) : 0;
      this.bars[i] += (target - this.bars[i]) * Math.min(1, dt * 20);
    }
    // body: breathing + tilt toward pointer
    const br = Math.sin(t * 1.4) * 2.5;
    const tilt = this.look.x * 3.5, nod = this.state === 'speaking' ? Math.sin(t * 6) * this.lv * 6 : 0;
    this.img.style.transform = `translateY(${br + nod}px) rotateY(${tilt}deg) rotateX(${-this.look.y * 2}deg)`;
    this.stage.querySelector('.visor').style.transform = this.img.style.transform + ' translateZ(2px)';
    this.ears.forEach((e) => (e.style.transform = this.img.style.transform + ' translateZ(1px)'));
    this.glow.style.transform = this.img.style.transform + ' translateZ(1px)';
    const on = this.state === 'listening' ? 0.55 + this.lv * 3 : this.state === 'speaking' ? 0.35 + this.lv * 2 : this.state === 'thinking' ? 0.3 + 0.2 * Math.sin(t * 6) : 0.18;
    this.glow.style.opacity = Math.min(1, on + this.kickV * 0.4);
    this.ears.forEach((e) => (e.style.opacity = this.state === 'listening' ? 0.5 + this.lv * 4 : this.state === 'speaking' ? 0.25 : 0.08));
  }

  draw() {
    const { ctx, W, H, t } = this; if (!W) return;
    ctx.clearRect(0, 0, W, H);
    const copper = ctx.createLinearGradient(0, 0, 0, H); copper.addColorStop(0, '#FFD3A8'); copper.addColorStop(0.55, '#F0A066'); copper.addColorStop(1, '#C9733F');
    ctx.fillStyle = copper; ctx.shadowColor = 'rgba(255,150,80,0.9)'; ctx.shadowBlur = H * 0.22;

    if (this.text && t < this.text.until) { // greeting written on the visor
      const k = Math.min(1, (t - this.text.start) / 0.5) * Math.min(1, (this.text.until - t) / 0.4);
      ctx.globalAlpha = k; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
      ctx.font = `700 ${H * 0.52}px "Aref Ruqaa", serif`; ctx.fillText(this.text.str, W / 2, H * 0.54);
      ctx.globalAlpha = 1; return;
    }
    if (this.state === 'speaking' && this.lv > 0.004) { this.drawMeter(); return; }
    if (this.state === 'thinking') { this.drawThinking(); return; }

    const listen = this.state === 'listening';
    const ew = W * (listen ? 0.15 : 0.13), ehFull = H * (listen ? 0.52 + this.lv * 1.2 : 0.42);
    const eh = Math.max(H * 0.05, ehFull * (1 - this.blink));
    const ox = this.look.x * W * 0.08, oy = this.look.y * H * 0.12;
    for (const cx of [W * 0.33, W * 0.67]) this.pill(cx + ox - ew / 2, H * 0.5 + oy - eh / 2, ew, eh, Math.min(ew, eh) / 2);
  }
  drawMeter() {
    const { ctx, W, H } = this, n = this.bars.length, gap = W * 0.018, bw = (W * 0.7 - gap * (n - 1)) / n, x0 = W * 0.15;
    for (let i = 0; i < n; i++) { const h = Math.max(H * 0.08, this.bars[i] * H * 0.72); this.pill(x0 + i * (bw + gap), H / 2 - h / 2, bw, h, bw / 2); }
  }
  drawThinking() {
    const { ctx, W, H, t } = this;
    for (let i = 0; i < 3; i++) {
      const s = 0.5 + 0.5 * Math.sin(t * 6 - i * 0.9), r = H * (0.08 + 0.06 * s);
      ctx.globalAlpha = 0.45 + 0.55 * s; ctx.beginPath(); ctx.arc(W * (0.38 + i * 0.12), H * 0.5, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  pill(x, y, w, h, r) { const c = this.ctx; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); }
}
