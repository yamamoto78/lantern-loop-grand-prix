// Lantern Loop Grand Prix — revision: the finish results panel now shows
// each racer's time gap behind the winner (+1.37s, ~+ for projected
// finishers) beside their absolute time, so a close race reads at a glance.
//
// Lantern Loop Grand Prix — an original 8-kart racer in plain canvas.
//
// Race three laps against seven AI drivers on two hand-built circuits.
// Drift through corners to charge a boost, grab festival item boxes for
// Ember Boosts, Slick Peels, Homing Orbs, Aegis Shields and Starfire,
// and cross the checker line first. Keyboard drives; the mouse works the
// menus and can steer by holding and leaning. Everything — art, sound,
// names — is generated in code; the game runs fully offline.
//
// Screenshot scenes for the entry dossier: ?shot=grid|race|items|finish
// Logic self-test: ?autotest=1

import { TRACKS, buildTrack, nearestIndex, pointAt, lateralOf, curveAhead, makeRng } from './track.js';
import { prerenderTrack, drawKart, drawItemBox, drawItemIcon, drawPeel, drawOrb, ITEM_DEFS, rr } from './render.js';
import { SoundBank } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const AUTOTEST = params.has('autotest');

let W = 1280, H = 800;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ racers

const RACER_DEFS = [
  { name: 'You',     color: '#e63946', dark: '#8f1d2c', helmet: '#ffffff', suit: '#264653' },
  { name: 'Miso',    color: '#ffb703', dark: '#9c6a00', helmet: '#e63946', suit: '#5a189a' },
  { name: 'Pepper',  color: '#06d6a0', dark: '#047857', helmet: '#073b4c', suit: '#e63946' },
  { name: 'Juniper', color: '#4cc9f0', dark: '#1d6f9e', helmet: '#ffd166', suit: '#073b4c' },
  { name: 'Cosmo',   color: '#9b5de5', dark: '#5a189a', helmet: '#f1fa8c', suit: '#111827' },
  { name: 'Waffle',  color: '#f15bb5', dark: '#a4136e', helmet: '#ffffff', suit: '#4361ee' },
  { name: 'Sable',   color: '#4361ee', dark: '#243a8f', helmet: '#ffb703', suit: '#e0e1dd' },
  { name: 'Pico',    color: '#80ed99', dark: '#2d7a44', helmet: '#9b5de5', suit: '#7f5539' },
];

const DIFFICULTIES = [
  { id: 'rookie', name: 'Rookie', skill: [0.84, 0.92] },
  { id: 'pro', name: 'Pro', skill: [0.92, 1.0] },
  { id: 'legend', name: 'Legend', skill: [0.985, 1.045] },
];

const TOTAL_LAPS = 3;
const BASE_MAX_SPEED = 448;

const sound = new SoundBank();
const rng = makeRng(20261222);

const game = {
  screen: 'title',           // title | countdown | race | paused | results
  trackIndex: 0,
  difficulty: 1,
  track: null,
  baked: null,
  karts: [],
  boxes: [],
  peels: [],
  orbs: [],
  particles: [],
  skids: [],
  raceTime: 0,
  countT: 0,
  lastCount: 4,
  banner: null,              // { text, sub, color, t, dur }
  camera: { x: 0, y: 0, zoom: 0.9 },
  buttons: [],
  mouse: { x: 0, y: 0, down: false },
  finishDelay: 0,
  results: [],
  time: 0,
  shake: 0,
};

function player() { return game.karts[0]; }

function loadTrack(index) {
  game.trackIndex = index;
  game.track = buildTrack(TRACKS[index]);
  game.baked = prerenderTrack(game.track);
}

function makeKart(def, i) {
  return {
    ...def, number: i + 1, isPlayer: i === 0,
    x: 0, y: 0, angle: 0, vx: 0, vy: 0,
    idx: 0, s: 0, prevS: 0, crossings: 0, progress: 0, lateral: 0,
    steerVis: 0, throttleVis: 0,
    item: null, itemRoll: 0, rollType: 'boost', aiUseTimer: 0,
    boost: 0, spin: 0, shield: false, star: 0,
    drifting: false, driftDir: 0, driftCharge: 0,
    offroad: false, finished: false, finishTime: 0,
    lapStart: 0, lastLap: 0, bestLap: 0,
    skill: 1, aiOffset: 0, aiWander: rng() * Math.PI * 2,
    flameSeed: i * 1.7 + 0.4, wrongWay: 0, prevProgress: 0,
  };
}

function placeKart(kart, s, lateral, crossings) {
  const p = pointAt(game.track, s, lateral);
  kart.x = p.x; kart.y = p.y; kart.angle = p.angle;
  kart.vx = 0; kart.vy = 0;
  kart.idx = p.index; kart.s = p.s; kart.prevS = p.s;
  kart.crossings = crossings;
  kart.lateral = lateral;
  updateProgress(kart);
  kart.prevProgress = kart.progress;
}

function updateProgress(kart) {
  const L = game.track.length;
  kart.progress = kart.crossings >= 1
    ? (kart.crossings - 1) * L + kart.s
    : kart.s - L;
}

function setupRace() {
  const track = game.track;
  game.karts = RACER_DEFS.map(makeKart);
  const diff = DIFFICULTIES[game.difficulty];
  // AI skill spread; pole-sitter is quickest. Player starts 4th of 8.
  const aiOrder = [1, 2, 3, 4, 5, 6, 7];
  const gridSlots = [1, 2, 3, 0, 4, 5, 6, 7]; // slot -> kart index
  aiOrder.forEach((kartIdx, rank) => {
    const t = rank / 6;
    game.karts[kartIdx].skill = diff.skill[1] - (diff.skill[1] - diff.skill[0]) * t;
    game.karts[kartIdx].aiOffset = (rng() - 0.5) * 56;
  });
  gridSlots.forEach((kartIdx, slot) => {
    const row = (slot / 2) | 0, col = slot % 2;
    placeKart(game.karts[kartIdx], -70 - row * 84 - col * 30, col === 0 ? -46 : 46, 0);
  });
  // Item box rows: one early gift row, then three more around the lap.
  const rows = [430, track.length * 0.32, track.length * 0.55, track.length * 0.78];
  game.boxes = [];
  for (const rowS of rows) {
    for (const lat of [-62, 0, 62]) {
      const p = pointAt(track, rowS, lat);
      game.boxes.push({ x: p.x, y: p.y, s: rowS, active: true, respawn: 0, phase: rng() * Math.PI * 2 });
    }
  }
  game.peels = [];
  game.orbs = [];
  game.particles = [];
  game.skids = [];
  game.raceTime = 0;
  game.finishDelay = 0;
  game.results = [];
  game.banner = null;
  const p = player();
  game.camera.x = p.x; game.camera.y = p.y; game.camera.zoom = 0.92;
}

function startCountdown() {
  setupRace();
  game.screen = 'countdown';
  game.countT = 3.4;
  game.lastCount = 4;
  announce(`${TRACKS[game.trackIndex].name}. Three laps. Get ready.`);
}

function announce(text) { statusEl.textContent = text; }

function showBanner(text, sub = '', color = '#ffd166', dur = 2.2) {
  game.banner = { text, sub, color, t: 0, dur };
  announce(sub ? `${text} ${sub}` : text);
}

// ------------------------------------------------------------------- input

const keys = new Set();
window.addEventListener('keydown', (e) => {
  sound.unlock();
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  handleKeyPress(k);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

canvas.addEventListener('pointermove', (e) => {
  game.mouse.x = e.clientX; game.mouse.y = e.clientY;
});
canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  game.mouse.x = e.clientX; game.mouse.y = e.clientY;
  game.mouse.down = true;
  for (const b of game.buttons) {
    if (e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) {
      sound.click();
      b.action();
      return;
    }
  }
});
window.addEventListener('pointerup', () => { game.mouse.down = false; });

function handleKeyPress(k) {
  if (k === 'm') { showBanner(sound.toggleMute() ? 'SOUND OFF' : 'SOUND ON', '', '#c9ced9', 1.1); return; }
  if (game.screen === 'title') {
    if (k === '1') { loadTrack(0); setupRace(); }
    if (k === '2') { loadTrack(1); setupRace(); }
    if (k === 'd') game.difficulty = (game.difficulty + 1) % DIFFICULTIES.length;
    if (k === 'enter' || k === ' ') startCountdown();
  } else if (game.screen === 'race' || game.screen === 'countdown') {
    if (k === 'p' || k === 'escape') { game.screen = 'paused'; sound.engine(0, false, false); }
    if ((k === ' ' || k === 'e') && game.screen === 'race') useItem(player());
    if (k === 'r') startCountdown();
  } else if (game.screen === 'paused') {
    if (k === 'p' || k === 'escape' || k === 'enter') game.screen = game.countT > 0 ? 'countdown' : 'race';
    if (k === 'r') startCountdown();
    if (k === 'q') toTitle();
  } else if (game.screen === 'results') {
    if (k === 'r' || k === 'enter') startCountdown();
    if (k === 'escape' || k === 'q') toTitle();
  }
}

function toTitle() {
  game.screen = 'title';
  setupRace();
  sound.engine(0, false, false);
}

function readPlayerInput() {
  const up = keys.has('w') || keys.has('arrowup');
  const down = keys.has('s') || keys.has('arrowdown');
  let steer = 0;
  if (keys.has('a') || keys.has('arrowleft')) steer -= 1;
  if (keys.has('d') || keys.has('arrowright')) steer += 1;
  let throttle = up ? 1 : down ? -1 : 0;
  // Mouse driving: hold to accelerate, lean the pointer to steer.
  if (game.mouse.down && game.screen === 'race') {
    throttle = 1;
    steer += Math.max(-1, Math.min(1, (game.mouse.x - W / 2) / 240));
    steer = Math.max(-1, Math.min(1, steer));
  }
  return {
    throttle,
    steer,
    drift: keys.has('shift') || keys.has('k'),
    brake: down && !up,
  };
}

// ------------------------------------------------------------------- items

// Item odds by race position (1st..8th): leaders defend, trailers gamble.
const ITEM_TABLE = [
  { peel: 34, shield: 34, boost: 22, orb: 10, star: 0 },
  { peel: 26, shield: 28, boost: 28, orb: 16, star: 2 },
  { peel: 18, shield: 22, boost: 34, orb: 22, star: 4 },
  { peel: 14, shield: 18, boost: 36, orb: 26, star: 6 },
  { peel: 10, shield: 14, boost: 38, orb: 29, star: 9 },
  { peel: 8, shield: 12, boost: 40, orb: 28, star: 12 },
  { peel: 6, shield: 10, boost: 42, orb: 27, star: 15 },
  { peel: 5, shield: 8, boost: 44, orb: 25, star: 18 },
];

function rollItem(position) {
  const table = ITEM_TABLE[Math.max(0, Math.min(7, position - 1))];
  let roll = rng() * 100;
  for (const [type, weight] of Object.entries(table)) {
    roll -= weight;
    if (roll <= 0) return type;
  }
  return 'boost';
}

function standings() {
  return [...game.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}

function positionOf(kart) {
  return standings().indexOf(kart) + 1;
}

function grantItem(kart) {
  kart.itemRoll = 0.75;
  kart.rollType = rollItem(positionOf(kart));
  kart.item = null;
  if (kart.isPlayer) sound.pickup();
}

function applySpin(victim, source) {
  if (victim.star > 0 || victim.spin > 0) return false;
  if (victim.shield) {
    victim.shield = false;
    burst(victim.x, victim.y, 16, '#7fe3ff', 190);
    if (victim.isPlayer) { sound.shieldBreak(); showBanner('SHIELD SAVED YOU!', '', '#7fe3ff', 1.4); }
    return true;
  }
  victim.spin = 1.25;
  victim.boost = 0;
  victim.drifting = false;
  victim.driftCharge = 0;
  burst(victim.x, victim.y, 14, '#ffe45e', 160);
  if (victim.isPlayer) {
    sound.spin();
    game.shake = 0.45;
    showBanner('SPUN OUT!', source ? `Hit by ${source}` : '', '#ff8fa3', 1.5);
  }
  return true;
}

function useItem(kart) {
  if (!kart.item || kart.spin > 0 || kart.finished) return;
  const type = kart.item;
  kart.item = null;
  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  if (type === 'boost') {
    kart.boost = Math.max(kart.boost, 1.5);
    if (kart.isPlayer) { sound.boost(); showBanner('EMBER BOOST!', '', '#ff9e2c', 1.1); }
  } else if (type === 'peel') {
    game.peels.push({
      x: kart.x - fx * 40, y: kart.y - fy * 40,
      angle: rng() * Math.PI * 2, owner: kart, grace: 1.1,
    });
    if (kart.isPlayer) sound.peelDrop();
  } else if (type === 'orb') {
    // Target the nearest kart ahead in race progress.
    let target = null, bestGap = Infinity;
    for (const other of game.karts) {
      if (other === kart || other.finished) continue;
      const gap = other.progress - kart.progress;
      if (gap > 0 && gap < bestGap) { bestGap = gap; target = other; }
    }
    game.orbs.push({
      x: kart.x + fx * 34, y: kart.y + fy * 34,
      vx: fx * 520, vy: fy * 520,
      target, owner: kart, life: 6.5, grace: 0.6,
    });
    if (kart.isPlayer) { sound.orbLaunch(); showBanner('HOMING ORB AWAY!', target ? `Hunting ${target.name}` : '', '#c77dff', 1.2); }
  } else if (type === 'shield') {
    kart.shield = true;
    if (kart.isPlayer) showBanner('AEGIS SHIELD UP', '', '#4cc9f0', 1.1);
  } else if (type === 'star') {
    kart.star = 6;
    kart.boost = Math.max(kart.boost, 1.2);
    if (kart.isPlayer) { sound.star(); showBanner('STARFIRE!', 'Invincible — charge through the pack', '#ffe45e', 1.6); }
  }
}

// --------------------------------------------------------------- particles

function burst(x, y, count, color, speed, size = 4, life = 0.6) {
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const v = speed * (0.3 + rng() * 0.9);
    game.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: life * (0.6 + rng() * 0.8), max: life,
      size: size * (0.6 + rng() * 0.9), color, grav: 0, shape: 'dot',
    });
  }
}

function confetti(x, y, count) {
  const cols = ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#c77dff', '#ff8fa3'];
  for (let i = 0; i < count; i++) {
    game.particles.push({
      x: x + (rng() - 0.5) * 420, y: y - 160 - rng() * 220,
      vx: (rng() - 0.5) * 90, vy: 40 + rng() * 110,
      life: 2.6 + rng() * 1.6, max: 4,
      size: 4.5 + rng() * 4, color: cols[(rng() * cols.length) | 0],
      grav: 55, shape: 'rect', rot: rng() * Math.PI, vr: (rng() - 0.5) * 9,
    });
  }
}

function updateParticles(dt) {
  for (const p of game.particles) {
    p.life -= dt;
    p.vy += (p.grav || 0) * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.shape === 'rect') p.rot += p.vr * dt;
    if (p.shape === 'smoke') { p.size += dt * 16; p.vx *= 0.96; p.vy *= 0.96; }
  }
  game.particles = game.particles.filter((p) => p.life > 0);
  for (const s of game.skids) s.life -= dt;
  game.skids = game.skids.filter((s) => s.life > 0);
  if (game.skids.length > 1100) game.skids.splice(0, game.skids.length - 1100);
}

// ----------------------------------------------------------------- physics

function angleLerpDelta(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function stepKart(kart, input, dt) {
  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  let vf = kart.vx * fx + kart.vy * fy;         // forward speed
  let vl = -kart.vx * fy + kart.vy * fx;        // lateral (slide) speed

  kart.steerVis += (input.steer - kart.steerVis) * Math.min(1, dt * 10);

  const boosting = kart.boost > 0;
  const starPower = kart.star > 0;
  let maxSpeed = BASE_MAX_SPEED * (kart.isPlayer ? 1 : kart.skill);
  if (boosting) maxSpeed = Math.max(maxSpeed, 592);
  if (starPower) maxSpeed = Math.max(maxSpeed, 548);
  if (kart.offroad) maxSpeed *= starPower ? 0.78 : 0.52;

  if (kart.spin > 0) {
    kart.spin -= dt;
    kart.angle += dt * 9.5 * (kart.spin > 0.6 ? 1 : kart.spin / 0.6);
    vf *= Math.exp(-2.6 * dt);
    vl *= Math.exp(-2.6 * dt);
  } else {
    // Steering bites harder as speed builds; drifting sharpens the turn
    // and loosens the rear end so the kart slides through the corner.
    const speedFactor = Math.min(1, Math.abs(vf) / 170);
    const wantDrift = input.drift && Math.abs(input.steer) > 0.25 && vf > 235;
    if (wantDrift && !kart.drifting) {
      kart.drifting = true;
      kart.driftDir = Math.sign(input.steer);
      kart.driftCharge = 0;
    }
    if (kart.drifting) {
      if (!input.drift || vf < 150) {
        // Release: cash the charge in as a mini-turbo.
        if (kart.driftCharge > 1.35) {
          kart.boost = Math.max(kart.boost, 1.05);
          if (kart.isPlayer) { sound.driftBoost(2); showBanner('DRIFT BOOST!', '', '#ff9e2c', 0.9); }
        } else if (kart.driftCharge > 0.62) {
          kart.boost = Math.max(kart.boost, 0.62);
          if (kart.isPlayer) sound.driftBoost(1);
        }
        kart.drifting = false;
        kart.driftCharge = 0;
      } else {
        kart.driftCharge += dt * (0.75 + Math.abs(input.steer) * 0.45);
      }
    }
    const turnRate = 2.32 * speedFactor * (kart.drifting ? 1.62 : 1);
    kart.angle += input.steer * turnRate * dt * (vf < 0 ? -1 : 1);

    // Engine / brake / reverse.
    if (input.throttle > 0) {
      const accel = boosting || starPower ? 430 : 318;
      vf += accel * dt * Math.max(0, 1 - vf / (maxSpeed * 1.22));
    } else if (input.throttle < 0) {
      if (vf > 24) vf -= 560 * dt;                    // braking
      else vf = Math.max(-138, vf - 240 * dt);        // reverse
    }
    // Rolling drag + soft cap.
    vf -= vf * 0.32 * dt;
    if (kart.offroad && !starPower) vf -= vf * 0.85 * dt;
    if (vf > maxSpeed) vf -= (vf - maxSpeed) * Math.min(1, dt * 2.4);
  }

  // Grip: kill lateral slide (much less while drifting, hence the slide).
  const grip = kart.drifting ? 3.1 : 8.6;
  vl *= Math.exp(-grip * dt);

  const nfx = Math.cos(kart.angle), nfy = Math.sin(kart.angle);
  kart.vx = nfx * vf - nfy * vl;
  kart.vy = nfy * vf + nfx * vl;
  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.speed = vf;

  // Track bookkeeping: nearest centreline sample, lap crossings, offroad.
  kart.idx = nearestIndex(game.track, kart.x, kart.y, kart.idx);
  const sample = game.track.samples[kart.idx];
  kart.prevS = kart.s;
  kart.s = sample.s;
  kart.lateral = lateralOf(game.track, kart.idx, kart.x, kart.y);
  kart.offroad = Math.abs(kart.lateral) > game.track.half + 6;

  const L = game.track.length;
  if (kart.prevS > L * 0.82 && kart.s < L * 0.18 && vf > 0) {
    kart.crossings++;
    onCrossing(kart);
  } else if (kart.prevS < L * 0.18 && kart.s > L * 0.82 && vf < 0 && kart.crossings > 0) {
    kart.crossings--;
  }
  updateProgress(kart);

  // Wrong-way detection for the player HUD.
  if (kart.isPlayer && game.screen === 'race') {
    const dp = kart.progress - kart.prevProgress;
    if (dp < -0.4 && vf > 60) kart.wrongWay += dt;
    else kart.wrongWay = Math.max(0, kart.wrongWay - dt * 2);
  }
  kart.prevProgress = kart.progress;

  // Timers.
  kart.boost = Math.max(0, kart.boost - dt);
  kart.star = Math.max(0, kart.star - dt);
  if (kart.itemRoll > 0) {
    kart.itemRoll -= dt;
    if (rng() < 0.55) kart.rollType = rollItem(positionOf(kart));
    if (kart.itemRoll <= 0) {
      kart.item = kart.rollType;
      kart.aiUseTimer = 1.4 + rng() * 3.6;
      if (kart.isPlayer) sound.itemReady();
    }
  }

  // Exhaust, drift smoke/sparks, offroad dust, star trail.
  const rearX = kart.x - nfx * 24, rearY = kart.y - nfy * 24;
  if (kart.drifting && vf > 180) {
    game.particles.push({
      x: rearX + (rng() - 0.5) * 16, y: rearY + (rng() - 0.5) * 16,
      vx: -kart.vx * 0.12 + (rng() - 0.5) * 40, vy: -kart.vy * 0.12 + (rng() - 0.5) * 40,
      life: 0.55, max: 0.55, size: 7 + rng() * 6,
      color: 'rgba(235,238,245,0.5)', grav: 0, shape: 'smoke',
    });
    const tier = kart.driftCharge > 1.35 ? '#ff9e2c' : kart.driftCharge > 0.62 ? '#4cc9f0' : '#c9ced9';
    if (kart.driftCharge > 0.25 && rng() < 0.8) {
      game.particles.push({
        x: rearX, y: rearY,
        vx: -nfx * 130 + (rng() - 0.5) * 150, vy: -nfy * 130 + (rng() - 0.5) * 150,
        life: 0.32, max: 0.32, size: 3.4, color: tier, grav: 0, shape: 'dot',
      });
    }
    // Skid marks from both rear wheels.
    for (const side of [-15, 15]) {
      const wx = kart.x - nfx * 15 - nfy * side;
      const wy = kart.y - nfy * 15 + nfx * side;
      if (kart['skid' + side]) {
        game.skids.push({ x1: kart['skid' + side].x, y1: kart['skid' + side].y, x2: wx, y2: wy, life: 7 });
      }
      kart['skid' + side] = { x: wx, y: wy };
    }
  } else {
    kart['skid-15'] = null; kart['skid15'] = null;
  }
  if (kart.offroad && Math.abs(vf) > 120 && rng() < 0.75) {
    game.particles.push({
      x: rearX + (rng() - 0.5) * 22, y: rearY + (rng() - 0.5) * 22,
      vx: -kart.vx * 0.2 + (rng() - 0.5) * 70, vy: -kart.vy * 0.2 + (rng() - 0.5) * 70,
      life: 0.5, max: 0.5, size: 6 + rng() * 7,
      color: 'rgba(196,164,110,0.55)', grav: 0, shape: 'smoke',
    });
  }
  if (starPower && rng() < 0.9) {
    game.particles.push({
      x: kart.x + (rng() - 0.5) * 30, y: kart.y + (rng() - 0.5) * 30,
      vx: -kart.vx * 0.25, vy: -kart.vy * 0.25,
      life: 0.45, max: 0.45, size: 4.4,
      color: `hsl(${(game.time * 340 + rng() * 90) % 360},95%,68%)`, grav: 0, shape: 'dot',
    });
  }
}

function onCrossing(kart) {
  if (kart.finished) return;
  if (kart.crossings === 1) {
    kart.lapStart = game.raceTime;
    return;
  }
  const lapTime = game.raceTime - kart.lapStart;
  kart.lapStart = game.raceTime;
  kart.lastLap = lapTime;
  if (!kart.bestLap || lapTime < kart.bestLap) kart.bestLap = lapTime;
  if (kart.crossings > TOTAL_LAPS) {
    kart.finished = true;
    kart.finishTime = game.raceTime;
    if (kart.isPlayer) onPlayerFinish();
    return;
  }
  if (kart.isPlayer) {
    const lap = kart.crossings;
    if (lap === TOTAL_LAPS) {
      showBanner('FINAL LAP!', 'One more time around — bring it home', '#ff8fa3', 2.4);
      sound.lap(true);
    } else {
      showBanner(`LAP ${lap}`, `Last lap ${formatTime(lapTime)}`, '#7fe3ff', 2);
      sound.lap(false);
    }
  }
}

function onPlayerFinish() {
  const place = positionOf(player());
  game.finishDelay = 1.9;
  confetti(player().x, player().y, 150);
  sound.finish(place === 1);
  showBanner(
    place === 1 ? 'FINISH — 1ST PLACE!' : `FINISH — ${ordinal(place).toUpperCase()} PLACE`,
    place === 1 ? 'Lantern Loop champion!' : 'The crowd goes wild',
    place === 1 ? '#ffe45e' : '#ffd166', 3,
  );
}

function ordinal(n) {
  return n + (['th', 'st', 'nd', 'rd'][((n % 100) > 10 && (n % 100) < 14) ? 0 : Math.min(n % 10, 4)] || 'th');
}

function formatTime(t) {
  if (!t || t < 0) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

// Gap behind the winner for the results panel: "+1.37", or "~+1.37" when
// the finisher's time is only projected (they had not crossed yet).
function formatGap(gap, projected = false) {
  if (!Number.isFinite(gap)) return '';
  return `${projected ? '~' : ''}+${Math.max(0, gap).toFixed(2)}`;
}

// ---------------------------------------------------------------------- AI

function aiInput(kart, dt) {
  const track = game.track;
  const speed = Math.abs(kart.speed || 0);
  kart.aiWander += dt * 0.35;
  // Aim at a point up the road, offset to the driver's preferred line,
  // swerving around peels and slower karts directly ahead.
  let offset = kart.aiOffset + Math.sin(kart.aiWander) * 20;
  for (const peel of game.peels) {
    const dx = peel.x - kart.x, dy = peel.y - kart.y;
    const ahead = dx * Math.cos(kart.angle) + dy * Math.sin(kart.angle);
    if (ahead > 0 && ahead < 150 && Math.hypot(dx, dy) < 170) {
      offset += (kart.lateral > 0 ? 55 : -55);
    }
  }
  const look = 130 + speed * 0.42;
  const target = pointAt(track, kart.s + look, Math.max(-track.half + 34, Math.min(track.half - 34, offset)));
  const desired = Math.atan2(target.y - kart.y, target.x - kart.x);
  const diff = angleLerpDelta(kart.angle, desired);
  const steer = Math.max(-1, Math.min(1, diff * 2.1));

  // Brake for curvature ahead; rubber-band gently toward the player so
  // the pack stays honest but never runs away with the race.
  const curve = curveAhead(track, kart.s + 60, 330);
  let targetSpeed = BASE_MAX_SPEED * kart.skill * (1 - Math.min(0.46, curve * 1.55));
  const gap = player().progress - kart.progress;
  targetSpeed *= 1 + Math.max(-0.055, Math.min(0.075, gap / 5200));
  if (kart.boost > 0 || kart.star > 0) targetSpeed = Math.max(targetSpeed, 560);
  const throttle = speed < targetSpeed ? 1 : (speed > targetSpeed + 55 ? -0.7 : 0);
  const drift = Math.abs(diff) > 0.52 && speed > 300 && curve > 0.16;

  // Item use: shields and stars immediately, boosts on straights, peels
  // when someone is close behind, orbs when a target is in range.
  if (kart.item && kart.spin <= 0 && !kart.finished) {
    kart.aiUseTimer -= dt;
    let want = kart.aiUseTimer <= 0;
    if (kart.item === 'shield' || kart.item === 'star') want = kart.aiUseTimer <= 2.2;
    if (kart.item === 'boost' && curve > 0.3) want = false;
    if (kart.item === 'peel') {
      const behind = game.karts.some((o) => o !== kart && kart.progress - o.progress > 0 && kart.progress - o.progress < 420);
      want = want && behind;
    }
    if (want) useItem(kart);
  }
  return { throttle, steer, drift, brake: throttle < 0 };
}

// ------------------------------------------------------------ race update

function updateRace(dt) {
  game.raceTime += dt;
  const input = readPlayerInput();
  for (const kart of game.karts) {
    if (kart.finished) {
      // Winners cruise a victory lap on autopilot.
      stepKart(kart, aiInput(kart, dt), dt);
    } else if (kart.isPlayer) {
      stepKart(kart, input, dt);
    } else {
      stepKart(kart, aiInput(kart, dt), dt);
    }
  }

  // Kart-to-kart contact: push apart, trade a little speed, star spins.
  for (let i = 0; i < game.karts.length; i++) {
    for (let j = i + 1; j < game.karts.length; j++) {
      const a = game.karts[i], b = game.karts[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.01 && d < 42) {
        const push = (42 - d) / 2;
        const nx = dx / d, ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel < 0) {
          a.vx += nx * rel * 0.55; a.vy += ny * rel * 0.55;
          b.vx -= nx * rel * 0.55; b.vy -= ny * rel * 0.55;
          if ((a.isPlayer || b.isPlayer) && rel < -70) { sound.bump(); game.shake = Math.max(game.shake, 0.22); }
        }
        if (a.star > 0 && b.star <= 0) applySpin(b, a.name);
        if (b.star > 0 && a.star <= 0) applySpin(a, b.name);
      }
    }
  }

  // Item boxes.
  for (const box of game.boxes) {
    if (!box.active) {
      box.respawn -= dt;
      if (box.respawn <= 0) box.active = true;
      continue;
    }
    for (const kart of game.karts) {
      if (kart.item || kart.itemRoll > 0 || kart.finished) continue;
      if (Math.hypot(kart.x - box.x, kart.y - box.y) < 40) {
        box.active = false;
        box.respawn = 6;
        grantItem(kart);
        burst(box.x, box.y, 12, '#ffd166', 150, 3.6, 0.45);
        break;
      }
    }
  }

  // Peels.
  for (const peel of game.peels) peel.grace = Math.max(0, peel.grace - dt);
  game.peels = game.peels.filter((peel) => {
    for (const kart of game.karts) {
      if (kart.finished) continue;
      if (kart === peel.owner && peel.grace > 0) continue;
      if (Math.hypot(kart.x - peel.x, kart.y - peel.y) < 27) {
        if (kart.star > 0) return false; // steamrollers straight through
        applySpin(kart, peel.owner.name + "'s peel");
        return false;
      }
    }
    return true;
  });

  // Homing orbs.
  game.orbs = game.orbs.filter((orb) => {
    orb.life -= dt;
    orb.grace = Math.max(0, orb.grace - dt);
    if (orb.life <= 0) { burst(orb.x, orb.y, 10, '#c77dff', 120); return false; }
    if (orb.target && !orb.target.finished) {
      const tx = orb.target.x + orb.target.vx * 0.22;
      const ty = orb.target.y + orb.target.vy * 0.22;
      const desired = Math.atan2(ty - orb.y, tx - orb.x);
      const current = Math.atan2(orb.vy, orb.vx);
      const turn = Math.max(-3.4 * dt, Math.min(3.4 * dt, angleLerpDelta(current, desired)));
      const a = current + turn;
      const sp = Math.min(640, Math.hypot(orb.vx, orb.vy) + 260 * dt);
      orb.vx = Math.cos(a) * sp; orb.vy = Math.sin(a) * sp;
    }
    orb.x += orb.vx * dt; orb.y += orb.vy * dt;
    game.particles.push({
      x: orb.x, y: orb.y, vx: (rng() - 0.5) * 36, vy: (rng() - 0.5) * 36,
      life: 0.4, max: 0.4, size: 4.6, color: 'rgba(199,125,255,0.8)', grav: 0, shape: 'dot',
    });
    for (const kart of game.karts) {
      if (kart.finished) continue;
      if (kart === orb.owner && orb.grace > 0) continue;
      if (Math.hypot(kart.x - orb.x, kart.y - orb.y) < 32) {
        burst(orb.x, orb.y, 20, '#c77dff', 210);
        if (kart.star <= 0) applySpin(kart, orb.owner.name + "'s orb");
        return false;
      }
    }
    return true;
  });

  // Player finished: celebrate briefly, then show results.
  if (game.finishDelay > 0) {
    game.finishDelay -= dt;
    if (rng() < 0.3) confetti(player().x, player().y, 14);
    if (game.finishDelay <= 0) {
      game.results = standings().map((kart) => ({
        kart,
        time: kart.finished
          ? kart.finishTime
          : game.raceTime + Math.max(0, (TOTAL_LAPS * game.track.length - kart.progress)) / 330,
        projected: !kart.finished,
      }));
      game.screen = 'results';
      sound.engine(0, false, false);
    }
  }

  const p = player();
  sound.engine(Math.abs(p.speed || 0) / BASE_MAX_SPEED, p.boost > 0, game.screen === 'race');
}

function updateCountdown(dt) {
  game.countT -= dt;
  const n = Math.ceil(game.countT - 0.4);
  if (n !== game.lastCount && n >= 0 && n <= 3) {
    game.lastCount = n;
    sound.countBeep(n === 0);
  }
  // Revving on the grid: exhaust puffs while the throttle is held.
  const input = readPlayerInput();
  if (input.throttle > 0) {
    const p = player();
    const fx = Math.cos(p.angle), fy = Math.sin(p.angle);
    game.particles.push({
      x: p.x - fx * 26, y: p.y - fy * 26,
      vx: -fx * 120 + (rng() - 0.5) * 50, vy: -fy * 120 + (rng() - 0.5) * 50,
      life: 0.4, max: 0.4, size: 6, color: 'rgba(220,225,235,0.55)', grav: 0, shape: 'smoke',
    });
  }
  sound.engine(input.throttle > 0 ? 0.42 : 0.12, false, true);
  if (game.countT <= 0) {
    game.screen = 'race';
    game.raceTime = 0;
    showBanner('GO!', '', '#06d6a0', 1.1);
  }
}

// ------------------------------------------------------------------ drawing

const FONT = '"Trebuchet MS", Verdana, system-ui, sans-serif';

function panel(x, y, w, h, radius = 14) {
  const theme = game.track.def.theme;
  ctx.fillStyle = theme.panel;
  rr(ctx, x, y, w, h, radius); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.4;
  rr(ctx, x, y, w, h, radius); ctx.stroke();
}

function text(str, x, y, size, color = '#fff7e6', align = 'left', weight = 800) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function drawWorld() {
  const theme = game.track.def.theme;
  const cam = game.camera;
  ctx.fillStyle = theme.sky;
  ctx.fillRect(0, 0, W, H);

  const shakeX = game.shake > 0 ? (rng() - 0.5) * 14 * game.shake : 0;
  const shakeY = game.shake > 0 ? (rng() - 0.5) * 14 * game.shake : 0;
  ctx.save();
  ctx.translate(W / 2 + shakeX, H / 2 + shakeY);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  // Blit only the visible slice of the baked circuit.
  const vw = W / cam.zoom, vh = H / cam.zoom;
  const vx = cam.x - vw / 2, vy = cam.y - vh / 2;
  const { canvas: baked, offsetX, offsetY } = game.baked;
  const sx = Math.max(0, vx - offsetX), sy = Math.max(0, vy - offsetY);
  const sw = Math.min(baked.width - sx, vw + (vx - offsetX - sx));
  const sh = Math.min(baked.height - sy, vh + (vy - offsetY - sy));
  if (sw > 0 && sh > 0) {
    ctx.drawImage(baked, sx, sy, sw, sh, sx + offsetX, sy + offsetY, sw, sh);
  }

  // Skid marks under everything dynamic.
  ctx.strokeStyle = 'rgba(18,18,24,0.5)';
  ctx.lineWidth = 5.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const s of game.skids) {
    ctx.globalAlpha = Math.min(0.85, s.life / 3);
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  for (const peel of game.peels) drawPeel(ctx, peel);
  for (const box of game.boxes) if (box.active) drawItemBox(ctx, box, game.time);

  // Karts: rivals first, player last so you are never hidden in a pile-up.
  const order = [...game.karts].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const kart of order) drawKart(ctx, kart, game.time);
  for (const orb of game.orbs) drawOrb(ctx, orb, game.time);

  // Name plates + player marker.
  for (const kart of game.karts) {
    if (kart.isPlayer) {
      const bounce = Math.sin(game.time * 5) * 4;
      ctx.fillStyle = '#ffe45e';
      ctx.strokeStyle = 'rgba(60,40,0,0.7)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(kart.x, kart.y - 40 + bounce);
      ctx.lineTo(kart.x - 10, kart.y - 56 + bounce);
      ctx.lineTo(kart.x + 10, kart.y - 56 + bounce);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      text('YOU', kart.x, kart.y - 68 + bounce, 13, '#ffe45e', 'center', 900);
    } else {
      ctx.font = `800 12.5px ${FONT}`;
      const w = ctx.measureText(kart.name).width + 14;
      ctx.fillStyle = 'rgba(10,14,34,0.62)';
      rr(ctx, kart.x - w / 2, kart.y - 46, w, 17, 8); ctx.fill();
      ctx.fillStyle = kart.color;
      ctx.beginPath(); ctx.arc(kart.x - w / 2 + 9, kart.y - 37.5, 4, 0, Math.PI * 2); ctx.fill();
      text(kart.name, kart.x + 5, kart.y - 37, 12.5, '#ffffff', 'center', 800);
    }
  }

  // Particles.
  for (const p of game.particles) {
    const a = Math.max(0, Math.min(1, p.life / p.max));
    ctx.globalAlpha = p.shape === 'smoke' ? a * 0.55 : a;
    ctx.fillStyle = p.color;
    if (p.shape === 'rect') {
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    } else {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (p.shape === 'smoke' ? 1 : a * 0.7 + 0.3), 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // Vignette + boost speed streaks.
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(4,6,18,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  const p = player();
  if ((p.boost > 0 || p.star > 0) && game.screen === 'race') {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      const a = rng() * Math.PI * 2;
      const r0 = Math.min(W, H) * (0.36 + rng() * 0.24);
      const len = 34 + rng() * 60;
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0);
      ctx.lineTo(W / 2 + Math.cos(a) * (r0 + len), H / 2 + Math.sin(a) * (r0 + len));
      ctx.stroke();
    }
  }
}

function drawMinimap(x, y, w, h) {
  const track = game.track;
  panel(x, y, w, h, 12);
  const b = track.bounds;
  const pad = 16;
  const scale = Math.min((w - pad * 2) / (b.maxX - b.minX), (h - pad * 2) / (b.maxY - b.minY));
  const ox = x + w / 2 - ((b.minX + b.maxX) / 2) * scale;
  const oy = y + h / 2 - ((b.minY + b.maxY) / 2) * scale;
  const mx = (wx) => ox + wx * scale;
  const my = (wy) => oy + wy * scale;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  track.samples.forEach((s, i) => { if (i === 0) ctx.moveTo(mx(s.x), my(s.y)); else ctx.lineTo(mx(s.x), my(s.y)); });
  ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = '#f8ead2';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  // Start tick.
  const st = pointAt(track, 0, 0);
  ctx.fillStyle = '#ffe45e';
  ctx.fillRect(mx(st.x) - 4, my(st.y) - 1.6, 8, 3.2);
  for (const box of game.boxes) {
    if (!box.active) continue;
    ctx.fillStyle = '#ffb347';
    ctx.beginPath(); ctx.arc(mx(box.x), my(box.y), 2.2, 0, Math.PI * 2); ctx.fill();
  }
  for (const kart of game.karts) {
    if (kart.isPlayer) continue;
    ctx.fillStyle = kart.color;
    ctx.beginPath(); ctx.arc(mx(kart.x), my(kart.y), 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1; ctx.stroke();
  }
  const p = player();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(mx(p.x), my(p.y), 5.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = p.color;
  ctx.beginPath(); ctx.arc(mx(p.x), my(p.y), 3.8, 0, Math.PI * 2); ctx.fill();
  text(TRACKS[game.trackIndex].name.toUpperCase(), x + w / 2, y + 13, 10.5, 'rgba(255,247,230,0.75)', 'center', 800);
}

function drawHUD() {
  const theme = game.track.def.theme;
  const p = player();
  const board = standings();
  const myPos = board.indexOf(p) + 1;
  const lap = Math.max(1, Math.min(TOTAL_LAPS, p.crossings || 1));

  // Standings, top-left.
  const sx = 16, sy = 16, sw = 196, rowH = 25;
  panel(sx, sy, sw, rowH * 8 + 14, 12);
  board.forEach((kart, i) => {
    const ry = sy + 7 + i * rowH;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,209,102,0.22)';
      rr(ctx, sx + 5, ry, sw - 10, rowH - 2, 7); ctx.fill();
    }
    text(String(i + 1), sx + 18, ry + rowH / 2 - 1, 14, i === 0 ? '#ffe45e' : 'rgba(255,247,230,0.8)', 'center', 900);
    ctx.fillStyle = kart.color;
    rr(ctx, sx + 30, ry + 5, 15, 13, 3.5); ctx.fill();
    text(kart.name, sx + 52, ry + rowH / 2 - 1, 13.5, kart.isPlayer ? '#ffe45e' : '#ffffff', 'left', kart.isPlayer ? 900 : 700);
    let gap = '';
    if (kart.finished) gap = 'FIN';
    else if (i > 0) gap = `-${Math.round((board[0].progress - kart.progress) / 26)}m`;
    if (gap) text(gap, sx + sw - 12, ry + rowH / 2 - 1, 11.5, 'rgba(255,247,230,0.65)', 'right', 700);
    if (kart.item || kart.itemRoll > 0) {
      ctx.fillStyle = theme.accent;
      ctx.beginPath(); ctx.arc(sx + sw - 52, ry + rowH / 2 - 1, 3.4, 0, Math.PI * 2); ctx.fill();
    }
  });

  // Lap + clocks, top-right.
  const lx = W - 216, ly = 16;
  panel(lx, ly, 200, 96, 12);
  text(`LAP ${lap}/${TOTAL_LAPS}`, lx + 100, ly + 27, 30, lap === TOTAL_LAPS ? '#ff8fa3' : '#ffffff', 'center', 900);
  text(formatTime(game.raceTime), lx + 100, ly + 58, 19, theme.accent, 'center', 800);
  const lapInfo = p.bestLap
    ? `Best ${formatTime(p.bestLap)}`
    : p.lastLap ? `Last ${formatTime(p.lastLap)}` : 'Best --:--.--';
  text(lapInfo, lx + 100, ly + 81, 12.5, 'rgba(255,247,230,0.7)', 'center', 700);

  // Big position, bottom-left above the minimap.
  const posY = H - 178;
  ctx.fillStyle = 'rgba(10,14,34,0.55)';
  rr(ctx, 12, posY - 40, 168, 92, 14); ctx.fill();
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 10;
  text(ordinal(myPos), 24, posY, 58, myPos === 1 ? '#ffe45e' : '#ffffff', 'left', 900);
  ctx.restore();
  text(`of 8 · ${DIFFICULTIES[game.difficulty].name}`, 26, posY + 36, 13, 'rgba(255,247,230,0.85)', 'left', 700);
  drawMinimap(16, H - 128, 202, 112);

  // Item slot + speedometer, bottom-right.
  const slotX = W - 238, slotY = H - 128;
  panel(slotX, slotY, 92, 112, 14);
  const shown = p.itemRoll > 0 ? p.rollType : p.item;
  if (shown) {
    const def = ITEM_DEFS[shown];
    ctx.save();
    if (p.itemRoll > 0) ctx.globalAlpha = 0.55 + Math.sin(game.time * 26) * 0.35;
    const glow = ctx.createRadialGradient(slotX + 46, slotY + 42, 4, slotX + 46, slotY + 42, 42);
    glow.addColorStop(0, def.color + '88');
    glow.addColorStop(1, def.color + '00');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(slotX + 46, slotY + 42, 42, 0, Math.PI * 2); ctx.fill();
    drawItemIcon(ctx, shown, slotX + 46, slotY + 42, 56);
    ctx.restore();
    text(p.itemRoll > 0 ? '···' : def.name, slotX + 46, slotY + 82, 12, '#ffffff', 'center', 800);
    text(p.itemRoll > 0 ? 'ROLLING' : 'SPACE to use', slotX + 46, slotY + 99, 10, 'rgba(255,247,230,0.65)', 'center', 700);
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 2;
    rr(ctx, slotX + 18, slotY + 14, 56, 56, 12); ctx.stroke();
    ctx.setLineDash([]);
    text('ITEM', slotX + 46, slotY + 42, 13, 'rgba(255,247,230,0.5)', 'center', 900);
    text('grab a box!', slotX + 46, slotY + 88, 11, 'rgba(255,247,230,0.6)', 'center', 700);
  }
  if (p.shield) text('SHIELD UP', slotX + 46, slotY - 14, 12, '#7fe3ff', 'center', 900);
  if (p.star > 0) text(`STARFIRE ${p.star.toFixed(1)}s`, slotX + 46, slotY - 14, 12, '#ffe45e', 'center', 900);

  const gx = W - 82, gy = H - 72, gr = 58;
  panel(gx - 68, gy - 68, 136, 124, 14);
  const ratio = Math.min(1.18, Math.abs(p.speed || 0) / BASE_MAX_SPEED);
  const a0 = Math.PI * 0.78, a1 = Math.PI * 2.22;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 10;
  ctx.beginPath(); ctx.arc(gx, gy, gr - 12, a0, a1); ctx.stroke();
  ctx.strokeStyle = p.boost > 0 || p.star > 0 ? '#ff9e2c' : theme.accent;
  ctx.beginPath(); ctx.arc(gx, gy, gr - 12, a0, a0 + (a1 - a0) * Math.min(1, ratio)); ctx.stroke();
  // Drift charge ring.
  if (p.driftCharge > 0.05) {
    ctx.strokeStyle = p.driftCharge > 1.35 ? '#ff9e2c' : p.driftCharge > 0.62 ? '#4cc9f0' : 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(gx, gy, gr - 26, a0, a0 + (a1 - a0) * Math.min(1, p.driftCharge / 1.6));
    ctx.stroke();
  }
  const kmh = Math.round(Math.abs(p.speed || 0) * 0.31);
  text(String(kmh), gx, gy + 2, 34, '#ffffff', 'center', 900);
  text('km/h', gx, gy + 26, 12, 'rgba(255,247,230,0.7)', 'center', 700);
  if (p.drifting && p.driftCharge > 0.62) {
    text('RELEASE SHIFT!', gx, gy - 52, 12.5, p.driftCharge > 1.35 ? '#ff9e2c' : '#4cc9f0', 'center', 900);
  } else if (p.offroad && Math.abs(p.speed || 0) > 90) {
    text('OFF-ROAD!', gx, gy - 52, 12.5, '#ffb703', 'center', 900);
  }

  // Wrong-way warning.
  if (p.wrongWay > 0.65 && Math.sin(game.time * 9) > -0.2) {
    ctx.fillStyle = 'rgba(180,20,40,0.88)';
    rr(ctx, W / 2 - 130, 108, 260, 46, 12); ctx.fill();
    text('WRONG WAY!', W / 2, 132, 26, '#ffffff', 'center', 900);
  }

  // Banner.
  if (game.banner) {
    const b = game.banner;
    const inT = Math.min(1, b.t / 0.22);
    const outT = Math.min(1, (b.dur - b.t) / 0.3);
    const alpha = Math.min(inT, outT);
    const scale = 0.8 + inT * 0.2;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(W / 2, 64);
    ctx.scale(scale, scale);
    ctx.font = `900 40px ${FONT}`;
    const tw = Math.max(ctx.measureText(b.text).width, b.sub ? ctx.measureText(b.sub).width * 0.62 : 0) + 64;
    ctx.fillStyle = 'rgba(10,14,34,0.78)';
    rr(ctx, -tw / 2, -34, tw, b.sub ? 84 : 62, 16); ctx.fill();
    ctx.strokeStyle = b.color; ctx.lineWidth = 2.4;
    rr(ctx, -tw / 2, -34, tw, b.sub ? 84 : 62, 16); ctx.stroke();
    text(b.text, 0, b.sub ? -8 : 0, 40, b.color, 'center', 900);
    if (b.sub) text(b.sub, 0, 27, 16.5, '#fff7e6', 'center', 700);
    ctx.restore();
  }
}

function drawCountdown() {
  const n = Math.ceil(game.countT - 0.4);
  const label = n > 0 ? String(n) : 'GO!';
  const frac = 1 - ((game.countT - 0.4) % 1);
  ctx.save();
  ctx.translate(W / 2, H * 0.24);
  ctx.fillStyle = 'rgba(10,14,34,0.72)';
  ctx.beginPath(); ctx.arc(0, 0, 74, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = n > 0 ? '#ffd166' : '#06d6a0';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, 0, 74, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
  ctx.stroke();
  text(label, 0, 2, n > 0 ? 72 : 52, n > 0 ? '#ffffff' : '#06d6a0', 'center', 900);
  ctx.restore();
  ctx.fillStyle = 'rgba(10,14,34,0.72)';
  rr(ctx, W / 2 - 252, H * 0.24 + 88, 504, 62, 14); ctx.fill();
  text(`${TRACKS[game.trackIndex].name} · ${DIFFICULTIES[game.difficulty].name} · 3 laps`,
    W / 2, H * 0.24 + 108, 19, '#fff7e6', 'center', 800);
  text('Hold W to rev · SHIFT drift · SPACE item', W / 2, H * 0.24 + 134, 15, 'rgba(255,247,230,0.85)', 'center', 700);
}

// ------------------------------------------------------------------- menus

const miniTracks = TRACKS.map((def) => buildTrack(def));

function button(x, y, w, h, label, action, { fill = '#ff7b33', size = 19, color = '#241432' } = {}) {
  const hover = game.mouse.x >= x && game.mouse.x <= x + w && game.mouse.y >= y && game.mouse.y <= y + h;
  ctx.fillStyle = hover ? '#ffb347' : fill;
  rr(ctx, x, y, w, h, 13); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1.6;
  rr(ctx, x, y, w, h, 13); ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, size, color, 'center', 900);
  game.buttons.push({ x, y, w, h, action });
  return hover;
}

function drawTitle() {
  const theme = game.track.def.theme;
  ctx.fillStyle = theme.sky;
  ctx.fillRect(0, 0, W, H);
  // Whole circuit as the backdrop, karts waiting on the grid.
  const b = game.track.bounds;
  const bw = b.maxX - b.minX, bh = b.maxY - b.minY;
  const scale = Math.max(W / bw, H / bh) * 1.04;
  const dw = bw * scale, dh = bh * scale;
  ctx.drawImage(game.baked.canvas, (W - dw) / 2 + W * 0.13, (H - dh) / 2, dw, dh);
  const shade = ctx.createLinearGradient(0, 0, W, 0);
  shade.addColorStop(0, 'rgba(6,8,24,0.94)');
  shade.addColorStop(0.52, 'rgba(6,8,24,0.72)');
  shade.addColorStop(1, 'rgba(6,8,24,0.18)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  const px = 54;
  let y = 64;
  text('★ FESTIVAL KARTING ★', px, y, 15, theme.accent, 'left', 900);
  y += 52;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4;
  text('LANTERN LOOP', px, y, 66, '#ffffff', 'left', 900);
  y += 62;
  text('GRAND PRIX', px, y, 66, theme.accent, 'left', 900);
  ctx.restore();
  y += 40;
  text('8 karts · 3 laps · drift boosts · homing orbs · one checker flag', px, y, 16.5, 'rgba(255,247,230,0.92)', 'left', 700);
  y += 34;

  // Track cards with real mini-maps of each circuit.
  TRACKS.forEach((def, i) => {
    const cw = 252, ch = 128;
    const cx = px + i * (cw + 18), cy = y;
    const selected = game.trackIndex === i;
    ctx.fillStyle = selected ? 'rgba(255,179,71,0.2)' : 'rgba(10,14,34,0.72)';
    rr(ctx, cx, cy, cw, ch, 14); ctx.fill();
    ctx.strokeStyle = selected ? theme.accent : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = selected ? 3 : 1.5;
    rr(ctx, cx, cy, cw, ch, 14); ctx.stroke();
    const mini = miniTracks[i];
    const mb = mini.bounds;
    const ms = Math.min((cw - 30) / (mb.maxX - mb.minX), 66 / (mb.maxY - mb.minY));
    const mox = cx + cw / 2 - ((mb.minX + mb.maxX) / 2) * ms;
    const moy = cy + 40 - ((mb.minY + mb.maxY) / 2) * ms;
    ctx.strokeStyle = def.theme.kerbA;
    ctx.lineWidth = 6; ctx.lineJoin = 'round';
    ctx.beginPath();
    mini.samples.forEach((s, k) => {
      const X = mox + s.x * ms, Y = moy + s.y * ms;
      if (k === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
    });
    ctx.closePath(); ctx.stroke();
    ctx.strokeStyle = '#f8ead2'; ctx.lineWidth = 2.2; ctx.stroke();
    text(`${i + 1} · ${def.name}`, cx + cw / 2, cy + 92, 18, '#ffffff', 'center', 900);
    text(def.sub, cx + cw / 2, cy + 113, 12.5, 'rgba(255,247,230,0.75)', 'center', 700);
    game.buttons.push({
      x: cx, y: cy, w: cw, h: ch,
      action: () => { if (game.trackIndex !== i) { loadTrack(i); setupRace(); } },
    });
  });
  y += 128 + 22;

  // Difficulty pills.
  text('RIVALS', px, y + 17, 13, 'rgba(255,247,230,0.75)', 'left', 900);
  DIFFICULTIES.forEach((diff, i) => {
    const bx = px + 76 + i * 132;
    const selected = game.difficulty === i;
    button(bx, y, 120, 38, diff.name, () => { game.difficulty = i; }, {
      fill: selected ? theme.accent : 'rgba(30,38,66,0.9)',
      color: selected ? '#241432' : '#fff7e6', size: 16,
    });
  });
  y += 60;
  button(px, y, 522, 60, 'START RACE  ▶', () => startCountdown(), { size: 25 });
  y += 84;

  // Controls + item legend.
  panel(px - 8, y - 14, 538, 118, 14);
  const lines = [
    ['W A S D / ←↑↓→', 'drive & steer'],
    ['SHIFT (hold in corners)', 'drift — release for a boost'],
    ['SPACE / E', 'use item'],
    ['Mouse', 'menus · hold to drive, lean to steer'],
    ['P pause · R restart · M mute', ''],
  ];
  lines.forEach(([key, what], i) => {
    text(key, px + 12, y + 8 + i * 21, 14.5, theme.accent, 'left', 800);
    text(what, px + 252, y + 8 + i * 21, 14.5, 'rgba(255,247,230,0.9)', 'left', 600);
  });
  // Item icons row along the bottom.
  const itemTypes = Object.keys(ITEM_DEFS);
  itemTypes.forEach((type, i) => {
    const ix = px + 34 + i * 104;
    const iy = H - 44;
    drawItemIcon(ctx, type, ix, iy - 8, 40);
    text(ITEM_DEFS[type].name, ix, iy + 22, 11, 'rgba(255,247,230,0.85)', 'center', 700);
  });
  // Racer chips, right side.
  text('THE GRID', W - 54, 64, 14, 'rgba(255,247,230,0.85)', 'right', 900);
  RACER_DEFS.forEach((def, i) => {
    const ry = 92 + i * 34;
    ctx.fillStyle = 'rgba(10,14,34,0.66)';
    rr(ctx, W - 196, ry, 142, 28, 9); ctx.fill();
    ctx.fillStyle = def.color;
    rr(ctx, W - 188, ry + 6, 18, 16, 4); ctx.fill();
    text(def.name, W - 162, ry + 15, 14.5, def.name === 'You' ? '#ffe45e' : '#ffffff', 'left', 800);
    text(`#${i + 1}`, W - 66, ry + 15, 12.5, 'rgba(255,247,230,0.65)', 'right', 700);
  });
}

function drawResultsPanel(x, y, w) {
  const rows = game.results.length ? game.results : standings().map((kart) => ({ kart, time: kart.finishTime, projected: !kart.finished }));
  const rowH = 40;
  const h = 92 + rowH * 8 + 16;
  panel(x, y, w, h, 18);
  const winner = rows[0].kart;
  text(winner.isPlayer ? 'YOU WIN!' : `${winner.name.toUpperCase()} WINS`, x + w / 2, y + 36, 34, '#ffe45e', 'center', 900);
  text(`${TRACKS[game.trackIndex].name} · ${DIFFICULTIES[game.difficulty].name} · 3 laps`, x + w / 2, y + 66, 14.5, 'rgba(255,247,230,0.8)', 'center', 700);
  rows.forEach((row, i) => {
    const ry = y + 88 + i * rowH;
    if (row.kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,209,102,0.24)';
      rr(ctx, x + 12, ry, w - 24, rowH - 5, 10); ctx.fill();
    }
    text(ordinal(i + 1), x + 52, ry + rowH / 2 - 2, 19, i === 0 ? '#ffe45e' : '#ffffff', 'center', 900);
    ctx.fillStyle = row.kart.color;
    rr(ctx, x + 84, ry + 8, 26, 19, 5); ctx.fill();
    text(row.kart.name, x + 122, ry + rowH / 2 - 2, 18, row.kart.isPlayer ? '#ffe45e' : '#ffffff', 'left', row.kart.isPlayer ? 900 : 700);
    if (i === 0) drawItemIcon(ctx, 'star', x + w - 148, ry + rowH / 2 - 2, 30);
    // Gap to the winner, in its own column left of the absolute time.
    if (i > 0 && row.time && rows[0].time) {
      const gap = formatGap(row.time - rows[0].time, row.projected);
      if (gap) text(gap, x + w - 118, ry + rowH / 2 - 2, 15.5, 'rgba(255,209,102,0.92)', 'right', 800);
    }
    const label = row.projected && row.time ? `~${formatTime(row.time)}` : formatTime(row.time);
    text(label, x + w - 26, ry + rowH / 2 - 2, 17, 'rgba(255,247,230,0.92)', 'right', 800);
  });
  return h;
}

function drawResults() {
  drawWorld();
  ctx.fillStyle = 'rgba(5,7,20,0.45)';
  ctx.fillRect(0, 0, W, H);
  const w = 520;
  const h = drawResultsPanel(W / 2 - w / 2, Math.max(36, H / 2 - 300), w);
  const by = Math.max(36, H / 2 - 300) + h + 18;
  button(W / 2 - w / 2, by, 252, 54, 'RACE AGAIN (R)', () => startCountdown(), { size: 18 });
  button(W / 2 + 8, by, 252, 54, 'CHANGE TRACK', () => toTitle(), { fill: 'rgba(30,38,66,0.95)', color: '#fff7e6', size: 18 });
}

function drawPause() {
  drawWorld();
  drawHUD();
  ctx.fillStyle = 'rgba(5,7,20,0.55)';
  ctx.fillRect(0, 0, W, H);
  const w = 420, x = W / 2 - w / 2, y = H / 2 - 210;
  panel(x, y, w, 420, 18);
  text('PAUSED', W / 2, y + 48, 40, '#ffffff', 'center', 900);
  text(`${TRACKS[game.trackIndex].name} · lap ${Math.max(1, Math.min(3, player().crossings || 1))} of 3`, W / 2, y + 86, 15, 'rgba(255,247,230,0.8)', 'center', 700);
  button(x + 50, y + 116, w - 100, 52, 'RESUME (P)', () => { game.screen = game.countT > 0 ? 'countdown' : 'race'; }, { size: 19 });
  button(x + 50, y + 182, w - 100, 52, 'RESTART (R)', () => startCountdown(), { fill: 'rgba(30,38,66,0.95)', color: '#fff7e6', size: 19 });
  button(x + 50, y + 248, w - 100, 52, 'QUIT TO TITLE (Q)', () => toTitle(), { fill: 'rgba(30,38,66,0.95)', color: '#fff7e6', size: 19 });
  text('WASD drive · SHIFT drift · SPACE item', W / 2, y + 340, 14.5, 'rgba(255,247,230,0.85)', 'center', 700);
  text('Grab item boxes, drift for boosts, cross first!', W / 2, y + 366, 14.5, 'rgba(255,247,230,0.7)', 'center', 600);
}

// -------------------------------------------------------- screenshot scenes
// Deterministic staged scenes for the dossier screenshots. Each one is a
// real render of the game's own code with the race state posed: grid,
// mid-race pack, item moment, and the finish.

function poseKart(kart, s, lateral, crossings, speed) {
  placeKart(kart, s, lateral, crossings);
  kart.vx = Math.cos(kart.angle) * speed;
  kart.vy = Math.sin(kart.angle) * speed;
  kart.speed = speed;
}

function setupShot(name) {
  loadTrack(0);
  game.difficulty = 1;
  setupRace();
  const L = game.track.length;
  const p = player();
  if (name === 'grid') {
    game.screen = 'countdown';
    game.countT = 3.0;
    game.raceTime = 0;
    for (const kart of game.karts) kart.speed = 0;
    const c = pointAt(game.track, -120, 0);
    game.camera = { x: c.x, y: c.y - 78, zoom: 0.82 };
  } else if (name === 'race') {
    game.screen = 'race';
    game.raceTime = 38.42;
    const base = L * 0.32 - 330; // pack charging the second item row
    poseKart(game.karts[1], base + 168, -34, 2, 412);   // Miso leads
    poseKart(game.karts[3], base + 82, 38, 2, 405);     // Juniper
    poseKart(p, base, -30, 2, 428);                     // player 3rd, drifting
    p.angle += 0.34;
    p.drifting = true; p.driftCharge = 1.5; p.steerVis = 1;
    p.item = 'boost';
    p.lastLap = 17.83; p.bestLap = 17.83;
    poseKart(game.karts[2], base - 96, 44, 2, 398);
    poseKart(game.karts[5], base - 188, -52, 2, 390);
    poseKart(game.karts[4], base - 286, 18, 2, 384);
    poseKart(game.karts[6], base - 392, -24, 2, 376);
    poseKart(game.karts[7], base - 505, 40, 2, 368);
    game.karts[2].shield = true;
    const peelP = pointAt(game.track, base + 240, 52);
    game.peels.push({ x: peelP.x, y: peelP.y, angle: 0.7, owner: game.karts[1], grace: 0 });
    // Pre-laid skid marks through the corner.
    for (let d = 0; d < 260; d += 16) {
      const a = pointAt(game.track, base - d, -30 + d * 0.05);
      const b = pointAt(game.track, base - d - 16, -30 + (d + 16) * 0.05);
      game.skids.push({ x1: a.x - 13, y1: a.y, x2: b.x - 13, y2: b.y, life: 7 });
      game.skids.push({ x1: a.x + 13, y1: a.y, x2: b.x + 13, y2: b.y, life: 7 });
    }
    const c = pointAt(game.track, base + 60, 0);
    game.camera = { x: c.x, y: c.y, zoom: 0.94 };
  } else if (name === 'items') {
    game.screen = 'race';
    game.raceTime = 51.07;
    const base = L * 0.55 - 300; // final lap, item row dead ahead
    poseKart(game.karts[4], base + 210, -26, 3, 420);   // Cosmo leads, shielded
    game.karts[4].shield = true;
    poseKart(p, base, 24, 3, 545);                      // player 2nd on Starfire
    p.star = 4.2; p.boost = 1.0;
    p.lastLap = 17.41; p.bestLap = 17.05;
    poseKart(game.karts[1], base - 130, -48, 3, 408);
    game.karts[1].item = 'orb';
    poseKart(game.karts[6], base - 238, 36, 3, 396);
    poseKart(game.karts[2], base - 352, -18, 3, 388);
    poseKart(game.karts[3], base - 470, 48, 3, 380);
    poseKart(game.karts[5], base - 590, -40, 3, 372);
    poseKart(game.karts[7], base - 715, 12, 3, 364);
    // A homing orb mid-flight between player and leader.
    const orbP = pointAt(game.track, base + 118, -4);
    game.orbs.push({
      x: orbP.x, y: orbP.y,
      vx: Math.cos(orbP.angle) * 600, vy: Math.sin(orbP.angle) * 600,
      target: game.karts[4], owner: p, life: 5, grace: 0,
    });
    for (let d = 0; d < 150; d += 13) {
      const t = pointAt(game.track, base + 118 - d, -4 + d * 0.06);
      game.particles.push({
        x: t.x, y: t.y, vx: 0, vy: 0, life: 0.5, max: 0.5,
        size: 5.5 - d * 0.02, color: 'rgba(199,125,255,0.85)', grav: 0, shape: 'dot',
      });
    }
    const peelP = pointAt(game.track, base + 330, -58);
    game.peels.push({ x: peelP.x, y: peelP.y, angle: 2.1, owner: game.karts[4], grace: 0 });
    showBanner('STARFIRE!', 'Final lap — hunt them down', '#ffe45e', 99);
    game.banner.t = 0.6;
    const c = pointAt(game.track, base + 90, 0);
    game.camera = { x: c.x, y: c.y, zoom: 0.94 };
  } else if (name === 'finish') {
    game.screen = 'race';
    game.raceTime = 52.36;
    poseKart(p, 118, -18, 4, 452);
    p.finished = true; p.finishTime = 52.36;
    p.bestLap = 17.05; p.lastLap = 17.22;
    p.boost = 0.8;
    poseKart(game.karts[4], -150, 34, 3, 430);
    poseKart(game.karts[1], -292, -44, 3, 418);
    poseKart(game.karts[3], -438, 22, 3, 406);
    poseKart(game.karts[2], -586, -30, 3, 394);
    poseKart(game.karts[6], -742, 44, 3, 384);
    poseKart(game.karts[5], -905, -16, 3, 374);
    poseKart(game.karts[7], -1075, 30, 3, 362);
    game.results = standings().map((kart, i) => ({
      kart,
      time: kart.finished ? kart.finishTime : 52.36 + (i * 1.37 + 0.84),
      projected: !kart.finished,
    }));
    showBanner('FINISH — 1ST PLACE!', 'Lantern Loop champion!', '#ffe45e', 99);
    game.banner.t = 0.6;
    confetti(p.x, p.y, 170);
    const c = pointAt(game.track, -60, 0);
    game.camera = { x: c.x + 150, y: c.y, zoom: 0.88 };
  }
}

function shotAmbient(dt) {
  // Keep staged scenes alive: confetti falls, drift sparks fly, star
  // trail shimmers — while the karts themselves hold their pose.
  const p = player();
  if (SHOT === 'finish' && rng() < 0.55) confetti(p.x, p.y, 10);
  if (SHOT === 'race') {
    const fx = Math.cos(p.angle), fy = Math.sin(p.angle);
    for (let i = 0; i < 3; i++) {
      game.particles.push({
        x: p.x - fx * 24 + (rng() - 0.5) * 18, y: p.y - fy * 24 + (rng() - 0.5) * 18,
        vx: -fx * 150 + (rng() - 0.5) * 170, vy: -fy * 150 + (rng() - 0.5) * 170,
        life: 0.34, max: 0.34, size: 3.6, color: '#ff9e2c', grav: 0, shape: 'dot',
      });
      game.particles.push({
        x: p.x - fx * 22 + (rng() - 0.5) * 20, y: p.y - fy * 22 + (rng() - 0.5) * 20,
        vx: -p.vx * 0.1, vy: -p.vy * 0.1,
        life: 0.5, max: 0.5, size: 5.5 + rng() * 4,
        color: 'rgba(235,238,245,0.5)', grav: 0, shape: 'smoke',
      });
    }
  }
  if (SHOT === 'items') {
    for (let i = 0; i < 3; i++) {
      game.particles.push({
        x: p.x + (rng() - 0.5) * 34, y: p.y + (rng() - 0.5) * 34,
        vx: -p.vx * 0.22, vy: -p.vy * 0.22,
        life: 0.45, max: 0.45, size: 4.6,
        color: `hsl(${(game.time * 340 + rng() * 90) % 360},95%,68%)`, grav: 0, shape: 'dot',
      });
    }
    const orb = game.orbs[0];
    if (orb) {
      game.particles.push({
        x: orb.x + (rng() - 0.5) * 14, y: orb.y + (rng() - 0.5) * 14,
        vx: 0, vy: 0, life: 0.4, max: 0.4, size: 4.6,
        color: 'rgba(199,125,255,0.8)', grav: 0, shape: 'dot',
      });
    }
  }
  void dt;
}

// ---------------------------------------------------------------- autotest

function runAutotest() {
  const results = [];
  const check = (name, ok) => results.push({ name, ok: !!ok });
  for (const def of TRACKS) {
    const t = buildTrack(def);
    check(`${def.name}: lap length ${Math.round(t.length)} units`, t.length > 3500);
    const a = pointAt(t, -40, 0), b = pointAt(t, t.length - 40, 0);
    check(`${def.name}: pointAt wraps`, Math.hypot(a.x - b.x, a.y - b.y) < 2);
    const mid = pointAt(t, t.length * 0.4, 30);
    const idx = nearestIndex(t, mid.x, mid.y, -1);
    check(`${def.name}: nearest sample sane`, Math.hypot(t.samples[idx].x - mid.x, t.samples[idx].y - mid.y) < 60);
  }
  check('item tables sum to 100', ITEM_TABLE.every((t) => Object.values(t).reduce((s, v) => s + v, 0) === 100));
  check('ordinal places', ordinal(1) === '1st' && ordinal(2) === '2nd' && ordinal(3) === '3rd' && ordinal(8) === '8th');
  check('results gap formatting', formatGap(0) === '+0.00' && formatGap(1.374) === '+1.37' && formatGap(2.2, true) === '~+2.20' && formatGap(-0.5) === '+0.00' && formatGap(NaN) === '');

  // Lap crossing: drive over the line and confirm the counter advances.
  loadTrack(0);
  setupRace();
  game.screen = 'race';
  const probe = game.karts[1];
  placeKart(probe, -46, 0, 0);
  probe.vx = Math.cos(probe.angle) * 420;
  probe.vy = Math.sin(probe.angle) * 420;
  for (let i = 0; i < 40; i++) stepKart(probe, { throttle: 1, steer: 0, drift: false }, 1 / 60);
  check('crossing the line starts lap 1', probe.crossings === 1 && probe.progress > 0);

  // Items: boost applies, shield blocks a spin, star ignores it.
  const p = player();
  p.item = 'boost'; useItem(p);
  check('ember boost applies', p.boost > 0);
  p.shield = true; applySpin(p, 'test');
  check('shield blocks one spin', p.spin === 0 && !p.shield);
  applySpin(p, 'test');
  check('unshielded kart spins', p.spin > 0);
  p.spin = 0; p.star = 3; applySpin(p, 'test');
  check('starfire ignores spins', p.spin === 0);
  p.star = 0;

  // Full AI simulation: 25 seconds of racing must move the pack most of a
  // lap with no NaNs and no kart leaving the world.
  setupRace();
  game.screen = 'race';
  for (let i = 0; i < 60 * 25; i++) updateRace(1 / 60);
  const leader = standings()[0];
  check(`AI pack races (${Math.round(leader.progress)} units in 25s)`, leader.progress > game.track.length * 0.75);
  check('no NaN positions', game.karts.every((k) => Number.isFinite(k.x) && Number.isFinite(k.y)));
  check('karts stay near the circuit', game.karts.every((k) => Math.abs(k.lateral) < game.track.half + 420));
  const allOk = results.every((r) => r.ok);
  document.title = allOk ? 'AUTOTEST PASS' : 'AUTOTEST FAIL';
  announce(`Autotest ${allOk ? 'passed' : 'failed'}: ${results.filter((r) => r.ok).length}/${results.length}`);
  return results;
}

// -------------------------------------------------------------------- loop

let autotestResults = null;
loadTrack(0);
if (SHOT) {
  setupShot(SHOT);
} else if (AUTOTEST) {
  autotestResults = runAutotest();
  toTitle();
} else {
  setupRace();
}

let lastTs = performance.now();
function frame(ts) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.033, (ts - lastTs) / 1000 || 0.016);
  lastTs = ts;
  game.time += dt;
  game.buttons = [];
  game.shake = Math.max(0, game.shake - dt * 1.6);
  if (game.banner && !SHOT) {
    game.banner.t += dt;
    if (game.banner.t > game.banner.dur) game.banner = null;
  }

  if (SHOT) {
    clampCamera();
    shotAmbient(dt);
    updateParticles(dt);
    drawWorld();
    drawHUD();
    if (SHOT === 'grid') drawCountdown();
    if (SHOT === 'finish') drawResultsPanel(W - 472, 118, 440);
    return;
  }

  if (game.screen === 'title') {
    updateParticles(dt);
    drawTitle();
  } else if (game.screen === 'countdown') {
    updateCountdown(dt);
    updateParticles(dt);
    followCamera(dt);
    drawWorld();
    drawHUD();
    drawCountdown();
  } else if (game.screen === 'race') {
    updateRace(dt / 2);
    updateRace(dt / 2);
    updateParticles(dt);
    followCamera(dt);
    drawWorld();
    drawHUD();
  } else if (game.screen === 'paused') {
    drawPause();
  } else if (game.screen === 'results') {
    updateParticles(dt);
    if (rng() < 0.12) confetti(player().x, player().y, 8);
    followCamera(dt);
    drawResults();
  }

  if (autotestResults) {
    const w = 560, x = W / 2 - w / 2, y = 90;
    panel(x, y, w, 54 + autotestResults.length * 24, 16);
    const allOk = autotestResults.every((r) => r.ok);
    text(allOk ? 'AUTOTEST PASS' : 'AUTOTEST FAIL', W / 2, y + 30, 24, allOk ? '#06d6a0' : '#ff8fa3', 'center', 900);
    autotestResults.forEach((r, i) => {
      text(r.ok ? '✓' : '✗', x + 34, y + 66 + i * 24, 16, r.ok ? '#06d6a0' : '#ff8fa3', 'center', 900);
      text(r.name, x + 56, y + 66 + i * 24, 15, '#fff7e6', 'left', 600);
    });
  }
}

function clampCamera() {
  const b = game.track.bounds;
  const vw = W / game.camera.zoom, vh = H / game.camera.zoom;
  game.camera.x = vw >= b.maxX - b.minX ? (b.minX + b.maxX) / 2
    : Math.max(b.minX + vw / 2, Math.min(b.maxX - vw / 2, game.camera.x));
  game.camera.y = vh >= b.maxY - b.minY ? (b.minY + b.maxY) / 2
    : Math.max(b.minY + vh / 2, Math.min(b.maxY - vh / 2, game.camera.y));
}

function followCamera(dt) {
  const p = player();
  const tx = p.x + p.vx * 0.34;
  const ty = p.y + p.vy * 0.34;
  const k = 1 - Math.exp(-dt * 3.6);
  game.camera.x += (tx - game.camera.x) * k;
  game.camera.y += (ty - game.camera.y) * k;
  const speedRatio = Math.min(1, Math.abs(p.speed || 0) / BASE_MAX_SPEED);
  const targetZoom = 0.99 - speedRatio * 0.17;
  game.camera.zoom += (targetZoom - game.camera.zoom) * Math.min(1, dt * 2.2);
  clampCamera();
}

requestAnimationFrame(frame);
