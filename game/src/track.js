// Lantern Loop Grand Prix — track definitions and centreline geometry.
// Each circuit is a closed Catmull-Rom spline through hand-placed control
// points. We resample it into evenly spaced centreline samples carrying a
// tangent, a normal, cumulative arc length and a curvature estimate; the
// physics, the AI drivers, the lap counter and the minimap all read from
// those samples, so every system agrees about where the road is.

export const TRACKS = [
  {
    id: 'lantern',
    name: 'Lantern Loop',
    sub: 'Festival night circuit · 3 laps',
    width: 205,
    decorSeed: 1234567,
    // A kidney with a tightening hairpin on the east side and a fast
    // downhill sweep along the south edge.
    points: [
      [0, -640], [520, -580], [880, -320], [800, 40], [1010, 380],
      [660, 650], [190, 560], [-90, 770], [-570, 650], [-920, 310],
      [-730, -90], [-990, -430], [-530, -680],
    ],
    theme: {
      sky: '#0b1026',
      groundA: '#14532d', groundB: '#0c3a2e', groundPatch: '#1b6a3c',
      road: '#3b4257', roadEdge: '#f8ead2', kerbA: '#e4572e', kerbB: '#f8ead2',
      dash: '#ffd98a', water: '#1d6f8e', waterHi: '#7fd4e8',
      tree: '#1e7a46', treeHi: '#35a862', trunk: '#5b3a24',
      accent: '#ffb347', accent2: '#ff6b9d', panel: 'rgba(10,14,34,0.82)',
      decor: 'lantern',
    },
  },
  {
    id: 'dunes',
    name: 'Ember Dunes',
    sub: 'Sunset desert circuit · 3 laps',
    width: 215,
    decorSeed: 7654321,
    // Longer straights and a double-apex west end; kinder to beginners,
    // crueller to anyone who brakes late into the final kink.
    points: [
      [0, -580], [640, -640], [1000, -270], [720, 30], [920, 430],
      [430, 680], [-150, 530], [-430, 760], [-890, 470], [-770, 50],
      [-1040, -310], [-570, -620],
    ],
    theme: {
      sky: '#2b1230',
      groundA: '#c98a4b', groundB: '#a96a35', groundPatch: '#e0a55e',
      road: '#5a4a52', roadEdge: '#fff3dd', kerbA: '#17877b', kerbB: '#fff3dd',
      dash: '#ffe9b8', water: '#2a9d8f', waterHi: '#a7e8dd',
      tree: '#2e7d5b', treeHi: '#43a873', trunk: '#6b4429',
      accent: '#ffd166', accent2: '#ef476f', panel: 'rgba(34,14,26,0.82)',
      decor: 'dunes',
    },
  },
];

// Small deterministic PRNG (mulberry32) so scenery, item rolls and the
// screenshot scenes are identical on every load for a given seed.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Build the sampled centreline for a track definition.
export function buildTrack(def) {
  const pts = def.points;
  const n = pts.length;
  const raw = [];
  const perSegment = 90;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i];
    const p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let j = 0; j < perSegment; j++) {
      raw.push(catmullRom(p0, p1, p2, p3, j / perSegment));
    }
  }
  // Resample to near-even spacing (~14 world units) so index windows map
  // predictably onto distance for the AI lookahead and nearest search.
  const samples = [];
  let acc = 0;
  let prev = raw[raw.length - 1];
  for (const p of raw) {
    acc += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    if (acc >= 14 || samples.length === 0) {
      samples.push({ x: p[0], y: p[1] });
      acc = 0;
    }
    prev = p;
  }
  const m = samples.length;
  let length = 0;
  for (let i = 0; i < m; i++) {
    const a = samples[i], b = samples[(i + 1) % m];
    a.seg = Math.hypot(b.x - a.x, b.y - a.y);
    a.s = length;
    length += a.seg;
  }
  for (let i = 0; i < m; i++) {
    const a = samples[(i - 3 + m) % m], b = samples[(i + 3) % m];
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    const s = samples[i];
    s.tx = dx / d; s.ty = dy / d;      // tangent (direction of travel)
    s.nx = -s.ty; s.ny = s.tx;         // left-hand normal
    // Curvature: heading change across a short window, per unit length.
    const c = samples[(i - 6 + m) % m], e = samples[(i + 6) % m];
    const h1 = Math.atan2(samples[i].y - c.y, samples[i].x - c.x);
    const h2 = Math.atan2(e.y - samples[i].y, e.x - samples[i].x);
    let dh = h2 - h1;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    s.curve = Math.abs(dh);
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of samples) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
  }
  const margin = 840;
  return {
    def, samples, length,
    width: def.width, half: def.width / 2,
    bounds: { minX: minX - margin, minY: minY - margin, maxX: maxX + margin, maxY: maxY + margin },
  };
}

// Index of the centreline sample nearest to (x, y). With a hint we search a
// window around the kart's last index first — karts move continuously, so
// the true nearest sample is always nearby — and fall back to a full scan
// only if the window result looks implausible (teleports, shot setups).
export function nearestIndex(track, x, y, hint = -1) {
  const s = track.samples, m = s.length;
  const scan = (from, to) => {
    let best = from, bestD = Infinity;
    for (let k = from; k <= to; k++) {
      const i = ((k % m) + m) % m;
      const dx = s[i].x - x, dy = s[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    return [best, bestD];
  };
  if (hint >= 0) {
    const [i, d] = scan(hint - 45, hint + 45);
    if (d < 420 * 420) return i;
  }
  return scan(0, m - 1)[0];
}

// Position + heading at arc length `dist` (wraps), offset `lateral` units
// along the left normal. Used for grid slots, item boxes and AI targets.
export function pointAt(track, dist, lateral = 0) {
  const L = track.length;
  let d = ((dist % L) + L) % L;
  const s = track.samples;
  // Binary search for the segment containing d.
  let lo = 0, hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].s <= d) lo = mid; else hi = mid - 1;
  }
  const a = s[lo], b = s[(lo + 1) % s.length];
  const t = a.seg > 0 ? Math.min(1, (d - a.s) / a.seg) : 0;
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  const nx = a.nx + (b.nx - a.nx) * t;
  const ny = a.ny + (b.ny - a.ny) * t;
  const tx = a.tx + (b.tx - a.tx) * t;
  const ty = a.ty + (b.ty - a.ty) * t;
  return {
    x: x + nx * lateral, y: y + ny * lateral,
    angle: Math.atan2(ty, tx), nx, ny, tx, ty, index: lo, s: d,
  };
}

// Signed lateral offset of a point from the centreline sample `idx`
// (positive = left of travel direction), and the along-track coordinate.
export function lateralOf(track, idx, x, y) {
  const s = track.samples[idx];
  return (x - s.x) * s.nx + (y - s.y) * s.ny;
}

// Worst curvature in the next `ahead` units — the AI brakes for this.
export function curveAhead(track, dist, ahead) {
  const s = track.samples, m = s.length;
  const start = pointAt(track, dist).index;
  const steps = Math.max(1, Math.round(ahead / 14));
  let worst = 0;
  for (let k = 0; k < steps; k += 2) {
    worst = Math.max(worst, s[(start + k) % m].curve);
  }
  return worst;
}
