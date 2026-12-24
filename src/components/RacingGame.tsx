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
import { formatLap, type Input, type PathSample, Race } from "@/lib/engine";
import { createScene, type GhostView } from "@/lib/render";
import { buildTrack, CIRCUITS, type Circuit, type CircuitId, circuitById } from "@/lib/tracks";
import { AuthPanel } from "./AuthPanel";
import { Leaderboard } from "./Leaderboard";
import { TrackThumb } from "./TrackThumb";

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

/** Speed shown on the gauge, in km/h. The game's own units are px/s. */
const KMH_PER_SPEED = 0.8;

type RaceStatus = "ready" | "racing" | "finished";
type LapResult = { lapMs: number; bestBefore: number | null; signedIn: boolean };

function readableError(e: unknown) {
  return e instanceof Error ? e.message : "不明なエラー";
}

function signedMs(ms: number) {
  const sign = ms < 0 ? "-" : "+";
  return `${sign}${(Math.abs(ms) / 1000).toFixed(3)}`;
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
  const speedRef = useRef<HTMLSpanElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const raceRef = useRef<Race | null>(null);
  const keysRef = useRef<Input>({ throttle: false, brake: false, left: false, right: false });
  const ghostsRef = useRef<GhostView[]>([]);
  const playerRef = useRef<Player | null>(null);
  const myBestRef = useRef<number | null>(null);
  const finishedAtRef = useRef(0);

  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [lastLap, setLastLap] = useState<number | null>(null);
  const [bestLap, setBestLap] = useState<number | null>(null);
  const [result, setResult] = useState<LapResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [status, setStatus] = useState<RaceStatus>("ready");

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
        ghostsRef.current = data.flatMap((r) =>
          r.path && r.path.length > 1 ? [{ name: r.player_name, path: r.path }] : [],
        );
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
      const me = playerRef.current;
      const bestBefore = myBestRef.current;
      setLastLap(lapMs);
      setResult({ lapMs, bestBefore, signedIn: me !== null });
      if (!me) return;
      if (bestBefore !== null && lapMs >= bestBefore) return;
      try {
        await saveLap({ circuit: circuit.id, playerName: me.name, lapMs, path });
        myBestRef.current = lapMs;
        setBestLap(lapMs);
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
          setResult(null);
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
    const scene = createScene(track, {
      field: color("--field"),
      road: color("--road"),
      roadLine: color("--road-line"),
      accent: color("--accent"),
      ghost: color("--ghost"),
      text: color("--text"),
      tree: color("--tree"),
      treeLight: color("--tree-light"),
      panel: color("--panel"),
      border: color("--border"),
    });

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
    let shownStatus: RaceStatus = "ready";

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
        if (race.status === "racing") {
          setResult(null);
          setNotice(null);
        }
        if (race.status === "finished") {
          finishedAtRef.current = now;
          const lap = race.takeFinishedLap();
          if (lap) {
            if (timerRef.current) timerRef.current.textContent = formatLap(lap.lapMs);
            void handleLap(lap.lapMs, lap.path);
          }
        }
      }
      if (timerRef.current && race.status !== "finished") {
        timerRef.current.textContent = formatLap(race.elapsedMs);
      }
      if (speedRef.current) {
        speedRef.current.textContent = String(Math.round(Math.abs(race.speed) * KMH_PER_SPEED));
      }
      if (progressRef.current) {
        const p = race.status === "finished" ? 1 : race.lapProgress;
        progressRef.current.style.transform = `scaleX(${p})`;
      }

      scene.draw(ctx, width, height, dt, race, ghostsRef.current, keysRef.current);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [track, handleLap]);

  const best = player ? bestLap : null;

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
                  <TrackThumb circuit={c} />
                  <span className="circuit-text">
                    <span className="circuit-no">{c.no}</span>
                    <span className="circuit-name">{c.name}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <dl className="stats">
          <div>
            <dt>前回</dt>
            <dd>{formatLap(lastLap)}</dd>
          </div>
          <div>
            <dt>自己ベスト</dt>
            <dd>{formatLap(best)}</dd>
          </div>
        </dl>

        <div className="panel-bottom">
          <AuthPanel player={player} onChange={onAuthChange} />
        </div>
      </aside>

      <main className="stage">
        <canvas ref={canvasRef} className="canvas" aria-label={`${circuit.name} のコース`} />

        <div className="hud">
          <div className="hud-timer">
            <span ref={timerRef}>{formatLap(0)}</span>
          </div>
          <div className="hud-speed">
            <span ref={speedRef} className="hud-speed-value">
              0
            </span>
            <span className="hud-speed-unit">km/h</span>
          </div>
        </div>

        <div className="progress" aria-hidden="true">
          <div ref={progressRef} className="progress-bar" />
        </div>

        {status === "ready" ? (
          <div className="prompt">
            <p className="prompt-title">{circuit.name}</p>
            <p>
              <kbd>↑</kbd> または <kbd>W</kbd> でスタート
            </p>
          </div>
        ) : null}

        {status === "finished" && result ? (
          <div className="result" role="status">
            <p className="result-label">タイム</p>
            <p className="result-time">{formatLap(result.lapMs)}</p>
            {result.bestBefore === null || result.lapMs < result.bestBefore ? (
              <p className="result-best">{result.signedIn ? "自己ベスト更新" : "初めての完走"}</p>
            ) : (
              <p className="result-delta">
                自己ベスト比 {signedMs(result.lapMs - result.bestBefore)}
              </p>
            )}
            {result.signedIn ? null : (
              <p className="result-note">サインインすると記録を保存できます</p>
            )}
            {notice ? <p className="result-note">{notice}</p> : null}
            <p className="result-keys">
              <kbd>↑</kbd> 再スタート
            </p>
          </div>
        ) : null}

        <p className="controls">
          <span>
            <kbd>↑</kbd>
            <kbd>W</kbd> アクセル
          </span>
          <span>
            <kbd>↓</kbd>
            <kbd>S</kbd> ブレーキ
          </span>
          <span>
            <kbd>←</kbd>
            <kbd>→</kbd> ステア
          </span>
          <span>
            <kbd>R</kbd> リスタート
          </span>
          <span>
            <kbd>[</kbd>
            <kbd>]</kbd> コース切替
          </span>
        </p>
      </main>

      <aside className="panel panel-right">
        <Leaderboard rows={rows} error={rowsError} circuitName={circuit.name} />
        {notice && status !== "finished" ? (
          <p className="notice" role="status">
            {notice}
          </p>
        ) : null}
      </aside>
    </div>
  );
}
