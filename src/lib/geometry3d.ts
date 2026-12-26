import * as THREE from "three";
import { TRACK_HALF_WIDTH, type Track } from "./tracks";

/** The game logic works in px; the 3D scene works in these units (1 unit is 10 px). */
export const SCALE = 0.1;

export const ROAD_HALF_WIDTH = TRACK_HALF_WIDTH * SCALE;
const CURB_WIDTH = 0.9;
const ROAD_Y = 0.05;
const CURB_Y = 0.07;
const LINE_Y = 0.09;

type Frame = { x: number; z: number; nx: number; nz: number };

/** Centerline points in scene units, with the left-hand normal of each point. */
function frames(track: Track): Frame[] {
  const { center } = track;
  const n = center.length;
  return center.map((p, i) => {
    const a = center[(i - 1 + n) % n];
    const b = center[(i + 1) % n];
    const tx = b.x - a.x;
    const tz = b.y - a.y;
    const len = Math.hypot(tx, tz) || 1;
    return { x: p.x * SCALE, z: p.y * SCALE, nx: -tz / len, nz: tx / len };
  });
}

/** A strip along the loop between two offsets from the centerline. Faces up. */
function ribbon(
  fr: Frame[],
  inner: number,
  outer: number,
  y: number,
  color?: (segment: number) => [number, number, number],
): THREE.BufferGeometry {
  const n = fr.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    const f = fr[i];
    positions.push(f.x + f.nx * inner, y, f.z + f.nz * inner);
    positions.push(f.x + f.nx * outer, y, f.z + f.nz * outer);
    normals.push(0, 1, 0, 0, 1, 0);
    if (color) {
      const [r, g, b] = color(i);
      colors.push(r, g, b, r, g, b);
    }
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    const b = ((i + 1) % n) * 2;
    index.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  if (color) geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(index);
  return geo;
}

/** Splits the vertex of each segment so that each curb block gets one flat color. */
function curbRibbon(fr: Frame[], inner: number, outer: number): THREE.BufferGeometry {
  const red = new THREE.Color("#c2453d");
  const white = new THREE.Color("#e8eaed");
  const block = 4;
  return ribbon(fr, inner, outer, CURB_Y, (i) => {
    const c = Math.floor(i / block) % 2 === 0 ? red : white;
    return [c.r, c.g, c.b];
  });
}

export type TrackGeometry = {
  road: THREE.BufferGeometry;
  curbLeft: THREE.BufferGeometry;
  curbRight: THREE.BufferGeometry;
  dashes: THREE.BufferGeometry;
  /** Start/finish line pose. */
  start: { x: number; z: number; rotationY: number };
};

export function buildTrackGeometry(track: Track): TrackGeometry {
  const fr = frames(track);
  const road = ribbon(fr, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, ROAD_Y);
  const curbLeft = curbRibbon(fr, ROAD_HALF_WIDTH, ROAD_HALF_WIDTH + CURB_WIDTH);
  const curbRight = curbRibbon(fr, -ROAD_HALF_WIDTH - CURB_WIDTH, -ROAD_HALF_WIDTH);

  // Center dashes: every other group of samples gets a thin strip.
  const group = 3;
  const dashPositions: number[] = [];
  const dashNormals: number[] = [];
  const dashIndex: number[] = [];
  const half = 0.11;
  const n = fr.length;
  for (let g = 0; g * group * 2 < n; g++) {
    const from = g * group * 2;
    const base = dashPositions.length / 3;
    for (let k = 0; k <= group; k++) {
      const f = fr[(from + k) % n];
      dashPositions.push(f.x - f.nx * half, LINE_Y, f.z - f.nz * half);
      dashPositions.push(f.x + f.nx * half, LINE_Y, f.z + f.nz * half);
      dashNormals.push(0, 1, 0, 0, 1, 0);
    }
    for (let k = 0; k < group; k++) {
      const a = base + k * 2;
      dashIndex.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const dashes = new THREE.BufferGeometry();
  dashes.setAttribute("position", new THREE.Float32BufferAttribute(dashPositions, 3));
  dashes.setAttribute("normal", new THREE.Float32BufferAttribute(dashNormals, 3));
  dashes.setIndex(dashIndex);

  const a = track.center[0];
  const b = track.center[1];
  return {
    road,
    curbLeft,
    curbRight,
    dashes,
    start: { x: a.x * SCALE, z: a.y * SCALE, rotationY: -Math.atan2(b.y - a.y, b.x - a.x) },
  };
}

export type TreeSpec = { x: number; z: number; scale: number; tone: number };

/** Deterministic pseudo-random numbers, so the scenery is the same on every visit. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Trees scattered over the grass, never closer to the road than the curbs plus a margin. */
export function buildTrees(track: Track, count: number): TreeSpec[] {
  const rand = seeded(track.circuit.id.length * 7919 + track.circuit.id.charCodeAt(0));
  const near = track.center.filter((_, i) => i % 2 === 0);
  const trees: TreeSpec[] = [];
  const cell = 5;
  const taken = new Set<string>();
  for (let attempt = 0; attempt < count * 8 && trees.length < count; attempt++) {
    const x = -90 + rand() * 360;
    const z = -90 + rand() * 280;
    const scale = 0.8 + rand() * 0.9;
    const clearance = ROAD_HALF_WIDTH + CURB_WIDTH + 3 + scale * 1.2;
    const px = x / SCALE;
    const py = z / SCALE;
    const clearPx = clearance / SCALE;
    if (near.some((c) => (c.x - px) ** 2 + (c.y - py) ** 2 < clearPx * clearPx)) continue;
    const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
    if (taken.has(key)) continue;
    taken.add(key);
    trees.push({ x, z, scale, tone: rand() });
  }
  return trees;
}
