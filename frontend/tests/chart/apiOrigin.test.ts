import assert from "node:assert/strict";
import test from "node:test";
import { apiOrigin } from "../../src/services/api/apiOrigin";

test("the page connects early to the API's origin only", () => {
  assert.equal(apiOrigin(" https://api.example.com/api/v1/ "), "https://api.example.com");
  assert.equal(apiOrigin("http://localhost:8080"), "http://localhost:8080");
  for (const value of ["", "  ", "/api", "api.example.com", "javascript:alert(1)", "ftp://example.com"]) {
    assert.equal(apiOrigin(value), undefined, value);
  }
});
