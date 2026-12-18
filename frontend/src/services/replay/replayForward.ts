import type { ReplaySessionSnapshot } from "../api/resources/replayApi";

/**
 * Whether Play / Next can move a Replay session forward.
 *
 * A session reads its bars when it is created. When it completes at the last of
 * them, the market may since have formed newer bars (a session restored after a
 * reload, or played slower than real time): the backend appends them on the
 * next Play / Next and reopens the session. So "completed" blocks forward moves
 * only while no newer bar can exist yet, or once the session's end time is hit.
 */
export function replayCanMoveForward(
  snapshot: Pick<ReplaySessionSnapshot, "status" | "simulatedTime" | "endTime" | "tracks"> | null | undefined,
  nowMs: number,
): boolean {
  if (!snapshot) return false;
  if (snapshot.status !== "completed") return true;
  if (snapshot.endTime && Date.parse(snapshot.simulatedTime) >= Date.parse(snapshot.endTime)) return false;
  return snapshot.tracks.some((track) => {
    const last = Date.parse(track.dataset.lastAvailableTime);
    const interval = track.dataset.baseIntervalSeconds * 1000;
    return Number.isFinite(last) && interval > 0 && nowMs >= last + interval;
  });
}
