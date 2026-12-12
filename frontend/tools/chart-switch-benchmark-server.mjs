// Test-only origin for the chart benchmark bundle. Use the existing
// dev proxy on the same loopback origin as the development server.
import http from "node:http";
import next from "next";
import { createDevProxy, upstreamOrigin } from "./dev-api-proxy.mjs";

const port = 3000;
const hostname = "127.0.0.1";
const app = next({ dev: false, hostname, port });
await app.prepare();
const proxy = createDevProxy({
  port,
  upstream: upstreamOrigin(process.env.DEV_API_UPSTREAM || undefined),
  handleNext: app.getRequestHandler(),
  upgradeNext: app.getUpgradeHandler(),
});
const server = http.createServer(proxy.request);
server.on("upgrade", proxy.upgrade);
server.listen(port, hostname);
