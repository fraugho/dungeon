import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT || 3001);
const DIR = path.dirname(fileURLToPath(import.meta.url));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

const SDK_CANDIDATES = [
  path.join(DIR, "node_modules/@evenrealities/even_hub_sdk/dist/index.js"),
  path.join(DIR, "../flash/node_modules/@evenrealities/even_hub_sdk/dist/index.js"),
  path.join(DIR, "../tabs/node_modules/@evenrealities/even_hub_sdk/dist/index.js"),
];

function resolvePath(urlPath) {
  if (urlPath === "/" || urlPath === "/index.html") {
    return path.join(DIR, "index.html");
  }

  if (urlPath === "/app.js") {
    return path.join(DIR, "app.js");
  }

  if (urlPath === "/sdk.js") {
    return SDK_CANDIDATES.find((candidate) => fs.existsSync(candidate)) ?? null;
  }

  return null;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const filePath = resolvePath(url.pathname);

  if (!filePath) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("not found");
    return;
  }

  try {
    const content = fs.readFileSync(filePath);
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(content);
  } catch (error) {
    const status = url.pathname === "/sdk.js" ? 503 : 404;
    const message =
      status === 503
        ? "sdk unavailable: install @evenrealities/even_hub_sdk or keep ../flash or ../tabs nearby"
        : "not found";
    res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(message);
  }
});

server.listen(PORT, () => {
  console.log(`[game] http://localhost:${PORT}`);
  console.log(`[game] evenhub-simulator http://localhost:${PORT}`);
});
