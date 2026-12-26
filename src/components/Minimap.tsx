"use client";

import { useEffect, useMemo, useRef } from "react";
import { type GhostView, type Race, sampleAt } from "@/lib/engine";
import { fitToBox, type Track } from "@/lib/tracks";

const W = 176;
const H = 118;
const PAD = 14;

/** Top-down outline of the circuit with the car and the ghosts as dots. */
export function Minimap({
  track,
  race,
  ghosts,
}: {
  track: Track;
  race: Race;
  ghosts: GhostView[];
}) {
  const me = useRef<SVGCircleElement>(null);
  const dots = useRef<(SVGCircleElement | null)[]>([]);

  const map = useMemo(() => {
    const fit = fitToBox(track, W, H, PAD);
    return { to: fit.to, d: fit.svgPath(4), start: fit.to(track.center[0].x, track.center[0].y) };
  }, [track]);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const place = (el: SVGCircleElement | null, x: number, y: number) => {
        if (!el) return;
        const m = map.to(x, y);
        el.setAttribute("cx", m.x.toFixed(1));
        el.setAttribute("cy", m.y.toFixed(1));
      };
      place(me.current, race.x, race.y);
      const t = race.status === "ready" ? 0 : race.elapsedMs;
      for (const [i, g] of ghosts.entries()) {
        const s = sampleAt(g.path, t);
        if (s) place(dots.current[i], s.x, s.y);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [map, race, ghosts]);

  return (
    <svg className="minimap" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="コース全体の地図">
      <path d={map.d} className="minimap-road" />
      <rect
        x={map.start.x - 1.5}
        y={map.start.y - 5}
        width="3"
        height="10"
        className="minimap-start"
      />
      {ghosts.map((g, i) => (
        <circle
          key={g.name}
          ref={(el) => {
            dots.current[i] = el;
          }}
          r="3"
          className="minimap-ghost"
        />
      ))}
      <circle ref={me} r="4" className="minimap-me" />
    </svg>
  );
}
