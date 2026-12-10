import assert from "node:assert/strict";
import test from "node:test";
import { chartDataNotice, shouldShowChartLoading } from "../../src/components/chart/chartLoadingPolicy";

test("warm cached candles never show a blocking loading overlay", () => {
  assert.equal(
    shouldShowChartLoading({
      benchmark: false,
      replayOwnsChart: false,
      replayConnecting: false,
      loading: true,
      candleCount: 120,
    }),
    false,
  );
});

test("cold live history still shows the loading overlay", () => {
  assert.equal(
    shouldShowChartLoading({
      benchmark: false,
      replayOwnsChart: false,
      replayConnecting: false,
      loading: true,
      candleCount: 0,
    }),
    true,
  );
});

test("a failed history load replaces the endless loading indicator with an error", () => {
  const base = {
    benchmark: false,
    replayOwnsChart: false,
    replayConnecting: false,
    loading: true,
    candleCount: 0,
    selectionKey: "XAUUSD:15m",
    invalidSymbol: false,
    historyError: null,
  };
  assert.deepEqual(chartDataNotice(base), { kind: "loading" });
  const historyError = { key: "XAUUSD:15m", message: "Backend error (502).", retrying: true };
  assert.deepEqual(chartDataNotice({ ...base, historyError }), {
    kind: "error",
    message: "Backend error (502).",
    retrying: true,
  });
  // The error belongs to another selection (the user switched interval): still loading.
  assert.deepEqual(
    chartDataNotice({ ...base, historyError: { ...historyError, key: "XAUUSD:1h" } }),
    { kind: "loading" },
  );
  // Candles, an invalid symbol or a benchmark: nothing over the chart.
  assert.equal(chartDataNotice({ ...base, historyError, candleCount: 10 }), null);
  assert.equal(chartDataNotice({ ...base, historyError, invalidSymbol: true }), null);
  assert.equal(chartDataNotice({ ...base, historyError, benchmark: true }), null);
  // A failed non-retrying load that finished loading still explains the empty chart.
  assert.deepEqual(
    chartDataNotice({ ...base, loading: false, historyError: { ...historyError, retrying: false } }),
    { kind: "error", message: "Backend error (502).", retrying: false },
  );
});
