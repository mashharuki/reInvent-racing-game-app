"use client";

import {
  fetchLeaderboard,
  fetchMyBest,
  getPlayer,
  type LeaderboardRow,
  type Player,
  saveLap,
} from "@/lib/backend";
import {
  type FinishedLap,
  formatLap,
  type GhostView,
  type Input,
  Race,
  type RaceStatus,
} from "@/lib/engine";
import { buildTrack, type Circuit, circuitById, type CircuitId, CIRCUITS } from "@/lib/tracks";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthPanel } from "./AuthPanel";
import { Leaderboard } from "./Leaderboard";
import { Minimap } from "./Minimap";
import { TrackThumb } from "./TrackThumb";

// Three.js touches `window` on import, so the scene is loaded in the browser only.
const Scene3D = dynamic(() => import("./Scene3D").then((m) => m.Scene3D), {
  ssr: false,
  loading: () => <div className="scene-loading">3Dシーンを読み込み中</div>,
});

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

type LapResult = { lapMs: number; bestBefore: number | null; signedIn: boolean };

function readableError(e: unknown) {
  return e instanceof Error ? e.message : "不明なエラー";
}

function signedMs(ms: number) {
  const sign = ms < 0 ? "-" : "+";
  return `${sign}${(Math.abs(ms) / 1000).toFixed(3)}`;
}

/** 
 * Reads the circuit from the URL and the session, then mounts a fresh game per circuit.
 */
export function RacingGame() {
  const searchParams = useSearchParams();
  const circuit = circuitById(searchParams.get("circuit"));
  // undefined while the session is being checked.
  const [player, setPlayer] = useState<Player | null | undefined>(undefined);

  useEffect(() => {
    // Check the session once on mount.
    getPlayer()
      .then(setPlayer)
      .catch(() => setPlayer(null));
  }, []);

  return <Game key={circuit.id} circuit={circuit} player={player} onAuthChange={setPlayer} />;
}

/**
 * Game Component
 * @param param0 
 * @returns 
 */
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
  const race = useMemo(() => new Race(track), [track]);

  const timerRef = useRef<HTMLSpanElement>(null);
  const speedRef = useRef<HTMLSpanElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const hud = useMemo(() => ({ timer: timerRef, speed: speedRef, progress: progressRef }), []);
  const keysRef = useRef<Input>({ throttle: false, brake: false, left: false, right: false });
  const playerRef = useRef<Player | null>(null);
  const myBestRef = useRef<number | null>(null);

  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [ghosts, setGhosts] = useState<GhostView[]>([]);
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
    // リーダーボードの情報を取得する。
    fetchLeaderboard(circuit.id)
      .then((data) => {
        if (cancelled) return;
        setGhosts(
          data.flatMap((r) =>
            r.path && r.path.length > 1 ? [{ name: r.player_name, path: r.path }] : [],
          ),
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
    async ({ lapMs, path }: FinishedLap) => {
      const me = playerRef.current;
      const bestBefore = myBestRef.current;
      setLastLap(lapMs);
      setResult({ lapMs, bestBefore, signedIn: me !== null });
      if (!me) return;
      if (bestBefore !== null && lapMs >= bestBefore) return;
      try {
        // Lapの情報を保存する。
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

  const handleStatus = useCallback((next: RaceStatus) => {
    setStatus(next);
    if (next === "racing") {
      setResult(null);
      setNotice(null);
    }
  }, []);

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
          race.reset();
          setStatus("ready");
          setResult(null);
          setNotice(null);
          if (timerRef.current) timerRef.current.textContent = formatLap(0);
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
  }, [circuit.id, switchCircuit, race]);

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

        <div className="panel-bottom">
          <AuthPanel player={player} onChange={onAuthChange} />
        </div>
      </aside>

      <main className="stage">
        <Scene3D
          track={track}
          race={race}
          keys={keysRef}
          ghosts={ghosts}
          hud={hud}
          onStatus={handleStatus}
          onLap={handleLap}
        />

        <Minimap track={track} race={race} ghosts={ghosts} />

        <div className="hud">
          <div className="hud-row">
            <span className="hud-label">タイム</span>
            <span ref={timerRef} className="hud-timer">
              {formatLap(0)}
            </span>
          </div>
          <div className="hud-row">
            <span className="hud-label">前回</span>
            <span className="hud-lap">{formatLap(lastLap)}</span>
          </div>
          <div className="hud-row">
            <span className="hud-label">ベスト</span>
            <span className="hud-lap">{formatLap(best)}</span>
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
