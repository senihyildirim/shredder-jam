// 2D overlay effects drawn above the 3D canvas: chips flying from the gears,
// sparks where a piece falls into its hole, the burst when a full hole
// leaves, and win confetti.

import { COLORS } from './config.js';

export class Fx {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 360;
    this.height = 640;
    this.dpr = 1;
    this.drops = [];
    this.confettiBits = [];
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
  }

  local(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  // A few sparks thrown up from a point.
  spark(clientX, clientY, css, count = 5) {
    const { x, y } = this.local(clientX, clientY);
    const unit = this.width / 36;
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.6;
      const speed = unit * (5 + Math.random() * 7);
      this.drops.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: unit * 46,
        size: unit * (0.16 + Math.random() * 0.2),
        css: Math.random() < 0.3 ? '#ffffff' : css,
        life: 0,
        ttl: 0.3 + Math.random() * 0.2,
      });
    }
  }

  // A full hole is gone: sparks fly out all round.
  burst(clientX, clientY, css, size = 4) {
    const { x, y } = this.local(clientX, clientY);
    const unit = this.width / 36;
    const count = 14 + size * 3;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const speed = unit * (6 + Math.random() * 13);
      this.drops.push({
        x: x + Math.cos(angle) * unit * 0.6,
        y: y + Math.sin(angle) * unit * 0.6,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - unit * 5,
        gravity: unit * 40,
        size: unit * (0.28 + Math.random() * 0.42),
        css: i % 4 === 0 ? '#ffffff' : css,
        life: 0,
        ttl: 0.45 + Math.random() * 0.3,
      });
    }
  }

  confetti() {
    const palette = Object.values(COLORS);
    const unit = this.width / 36;
    for (let i = 0; i < 150; i++) {
      this.confettiBits.push({
        x: this.width * (0.1 + Math.random() * 0.8),
        y: -Math.random() * this.height * 0.25,
        vx: (Math.random() - 0.5) * unit * 14,
        vy: unit * (8 + Math.random() * 18),
        w: unit * (0.6 + Math.random() * 0.7),
        h: unit * (0.35 + Math.random() * 0.4),
        rot: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 12,
        sway: Math.random() * Math.PI * 2,
        css: palette[i % palette.length],
        life: 0,
        ttl: 2.6 + Math.random() * 1.2,
      });
    }
  }

  clear() {
    this.drops = [];
    this.confettiBits = [];
  }

  update(dt) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const unit = this.width / 36;

    if (this.drops.length) {
      this.drops = this.drops.filter((d) => (d.life += dt) < d.ttl);
      for (const d of this.drops) {
        d.vy += d.gravity * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vx *= 0.96;
        const k = d.life / d.ttl;
        ctx.globalAlpha = 1 - k * k;
        ctx.fillStyle = d.css;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size * (1 - k * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    if (this.confettiBits.length) {
      this.confettiBits = this.confettiBits.filter((c) => (c.life += dt) < c.ttl && c.y < this.height + 40);
      for (const c of this.confettiBits) {
        c.sway += dt * 4;
        c.x += (c.vx + Math.sin(c.sway) * unit * 3) * dt;
        c.y += c.vy * dt;
        c.vx *= 0.985;
        c.rot += c.spin * dt;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (c.ttl - c.life) * 2);
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.scale(1, Math.cos(c.sway * 1.3));
        ctx.fillStyle = c.css;
        ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
        ctx.restore();
      }
    }
  }
}
