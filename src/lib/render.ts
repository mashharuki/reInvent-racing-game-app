import { type PathSample, type Race, sampleAt } from "./engine";
import { TRACK_HALF_WIDTH, type Track } from "./tracks";

export type Palette = {
  field: string;
  road: string;
  roadLine: string;
  accent: string;
  ghost: string;
  text: string;
  tree: string;
  treeLight: string;
  panel: string;
  border: string;
};

export type GhostView = { name: string; path: PathSample[] };

export type DrawInput = { throttle: boolean; brake: boolean; left: boolean; right: boolean };

type Tree = { x: number; y: number; r: number };
type Dust = { x: number; y: number; vx: number; vy: number; life: number; size: number };

const CAR_LENGTH = 44;
const CAR_WIDTH = 22;
const MAX_SPEED = 260;
const VIEW_HEIGHT_UNITS = 520;
const MINIMAP = { width: 176, height: 118, margin: 16, pad: 12 };

/** Deterministic pseudo-random numbers, so the scenery is the same on every visit. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function makeTrees(track: Track): Tree[] {
  const rand = seeded(track.circuit.id.length * 7919 + track.circuit.id.charCodeAt(0));
  const near = track.center.filter((_, i) => i % 3 === 0);
  const trees: Tree[] = [];
  for (let attempt = 0; attempt < 1400 && trees.length < 320; attempt++) {
    const x = -500 + rand() * 2700;
    const y = -500 + rand() * 2000;
    const r = 14 + rand() * 18;
    const clearance = TRACK_HALF_WIDTH + 34 + r;
    if (near.some((c) => (c.x - x) ** 2 + (c.y - y) ** 2 < clearance * clearance)) continue;
    if (trees.some((t) => (t.x - x) ** 2 + (t.y - y) ** 2 < (t.r + r) ** 2 * 1.1)) continue;
    trees.push({ x, y, r });
  }
  return trees;
}

function drawCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  body: string,
  alpha: number,
  braking: boolean,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(angle);

  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.roundRect(-CAR_LENGTH / 2 + 3, -CAR_WIDTH / 2 + 5, CAR_LENGTH, CAR_WIDTH, 8);
  ctx.fill();

  ctx.fillStyle = "#0b0c0e";
  for (const wx of [-13, 13]) {
    for (const side of [-1, 1]) {
      ctx.fillRect(wx - 5, side * (CAR_WIDTH / 2) - 2.5, 10, 5);
    }
  }

  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(-CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, 8);
  ctx.fill();

  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.fillRect(-CAR_LENGTH / 2 + 2, -2, CAR_LENGTH - 4, 4);

  ctx.fillStyle = "rgba(8,12,16,0.8)";
  ctx.beginPath();
  ctx.roundRect(-8, -8, 17, 16, 4);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fillRect(4, -7, 3, 14);

  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.fillRect(-CAR_LENGTH / 2 - 1, -CAR_WIDTH / 2 + 1, 4, CAR_WIDTH - 2);

  ctx.fillStyle = "#f5f0cf";
  ctx.fillRect(CAR_LENGTH / 2 - 4, -8, 3, 4.5);
  ctx.fillRect(CAR_LENGTH / 2 - 4, 3.5, 3, 4.5);
  ctx.fillStyle = braking ? "#ff6a5c" : "#8f2c27";
  ctx.fillRect(-CAR_LENGTH / 2, -8, 2.5, 4.5);
  ctx.fillRect(-CAR_LENGTH / 2, 3.5, 2.5, 4.5);
  ctx.restore();
}

function roundedPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  stroke: string,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Everything that is drawn on the canvas: scenery, road, cars, ghost tags and the mini map. */
export function createScene(track: Track, palette: Palette) {
  const roadPath = new Path2D();
  for (const [i, pt] of track.center.entries()) {
    if (i === 0) roadPath.moveTo(pt.x, pt.y);
    else roadPath.lineTo(pt.x, pt.y);
  }
  roadPath.closePath();

  const trees = makeTrees(track);
  const camera = { x: track.start.x, y: track.start.y, zoom: 1 };
  let dust: Dust[] = [];

  const xs = track.center.map((p) => p.x);
  const ys = track.center.map((p) => p.y);
  const bounds = {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
  const mapScale = Math.min(
    (MINIMAP.width - MINIMAP.pad * 2) / (bounds.maxX - bounds.minX),
    (MINIMAP.height - MINIMAP.pad * 2) / (bounds.maxY - bounds.minY),
  );
  const toMap = (x: number, y: number, left: number, top: number) => ({
    x:
      left +
      (MINIMAP.width - (bounds.maxX - bounds.minX) * mapScale) / 2 +
      (x - bounds.minX) * mapScale,
    y:
      top +
      (MINIMAP.height - (bounds.maxY - bounds.minY) * mapScale) / 2 +
      (y - bounds.minY) * mapScale,
  });

  function drawMinimap(ctx: CanvasRenderingContext2D, race: Race, ghosts: GhostView[], t: number) {
    const left = MINIMAP.margin;
    const top = MINIMAP.margin;
    roundedPanel(ctx, left, top, MINIMAP.width, MINIMAP.height, palette.panel, palette.border);
    ctx.beginPath();
    for (const [i, pt] of track.center.entries()) {
      const m = toMap(pt.x, pt.y, left, top);
      if (i === 0) ctx.moveTo(m.x, m.y);
      else ctx.lineTo(m.x, m.y);
    }
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.stroke();

    const start = toMap(track.center[0].x, track.center[0].y, left, top);
    ctx.fillStyle = palette.text;
    ctx.fillRect(start.x - 1.5, start.y - 5, 3, 10);

    for (const g of ghosts) {
      const s = sampleAt(g.path, t);
      if (!s) continue;
      const m = toMap(s.x, s.y, left, top);
      ctx.fillStyle = palette.ghost;
      ctx.beginPath();
      ctx.arc(m.x, m.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    const me = toMap(race.x, race.y, left, top);
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(me.x, me.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  function draw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    race: Race,
    ghosts: GhostView[],
    input: DrawInput,
  ) {
    // Camera: follows the car, looks a little ahead, and pulls back as the car speeds up.
    const speedRatio = Math.min(1, Math.abs(race.speed) / MAX_SPEED);
    const targetZoom = (height / VIEW_HEIGHT_UNITS) * (1 - 0.3 * speedRatio);
    const lead = race.speed * 0.28;
    const tx = race.x + Math.cos(race.angle) * lead;
    const ty = race.y + Math.sin(race.angle) * lead;
    if (Math.hypot(tx - camera.x, ty - camera.y) > 500 || camera.zoom === 1) {
      camera.x = tx;
      camera.y = ty;
      camera.zoom = targetZoom;
    }
    const ease = 1 - Math.exp(-dt * 6);
    camera.x += (tx - camera.x) * ease;
    camera.y += (ty - camera.y) * ease;
    camera.zoom += (targetZoom - camera.zoom) * (1 - Math.exp(-dt * 3));

    const { zoom } = camera;
    const halfW = width / 2 / zoom;
    const halfH = height / 2 / zoom;
    const view = {
      left: camera.x - halfW,
      right: camera.x + halfW,
      top: camera.y - halfH,
      bottom: camera.y + halfH,
    };

    ctx.fillStyle = palette.field;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-camera.x, -camera.y);

    // Ground grid: gives the eye something to slide past.
    const grid = 120;
    ctx.lineWidth = 1 / zoom;
    ctx.strokeStyle = "rgba(255,255,255,0.035)";
    ctx.beginPath();
    for (let gx = Math.floor(view.left / grid) * grid; gx <= view.right; gx += grid) {
      ctx.moveTo(gx, view.top);
      ctx.lineTo(gx, view.bottom);
    }
    for (let gy = Math.floor(view.top / grid) * grid; gy <= view.bottom; gy += grid) {
      ctx.moveTo(view.left, gy);
      ctx.lineTo(view.right, gy);
    }
    ctx.stroke();

    for (const t of trees) {
      if (
        t.x < view.left - 60 ||
        t.x > view.right + 60 ||
        t.y < view.top - 60 ||
        t.y > view.bottom + 60
      ) {
        continue;
      }
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.arc(t.x + t.r * 0.3, t.y + t.r * 0.4, t.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = palette.tree;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = palette.treeLight;
      ctx.beginPath();
      ctx.arc(t.x - t.r * 0.2, t.y - t.r * 0.2, t.r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }

    // Road: shadow, curbs, asphalt, center line.
    ctx.lineJoin = "round";
    ctx.save();
    ctx.translate(4, 6);
    ctx.lineWidth = (TRACK_HALF_WIDTH + 8) * 2;
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.stroke(roadPath);
    ctx.restore();
    ctx.lineWidth = (TRACK_HALF_WIDTH + 7) * 2;
    ctx.strokeStyle = "#d8dce3";
    ctx.stroke(roadPath);
    ctx.setLineDash([26, 26]);
    ctx.strokeStyle = "#c2453d";
    ctx.stroke(roadPath);
    ctx.setLineDash([]);
    ctx.lineWidth = TRACK_HALF_WIDTH * 2;
    ctx.strokeStyle = palette.road;
    ctx.stroke(roadPath);
    ctx.lineWidth = 2;
    ctx.setLineDash([16, 20]);
    ctx.strokeStyle = palette.roadLine;
    ctx.stroke(roadPath);
    ctx.setLineDash([]);

    // Start/finish line.
    const a = track.center[0];
    const b = track.center[1];
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
    const cell = TRACK_HALF_WIDTH / 3;
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 3; col++) {
        ctx.fillStyle = (row + col) % 2 === 0 ? "#f2f4f8" : "#14171b";
        ctx.fillRect(-cell * 1.5 + col * cell, -TRACK_HALF_WIDTH + row * cell, cell, cell);
      }
    }
    ctx.restore();

    // Dust kicked up on the grass.
    if (race.offTrack && Math.abs(race.speed) > 40) {
      for (let k = 0; k < 2; k++) {
        const back = -CAR_LENGTH / 2;
        dust.push({
          x: race.x + Math.cos(race.angle) * back + (Math.random() - 0.5) * 10,
          y: race.y + Math.sin(race.angle) * back + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 30,
          vy: (Math.random() - 0.5) * 30,
          life: 1,
          size: 3 + Math.random() * 4,
        });
      }
    }
    dust = dust.filter((d) => d.life > 0);
    for (const d of dust) {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.life -= dt * 1.8;
      ctx.fillStyle = `rgba(150,140,120,${Math.max(0, d.life) * 0.45})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size * (2 - d.life), 0, Math.PI * 2);
      ctx.fill();
    }

    const t = race.status === "ready" ? 0 : race.elapsedMs;
    const tags: { x: number; y: number; name: string }[] = [];
    for (const g of ghosts) {
      const s = sampleAt(g.path, t);
      if (!s) continue;
      drawCar(ctx, s.x, s.y, s.angle, palette.ghost, 0.55, false);
      tags.push({ x: s.x, y: s.y, name: g.name });
    }
    drawCar(ctx, race.x, race.y, race.angle, palette.accent, 1, input.brake && race.speed > 5);
    ctx.restore();

    // Name tags are drawn at screen size, whatever the zoom is.
    ctx.font = "600 12px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const tag of tags) {
      const sx = (tag.x - camera.x) * zoom + width / 2;
      const sy = (tag.y - camera.y) * zoom + height / 2 - 30 * zoom - 6;
      if (sx < -80 || sx > width + 80 || sy < -20 || sy > height + 20) continue;
      const w = ctx.measureText(tag.name).width + 16;
      ctx.beginPath();
      ctx.roundRect(sx - w / 2, sy - 10, w, 20, 5);
      ctx.fillStyle = palette.panel;
      ctx.fill();
      ctx.strokeStyle = palette.ghost;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = palette.text;
      ctx.fillText(tag.name, sx, sy + 0.5);
    }

    drawMinimap(ctx, race, ghosts, t);
  }

  return { draw };
}
