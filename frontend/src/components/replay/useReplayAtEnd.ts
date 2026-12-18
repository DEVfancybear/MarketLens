import { useAtomValue } from "jotai";
import type { ReplaySessionSnapshot } from "@/services/api/resources/replayApi";
import { replayCanMoveForward } from "@/services/replay/replayForward";
import { wallClockAtom } from "@/store/marketDataStore";

/** True when Play / Next have nothing to move to (see replayCanMoveForward). */
export function useReplayAtEnd(snapshot: ReplaySessionSnapshot | null | undefined): boolean {
  const now = useAtomValue(wallClockAtom);
  return snapshot?.status === "completed" && !replayCanMoveForward(snapshot, now);
}
