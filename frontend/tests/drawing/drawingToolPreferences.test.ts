import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import {
  decodeDrawingToolPreferences,
  pickDrawingToolDefaults,
  resolveDrawingCreationDefaults,
} from "../../src/components/chart/drawing/settings/drawingToolPreferences";
import { DEFAULT_EMOJI_SELECTION } from "../../src/types/emojiCatalog";

test("tool defaults retain configurable fields but never object state or geometry", () => {
  const drawing: Drawing = {
    id: "rect-1",
    tool: "rectangle",
    color: "#abcdef",
    lineWidth: 3,
    fillColor: "#123456",
    opacity: 0.4,
    text: "object-specific content",
    visible: false,
    locked: true,
    zIndex: 42,
    points: [{ time: 10, price: 20 }, { time: 30, price: 40 }],
  };

  assert.deepEqual(pickDrawingToolDefaults(drawing), {
    color: "#abcdef",
    lineWidth: 3,
    fillColor: "#123456",
    opacity: 0.4,
  });
});

test("creation defaults layer manifest, current color, and per-tool user settings", () => {
  const defaults = resolveDrawingCreationDefaults(
    "trendline",
    {
      color: "#ff0000",
      lineWidth: 4,
      lineStyle: "dashed",
      points: [{ time: 999, price: 999 }],
      id: "must-not-leak",
    },
    "#2962ff",
  );

  assert.equal(defaults.color, "#ff0000");
  assert.equal(defaults.lineWidth, 4);
  assert.equal(defaults.lineStyle, "dashed");
  assert.equal(defaults.points, undefined);
  assert.equal(defaults.id, undefined);

  const highlighter = resolveDrawingCreationDefaults(
    "highlighter",
    undefined,
    "#ffd54f",
  );
  // TradingView Highlighter defaults (measured 2026-12-03): the manifest
  // colour wins over the current toolbar colour.
  assert.equal(highlighter.lineWidth, 20);
  assert.equal(highlighter.opacity, 0.2);
  assert.equal(highlighter.color, "#f23645");

  const regression = resolveDrawingCreationDefaults(
    "regressionTrend",
    undefined,
    "#2962ff",
  );
  assert.deepEqual(
    {
      regressionUpperDeviation: regression.regressionUpperDeviation,
      regressionLowerDeviation: regression.regressionLowerDeviation,
      regressionUseUpperDeviation: regression.regressionUseUpperDeviation,
      regressionUseLowerDeviation: regression.regressionUseLowerDeviation,
      regressionSource: regression.regressionSource,
      regressionShowBaseLine: regression.regressionShowBaseLine,
      regressionShowUpperLine: regression.regressionShowUpperLine,
      regressionShowLowerLine: regression.regressionShowLowerLine,
      regressionExtendLines: regression.regressionExtendLines,
      regressionShowPearsonR: regression.regressionShowPearsonR,
    },
    {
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
    },
  );

  // Defaults saved before 2026-12-22 used flat fields.
  const profile = resolveDrawingCreationDefaults(
    "fixedVolumeProfile",
    { volumeProfileRows: 48, volumeProfilePlacement: "right" } as Partial<Drawing>,
    "#2962ff",
  );
  assert.deepEqual(profile.study, { rowSize: 48, placement: "right" });
  assert.equal("volumeProfileRows" in profile, false);
  assert.equal(resolveDrawingCreationDefaults("fixedVolumeProfile", undefined, "#2962ff").study, undefined);
});

test("a study tool's saved defaults carry its changed options", () => {
  const study = { rowSize: 50, volume: "total", poc: { visible: false, color: "theme", width: 2, style: "solid" } } as const;
  const drawing: Drawing = {
    id: "profile", tool: "anchoredVolumeProfile", color: "#2962ff", lineWidth: 1.5, points: [{ time: 1, price: 2 }], study,
  };
  assert.deepEqual(pickDrawingToolDefaults(drawing).study, study);
  assert.deepEqual(resolveDrawingCreationDefaults(drawing.tool, pickDrawingToolDefaults(drawing), "#000").study, study);
});

test("preference decoder rejects unknown versions, tools, and unsafe fields", () => {
  assert.deepEqual(decodeDrawingToolPreferences({ version: 99, keepDrawing: true }), {
    version: 1,
    keepDrawing: false,
    magnetEnabled: false,
    magnetMode: "weak",
    snapToIndicators: false,
    lockDrawings: false,
    hideScope: "drawings",
    hideActive: false,
    valuesTooltipOnLongPress: true,
    toolDefaults: {},
    emojiSelection: DEFAULT_EMOJI_SELECTION,
    emojiRecents: [],
  });

  const decoded = decodeDrawingToolPreferences({
    version: 1,
    keepDrawing: true,
    magnetEnabled: true,
    magnetMode: "strong",
    toolDefaults: {
      trendline: {
        color: "#00ff00",
        lineWidth: 2,
        points: [{ time: 1, price: 2 }],
        visible: false,
      },
      unknownTool: { color: "red" },
    },
  });

  assert.equal(decoded.keepDrawing, true);
  assert.equal(decoded.magnetEnabled, true);
  assert.equal(decoded.magnetMode, "strong");
  assert.equal(decoded.snapToIndicators, false);
  assert.deepEqual(decoded.toolDefaults.trendline, {
    color: "#00ff00",
    lineWidth: 2,
  });
  assert.equal((decoded.toolDefaults as Record<string, unknown>).unknownTool, undefined);
});

test("emoji selection is a safe synced default while ordinary drawing text stays object-specific", () => {
  const emoji: Drawing = {
    id: "emoji-1",
    tool: "icon",
    color: "#089981",
    lineWidth: 1.5,
    text: "◆︎",
    iconSize: 140,
    rotation: 1,
    points: [{ time: 10, price: 20 }],
  };
  // TradingView: the next one is 72 px and upright again, whatever was done to this one.
  assert.deepEqual(pickDrawingToolDefaults(emoji), { text: "◆︎", color: "#089981" });

  const resolved = resolveDrawingCreationDefaults("icon", { text: "◆︎", iconSize: 140 }, "#089981");
  assert.deepEqual([resolved.text, resolved.iconSize, resolved.color], ["◆︎", 72, "#2962ff"]);

  const rectangle = resolveDrawingCreationDefaults(
    "rectangle",
    { text: "must not become a default" },
    "#2962ff",
  );
  assert.equal(rectangle.text, undefined);
});

test("preference decoder validates backend-synced emoji selection and recent history", () => {
  const decoded = decodeDrawingToolPreferences({
    version: 1,
    keepDrawing: false,
    magnetEnabled: false,
    magnetMode: "weak",
    snapToIndicators: false,
    toolDefaults: {
      emoji: { text: "🐂📈", fontSize: 36 },
    },
    emojiSelection: { kind: "sticker", value: "🐂📈" },
    emojiRecents: [
      { kind: "sticker", value: "🐂📈" },
      { kind: "sticker", value: "🐂📈" },
      { kind: "icon", value: "not-in-catalog" },
      { kind: "emoji", value: "😊" },
    ],
  });

  assert.deepEqual(decoded.emojiSelection, {
    kind: "sticker",
    value: "🐂📈",
  });
  assert.deepEqual(decoded.emojiRecents, [
    { kind: "sticker", value: "🐂📈" },
    { kind: "emoji", value: "😊" },
  ]);
  // One tool held the pictures of all three tabs before 2026-12-23.
  assert.deepEqual(decoded.toolDefaults.sticker, { text: "🐂📈" });
  assert.equal(decoded.toolDefaults.emoji?.text, undefined);
});

test("legacy indicator magnet preference migrates to an independent source toggle", () => {
  const decoded = decodeDrawingToolPreferences({
    version: 1,
    keepDrawing: false,
    magnetEnabled: true,
    magnetMode: "indicator",
    toolDefaults: {},
  });
  assert.equal(decoded.magnetMode, "weak");
  assert.equal(decoded.snapToIndicators, true);
});

test("position input preferences persist without carrying projected price geometry", () => {
  const position: Drawing = {
    id: "long-1",
    tool: "long",
    color: "#089981",
    lineWidth: 1,
    points: [{ time: 1, price: 100 }],
    accountSize: 10_000,
    riskValue: 1,
    riskUnit: "%",
    stop: 99,
    target: 102,
  };

  const defaults = pickDrawingToolDefaults(position);
  assert.equal(defaults.accountSize, 10_000);
  assert.equal(defaults.riskValue, 1);
  assert.equal(defaults.riskUnit, "%");
  assert.equal(defaults.stop, undefined);
  assert.equal(defaults.target, undefined);
  assert.equal(defaults.points, undefined);
});
