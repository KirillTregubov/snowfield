// Serves the test apps to another device, with a page that runs every check there.
// For browsers Playwright can't drive, such as Safari on a phone or tablet.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { join } from "node:path";
import { type App, apps, appsDir, portOf, withPort } from "../e2e/apps.ts";

const address = process.argv[2];
if (!address || !net.isIP(address)) {
  console.error("Pass the IP address of this computer that the other device can reach.");
  process.exit(1);
}

const PAGE_PORT = 4839;
/** Added to an app's own port to get the one the device uses. */
const OFFSET = 140;
/** The same for files from another origin, which here is another port. */
const CDN_OFFSET = 180;

const file = (name: string) => readFileSync(join(import.meta.dirname, name), "utf8");
const reporter = `<script>${file("report.js")}</script>`;

/** Dev servers refuse unknown hosts, so requests look like they come from here. */
function localHeaders(app: App, headers: http.IncomingHttpHeaders) {
  const host = `localhost:${portOf(app)}`;
  const local: http.IncomingHttpHeaders = { ...headers, host, "accept-encoding": "identity" };
  if (local.origin) local.origin = `http://${host}`;
  delete local.referer;
  return local;
}

function proxy(app: App) {
  const target = { host: "localhost", port: portOf(app) };

  const server = http.createServer((request, response) => {
    const { searchParams } = new URL(request.url!, "http://localhost");
    const upstream = http.request(
      {
        ...target,
        method: request.method,
        path: request.url,
        headers: localHeaders(app, request.headers),
      },
      async (answer) => {
        const headers = { ...answer.headers };
        const type = headers["content-type"] ?? "";
        const isPage = type.includes("text/html");
        const policy = searchParams.get("policy");
        if (isPage && policy) headers["content-security-policy"] = `worker-src ${policy}`;
        if (app.cdn) headers["access-control-allow-origin"] = "*";

        // Those apps were built with this computer's own address in their links.
        const hasLinks = isPage || (app.cdn && type.includes("javascript"));
        if (!hasLinks) {
          response.writeHead(answer.statusCode!, headers);
          answer.pipe(response);
          return;
        }
        let body = (await answer.setEncoding("utf8").toArray()).join("");
        // Some builds leave out the optional <head> tag.
        if (isPage && searchParams.has("case")) {
          const start = body.includes("<head>") ? "<head>" : /<!doctype[^>]*>/i;
          body = body.replace(start, (tag) => tag + reporter);
        }
        body = body.replaceAll(
          `127.0.0.1:${portOf(app)}`,
          `${address}:${portOf(app) + CDN_OFFSET}`,
        );
        delete headers["content-length"];
        delete headers["transfer-encoding"];
        delete headers.etag;
        response.writeHead(answer.statusCode!, headers);
        response.end(body);
      },
    );
    upstream.on("error", () => response.writeHead(502).end());
    request.pipe(upstream);
  });

  // Live reload.
  server.on("upgrade", (request, socket, head) => {
    const upstream = net.connect(target, () => {
      const headers = Object.entries(localHeaders(app, request.headers));
      upstream.write(
        [`GET ${request.url} HTTP/1.1`, ...headers.map(([k, v]) => `${k}: ${v}`), "", ""].join(
          "\r\n",
        ),
      );
      upstream.write(head);
      upstream.pipe(socket).pipe(upstream);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
  });

  server.listen(portOf(app) + OFFSET, address);
  if (app.cdn) {
    http
      .createServer((request, response) => server.emit("request", request, response))
      .listen(portOf(app) + CDN_OFFSET, address);
  }
}

const casesFor = (app: App) => [
  { name: "worker", query: "", mode: "worker" },
  { name: "page", query: "worker=false", mode: "page" },
  { name: "own file", query: "workerUrl=/my-worker.js", mode: "worker" },
  { name: "missing file", query: "workerUrl=/missing.js", mode: "worker" },
  { name: "destroy", query: "destroy", mode: "worker" },
  { name: "policy self", query: "policy='self'", mode: app.noWorkerFile ? "page" : "worker" },
  {
    name: "policy self, own file",
    query: "policy='self'&workerUrl=/my-worker.js",
    mode: "worker",
  },
  {
    name: "policy self, missing file",
    query: "policy='self'&workerUrl=/missing.js",
    mode: app.noWorkerFile ? "page" : "worker",
  },
  { name: "policy none", query: "policy='none'", mode: "page" },
  { name: "stop while loading", query: "workerUrl=/missing.js&stop", mode: "none" },
];

const cases = apps.flatMap((app) =>
  casesFor(app).map(({ name, query, mode }) => ({
    app: app.name,
    name,
    mode,
    url: `http://${address}:${portOf(app) + OFFSET}/?${query}&case=${encodeURIComponent(name)}`,
  })),
);

const servers = apps.map((app) => {
  const [command, ...args] = withPort(app, app.serve).split(" ");
  return spawn(command!, args, {
    cwd: join(appsDir, app.name),
    stdio: "ignore",
    detached: true,
  });
});

function stop() {
  // Each one started its own processes, so end the whole group.
  for (const { pid } of servers) {
    try {
      process.kill(-pid!);
    } catch {}
  }
  process.exit();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

async function started(app: App) {
  for (let tries = 0; tries < 150; tries++) {
    try {
      await fetch(`http://localhost:${portOf(app)}`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  console.error(`${app.name} did not start`);
  stop();
}
await Promise.all(apps.map(started));
apps.forEach(proxy);

const page = file("index.html").replace("CASES", () => JSON.stringify(cases));
http
  .createServer(async (request, response) => {
    if (request.method === "POST") {
      console.log((await request.setEncoding("utf8").toArray()).join(""));
      response.end();
      return;
    }
    response.setHeader("content-type", "text/html");
    response.setHeader("cache-control", "no-store");
    response.end(page);
  })
  .listen(PAGE_PORT, address, () => console.log(`Open http://${address}:${PAGE_PORT}`));
