import type { LeaderboardRow } from "@/lib/backend";
import { formatLap } from "@/lib/engine";

export function Leaderboard({ rows, error }: { rows: LeaderboardRow[]; error: string | null }) {
  return (
    <section aria-labelledby="leaderboard-title">
      <h2 id="leaderboard-title" className="section-title">
        ランキング
      </h2>
      {error ? <p className="error">取得できません: {error}</p> : null}
      {rows.length > 0 ? (
        <ol className="board">
          {rows.map((r, i) => (
            <li key={r.id} className="board-row" data-mine={r.is_mine ? "true" : undefined}>
              <span className="board-rank">{i + 1}</span>
              <span className="board-name">{r.player_name}</span>
              <span className="board-time">{formatLap(r.lap_ms)}</span>
            </li>
          ))}
        </ol>
      ) : error ? null : (
        <p className="muted">記録はまだありません</p>
      )}
    </section>
  );
}
