// «مدينتك أذكى؟» — Render Node service.
//
// Serves the static game (index.html + assets + config.js) and mounts the
// match server from api/actions.js at POST /actions, so one free Render
// web service hosts both the site and real-player matchmaking.
// GitHub Pages keeps hosting the same static files and calls this service
// cross-origin (config.js points __GAMES_API_BASE__ here; CORS is handled
// in api/actions.js).
//
// Start: node server.js   (PORT env var, default 3000)

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import handler from "./api/actions.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.env.PORT || 3000);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

// Only the public site files are served — never source, .git, or config
// beyond the intentionally public config.js.
function publicPath(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath))
    .replace(/^(\.\.[/\\])+/, "")
    .replace(/^\/+/, "");
  if (clean === "" || clean === "." || clean === "index.html") return "index.html";
  if (clean === "config.js") return "config.js";
  if (["og-game-v2.jpg", "og-image.jpg", "icon-512.png", "robots.txt", "sitemap.xml"].includes(clean)) return clean;
  if (clean.startsWith("assets/") && !clean.includes("..")) return clean;
  return null;
}

function adaptResponse(res) {
  return {
    setHeader: (k, v) => res.setHeader(k, v),
    status(code) {
      res.statusCode = code;
      return this;
    },
    json(obj) {
      if (!res.headersSent) res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(obj));
    },
    end() {
      res.end();
    },
  };
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname === "/actions" || url.pathname === "/health") {
      let body = {};
      if (req.method === "POST") {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 16_384) {
            res.statusCode = 413;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "payload_too_large" }));
            return;
          }
          chunks.push(chunk);
        }
        try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        } catch {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "invalid_json" }));
          return;
        }
      }
      await handler(
        { method: req.method, headers: req.headers, body },
        adaptResponse(res),
      );
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.statusCode = 405;
      res.end("method_not_allowed");
      return;
    }
    const rel = publicPath(url.pathname);
    if (!rel) {
      res.statusCode = 404;
      res.end("not_found");
      return;
    }
    const data = await readFile(join(root, rel));
    res.statusCode = 200;
    res.setHeader("Content-Type", MIME[extname(rel)] || "application/octet-stream");
    // Hashed assets cache forever; HTML/config must revalidate so a new
    // deploy (or API base change) reaches players immediately.
    res.setHeader(
      "Cache-Control",
      rel.startsWith("assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    );
    res.end(req.method === "HEAD" ? undefined : data);
  } catch {
    if (!res.headersSent) res.statusCode = 500;
    res.end("server_error");
  }
});

server.listen(port, () => {
  console.log(`madinatak-azka listening on :${port}`);
});
