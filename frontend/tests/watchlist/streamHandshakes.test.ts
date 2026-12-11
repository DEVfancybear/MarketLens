import { strict as assert } from "node:assert";
import { test } from "node:test";

import { StreamHandshakes } from "../../src/services/market-data/providers/streamHandshakes";

test("the first feed socket is not queued, the next one while it handshakes is", () => {
  const handshakes = new StreamHandshakes<string>();
  assert.equal(handshakes.begin("mt5"), false);
  assert.equal(handshakes.begin("binance-futures"), true);
  assert.equal(handshakes.size, 2);
});

test("a socket that starts after the others opened is not queued", () => {
  const handshakes = new StreamHandshakes<string>();
  handshakes.begin("mt5");
  handshakes.begin("binance-futures");
  handshakes.end("mt5");
  handshakes.end("binance-futures");
  assert.equal(handshakes.size, 0);
  assert.equal(handshakes.begin("binance"), false);
});

test("ending a socket twice or one never begun is harmless", () => {
  const handshakes = new StreamHandshakes<string>();
  handshakes.end("mt5");
  handshakes.begin("mt5");
  handshakes.end("mt5");
  handshakes.end("mt5");
  assert.equal(handshakes.size, 0);
});
