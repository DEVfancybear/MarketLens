import assert from "node:assert/strict";
import test from "node:test";
import { pineTimeframe, pineTimeframeOptions } from "../../src/components/toolbar/pineTimeframeOptions";

test("a timeframe input lists the chart and the timeframes of its menu", () => {
  const options = pineTimeframeOptions("");
  assert.deepEqual(options[0], { value: "", label: "Chart" });
  assert.deepEqual(options.slice(1).map(({ value }) => value), ["1", "3", "5", "15", "30", "60", "120", "240", "1D", "1W", "1M"]);
  assert.equal(options.find(({ value }) => value === "240")?.label, "4 hours");
  assert.equal(pineTimeframe("1M"), "1M", "a month is not a minute");
});

test("the value of a script is always one of the options", () => {
  const chosen = (value: string, options?: string[]) => pineTimeframeOptions(value, options).filter((option) => option.value === value);
  assert.deepEqual(chosen("D"), [{ value: "D", label: "1 day" }]);
  assert.deepEqual(chosen("60"), [{ value: "60", label: "1 hour" }]);
  assert.deepEqual(chosen("45"), [{ value: "45", label: "45" }]);
  assert.equal(pineTimeframeOptions("D").length, pineTimeframeOptions("").length);
  assert.deepEqual(pineTimeframeOptions("60", ["60", "D"]), [{ value: "60", label: "60" }, { value: "D", label: "D" }]);
});
