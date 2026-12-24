import { useMemo } from "react";
import { buildTrack, type Circuit } from "@/lib/tracks";

/** Small outline of a circuit, for the circuit list. */
export function TrackThumb({ circuit }: { circuit: Circuit }) {
  const d = useMemo(() => {
    const { center } = buildTrack(circuit);
    const xs = center.map((p) => p.x);
    const ys = center.map((p) => p.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const w = Math.max(...xs) - minX;
    const h = Math.max(...ys) - minY;
    const k = 44 / Math.max(w, h);
    const ox = (56 - w * k) / 2;
    const oy = (40 - h * k) / 2;
    // Every 6th sample is enough for an outline this small.
    const pts = center.filter((_, i) => i % 6 === 0);
    return `${pts
      .map(
        (p, i) =>
          `${i === 0 ? "M" : "L"}${(ox + (p.x - minX) * k).toFixed(1)} ${(oy + (p.y - minY) * k).toFixed(1)}`,
      )
      .join("")}Z`;
  }, [circuit]);

  return (
    <svg className="thumb" viewBox="0 0 56 40" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}
