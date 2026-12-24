"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchLeaderboard,
  fetchMyBest,
  getPlayer,
  type LeaderboardRow,
  type Player,
  saveLap,
} from "@/lib/backend";
import { formatLap, type Input, type PathSample, Race, sampleAt } from "@/lib/engine";
import {
  buildTrack,
  CIRCUITS,
  type Circuit,
  type CircuitId,
  circuitById,
  TRACK_HALF_WIDTH,
  type Track,
  WORLD,
} from "@/lib/tracks";
import { AuthPanel } from "./AuthPanel";
import { Leaderboard } from "./Leaderboard";

const GAME_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "w",
  "a",
  "s",
  "d",
  "r",
  "[",
  "]",
]);

function readableError(e: unknown) {
  return e instanceof Error ? e.message : "不明なエラー";
}

/** Reads the circuit from the URL and the session, then mounts a fresh game per circuit. */
export function RacingGame() {
  const searchParams = useSearchParams();
  const circuit = circuitById(searchParams.get("circuit"));
  // undefined while the session is being checked.
  const [player, setPlayer] = useState<Player | null | undefined>(undefined);

  useEffect(() => {
    getPlayer()
      .then(setPlayer)
      .catch(() => setPlayer(null));
  }, []);

  return <Game key={circuit.id} circuit={circuit} player={player} onAuthChange={setPlayer} />;
}

function Game({
  circuit,
  player,
  onAuthChange,
}: {
  circuit: Circuit;
  player: Player | null | undefined;
  onAuthChange: (p: Player | null) => void;
}) {
  const track = useMemo(() => buildTrack(circuit), [circuit]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timerRef = useRef<HTMLSpanElement>(null);
  const raceRef = useRef<Race | null>(null);
  const keysRef = useRef<Input>({ throttle: false, brake: false, left: false, right: false });
  const ghostsRef = useRef<LeaderboardRow[]>([]);
  const playerRef = useRef<Player | null>(null);
  const myBestRef = useRef<number | null>(null);
  const finishedAtRef = useRef(0);

  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [lastLap, setLastLap] = useState<number | null>(null);
  const [bestLap, setBestLap] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [status, setStatus] = useState<"ready" | "racing" | "finished">("ready");

  const switchCircuit = useCallback((id: CircuitId) => {
    const params = new URLSearchParams(window.location.search);
    params.set("circuit", id);
    window.history.replaceState(null, "", `?${params.toString()}`);
  }, []);

  useEffect(() => {
    playerRef.current = player ?? null;
  }, [player]);

  // Leaderboard and own best: on arrival, after sign-in or sign-out, and after a saved lap.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadTick only triggers a refetch.
  useEffect(() => {
    if (player === undefined) return;
    let cancelled = false;
    fetchLeaderboard(circuit.id)
      .then((data) => {
        if (cancelled) return;
        ghostsRef.current = data.filter((r) => r.path && r.path.length > 1);
        setRows(data);
        setRowsError(null);
      })
      .catch((e) => !cancelled && setRowsError(readableError(e)));
    if (player) {
      fetchMyBest(circuit.id)
        .then((best) => {
          if (cancelled) return;
          myBestRef.current = best;
          setBestLap(best);
        })
        .catch((e) => !cancelled && setNotice(`自分の記録を取得できません: ${readableError(e)}`));
    } else {
      myBestRef.current = null;
    }
    return () => {
      cancelled = true;
    };
  }, [circuit.id, player, reloadTick]);

  const handleLap = useCallback(
    async (lapMs: number, path: PathSample[]) => {
      setLastLap(lapMs);
      const me = playerRef.current;
      if (!me) {
        setNotice("サインインすると記録を保存できます");
        return;
      }
      const best = myBestRef.current;
      if (best !== null && lapMs >= best) {
        setNotice(null);
        return;
      }
      try {
        await saveLap({ circuit: circuit.id, playerName: me.name, lapMs, path });
        myBestRef.current = lapMs;
        setBestLap(lapMs);
        setNotice("ベストラップを保存しました");
        setReloadTick((t) => t + 1);
      } catch (e) {
        setNotice(`保存できませんでした: ${readableError(e)}`);
      }
    },
    [circuit.id],
  );

  // Keyboard.
  useEffect(() => {
    const setKey = (e: KeyboardEvent, down: boolean) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (!GAME_KEYS.has(k)) return;
      e.preventDefault();
      const keys = keysRef.current;
      if (k === "ArrowUp" || k === "w") keys.throttle = down;
      else if (k === "ArrowDown" || k === "s") keys.brake = down;
      else if (k === "ArrowLeft" || k === "a") keys.left = down;
      else if (k === "ArrowRight" || k === "d") keys.right = down;
      else if (down && !e.repeat) {
        if (k === "r") {
          raceRef.current?.reset();
          setStatus("ready");
          setNotice(null);
        } else {
          const i = CIRCUITS.findIndex((c) => c.id === circuit.id);
          const next = CIRCUITS[(i + (k === "]" ? 1 : CIRCUITS.length - 1)) % CIRCUITS.length];
          switchCircuit(next.id);
        }
      }
    };
    const down = (e: KeyboardEvent) => setKey(e, true);
    const up = (e: KeyboardEvent) => setKey(e, false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [circuit.id, switchCircuit]);

  // Game loop and drawing.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const css = getComputedStyle(document.documentElement);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const palette = {
      ground: color("--ground"),
      road: color("--road"),
      line: color("--road-line"),
      accent: color("--accent"),
      ghost: color("--ghost"),
      text: color("--text"),
    };
    const roadPath = trackPath(track);

    let width = 0;
    let height = 0;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const race = new Race(track);
    raceRef.current = race;

    let frame = 0;
    let last = performance.now();
    let shownStatus: "ready" | "racing" | "finished" = "ready";

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (
        race.status === "finished" &&
        keysRef.current.throttle &&
        now - finishedAtRef.current > 800
      ) {
        race.reset();
      }
      race.update(dt, keysRef.current);

      if (race.status !== shownStatus) {
        shownStatus = race.status;
        setStatus(race.status);
        if (race.status === "racing") setNotice(null);
        if (race.status === "finished") {
          finishedAtRef.current = now;
          const lap = race.takeFinishedLap();
          if (lap) void handleLap(lap.lapMs, lap.path);
        }
      }
      if (timerRef.current && race.status !== "finished") {
        timerRef.current.textContent = formatLap(race.elapsedMs);
      }

      draw(ctx, width, height, race, roadPath, track, ghostsRef.current, palette);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [track, handleLap]);

  return (
    <div className="game">
      <aside className="panel panel-left">
        <h1 className="title">AMPRACER</h1>
        <nav aria-label="コース">
          <ul className="circuits">
            {CIRCUITS.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="circuit"
                  aria-current={c.id === circuit.id ? "true" : undefined}
                  onClick={() => switchCircuit(c.id)}
                >
                  <span className="circuit-no">{c.no}</span>
                  <span>{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <dl className="stats">
          <div>
            <dt>周回数</dt>
            <dd>{circuit.laps}</dd>
          </div>
          <div>
            <dt>前回</dt>
            <dd>{formatLap(lastLap)}</dd>
          </div>
          <div>
            <dt>自己ベスト</dt>
            <dd>{formatLap(player ? bestLap : null)}</dd>
          </div>
        </dl>
        <AuthPanel player={player} onChange={onAuthChange} />
      </aside>

      <main className="stage">
        <canvas ref={canvasRef} className="canvas" aria-label={`${circuit.name} のコース`} />
        <div className="timer" aria-live="off">
          <span ref={timerRef}>{formatLap(0)}</span>
        </div>
        {status === "ready" ? <p className="hint">↑ または W でスタート</p> : null}
        {status === "finished" ? (
          <p className="hint">{formatLap(lastLap)}　↑ で再スタート</p>
        ) : null}
        <p className="controls">
          ↑/W アクセル　↓/S ブレーキ　←→/A D ステア　R リスタート　[ ] コース切替
        </p>
      </main>

      <aside className="panel panel-right">
        <Leaderboard rows={rows} error={rowsError} />
        {notice ? (
          <p className="notice" role="status">
            {notice}
          </p>
        ) : null}
      </aside>
    </div>
  );
}

type Palette = {
  ground: string;
  road: string;
  line: string;
  accent: string;
  ghost: string;
  text: string;
};

function trackPath(track: Track): Path2D {
  const path = new Path2D();
  for (const [i, pt] of track.center.entries()) {
    if (i === 0) path.moveTo(pt.x, pt.y);
    else path.lineTo(pt.x, pt.y);
  }
  path.closePath();
  return path;
}

function drawCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  fill: string,
  alpha: number,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(-18, -10, 36, 20, 5);
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillRect(2, -7, 9, 14);
  ctx.restore();
}

function draw(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  race: Race,
  roadPath: Path2D,
  track: Track,
  ghosts: LeaderboardRow[],
  palette: Palette,
) {
  ctx.fillStyle = palette.ground;
  ctx.fillRect(0, 0, width, height);

  const scale = Math.min(width / WORLD.width, height / WORLD.height) * 0.94;
  ctx.save();
  ctx.translate((width - WORLD.width * scale) / 2, (height - WORLD.height * scale) / 2);
  ctx.scale(scale, scale);

  // Curbs, road, center line.
  ctx.lineJoin = "round";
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
  ctx.strokeStyle = palette.line;
  ctx.stroke(roadPath);
  ctx.setLineDash([]);

  // Start/finish line, across the road at sample 0.
  const a = track.center[0];
  const b = track.center[1];
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(ang);
  ctx.fillStyle = "#f2f4f8";
  const cell = TRACK_HALF_WIDTH / 3;
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 2; j++) {
      if ((i + j) % 2 === 0)
        ctx.fillRect(-cell + j * cell, -TRACK_HALF_WIDTH + i * cell, cell, cell);
    }
  }
  ctx.restore();

  // Ghosts replay at the current lap time.
  const t = race.status === "ready" ? 0 : race.elapsedMs;
  ctx.font = "600 26px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  for (const g of ghosts) {
    if (!g.path) continue;
    const s = sampleAt(g.path, t);
    if (!s) continue;
    drawCar(ctx, s.x, s.y, s.angle, palette.ghost, 0.5);
    ctx.fillStyle = palette.text;
    ctx.globalAlpha = 0.85;
    ctx.fillText(g.player_name, s.x, s.y - 28);
    ctx.globalAlpha = 1;
  }

  drawCar(ctx, race.x, race.y, race.angle, palette.accent, 1);
  ctx.restore();
}
