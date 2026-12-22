// Lantern Loop Grand Prix — all drawing. The circuit (ground, road, kerbs,
// scenery, grandstand) is pre-rendered once per track into an offscreen
// canvas at world scale; each frame blits the visible slice and draws the
// dynamic layer — karts, item boxes, hazards, particles — on top. Every
// sprite is vector shapes drawn in code: no image files, no network.

import { makeRng, pointAt } from './track.js';

export const ITEM_DEFS = {
  boost:  { name: 'Ember Boost',  color: '#ff7b33', hint: 'A burst of flame speed' },
  peel:   { name: 'Slick Peel',   color: '#ffd23f', hint: 'Drop it behind you — rivals spin' },
  orb:    { name: 'Homing Orb',   color: '#c77dff', hint: 'Seeks the kart ahead of you' },
  shield: { name: 'Aegis Shield', color: '#4cc9f0', hint: 'Blocks one hit' },
  star:   { name: 'Starfire',     color: '#ffe45e', hint: 'Invincible, faster, spins rivals' },
};

export function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function starPath(ctx, x, y, r, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = rot + (i * Math.PI) / 5;
    const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

// ---------------------------------------------------------------- scenery

function distToRoad(track, x, y) {
  const s = track.samples;
  let best = Infinity;
  for (let i = 0; i < s.length; i += 3) {
    const dx = s[i].x - x, dy = s[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

function drawTree(ctx, x, y, scale, theme, rng) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(x + 7 * scale, y + 9 * scale, 30 * scale, 13 * scale, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = theme.trunk;
  ctx.fillRect(x - 3 * scale, y - 4 * scale, 6 * scale, 12 * scale);
  const blobs = 5;
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + rng() * 0.7;
    const bx = x + Math.cos(a) * 13 * scale, by = y + Math.sin(a) * 10 * scale - 8 * scale;
    const r = (17 + rng() * 9) * scale;
    ctx.fillStyle = i % 2 ? theme.tree : theme.treeHi;
    ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = theme.treeHi;
  ctx.beginPath(); ctx.arc(x - 5 * scale, y - 16 * scale, 13 * scale, 0, Math.PI * 2); ctx.fill();
  // Festival fruit / blossom dots.
  ctx.fillStyle = theme.accent2;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.arc(x + (rng() - 0.5) * 44 * scale, y - 8 * scale + (rng() - 0.5) * 30 * scale, 2.6 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawLanternPost(ctx, x, y, scale, theme, rng) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(x + 4, y + 5, 12 * scale, 5 * scale, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#2d1f16';
  ctx.lineWidth = 3.4 * scale;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 30 * scale); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x, y - 30 * scale); ctx.lineTo(x + 13 * scale, y - 30 * scale); ctx.stroke();
  const lx = x + 13 * scale, ly = y - 18 * scale;
  const glow = ctx.createRadialGradient(lx, ly, 2, lx, ly, 46 * scale);
  glow.addColorStop(0, 'rgba(255,190,90,0.55)');
  glow.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(lx, ly, 46 * scale, 0, Math.PI * 2); ctx.fill();
  const hue = rng() < 0.5 ? theme.accent : theme.accent2;
  ctx.fillStyle = hue;
  ctx.beginPath(); ctx.ellipse(lx, ly, 9 * scale, 11.5 * scale, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(90,40,10,0.65)';
  ctx.lineWidth = 1.2 * scale;
  for (const off of [-5, 0, 5]) {
    ctx.beginPath();
    ctx.ellipse(lx, ly, Math.max(1.5, (9 - Math.abs(off)) * scale), 11.5 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();
    void off;
  }
  ctx.fillStyle = '#3a2410';
  ctx.fillRect(lx - 4 * scale, ly - 14 * scale, 8 * scale, 3.4 * scale);
  ctx.fillRect(lx - 4 * scale, ly + 11 * scale, 8 * scale, 3.4 * scale);
}

function drawCactus(ctx, x, y, scale, theme) {
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.ellipse(x + 6 * scale, y + 6 * scale, 18 * scale, 7 * scale, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = theme.tree;
  rr(ctx, x - 6 * scale, y - 34 * scale, 12 * scale, 38 * scale, 6 * scale); ctx.fill();
  rr(ctx, x - 17 * scale, y - 24 * scale, 8 * scale, 16 * scale, 4 * scale); ctx.fill();
  rr(ctx, x + 9 * scale, y - 29 * scale, 8 * scale, 19 * scale, 4 * scale); ctx.fill();
  ctx.fillStyle = theme.accent2;
  ctx.beginPath(); ctx.arc(x, y - 36 * scale, 4.5 * scale, 0, Math.PI * 2); ctx.fill();
}

function drawRock(ctx, x, y, scale, rng) {
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.ellipse(x + 5 * scale, y + 6 * scale, 20 * scale, 8 * scale, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8d8577';
  ctx.beginPath();
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = (13 + rng() * 9) * scale;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r * 0.78;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath(); ctx.ellipse(x - 5 * scale, y - 6 * scale, 9 * scale, 5 * scale, -0.5, 0, Math.PI * 2); ctx.fill();
}

function drawHouse(ctx, x, y, angle, scale, theme, rng) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(angle); ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  rr(ctx, -44, -26, 96, 62, 6); ctx.fill();
  ctx.fillStyle = '#f3e5cf';
  rr(ctx, -48, -32, 96, 62, 5); ctx.fill();
  // Pitched roof seen from above: two slabs meeting at a ridge.
  ctx.fillStyle = rng() < 0.5 ? '#b23a48' : '#38618c';
  ctx.beginPath();
  ctx.moveTo(-54, -36); ctx.lineTo(54, -36); ctx.lineTo(44, -2); ctx.lineTo(-44, -2);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.moveTo(-44, -2); ctx.lineTo(44, -2); ctx.lineTo(54, 34); ctx.lineTo(-54, 34);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-44, -2); ctx.lineTo(44, -2); ctx.stroke();
  // Warm windows.
  ctx.fillStyle = theme.accent;
  for (const wx of [-30, -6, 18]) { rr(ctx, wx, 12, 12, 10, 2); ctx.fill(); }
  ctx.restore();
}

function drawGrandstand(ctx, track, theme, rng) {
  // Outside the start straight, facing the grid.
  const p = pointAt(track, -30, -(track.half + 165));
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  rr(ctx, -190, -58, 400, 128, 10); ctx.fill();
  // Tiered benches.
  const tierCols = ['#274156', '#31536e', '#3d678a', '#4a7ca6'];
  for (let t = 0; t < 4; t++) {
    ctx.fillStyle = tierCols[t];
    rr(ctx, -196, -64 + t * 26, 392, 26, 4); ctx.fill();
  }
  // Crowd: hundreds of little heads in festival colours.
  const cols = ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#f8ead2', '#ff8fa3', '#c77dff'];
  for (let i = 0; i < 340; i++) {
    const cx = -188 + rng() * 376;
    const cy = -58 + rng() * 96;
    ctx.fillStyle = cols[(rng() * cols.length) | 0];
    ctx.beginPath(); ctx.arc(cx, cy, 3.4 + rng() * 1.6, 0, Math.PI * 2); ctx.fill();
  }
  // Roof + banner.
  ctx.fillStyle = theme.accent;
  rr(ctx, -206, -84, 412, 22, 8); ctx.fill();
  ctx.fillStyle = '#241432';
  ctx.font = '900 15px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('★ LANTERN LOOP GRAND PRIX ★', 0, -72);
  ctx.restore();
}

function drawBannerArch(ctx, track, theme) {
  // Start gantry: two posts and a banner spanning the road at s = 0.
  const a = pointAt(track, 0, track.half + 26);
  const b = pointAt(track, 0, -(track.half + 26));
  ctx.save();
  ctx.strokeStyle = '#1c2438';
  ctx.lineWidth = 13;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  for (const p of [a, b]) {
    ctx.fillStyle = '#1c2438';
    ctx.beginPath(); ctx.arc(p.x, p.y, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = theme.accent2;
    ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI * 2); ctx.fill();
  }
  const mid = pointAt(track, 0, 0);
  ctx.translate(mid.x, mid.y);
  ctx.rotate(mid.angle);
  ctx.fillStyle = 'rgba(12,16,38,0.92)';
  rr(ctx, -26, -118, 52, 236, 12); ctx.fill();
  ctx.strokeStyle = theme.accent; ctx.lineWidth = 3;
  rr(ctx, -26, -118, 52, 236, 12); ctx.stroke();
  ctx.fillStyle = '#fff7e6';
  ctx.font = '900 25px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.save();
  ctx.rotate(Math.PI / 2);
  ctx.fillText('START · FINISH', 0, 1);
  ctx.restore();
  ctx.restore();
}

// ------------------------------------------------------------- track bake

export function prerenderTrack(track) {
  const { def, bounds } = track;
  const theme = def.theme;
  const w = Math.ceil(bounds.maxX - bounds.minX);
  const h = Math.ceil(bounds.maxY - bounds.minY);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.translate(-bounds.minX, -bounds.minY);
  const rng = makeRng(def.decorSeed);
  const s = track.samples;

  // Ground: vertical gradient + soft meadow patches + speckle.
  const grad = ctx.createLinearGradient(0, bounds.minY, 0, bounds.maxY);
  grad.addColorStop(0, theme.groundA);
  grad.addColorStop(1, theme.groundB);
  ctx.fillStyle = grad;
  ctx.fillRect(bounds.minX, bounds.minY, w, h);
  for (let i = 0; i < 130; i++) {
    const x = bounds.minX + rng() * w, y = bounds.minY + rng() * h;
    const r = 60 + rng() * 190;
    ctx.fillStyle = theme.groundPatch;
    ctx.globalAlpha = 0.10 + rng() * 0.13;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.45 + rng() * 0.4), rng() * 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < 2600; i++) {
    const x = bounds.minX + rng() * w, y = bounds.minY + rng() * h;
    ctx.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect(x, y, 3, 3);
  }

  // A pond in the widest open ground we can find.
  let pond = null, pondClear = 0;
  for (let i = 0; i < 220; i++) {
    const x = bounds.minX + 200 + rng() * (w - 400);
    const y = bounds.minY + 200 + rng() * (h - 400);
    const d = distToRoad(track, x, y);
    if (d > pondClear) { pondClear = d; pond = { x, y }; }
  }
  if (pond && pondClear > track.half + 130) {
    const pr = Math.min(230, pondClear - track.half - 60);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.ellipse(pond.x + 8, pond.y + 12, pr, pr * 0.68, 0.4, 0, Math.PI * 2); ctx.fill();
    const wg = ctx.createRadialGradient(pond.x - pr * 0.3, pond.y - pr * 0.3, 10, pond.x, pond.y, pr);
    wg.addColorStop(0, theme.waterHi);
    wg.addColorStop(0.55, theme.water);
    wg.addColorStop(1, theme.water);
    ctx.fillStyle = wg;
    ctx.beginPath(); ctx.ellipse(pond.x, pond.y, pr, pr * 0.68, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const a = rng() * Math.PI * 2, r0 = pr * (0.25 + rng() * 0.5);
      ctx.beginPath();
      ctx.ellipse(pond.x, pond.y, r0, r0 * 0.68, 0.4, a, a + 1.1);
      ctx.stroke();
    }
    // Lily pads / stepping stones.
    ctx.fillStyle = theme.treeHi;
    for (let i = 0; i < 9; i++) {
      const a = rng() * Math.PI * 2, r0 = pr * rng() * 0.75;
      ctx.beginPath();
      ctx.arc(pond.x + Math.cos(a) * r0, pond.y + Math.sin(a) * r0 * 0.68, 8 + rng() * 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const path = () => {
    ctx.beginPath();
    ctx.moveTo(s[0].x, s[0].y);
    for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
    ctx.closePath();
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Road shadow, then kerbs: alternating blocks stroked segment by segment
  // under a slightly narrower asphalt stroke, leaving a striped border.
  ctx.save();
  ctx.translate(10, 14);
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = track.width + 30;
  path(); ctx.stroke();
  ctx.restore();

  const kerbLen = 34;
  let kerbAcc = 0, kerbFlip = false;
  ctx.lineWidth = track.width + 26;
  for (let i = 0; i < s.length; i++) {
    const a = s[i], b = s[(i + 1) % s.length];
    ctx.strokeStyle = kerbFlip ? theme.kerbA : theme.kerbB;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    kerbAcc += a.seg;
    if (kerbAcc >= kerbLen) { kerbAcc = 0; kerbFlip = !kerbFlip; }
  }

  // Asphalt with a subtle two-tone pass for a worn racing line.
  ctx.strokeStyle = theme.road;
  ctx.lineWidth = track.width;
  path(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = track.width * 0.62;
  path(); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.10)';
  ctx.lineWidth = track.width * 0.3;
  path(); ctx.stroke();

  // Edge lines.
  for (const side of [1, -1]) {
    ctx.strokeStyle = theme.roadEdge;
    ctx.lineWidth = 5;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    for (let i = 0; i < s.length; i++) {
      const p = s[i];
      const x = p.x + p.nx * side * (track.half - 9);
      const y = p.y + p.ny * side * (track.half - 9);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Centre dashes (skipping the start straight so the grid reads cleanly).
  ctx.strokeStyle = theme.dash;
  ctx.lineWidth = 6;
  ctx.setLineDash([30, 34]);
  ctx.globalAlpha = 0.75;
  path(); ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // Direction chevrons painted before each braking zone.
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (const frac of [0.1, 0.3, 0.52, 0.72, 0.9]) {
    const p = pointAt(track, track.length * frac, 0);
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(p.angle);
    for (const off of [-26, 6]) {
      ctx.beginPath();
      ctx.moveTo(off + 22, 0); ctx.lineTo(off - 8, -30); ctx.lineTo(off - 8, -12);
      ctx.lineTo(off + 4, 0); ctx.lineTo(off - 8, 12); ctx.lineTo(off - 8, 30);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // Start/finish checker band across the full road width.
  const start = pointAt(track, 0, 0);
  ctx.save();
  ctx.translate(start.x, start.y); ctx.rotate(start.angle);
  const cols = 10, rows = 3, cellW = track.width / cols, cellH = 15;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = (c + r) % 2 ? '#14161f' : '#f6f2e8';
      ctx.fillRect(-cellH * rows / 2 + r * cellH, -track.half + c * cellW, cellH, cellW);
    }
  }
  ctx.restore();

  // Grid slots painted behind the line: two columns of four.
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3.4;
  for (let i = 0; i < 8; i++) {
    const row = (i / 2) | 0, col = i % 2;
    const p = pointAt(track, -70 - row * 84 - col * 30, col === 0 ? -46 : 46);
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(p.angle);
    rr(ctx, -30, -21, 60, 42, 7); ctx.stroke();
    ctx.restore();
  }

  // Scenery scatter, kept clear of the road.
  const placed = [];
  let houses = 0;
  for (let i = 0; i < 900 && placed.length < 240; i++) {
    const x = bounds.minX + 60 + rng() * (w - 120);
    const y = bounds.minY + 60 + rng() * (h - 120);
    const clear = distToRoad(track, x, y);
    if (clear < track.half + 58) continue;
    if (pond && Math.hypot(x - pond.x, (y - pond.y) / 0.68) < Math.min(230, pondClear - track.half - 60) + 40) continue;
    if (placed.some((q) => Math.hypot(q.x - x, q.y - y) < 74)) continue;
    placed.push({ x, y });
    const roll = rng();
    const nearRoad = clear < track.half + 150;
    if (theme.decor === 'lantern') {
      if (nearRoad && roll < 0.55) drawLanternPost(ctx, x, y, 0.95 + rng() * 0.3, theme, rng);
      else if (roll < 0.78) drawTree(ctx, x, y, 0.85 + rng() * 0.75, theme, rng);
      else if (roll < 0.9 && houses < 7 && clear > track.half + 170) {
        drawHouse(ctx, x, y, rng() * Math.PI * 2, 0.8 + rng() * 0.35, theme, rng);
        houses++;
      } else drawRock(ctx, x, y, 0.8 + rng() * 0.7, rng);
    } else {
      if (roll < 0.42) drawCactus(ctx, x, y, 0.85 + rng() * 0.6, theme);
      else if (roll < 0.68) drawRock(ctx, x, y, 0.9 + rng() * 0.9, rng);
      else if (roll < 0.8 && houses < 6 && clear > track.half + 170) {
        drawHouse(ctx, x, y, rng() * Math.PI * 2, 0.8 + rng() * 0.35, theme, rng);
        houses++;
      } else drawTree(ctx, x, y, 0.7 + rng() * 0.5, theme, rng);
    }
  }
  // Flower / pebble confetti near the kerbs.
  for (let i = 0; i < 420; i++) {
    const x = bounds.minX + rng() * w, y = bounds.minY + rng() * h;
    const clear = distToRoad(track, x, y);
    if (clear < track.half + 20 || clear > track.half + 260) continue;
    ctx.fillStyle = [theme.accent, theme.accent2, '#ffffff', '#ffd166'][(rng() * 4) | 0];
    ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.arc(x, y, 2.6 + rng() * 2.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Bunting strings along the start straight.
  for (const side of [1, -1]) {
    for (let d = -420; d <= 420; d += 105) {
      const p = pointAt(track, d, side * (track.half + 44));
      ctx.strokeStyle = '#241a12';
      ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - 34); ctx.stroke();
      const q = pointAt(track, d + 105, side * (track.half + 44));
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 34);
      ctx.quadraticCurveTo((p.x + q.x) / 2, (p.y + q.y) / 2 - 22, q.x, q.y - 34);
      ctx.stroke();
      for (let f = 1; f < 6; f++) {
        const t = f / 6;
        const fx = p.x + (q.x - p.x) * t;
        const fy = p.y - 34 + (q.y - p.y) * t + Math.sin(t * Math.PI) * 9;
        ctx.fillStyle = [theme.accent, theme.accent2, '#06d6a0', '#4cc9f0'][f % 4];
        ctx.beginPath();
        ctx.moveTo(fx - 6, fy); ctx.lineTo(fx + 6, fy); ctx.lineTo(fx, fy + 13);
        ctx.closePath(); ctx.fill();
      }
    }
  }

  drawGrandstand(ctx, track, theme, rng);
  drawBannerArch(ctx, track, theme);

  return { canvas, offsetX: bounds.minX, offsetY: bounds.minY };
}

// ------------------------------------------------------------------- karts

export function drawKart(ctx, kart, time) {
  const { x, y } = kart;
  ctx.save();
  ctx.translate(x, y);
  // Soft shadow, offset down-right, unrotated so it reads as sunlight.
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath(); ctx.ellipse(5, 9, 27, 17, kart.angle, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(kart.angle);

  // Boost flames licking from the exhausts.
  if (kart.boost > 0 || kart.star > 0) {
    const flick = 0.75 + Math.sin(time * 46 + kart.flameSeed) * 0.25;
    const len = (kart.star > 0 ? 52 : 42) * flick;
    for (const ey of [-8, 8]) {
      const fg = ctx.createLinearGradient(-22, ey, -22 - len, ey);
      fg.addColorStop(0, '#fff3b0');
      fg.addColorStop(0.35, '#ff9e2c');
      fg.addColorStop(1, 'rgba(255,80,40,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(-21, ey - 5.5);
      ctx.lineTo(-22 - len, ey);
      ctx.lineTo(-21, ey + 5.5);
      ctx.closePath(); ctx.fill();
    }
  }

  // Wheels (front pair steers visually).
  const wheel = (wx, wy, steer) => {
    ctx.save();
    ctx.translate(wx, wy); ctx.rotate(steer);
    ctx.fillStyle = '#15161c';
    rr(ctx, -8, -4.6, 16, 9.2, 3.4); ctx.fill();
    ctx.fillStyle = '#3c4152';
    rr(ctx, -5, -2.6, 10, 5.2, 2.2); ctx.fill();
    ctx.fillStyle = '#c9ced9';
    ctx.beginPath(); ctx.arc(0, 0, 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  };
  const steerVis = (kart.steerVis || 0) * 0.42;
  wheel(15, -17.5, steerVis); wheel(15, 17.5, steerVis);
  wheel(-15, -18.5, 0); wheel(-15, 18.5, 0);

  // Body: tapered nose, wide rear haunches.
  const bodyCol = kart.star > 0
    ? `hsl(${(time * 320 + kart.flameSeed * 40) % 360}, 95%, 62%)`
    : kart.color;
  ctx.fillStyle = bodyCol;
  ctx.beginPath();
  ctx.moveTo(27, 0);
  ctx.quadraticCurveTo(27, -11, 15, -14.5);
  ctx.lineTo(-6, -16.5);
  ctx.quadraticCurveTo(-22, -16, -23, -8);
  ctx.lineTo(-23, 8);
  ctx.quadraticCurveTo(-22, 16, -6, 16.5);
  ctx.lineTo(15, 14.5);
  ctx.quadraticCurveTo(27, 11, 27, 0);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1.6; ctx.stroke();
  // Nose stripe + side pods.
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.moveTo(26, -3.4); ctx.lineTo(10, -3.4); ctx.lineTo(10, 3.4); ctx.lineTo(26, 3.4);
  ctx.quadraticCurveTo(28, 0, 26, -3.4);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = kart.dark;
  rr(ctx, -14, -17.5, 20, 6, 3); ctx.fill();
  rr(ctx, -14, 11.5, 20, 6, 3); ctx.fill();
  // Number roundel on the nose.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(17.5, 0, 6.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1c2438';
  ctx.font = '900 9.5px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(kart.number), 17.5, 0.5);

  // Rear spoiler on struts.
  ctx.fillStyle = '#1c2438';
  ctx.fillRect(-24.5, -13, 3.4, 5);
  ctx.fillRect(-24.5, 8, 3.4, 5);
  ctx.fillStyle = kart.dark;
  rr(ctx, -29, -19, 7.5, 38, 3); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(-29, -19, 7.5, 4.4);
  ctx.fillRect(-29, 14.6, 7.5, 4.4);

  // Seat, driver torso, arms to the wheel.
  ctx.fillStyle = '#232838';
  rr(ctx, -13, -10.5, 17, 21, 6); ctx.fill();
  ctx.fillStyle = kart.suit;
  ctx.beginPath(); ctx.ellipse(-3, 0, 9.5, 10.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = kart.suit;
  ctx.lineWidth = 5.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(1, -8); ctx.lineTo(9.5, -6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(1, 8); ctx.lineTo(9.5, 6); ctx.stroke();
  // Steering wheel.
  ctx.strokeStyle = '#14161f';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(10.5, 0, 3.6, 7.4, 0, 0, Math.PI * 2); ctx.stroke();
  // Helmet with stripe and visor.
  ctx.fillStyle = kart.helmet;
  ctx.beginPath(); ctx.arc(-2.5, 0, 8.6, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(-2.5, 0, 8.6, 3.1, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(20,26,44,0.9)';
  ctx.beginPath(); ctx.ellipse(3.4, 0, 3.4, 5.6, 0, -Math.PI / 2, Math.PI / 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.arc(-5.5, -4.2, 2.4, 0, Math.PI * 2); ctx.fill();

  ctx.restore();

  // Shield bubble.
  if (kart.shield) {
    const pulse = 1 + Math.sin(time * 5 + kart.flameSeed) * 0.04;
    ctx.save();
    ctx.translate(x, y);
    const bg = ctx.createRadialGradient(-9, -11, 4, 0, 0, 36 * pulse);
    bg.addColorStop(0, 'rgba(190,240,255,0.5)');
    bg.addColorStop(0.7, 'rgba(76,201,240,0.16)');
    bg.addColorStop(1, 'rgba(76,201,240,0.34)');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.arc(0, 0, 36 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(160,230,255,0.85)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.ellipse(-13, -16, 8, 4.4, -0.7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // Dizzy stars while spinning.
  if (kart.spin > 0) {
    ctx.fillStyle = '#ffe45e';
    for (let i = 0; i < 3; i++) {
      const a = time * 7 + (i * Math.PI * 2) / 3;
      starPath(ctx, x + Math.cos(a) * 17, y - 20 + Math.sin(a) * 5, 6, a);
      ctx.fill();
    }
  }
}

// ------------------------------------------------------------------- items

export function drawItemIcon(ctx, type, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 40;
  ctx.scale(s, s);
  if (type === 'boost') {
    const fg = ctx.createLinearGradient(0, 16, 0, -18);
    fg.addColorStop(0, '#ff5d2e'); fg.addColorStop(0.6, '#ff9e2c'); fg.addColorStop(1, '#ffd23f');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(0, -19);
    ctx.quadraticCurveTo(11, -6, 9, 5);
    ctx.quadraticCurveTo(8, 15, 0, 16);
    ctx.quadraticCurveTo(-8, 15, -9, 5);
    ctx.quadraticCurveTo(-11, -6, 0, -19);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.quadraticCurveTo(5.5, 2, 4, 8);
    ctx.quadraticCurveTo(2.6, 13, 0, 13);
    ctx.quadraticCurveTo(-2.6, 13, -4, 8);
    ctx.quadraticCurveTo(-5.5, 2, 0, -6);
    ctx.closePath(); ctx.fill();
  } else if (type === 'peel') {
    // A crescent peel with three splayed strips and a brown stem.
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.moveTo(-15, -11);
    ctx.quadraticCurveTo(-13, 9, 2, 14);
    ctx.quadraticCurveTo(14, 15, 16, 2);
    ctx.quadraticCurveTo(7, 8, -1, 6);
    ctx.quadraticCurveTo(-9, 3, -11, -9);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#d99a06'; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = '#f4b400'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-12, -8); ctx.quadraticCurveTo(-17, 2, -15, 10); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(13, 1); ctx.quadraticCurveTo(17, -7, 14, -14); ctx.stroke();
    ctx.strokeStyle = '#ffe98a'; ctx.lineWidth = 4.4;
    ctx.beginPath(); ctx.moveTo(-2, 12); ctx.quadraticCurveTo(0, 0, 4, -13); ctx.stroke();
    ctx.fillStyle = '#7a4a12';
    rr(ctx, -16.5, -15, 6, 6.5, 2); ctx.fill();
  } else if (type === 'orb') {
    const og = ctx.createRadialGradient(-5, -6, 2, 0, 0, 16);
    og.addColorStop(0, '#f3e8ff'); og.addColorStop(0.45, '#c77dff'); og.addColorStop(1, '#7b2cbf');
    ctx.fillStyle = og;
    ctx.beginPath(); ctx.arc(0, 0, 14.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(224,170,255,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, 2, 19, 6.4, -0.35, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    starPath(ctx, 0, 0, 6.4); ctx.fill();
  } else if (type === 'shield') {
    const sg = ctx.createLinearGradient(0, -17, 0, 17);
    sg.addColorStop(0, '#90e0ff'); sg.addColorStop(1, '#2777c9');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(0, -17);
    ctx.quadraticCurveTo(11, -12, 14, -12);
    ctx.quadraticCurveTo(14, 5, 0, 17);
    ctx.quadraticCurveTo(-14, 5, -14, -12);
    ctx.quadraticCurveTo(-11, -12, 0, -17);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    starPath(ctx, 0, -1, 6.8); ctx.fill();
  } else if (type === 'star') {
    const sg = ctx.createLinearGradient(0, -17, 0, 17);
    sg.addColorStop(0, '#fff3b0'); sg.addColorStop(1, '#ffb703');
    ctx.fillStyle = sg;
    starPath(ctx, 0, 0, 17.5); ctx.fill();
    ctx.strokeStyle = '#e07b00'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#5c3a00';
    ctx.beginPath(); ctx.arc(-4.4, -1.6, 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(4.4, -1.6, 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#5c3a00'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 2.2, 4.6, 0.25, Math.PI - 0.25); ctx.stroke();
  }
  ctx.restore();
}

// Floating item box: a glowing festival cube with a star crest.
export function drawItemBox(ctx, box, time) {
  const bob = Math.sin(time * 2.6 + box.phase) * 4;
  const squash = 1 + Math.sin(time * 5.2 + box.phase) * 0.045;
  ctx.save();
  ctx.translate(box.x, box.y);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(3, 17, 19, 7.5, 0, 0, Math.PI * 2); ctx.fill();
  const glow = ctx.createRadialGradient(0, bob, 4, 0, bob, 44);
  glow.addColorStop(0, 'rgba(255,209,102,0.5)');
  glow.addColorStop(1, 'rgba(255,209,102,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, bob, 44, 0, Math.PI * 2); ctx.fill();
  ctx.translate(0, bob);
  ctx.scale(squash, 2 - squash > 0 ? 1 / squash : 1);
  // Top face.
  ctx.fillStyle = '#ffe29a';
  ctx.beginPath();
  ctx.moveTo(-17, -9); ctx.lineTo(-8, -19); ctx.lineTo(17, -19); ctx.lineTo(8, -9);
  ctx.closePath(); ctx.fill();
  // Side face.
  ctx.fillStyle = '#d96f26';
  ctx.beginPath();
  ctx.moveTo(8, -9); ctx.lineTo(17, -19); ctx.lineTo(17, 9); ctx.lineTo(8, 17);
  ctx.closePath(); ctx.fill();
  // Front face.
  const fg = ctx.createLinearGradient(0, -12, 0, 18);
  fg.addColorStop(0, '#ffb347'); fg.addColorStop(1, '#ff7b33');
  ctx.fillStyle = fg;
  rr(ctx, -17, -9, 25, 26, 4); ctx.fill();
  ctx.strokeStyle = 'rgba(122,52,8,0.55)';
  ctx.lineWidth = 1.6;
  rr(ctx, -17, -9, 25, 26, 4); ctx.stroke();
  ctx.fillStyle = '#fff7e6';
  starPath(ctx, -4.5, 4, 8.6, -Math.PI / 2 + Math.sin(time * 3 + box.phase) * 0.24);
  ctx.fill();
  ctx.restore();
}

export function drawPeel(ctx, peel) {
  ctx.save();
  ctx.translate(peel.x, peel.y);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(2, 4, 15, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(peel.angle);
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.moveTo(-14, -10);
  ctx.quadraticCurveTo(-12, 8, 2, 13);
  ctx.quadraticCurveTo(13, 14, 15, 2);
  ctx.quadraticCurveTo(6, 7, -1, 5);
  ctx.quadraticCurveTo(-8, 3, -10, -8);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#d99a06'; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.strokeStyle = '#f4b400'; ctx.lineWidth = 4.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-11, -7); ctx.quadraticCurveTo(-16, 2, -14, 9); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(12, 1); ctx.quadraticCurveTo(16, -6, 13, -13); ctx.stroke();
  ctx.strokeStyle = '#ffe98a'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-2, 11); ctx.quadraticCurveTo(0, 0, 4, -12); ctx.stroke();
  ctx.fillStyle = '#7a4a12';
  rr(ctx, -15.5, -14, 5.5, 6, 2); ctx.fill();
  ctx.restore();
}

export function drawOrb(ctx, orb, time) {
  ctx.save();
  ctx.translate(orb.x, orb.y);
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 40);
  glow.addColorStop(0, 'rgba(199,125,255,0.65)');
  glow.addColorStop(1, 'rgba(199,125,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, 40, 0, Math.PI * 2); ctx.fill();
  const og = ctx.createRadialGradient(-5, -6, 2, 0, 0, 17);
  og.addColorStop(0, '#fbf4ff'); og.addColorStop(0.45, '#c77dff'); og.addColorStop(1, '#6a1fb0');
  ctx.fillStyle = og;
  ctx.beginPath(); ctx.arc(0, 0, 15.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(224,170,255,0.95)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(0, 2, 21, 7, -0.35 + Math.sin(time * 6) * 0.12, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  starPath(ctx, 0, 0, 6.8, time * 3);
  ctx.fill();
  ctx.restore();
}
