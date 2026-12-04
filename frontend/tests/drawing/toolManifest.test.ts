import assert from "node:assert/strict";
import { test } from "node:test";

import { ALL_DRAWING_TOOL_IDS } from "../../src/types/drawing";
import {
  DRAWING_TOOLS,
  DRAWING_TOOL_GROUPS,
  DRAWING_TOOL_MANIFEST,
  MODE_TOOLS,
  formatDrawingToolShortcut,
  getDrawingToolForShortcut,
  getDrawingToolManifestEntry,
  isDrawingToolCreationEnabled,
  normalizeFavoriteDrawingTools,
  styleFamily,
} from "../../src/types/drawingToolManifest";

/** Shapes and positions whose TradingView settings dialog has no Coordinates tab. */
// Fib Wedge has no Coordinates tab on tradingview.com either (measured 2026-12-03).
const SHAPES_WITHOUT_COORDINATES = new Set<string>(["rotatedRect", "path", "ellipse", "polyline", "arc", "long", "short", "fibWedge",
  // Sector (TradingView "projection") dialog: Style and Visibility only (2026-12-03).
  "sector",
  // Text dialog: Text and Visibility; Image dialog: Style and Visibility (2026-12-04).
  "text", "image"]);

test("manifest has exactly one complete definition for every stable tool id", () => {
  assert.equal(DRAWING_TOOL_MANIFEST.length, ALL_DRAWING_TOOL_IDS.length);
  assert.equal(new Set(DRAWING_TOOL_MANIFEST.map((entry) => entry.id)).size, ALL_DRAWING_TOOL_IDS.length);
  assert.deepEqual(
    [...DRAWING_TOOLS, ...MODE_TOOLS].sort(),
    [...ALL_DRAWING_TOOL_IDS].sort(),
  );
  for (const id of ALL_DRAWING_TOOL_IDS) {
    const definition = getDrawingToolManifestEntry(id);
    assert.equal(definition.id, id);
    assert.ok(definition.officialDocs.length > 0, `${id} must have an official research source`);
    assert.ok(definition.officialDocs.every((url) => url.startsWith("https://www.tradingview.com/support/")));
  }
});

test("toolbar groups and defaults reference manifest entries", () => {
  for (const group of DRAWING_TOOL_GROUPS) {
    const entries = DRAWING_TOOL_MANIFEST.filter((entry) => entry.group === group.id);
    assert.ok(entries.length > 0, `${group.id} must contain tools`);
    assert.ok(entries.some((entry) => entry.id === group.defaultTool));
  }
  assert.equal(getDrawingToolManifestEntry("fib").preferredForCreation, false);
  assert.equal(getDrawingToolManifestEntry("fibRetracement").preferredForCreation, true);
});

test("every drawing declares one shared editing-handle topology", () => {
  const specialProfiles = new Map<string, string>([
    ["vertical", "none"],
    ["text", "none"],
    ["brush", "endpoints"],
    ["highlighter", "endpoints"],
    ["long", "position-6"],
    ["short", "position-6"],
    ["rectangle", "rect-8"],
    ["ellipse", "ellipse-axes-4"],
    ["table", "table-grid"],
    ["image", "corner-box-4"],
  ]);

  for (const definition of DRAWING_TOOL_MANIFEST) {
    const expected = specialProfiles.get(definition.id) ??
      (definition.persistent ? "raw-points" : "none");
    assert.equal(
      definition.handleProfile,
      expected,
      `${definition.id} handle profile`,
    );
  }
});

test("creation and style families are derived from the manifest", () => {
  assert.equal(getDrawingToolManifestEntry("brush").creationMode, "pointer-continuous");
  assert.equal(getDrawingToolManifestEntry("path").creationMode, "click-freeform");
  assert.equal(getDrawingToolManifestEntry("triangle").maxPoints, 3);
  // TradingView creates line tools 2px wide.
  assert.equal(getDrawingToolManifestEntry("trendline").defaultProperties.lineWidth, 2);
  assert.equal(styleFamily("rectangle"), "shape");
  assert.equal(styleFamily("emoji"), "text");
  assert.equal(styleFamily("trendline"), "line");
  assert.equal(getDrawingToolManifestEntry("text").overlayExtension, "text-editor");
  assert.equal(getDrawingToolManifestEntry("trendline").selectionTextEditor, "line-midpoint");
  assert.equal(getDrawingToolManifestEntry("ray").selectionTextEditor, "line-midpoint");
  assert.equal(getDrawingToolManifestEntry("extendedLine").selectionTextEditor, "line-midpoint");
  assert.equal(getDrawingToolManifestEntry("horizontal").defaultProperties.showPriceLabels, true);
  assert.equal(getDrawingToolManifestEntry("vertical").defaultProperties.showTimeLabel, true);
  assert.deepEqual(
    getDrawingToolManifestEntry("crossLine").settingsFeatures.filter((feature) => feature.endsWith("label")),
    ["price-label", "time-label"],
  );
  assert.deepEqual(getDrawingToolManifestEntry("crossLine").officialDocs, [
    "https://www.tradingview.com/support/solutions/43000477747-crossline-drawing-tool/",
  ]);
  assert.equal(getDrawingToolManifestEntry("trendline").angleConstraint, "45-degree");
  assert.equal(getDrawingToolManifestEntry("channel").selectionTextEditor, "line-midpoint");
  assert.deepEqual(getDrawingToolManifestEntry("regressionTrend").officialDocs, [
    "https://www.tradingview.com/support/solutions/43000518108-regression-trend-drawing-tool/",
  ]);
  // TradingView: dashed red base, blue deviation lines, 20% bands.
  assert.deepEqual(getDrawingToolManifestEntry("regressionTrend").defaultProperties, {
    lineWidth: 1,
    color: "#f23645",
    lineStyle: "dashed",
    opacity: 0.2,
    regressionUpperDeviation: 2,
    regressionLowerDeviation: -2,
    regressionUseUpperDeviation: true,
    regressionUseLowerDeviation: true,
    regressionSource: "close",
    regressionShowBaseLine: true,
    regressionShowUpperLine: true,
    regressionShowLowerLine: true,
    regressionExtendLines: false,
    regressionShowPearsonR: true,
    regressionUpColor: "#2962ff",
    regressionDownColor: "#2962ff",
  });
  // TradingView inputs (2026-12-03): Fixed range 1000 rows / 100 %, Anchored 24 rows / 70 %.
  for (const [tool, rows, valueArea] of [
    ["fixedVolumeProfile", 1000, 100],
    ["anchoredVolumeProfile", 24, 70],
  ] as const) {
    const definition = getDrawingToolManifestEntry(tool);
    assert.equal(definition.dataSnapshotDetail, "volume-profile");
    assert.equal(definition.defaultProperties.volumeProfileRows, rows);
    assert.equal(definition.defaultProperties.volumeProfileValueAreaPercent, valueArea);
    assert.ok(definition.settingsFeatures.includes("volume-profile-inputs"));
    assert.ok(definition.settingsFeatures.includes("volume-profile-style"));
  }
  assert.equal(getDrawingToolManifestEntry("brush").pointSimplificationTolerance, 0.75);
  // Measured on tradingview.com 2026-12-03: Highlighter #f23645 at 20%, 20 px;
  // Brush #00bcd4, 2 px, Background off (stroke colour at 20%).
  assert.deepEqual(getDrawingToolManifestEntry("highlighter").defaultProperties, {
    lineWidth: 20,
    color: "#f23645",
    opacity: 0.2,
  });
  assert.deepEqual(getDrawingToolManifestEntry("brush").defaultProperties, {
    lineWidth: 2,
    color: "#00bcd4",
    channelBackground: false,
    opacity: 0.2,
  });
  assert.deepEqual(
    getDrawingToolManifestEntry("highlighter").strokeControls?.widths,
    [8, 12, 20, 32, 48, 64, 80, 96],
  );
  assert.equal(getDrawingToolManifestEntry("brush").settingsFeatures.includes("coordinates"), false);
  assert.equal(getDrawingToolManifestEntry("rectangle").selectionTextEditor, "shape-center");
  assert.equal(getDrawingToolManifestEntry("long").settingsOverlay, "position-dialog");
  assert.equal(getDrawingToolManifestEntry("short").lifecycleExtension, "position-resolution");
  assert.equal(getDrawingToolManifestEntry("cursor").modeInteraction, "selection");
  assert.equal(getDrawingToolManifestEntry("dotCursor").modeInteraction, "selection");
  assert.equal(getDrawingToolManifestEntry("demonstrationCursor").modeInteraction, "demonstration");
  assert.equal(getDrawingToolManifestEntry("magicCursor").modeInteraction, "selection");
  assert.equal(getDrawingToolManifestEntry("eraser").modeInteraction, "erase");
  assert.equal(getDrawingToolManifestEntry("crosshair").modeInteraction, "selection");
  assert.equal(getDrawingToolManifestEntry("long").viewportCulling, "always-render");
  assert.equal(getDrawingToolManifestEntry("short").viewportCulling, "always-render");
  assert.equal(getDrawingToolManifestEntry("trendline").viewportCulling, "spatial");
  assert.equal(getDrawingToolManifestEntry("trendline").magnetEligible, true);
  assert.equal(getDrawingToolManifestEntry("text").magnetEligible, true);
  assert.equal(getDrawingToolManifestEntry("brush").magnetEligible, false);
  for (const definition of DRAWING_TOOL_MANIFEST.filter((entry) => entry.persistent)) {
    assert.equal(
      definition.magnetEligible,
      // Image is placed at the pane centre from its upload dialog: no click to snap.
      definition.creationMode !== "pointer-continuous" && definition.overlayExtension !== "image-upload",
      `${definition.id} magnet eligibility must follow its creation capability`,
    );
    // TradingView's Flat top/bottom and Disjoint channel dialogs have no
    // Coordinates tab (their second line is derived from the third click);
    // neither do the freehand Brush and Highlighter, nor the Rotated rectangle,
    // Path, Ellipse, Polyline and Arc shapes (all measured 2026-12-03).
    assert.equal(
      definition.settingsFeatures.includes("coordinates"),
      definition.channelSecondLine === undefined &&
        definition.creationMode !== "pointer-continuous" &&
        !SHAPES_WITHOUT_COORDINATES.has(definition.id),
      `${definition.id} coordinates tab must match TradingView`,
    );
  }
});

test("shift-number and modifier drawing shortcuts are derived from manifest chords", () => {
  assert.equal(getDrawingToolForShortcut({ key: "1", shiftKey: true }), "crosshair");
  assert.equal(getDrawingToolForShortcut({ key: "7", shiftKey: true }), "fibRetracement");
  assert.equal(getDrawingToolForShortcut({ key: "T", altKey: true }), "trendline");
  assert.equal(getDrawingToolForShortcut({ key: "h", altKey: true }), "horizontal");
  assert.equal(
    getDrawingToolForShortcut({ key: "R", altKey: true, shiftKey: true }),
    "rectangle",
  );
  assert.equal(getDrawingToolForShortcut({ key: "t" }), undefined);
  assert.equal(getDrawingToolForShortcut({ key: "1" }), undefined);
  assert.equal(getDrawingToolForShortcut({ key: "1", ctrlKey: true }), undefined);
  assert.equal(
    formatDrawingToolShortcut({ key: "r", altKey: true, shiftKey: true }),
    "Alt + Shift + R",
  );

  const signatures = DRAWING_TOOL_MANIFEST.flatMap((entry) =>
    entry.shortcuts.map((shortcut) => formatDrawingToolShortcut(shortcut)),
  );
  assert.equal(new Set(signatures).size, signatures.length);
});

test("favorite validation rejects unknown and ineligible ids and keeps order", () => {
  assert.deepEqual(
    normalizeFavoriteDrawingTools(["trendline", "unknown", "measure", "trendline", "cursor"]),
    ["trendline", "cursor"],
  );
});

test("Wave A rollout disables creation without removing manifest compatibility", () => {
  assert.equal(isDrawingToolCreationEnabled("datePriceRange", false), false);
  assert.equal(isDrawingToolCreationEnabled("note", false), false);
  assert.equal(isDrawingToolCreationEnabled("trendline", false), true);
  assert.equal(getDrawingToolManifestEntry("datePriceRange").persistent, true);
  assert.equal(isDrawingToolCreationEnabled("gannFan", true, false), false);
  assert.equal(isDrawingToolCreationEnabled("pitchfork", true, false), false);
  assert.equal(isDrawingToolCreationEnabled("trendline", true, false), true);
  assert.equal(isDrawingToolCreationEnabled("abcdPattern", true, true, false), false);
  assert.equal(isDrawingToolCreationEnabled("anchoredVWAP", true, true, true, false), false);
  assert.equal(isDrawingToolCreationEnabled("table", true, true, true, false), false);
  assert.deepEqual(getDrawingToolManifestEntry("elliottImpulse").coordinateLabels, ["Start", "1", "2", "3", "4", "5"]);
});
