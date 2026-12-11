import assert from "node:assert/strict";
import { test } from "node:test";

import {
  indicatorLineStyleToPicker,
  pickerLineStyleToIndicator,
} from "../../src/components/toolbar/indicatorStyleLine";

test("Pine line styles map to the TradingView picker choices and back", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(indicatorLineStyleToPicker), [
    "solid",
    "dotted",
    "dashed",
    "dashed",
    "dotted",
  ]);
  assert.equal(indicatorLineStyleToPicker(Number.NaN), "solid");
  assert.equal(pickerLineStyleToIndicator("solid"), 0);
  assert.equal(pickerLineStyleToIndicator("dotted"), 1);
  assert.equal(pickerLineStyleToIndicator("dashed"), 2);
});
