export type CircuitId = "amplify" | "lambda" | "s3";

type Point = { x: number; y: number };

export type Circuit = {
  id: CircuitId;
  no: string;
  name: string;
  laps: number;
  /** Corner points of the centerline; smoothed into a closed loop. */
  corners: Point[];
};

export const TRACK_HALF_WIDTH = 34;

const p = (x: number, y: number): Point => ({ x, y });

export const CIRCUITS: Circuit[] = [
  {
    id: "amplify",
    no: "01",
    name: "Amplify",
    laps: 1,
    corners: [
      p(300, 200),
      p(900, 150),
      p(1400, 250),
      p(1520, 560),
      p(1250, 810),
      p(800, 860),
      p(450, 780),
      p(210, 560),
      p(400, 440),
      p(260, 330),
    ],
  },
  {
    id: "lambda",
    no: "02",
    name: "Lambda Sprint",
    laps: 1,
    // Outline of the λ symbol: a long stroke from top-left to bottom-right and a short leg to bottom-left.
    // Both strokes end in square caps so no corner is tighter than the road is wide.
    corners: [
      p(530, 100),
      p(1500, 820),
      p(1400, 955),
      p(900, 583),
      p(353, 916),
      p(275, 788),
      p(770, 487),
      p(430, 234),
    ],
  },
  {
    id: "s3",
    no: "03",
    name: "S3 Bucket",
    laps: 1,
    corners: [
      p(280, 160),
      p(720, 160),
      p(850, 330),
      p(1150, 330),
      p(1280, 160),
      p(1480, 160),
      p(1320, 860),
      p(480, 860),
    ],
  },
];

export function circuitById(id: string | null | undefined): Circuit {
  return CIRCUITS.find((c) => c.id === id) ?? CIRCUITS[0];
}

/** Corner cutting: turns a polygon into a smooth closed loop and keeps straights straight. */
function chaikin(points: Point[], rounds: number): Point[] {
  let pts = points;
  for (let r = 0; r < rounds; r++) {
    const next: Point[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      next.push(p(a.x * 0.75 + b.x * 0.25, a.y * 0.75 + b.y * 0.25));
      next.push(p(a.x * 0.25 + b.x * 0.75, a.y * 0.25 + b.y * 0.75));
    }
    pts = next;
  }
  return pts;
}

/** Re-samples a closed polyline at an even spacing. */
function resample(points: Point[], count: number): Point[] {
  const n = points.length;
  const cum: number[] = [0];
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = cum[n];
  const out: Point[] = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const d = (k / count) * total;
    while (cum[seg + 1] < d) seg++;
    const a = points[seg];
    const b = points[(seg + 1) % n];
    const t = (d - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
    out.push(p(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
  }
  return out;
}

/** Moving average over a closed loop. Widens tight corners; the loop shrinks slightly. */
function smooth(points: Point[], radius: number, passes: number): Point[] {
  let pts = points;
  const n = pts.length;
  for (let k = 0; k < passes; k++) {
    pts = pts.map((_, i) => {
      let x = 0;
      let y = 0;
      for (let o = -radius; o <= radius; o++) {
        const q = pts[(i + o + n) % n];
        x += q.x;
        y += q.y;
      }
      const m = radius * 2 + 1;
      return p(x / m, y / m);
    });
  }
  return pts;
}

export type Track = {
  circuit: Circuit;
  /** Evenly spaced centerline, index 0 is the start/finish line. Travel direction is increasing index. */
  center: Point[];
  lengthPx: number;
  /** Start position and heading (radians) of the car. */
  start: { x: number; y: number; angle: number };
};

const SAMPLES = 480;

export function buildTrack(circuit: Circuit): Track {
  const rounded = chaikin(circuit.corners, 4);
  const center = resample(smooth(resample(rounded, SAMPLES), 8, 5), SAMPLES);
  let lengthPx = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const a = center[i];
    const b = center[(i + 1) % SAMPLES];
    lengthPx += Math.hypot(b.x - a.x, b.y - a.y);
  }
  // Put the start line a few samples in, so the car begins on a straight.
  const rot = Math.floor(SAMPLES * 0.02);
  const rotated = center.slice(rot).concat(center.slice(0, rot));
  const a = rotated[0];
  const b = rotated[1];
  return {
    circuit,
    center: rotated,
    lengthPx,
    start: { x: a.x, y: a.y, angle: Math.atan2(b.y - a.y, b.x - a.x) },
  };
}

/** Maps a track into a box of the given size, centered, and keeps its proportions. */
export function fitToBox(track: Track, width: number, height: number, pad: number) {
  const xs = track.center.map((p) => p.x);
  const ys = track.center.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(...xs) - minX;
  const h = Math.max(...ys) - minY;
  const k = Math.min((width - pad * 2) / w, (height - pad * 2) / h);
  const ox = (width - w * k) / 2;
  const oy = (height - h * k) / 2;
  const to = (x: number, y: number) => ({ x: ox + (x - minX) * k, y: oy + (y - minY) * k });
  /** SVG path of the closed centerline, using every `step`-th sample. */
  const svgPath = (step: number) =>
    `${track.center
      .filter((_, i) => i % step === 0)
      .map((p, i) => {
        const m = to(p.x, p.y);
        return `${i === 0 ? "M" : "L"}${m.x.toFixed(1)} ${m.y.toFixed(1)}`;
      })
      .join("")}Z`;
  return { to, svgPath };
}
