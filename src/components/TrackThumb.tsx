import { buildTrack, type Circuit, fitToBox } from "@/lib/tracks";
import { useMemo } from "react";

/** 
 * Small outline of a circuit, for the circuit list.
 */
export function TrackThumb({ circuit }: { circuit: Circuit }) {
  const d = useMemo(() => fitToBox(buildTrack(circuit), 56, 40, 4).svgPath(6), [circuit]);

  return (
    <svg className="thumb" viewBox="0 0 56 40" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}
