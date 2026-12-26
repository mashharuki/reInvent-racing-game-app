import { RacingGame } from "@/components/RacingGame";
import { Suspense } from "react";

/**
 * Homeページコンポーネント
 * @returns 
 */
export default function Home() {
  return (
    <Suspense fallback={null}>
      <RacingGame />
    </Suspense>
  );
}
