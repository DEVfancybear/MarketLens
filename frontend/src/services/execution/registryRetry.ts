const BASE_RETRY_MS = 2_000;
const MAX_REGISTRY_RETRY_MS = 60_000;

/**
 * Delay before the next execution-registry read after consecutive failures:
 * 2 s, 4 s, 8 s ... capped at one minute, so a gateway outage is not polled
 * every 2 s.
 */
export function registryRetryDelayMs(failures: number): number {
  if (failures <= 0) return 0;
  return Math.min(
    MAX_REGISTRY_RETRY_MS,
    BASE_RETRY_MS * 2 ** Math.min(failures - 1, 10),
  );
}
