import { TRACK_HALF_WIDTH, type Track } from "./tracks";

export type Input = { throttle: boolean; brake: boolean; left: boolean; right: boolean };

/** One recorded sample: [elapsed ms, x, y, angle]. */
export type PathSample = [number, number, number, number];

/** A recorded lap replayed as a ghost car. */
export type GhostView = { name: string; path: PathSample[] };

export type RaceStatus = "ready" | "racing" | "finished";

export type FinishedLap = { lapMs: number; path: PathSample[] };

const MAX_SPEED = 260;
const MAX_SPEED_OFF_TRACK = 90;
const ACCEL = 180;
const BRAKE = 420;
const DRAG = 50;
const OFF_TRACK_DRAG = 300;
const STEER_RATE = 2.4;
const RECORD_INTERVAL_MS = 100;
const SEARCH_WINDOW = 12;
/** Distance from the centerline, in road half-widths, beyond which lap progress stops counting. */
const MAX_DETOUR = 2.5;

export class Race {
  readonly track: Track;
  x: number;
  y: number;
  angle: number;
  speed = 0;
  status: RaceStatus = "ready";
  elapsedMs = 0;
  offTrack = false;

  private nearest = 0;
  private progress = 0;
  private path: PathSample[] = [];
  private lastRecordMs = 0;
  private finished: FinishedLap | null = null;

  constructor(track: Track) {
    this.track = track;
    this.x = track.start.x;
    this.y = track.start.y;
    this.angle = track.start.angle;
  }

  reset() {
    const { start } = this.track;
    this.x = start.x;
    this.y = start.y;
    this.angle = start.angle;
    this.speed = 0;
    this.status = "ready";
    this.elapsedMs = 0;
    this.nearest = 0;
    this.progress = 0;
    this.path = [];
    this.lastRecordMs = 0;
    this.finished = null;
    this.offTrack = false;
  }

  /** The lap that just ended, once. */
  takeFinishedLap(): FinishedLap | null {
    const lap = this.finished;
    this.finished = null;
    return lap;
  }

  /** Fraction of the lap completed, 0 to 1. */
  get lapProgress() {
    return Math.min(1, Math.max(0, this.progress / this.track.center.length));
  }

  update(dt: number, input: Input) {
    if (this.status === "finished") return;
    if (this.status === "ready" && (input.throttle || input.brake)) {
      this.status = "racing";
      this.record(0);
    }

    // Longitudinal speed.
    if (input.throttle) this.speed += ACCEL * dt;
    if (input.brake) this.speed -= (this.speed > 0 ? BRAKE : ACCEL * 0.6) * dt;
    if (!input.throttle && !input.brake) {
      const drag = DRAG * dt;
      this.speed = Math.abs(this.speed) <= drag ? 0 : this.speed - Math.sign(this.speed) * drag;
    }
    if (this.offTrack) {
      const limit = MAX_SPEED_OFF_TRACK;
      if (this.speed > limit) this.speed = Math.max(limit, this.speed - OFF_TRACK_DRAG * dt);
    }
    this.speed = Math.max(-MAX_SPEED * 0.3, Math.min(MAX_SPEED, this.speed));

    // Steering depends on speed: none when stopped, full from about 80 px/s.
    const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const grip = Math.min(1, Math.abs(this.speed) / 80);
    this.angle += steer * STEER_RATE * grip * Math.sign(this.speed || 1) * dt;

    this.x += Math.cos(this.angle) * this.speed * dt;
    this.y += Math.sin(this.angle) * this.speed * dt;

    this.trackProgress();

    if (this.status === "racing") {
      this.elapsedMs += dt * 1000;
      while (this.elapsedMs - this.lastRecordMs >= RECORD_INTERVAL_MS) {
        this.record(this.lastRecordMs + RECORD_INTERVAL_MS);
      }
      if (this.progress >= this.track.center.length) this.finish();
    }
  }

  private record(atMs: number) {
    this.lastRecordMs = atMs;
    this.path.push([
      Math.round(atMs),
      Math.round(this.x * 10) / 10,
      Math.round(this.y * 10) / 10,
      Math.round(this.angle * 100) / 100,
    ]);
  }

  private finish() {
    const lapMs = Math.round(this.elapsedMs);
    this.path.push([
      lapMs,
      Math.round(this.x * 10) / 10,
      Math.round(this.y * 10) / 10,
      Math.round(this.angle * 100) / 100,
    ]);
    this.finished = { lapMs, path: this.path };
    this.status = "finished";
    this.speed = 0;
  }

  /** Finds the nearest centerline sample near the last one and accumulates forward progress. */
  private trackProgress() {
    const { center } = this.track;
    const n = center.length;
    let best = this.nearest;
    let bestD = Infinity;
    for (let o = -SEARCH_WINDOW; o <= SEARCH_WINDOW; o++) {
      const i = (this.nearest + o + n) % n;
      const dx = this.x - center[i].x;
      const dy = this.y - center[i].y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    // Far from the road, nothing counts: cutting across the infield cannot advance the lap.
    if (Math.sqrt(bestD) > TRACK_HALF_WIDTH * MAX_DETOUR) {
      this.offTrack = true;
      return;
    }
    let delta = best - this.nearest;
    if (delta > n / 2) delta -= n;
    if (delta < -n / 2) delta += n;
    this.nearest = best;
    // Progress can go back (reversing) but never below the start line.
    this.progress = Math.max(0, this.progress + delta);

    this.offTrack = Math.sqrt(bestD) > TRACK_HALF_WIDTH;
  }
}

/** Position of a recorded lap at a given time, with the last sample held after the end. */
export function sampleAt(
  path: PathSample[],
  ms: number,
): { x: number; y: number; angle: number } | null {
  if (path.length === 0) return null;
  if (ms <= path[0][0]) return { x: path[0][1], y: path[0][2], angle: path[0][3] };
  const last = path[path.length - 1];
  if (ms >= last[0]) return { x: last[1], y: last[2], angle: last[3] };
  // Samples are 100 ms apart, so a guess from the time lands next to the answer.
  let i = Math.min(path.length - 2, Math.max(0, Math.floor(ms / RECORD_INTERVAL_MS)));
  while (i > 0 && path[i][0] > ms) i--;
  while (i < path.length - 2 && path[i + 1][0] < ms) i++;
  const a = path[i];
  const b = path[i + 1];
  const t = (ms - a[0]) / (b[0] - a[0] || 1);
  let da = b[3] - a[3];
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  return { x: a[1] + (b[1] - a[1]) * t, y: a[2] + (b[2] - a[2]) * t, angle: a[3] + da * t };
}

export function formatLap(ms: number | null | undefined): string {
  if (ms == null) return "--:--.---";
  const total = Math.max(0, Math.round(ms));
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const r = total % 1000;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(r).padStart(3, "0")}`;
}
