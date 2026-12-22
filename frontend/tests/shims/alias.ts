import Module from "node:module";
import path from "node:path";

/**
 * Lets a Node test load a store that imports values through the `@/` alias:
 * `tsc` keeps the alias in its output, so resolve it to the compiled `src`.
 * The API client also gets an absolute base URL, which Node's fetch needs.
 * Import this file before the module under test.
 */
process.env.NEXT_PUBLIC_API_BASE_URL ??= "http://backend.test";
const root = path.resolve(__dirname, "../../src");
type Resolve = (request: string, ...rest: unknown[]) => string;
const internals = Module as unknown as { _resolveFilename: Resolve };
const resolve = internals._resolveFilename;
internals._resolveFilename = function (request, ...rest) {
  const target = request.startsWith("@/") ? path.join(root, request.slice(2)) : request;
  return resolve.call(this, target, ...rest);
};
