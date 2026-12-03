import assert from "node:assert/strict";
import { test } from "node:test";

import {
  POSITION_INFO_BLOCKS,
  resolvePositionInfoBlocks,
  type PositionInfoBlock,
} from "../../src/types/drawing";
import {
  positionLevelText,
  positionMiddleLines,
} from "../../src/components/chart/drawing/tools/positionStatsText";

const ALL = new Set(POSITION_INFO_BLOCKS.map((block) => block.id));
const without = (...ids: PositionInfoBlock[]) => new Set([...ALL].filter((id) => !ids.includes(id)));
const tp = { offset: "7.10", percent: "2.030", ticks: "710", amount: "1250" };
const middle = { closed: true, pnl: "-7.10", qty: "35", riskReward: "1" };

// TradingView charting library (2026-12-03), one info block switched off at a time.
test("level labels follow TradingView's info blocks", () => {
  assert.equal(positionLevelText("tp", tp, ALL, false), "Target: 7.10 (2.030%) 710, Amount: 1250");
  assert.equal(positionLevelText("tp", tp, without("tpPriceOffset"), false), "2.030% 710, Amount: 1250");
  assert.equal(positionLevelText("tp", tp, without("tpPercentOffset"), false), "Target: 7.10 710, Amount: 1250");
  assert.equal(positionLevelText("tp", tp, without("tpTickOffset"), false), "Target: 7.10 (2.030%), Amount: 1250");
  assert.equal(positionLevelText("tp", tp, without("tpAmount"), false), "Target: 7.10 (2.030%) 710");
  assert.equal(
    positionLevelText("tp", tp, without("tpPriceOffset", "tpPercentOffset", "tpTickOffset"), false),
    "Amount: 1250",
  );
  assert.equal(
    positionLevelText("tp", tp, without("tpPriceOffset", "tpPercentOffset", "tpAmount"), false),
    "710",
  );
  assert.equal(
    positionLevelText("tp", tp, without("tpPriceOffset", "tpPercentOffset", "tpTickOffset", "tpAmount"), false),
    null,
  );
  assert.equal(positionLevelText("sl", tp, ALL, false), "Stop: 7.10 (2.030%) 710, Amount: 1250");
});

test("compact stats drop the names and join with spaces", () => {
  assert.equal(positionLevelText("tp", tp, ALL, true), "7.10 (2.030%) 710 1250");
  assert.equal(positionLevelText("tp", tp, without("tpPriceOffset"), true), "2.030% 710 1250");
  assert.deepEqual(positionMiddleLines(middle, ALL, true), ["-7.10 ~ 35", "1"]);
  assert.deepEqual(positionMiddleLines(middle, without("openClosePL"), true), ["35", "1"]);
  assert.deepEqual(positionMiddleLines(middle, without("qty"), true), ["-7.10", "1"]);
});

test("middle label lines follow PnL, Qty and risk/reward blocks", () => {
  assert.deepEqual(positionMiddleLines(middle, ALL, false), ["Closed PnL: -7.10, Qty: 35", "Risk/reward ratio: 1"]);
  assert.deepEqual(positionMiddleLines(middle, without("openClosePL"), false), ["Qty: 35", "Risk/reward ratio: 1"]);
  assert.deepEqual(positionMiddleLines(middle, without("qty"), false), ["Closed PnL: -7.10", "Risk/reward ratio: 1"]);
  assert.deepEqual(positionMiddleLines(middle, without("riskRewardRatio"), false), ["Closed PnL: -7.10, Qty: 35"]);
  assert.deepEqual(positionMiddleLines(middle, without("openClosePL", "qty", "riskRewardRatio"), false), []);
  assert.deepEqual(positionMiddleLines({ ...middle, closed: false }, ALL, false)[0], "Open PnL: -7.10, Qty: 35");
});

test("old drawings keep the stats their grouped positionStats showed", () => {
  assert.deepEqual(resolvePositionInfoBlocks({}), ALL);
  assert.deepEqual(resolvePositionInfoBlocks({ positionStats: [] }), ALL);
  assert.deepEqual(
    resolvePositionInfoBlocks({ positionStats: ["percent", "ticks", "amount", "rr"] }),
    ALL,
  );
  assert.deepEqual(
    resolvePositionInfoBlocks({ positionStats: ["percent"] }),
    new Set(["tpPriceOffset", "slPriceOffset", "openClosePL", "qty", "tpPercentOffset", "slPercentOffset"]),
  );
  // The new field wins, and an empty selection hides every block.
  assert.deepEqual(
    resolvePositionInfoBlocks({ positionStats: ["percent"], positionInfoBlocks: ["qty"] }),
    new Set(["qty"]),
  );
  assert.deepEqual(resolvePositionInfoBlocks({ positionInfoBlocks: [] }), new Set());
});
