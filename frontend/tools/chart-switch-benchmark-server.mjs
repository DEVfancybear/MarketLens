// Test-only origin for the chart benchmark bundle. Use the existing
// dev proxy on the same loopback origin as the development server.
import http from "node:http";
import next from "next";
import { createDevProxy, upstreamOrigin } from "./dev-api-proxy.mjs";

const port = Number(process.env.PLAYWRIGHT_PORT ?? "3000");
const hostname = "127.0.0.1";
const app = next({ dev: false, hostname, port });
await app.prepare();
const proxy = createDevProxy({
  port,
  upstream: upstreamOrigin(process.env.DEV_API_UPSTREAM || undefined),
  handleNext: app.getRequestHandler(),
  upgradeNext: app.getUpgradeHandler(),
});
// The public API accepts POSTs only from registered origins. On any
// other port, send indicator and calendar POSTs to a local Go API (its CORS_ALLOWED_ORIGINS lists this origin).
const compute = process.env.CHART_BENCHMARK_COMPUTE_UPSTREAM
  ? createDevProxy({ port, upstream: upstreamOrigin(process.env.CHART_BENCHMARK_COMPUTE_UPSTREAM), handleNext: app.getRequestHandler(), upgradeNext: app.getUpgradeHandler() })
  : proxy;
const server = http.createServer((req, res) =>
  (/^\/api\/v1\/(indicator-runtime|chart)\//.test(req.url ?? "") ? compute : proxy).request(req, res));
server.on("upgrade", proxy.upgrade);
server.listen(port, hostname);
