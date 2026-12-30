// Serves plain files, looking in each folder in turn:
//   node static.ts <port> <folder>... [--cdn]
import { readFile } from "node:fs/promises";
import http from "node:http";
import { extname, join, normalize } from "node:path";

const args = process.argv.slice(2);
/** Load the packages from another host, which makes it another origin. */
const cdn = args.includes("--cdn");
const [port, ...folders] = args.filter((arg) => arg !== "--cdn");

const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
};

const server = async (request: http.IncomingMessage, response: http.ServerResponse) => {
  const { pathname } = new URL(request.url!, "http://localhost");
  const path = normalize(pathname === "/" ? "/index.html" : pathname);
  for (const folder of folders) {
    let body: Buffer | string;
    try {
      body = await readFile(join(folder, path));
    } catch {
      continue;
    }
    if (cdn && path === "/index.html") {
      body = String(body).replaceAll('"/node_modules/', `"http://127.0.0.1:${port}/node_modules/`);
    }
    response.setHeader("content-type", types[extname(path)] ?? "application/octet-stream");
    response.setHeader("access-control-allow-origin", "*");
    response.end(body);
    return;
  }
  response.writeHead(404).end();
};

// Only reachable from this computer.
for (const host of ["127.0.0.1", "::1"]) http.createServer(server).listen(Number(port), host);
