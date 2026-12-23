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
    ["brush", "none"],
    ["highlighter", "none"],
    ["long", "position-6"],
    ["short", "position-6"],
    ["rectangle", "rect-8"],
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
  assert.equal(getDrawingToolManifestEntry("horizontal").defaultProperties.showPriceLabels, true);
  assert.equal(getDrawingToolManifestEntry("vertical").defaultProperties.showTimeLabel, true);
  assert.deepEqual(
    getDrawingToolManifestEntry("crossLine").settingsFeatures.filter((feature) => feature.endsWith("label")),
    ["price-label", "time-label"],
  );
  assert.deepEqual(getDrawingToolManifestEntry("crossLine").officialDocs, [
    "https://www.tradingview.com/support/solutions/43000477747-crossline-drawing-tool/",
  ]);
  assert.deepEqual(getDrawingToolManifestEntry("trendline").angleAnchors, [[0, 1], [1, 0]]);
  // Shift turns the channels' first line only while they are drawn (tradingview.com 2026-12-23).
  for (const tool of ["channel", "flatTopBottom", "disjointChannel", "ellipse"] as const) {
    const angles = getDrawingToolManifestEntry(tool).angleAnchors ?? [];
    assert.ok(angles.some(([anchor, around]) => anchor === 1 && around === 0), tool);
    assert.ok(!angles.some(([anchor, around]) => anchor === 2 && around < 2), tool);
  }
  for (const tool of ["fibRetracement", "fibExtension", "fibChannel", "pitchfork", "fibSpiral"] as const) {
    assert.equal(getDrawingToolManifestEntry(tool).angleAnchors, undefined, tool);
  }
  assert.deepEqual(getDrawingToolManifestEntry("regressionTrend").officialDocs, [
    "https://www.tradingview.com/support/solutions/43000518108-regression-trend-drawing-tool/",
  ]);
  // TradingView: dashed red base 1 px, blue deviation lines 2 px, 30% bands.
  assert.deepEqual(getDrawingToolManifestEntry("regressionTrend").defaultProperties, {
    lineWidth: 1,
    color: "#f23645",
    lineStyle: "dashed",
    opacity: 0.3,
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
    regressionUpWidth: 2,
    regressionUpStyle: "solid",
    regressionUpOpacity: 0.3,
    regressionDownColor: "#2962ff",
    regressionDownWidth: 2,
    regressionDownStyle: "solid",
    regressionDownOpacity: 0.3,
  });
  // Measured on tradingview.com 2026-12-03: Highlighter #f23645 at 20%, 20 px;
  // Brush #00bcd4, 2 px, Background off (stroke colour at 20%).
  assert.deepEqual(getDrawingToolManifestEntry("highlighter").defaultProperties, {
    lineWidth: 20,
    color: "#f23645",
    opacity: 0.2,
    strokeSmoothing: "average",
  });
  assert.deepEqual(getDrawingToolManifestEntry("brush").defaultProperties, {
    lineWidth: 2,
    color: "#00bcd4",
    channelBackground: false,
    opacity: 0.2,
    strokeSmoothing: "average",
  });
  assert.deepEqual(
    getDrawingToolManifestEntry("highlighter").strokeControls?.widths,
    [8, 12, 20, 32, 48, 64, 80, 96],
  );
  assert.equal(getDrawingToolManifestEntry("brush").settingsFeatures.includes("coordinates"), false);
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
  assert.equal(getDrawingToolManifestEntry("brush").magnetEligible, true);
  for (const definition of DRAWING_TOOL_MANIFEST.filter((entry) => entry.persistent)) {
    assert.equal(
      definition.magnetEligible,
      // Image is placed at the pane centre from its upload dialog: no click to snap.
      definition.overlayExtension !== "image-upload",
      `${definition.id} magnet eligibility must follow its creation capability`,
    );
    // TradingView's Flat top/bottom and Disjoint channel dialogs have no
    // Coordinates tab (their second line is derived from the third click);
    // neither do the freehand Brush and Highlighter, nor the Rotated rectangle,
    // Path, Ellipse, Polyline and Arc shapes (all measured 2026-12-03). An
    // Anchored VWAP has Inputs, Style and Visibility (2026-12-22), the Icons
    // group only Visibility, Icon also Style (2026-12-23).
    assert.equal(
      definition.settingsFeatures.includes("coordinates"),
      definition.channelSecondLine === undefined &&
        definition.creationMode !== "pointer-continuous" &&
        definition.study !== "anchored-vwap" &&
        definition.group !== "icons" &&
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

test("the tools whose text TradingView edits on the chart", () => {
  const byKind = (kind: "line" | "shape") => DRAWING_TOOL_MANIFEST
    .filter((entry) => entry.chartText === kind)
    .map((entry) => entry.id)
    .sort();
  // Measured 2026-12-22: a channel's text is only edited in the settings.
  assert.deepEqual(byKind("line"), ["arrow", "extendedLine", "horizontal", "infoLine", "ray", "trendline", "vertical"]);
  assert.deepEqual(byKind("shape"), ["circle", "ellipse", "rectangle"]);
  assert.equal(getDrawingToolManifestEntry("text").chartText, "edit");
  for (const tool of ["channel", "flatTopBottom", "disjointChannel"] as const) {
    assert.equal(getDrawingToolManifestEntry(tool).chartText, undefined);
    assert.ok(getDrawingToolManifestEntry(tool).settingsFeatures.includes("text"));
  }
});
