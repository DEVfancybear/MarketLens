import assert from "node:assert/strict";
import { test } from "node:test";

import { APP_TITLE, formatDocumentTitle } from "../../src/components/layout/documentTitleFormat";

// TradingView tab titles measured 2026-12-09.
test("tab title shows symbol, price, arrow and daily change like TradingView", () => {
  assert.equal(
    formatDocumentTitle({ symbol: "USDCHF", last: 0.85556, changePct: -0.04, precision: 5 }),
    "USDCHF 0.85556 ▼ −0.04%",
  );
  assert.equal(
    formatDocumentTitle({
      symbol: "AUDUSD",
      last: 0.65912,
      changePct: 0.18,
      precision: 5,
      layoutName: "Unnamed",
    }),
    "AUDUSD 0.65912 ▲ +0.18% Unnamed",
  );
  assert.equal(
    formatDocumentTitle({ symbol: "BTCUSDm", last: 47154.15, changePct: 0, precision: 2 }),
    "BTCUSDm 47,154.15 0.00%",
  );
});

test("tab title falls back while the quote is missing", () => {
  assert.equal(formatDocumentTitle({ symbol: "EURUSDm", precision: 5 }), "EURUSDm");
  assert.equal(formatDocumentTitle({ symbol: "", precision: 2 }), APP_TITLE);
});
