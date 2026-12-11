import assert from "node:assert/strict";
import { test } from "node:test";

import { stepTvNumber } from "../../src/components/ui/tvNumberStep";

test("a chevron steps the TradingView number field by one (70 -> 71)", () => {
  assert.equal(stepTvNumber("70", 1), 71);
  assert.equal(stepTvNumber("71", -1), 70);
});

test("steps keep the step's decimals and stay inside min / max", () => {
  assert.equal(stepTvNumber("0.1", 1, 0.2), 0.3);
  assert.equal(stepTvNumber("1.25", -1), 0.25);
  assert.equal(stepTvNumber("1", -1, 1, 1), 1);
  assert.equal(stepTvNumber("100", 1, 1, undefined, 100), 100);
});

test("text that is not a number steps from min, else 0", () => {
  assert.equal(stepTvNumber("", 1), 1);
  assert.equal(stepTvNumber("abc", -1, 1, 2), 2);
});
