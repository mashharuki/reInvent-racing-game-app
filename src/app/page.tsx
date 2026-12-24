import { Suspense } from "react";
import { RacingGame } from "@/components/RacingGame";

export default function Home() {
  return (
    <Suspense fallback={null}>
      <RacingGame />
    </Suspense>
  );
}
