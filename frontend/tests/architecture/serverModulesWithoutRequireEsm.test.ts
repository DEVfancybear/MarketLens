import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

// Vercel's function runtime has require(esm) disabled even on Node 24: a
// CommonJS dependency that require()s an ESM-only package crashes the route at
// load (every /api/push/* returned an empty 500 with firebase-admin 14 ->
// jwks-rsa 4 -> jose 6). Load the server SDK the same way here.
test("firebase-admin loads without Node's require(esm)", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--no-experimental-require-module",
      "-e",
      "require('firebase-admin/app'); require('firebase-admin/auth'); require('firebase-admin/messaging');",
    ],
    { cwd: process.cwd(), encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
});
