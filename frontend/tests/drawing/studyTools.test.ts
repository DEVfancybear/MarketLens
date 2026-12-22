import assert from "node:assert/strict";
import { test } from "node:test";

import { decodeStudy, resolveStudy, studyRows, type StudyKind } from "../../src/types/studyTools";
import { getDrawingToolManifestEntry } from "../../src/types/drawingToolManifest";

// Study metadata and dialogs of TradingView, 2026-12-22.
test("the studies start with TradingView's own inputs", () => {
  const fixed = resolveStudy("fixed-profile", undefined);
  const anchored = resolveStudy("anchored-profile", undefined);
  for (const profile of [fixed, anchored]) {
    assert.deepEqual(
      [profile.rowsLayout, profile.rowSize, profile.volume, profile.valueArea, profile.width],
      ["rows", 24, "up-down", 70, 30],
    );
    assert.deepEqual(
      [profile.poc.visible, profile.valueAreaHigh.visible, profile.developingPoc.visible, profile.values.visible],
      [true, false, false, false],
    );
  }
  assert.deepEqual([fixed.placement, anchored.placement], ["left", "right"]);
  const vwap = resolveStudy("anchored-vwap", undefined);
  assert.deepEqual([vwap.band1, vwap.band2, vwap.band3], [true, false, false]);
  assert.deepEqual([vwap.multiplier1, vwap.multiplier2, vwap.multiplier3, vwap.source], [1, 2, 3, "hlc3"]);
});

test("every row of a dialog edits a value the study has", () => {
  for (const kind of ["anchored-vwap", "fixed-profile", "anchored-profile"] satisfies StudyKind[]) {
    const values = resolveStudy(kind, undefined) as unknown as Record<string, unknown>;
    const shown = studyRows(kind).flatMap((row) => [row.id, row.check]).filter((id) => id !== undefined);
    for (const id of shown) assert.ok(id in values, `${kind}: ${id}`);
    assert.deepEqual(Object.keys(values).filter((id) => !shown.includes(id)), kind === "anchored-profile" ? ["extendRight"] : []);
  }
  assert.ok(studyRows("fixed-profile").some((row) => row.id === "extendRight"));
});

test("a stored study keeps its valid values and drops the rest", () => {
  assert.deepEqual(decodeStudy("fixed-profile", { study: {
    rowSize: 0.4, valueArea: 250, width: -1, placement: "middle", volume: "delta", extendRight: "yes",
    up: "red; background: url(x)", down: "#123456", unknown: 1,
    poc: { visible: false, color: "theme", width: 99, style: "wavy" },
  } }), {
    rowSize: 1, valueArea: 100, width: 0, volume: "delta", down: "#123456",
    poc: { visible: false, color: "theme", width: 10, style: "solid" },
  });
  assert.equal(decodeStudy("anchored-vwap", { study: { source: "hlcc4", nothing: true } }), undefined);
  assert.equal(decodeStudy("anchored-vwap", {}), undefined);
});

test("profiles saved with flat fields keep what the user had chosen", () => {
  assert.deepEqual(decodeStudy("anchored-profile", {
    volumeProfileRows: 50,
    volumeProfileValueAreaPercent: 70,
    volumeProfilePlacement: "left",
    volumeProfileVolumeMode: "total",
    volumeProfileShowPointOfControl: false,
    color: "#dbdbdb",
    lineWidth: 2,
  }), {
    rowSize: 50,
    placement: "left",
    volume: "total",
    poc: { visible: false, color: "theme", width: 2, style: "solid" },
  });
  // Values already moved win over a leftover flat field.
  assert.equal(decodeStudy("fixed-profile", { volumeProfileRows: 50, study: { rowSize: 12 } })?.rowSize, 12);
});

// 1000 rows / 100 % came from one TradingView account's saved settings.
test("the old Fixed range default becomes TradingView's, a chosen value stays", () => {
  const old = { volumeProfileRows: 1000, volumeProfileValueAreaPercent: 100 };
  assert.equal(decodeStudy("fixed-profile", old), undefined);
  assert.deepEqual(decodeStudy("fixed-profile", { ...old, volumeProfileRows: 200 }), { rowSize: 200, valueArea: 100 });
  assert.deepEqual(decodeStudy("anchored-profile", old), { rowSize: 1000, valueArea: 100 });
});

test("the manifest names the study of each tool", () => {
  assert.equal(getDrawingToolManifestEntry("anchoredVWAP").study, "anchored-vwap");
  assert.equal(getDrawingToolManifestEntry("fixedVolumeProfile").study, "fixed-profile");
  assert.equal(getDrawingToolManifestEntry("anchoredVolumeProfile").study, "anchored-profile");
  assert.equal(getDrawingToolManifestEntry("regressionTrend").study, undefined);
});
