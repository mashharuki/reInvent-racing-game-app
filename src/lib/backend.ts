import { createClient } from "@aws-amplifygen3/backend-client-js";
import type { PathSample } from "./engine";
import type { CircuitId } from "./tracks";

let client: ReturnType<typeof createClient> | undefined;

/** 
 * Browser-only. 
 * Call from effects and event handlers, never while a page renders on the server.
 */
export function backend() {
  if (!client) {
    // Inlined at build time by `env` in next.config.ts.
    const url = process.env.AMPLIFY_BACKEND_URL;
    const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
    if (!url || !key) {
      throw new Error(
        "AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY must be set at build.",
      );
    }
    // クライアントインスタンスを作成する。
    client = createClient(url, key);
  }
  return client;
}

export type Player = { id: string; name: string };

export type LeaderboardRow = {
  id: number;
  player_name: string;
  lap_ms: number;
  created_at: string;
  is_mine: boolean;
  /** Only the top 3 rows carry a path (for the ghost cars). */
  path: PathSample[] | null;
};

/**
 * プレイヤーの情報を取得する
 * @returns 
 */
export async function getPlayer(): Promise<Player | null> {
  // Amplify Backendのセッション情報を取得する
  const { data } = await backend().auth.getSession();
  // セッション情報からユーザー情報を取得する
  const user = data?.session?.user;
  if (!user) return null;
  const name = user.name?.trim() || user.email?.split("@")[0] || "player";
  return { id: user.id, name: name.slice(0, 24) };
}

/**
 * リーダーボードの情報を取得する
 * @param circuit 
 * @returns 
 */
export async function fetchLeaderboard(circuit: CircuitId): Promise<LeaderboardRow[]> {
  // top_laps というテーブルから情報を取得する。
  const { data, error } = await backend().rpc("top_laps", { p_circuit: circuit, p_limit: 10 });
  if (error) throw new Error(error.message);
  return (data ?? []) as LeaderboardRow[];
}

/** 
 * The signed-in player's own best lap on a circuit, or null.
 */
export async function fetchMyBest(circuit: CircuitId): Promise<number | null> {
  // lap_times というテーブルから情報を取得する。
  const { data, error } = await backend()
    .from("lap_times")
    .select("lap_ms")
    .eq("circuit", circuit)
    .order("lap_ms", { ascending: true })
    .limit(1);
  if (error) throw new Error(error.message);
  return data && data.length > 0 ? (data[0].lap_ms as number) : null;
}

/**
 * Lapの情報を保存する
 * @param input 
 */
export async function saveLap(input: {
  circuit: CircuitId;
  playerName: string;
  lapMs: number;
  path: PathSample[];
}) {
  // lap_times というテーブルに情報を保存する。
  const { error } = await backend().from("lap_times").insert({
    circuit: input.circuit,
    player_name: input.playerName,
    lap_ms: input.lapMs,
    path: input.path,
  });
  if (error) throw new Error(error.message);
}
