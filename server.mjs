import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { createStore, writeLiveScope } from "./lib/store.mjs";
import {
  executeCommand,
  prepareCampaign,
  StudioError,
} from "./shared/engine.mjs";
import {
  liveConfiguration,
  requireLiveConfiguration,
  runLive,
} from "./lib/live.mjs";
const root = path.dirname(fileURLToPath(import.meta.url));
const hosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const mimes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};
function respond(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}
async function body(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || ""))
    throw new StudioError("CONTENT_TYPE", "Use application/json.", 415);
  let size = 0;
  const parts = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 240000)
      throw new StudioError("BODY_TOO_LARGE", "Request is too large.", 413);
    parts.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    throw new StudioError("INVALID_JSON", "Invalid JSON body.");
  }
}
export async function createApp({
  storeFile,
  env = process.env,
  liveRunner,
  initialState,
} = {}) {
  const store = await createStore({ file: storeFile, initialState });
  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    try {
      let incoming;
      try {
        incoming = new URL(`http://${req.headers.host || ""}`);
      } catch {
        throw new StudioError("INVALID_HOST", "Invalid request host.", 403);
      }
      if (!hosts.has(incoming.hostname))
        throw new StudioError(
          "INVALID_HOST",
          "Only local host requests are accepted.",
          403,
        );
      const url = new URL(req.url, incoming),
        api = url.pathname.startsWith("/api/");
      if (api && req.headers["sec-fetch-site"] === "cross-site")
        throw new StudioError(
          "CROSS_SITE",
          "Cross-site API requests are not accepted.",
          403,
        );
      if (api && req.headers.origin) {
        let origin;
        try {
          origin = new URL(req.headers.origin);
        } catch {
          throw new StudioError("CROSS_SITE", "Invalid origin.", 403);
        }
        if (origin.origin !== incoming.origin)
          throw new StudioError(
            "CROSS_SITE",
            "Use this app from its local origin.",
            403,
          );
      }
      if (req.method === "GET" && url.pathname === "/api/bootstrap")
        return respond(res, 200, {
          state: store.read(),
          health: {
            mode: "local",
            storage: "atomic-json",
            demo: "Template and passage-based; no model calls.",
            live: liveConfiguration(env),
            publishing: false,
          },
        });
      if (req.method === "POST" && url.pathname === "/api/command") {
        const command = await body(req);
        let context = {};
        // Serialize the entire operation, including live scope creation: a simultaneous
        // identity edit cannot race against generation and source validation.
        const answer = await store.transact(async (state) => {
          if (
            command?.type === "campaign.generate" &&
            command.payload?.mode === "live"
          ) {
            requireLiveConfiguration(env);
            const prepared = prepareCampaign(state, command.payload),
              requestId = randomUUID();
            await writeLiveScope({ ...prepared, requestId }, store.file);
            const liveOutput = await (liveRunner
              ? liveRunner({
                  state: structuredClone(state),
                  ...prepared,
                  requestId,
                })
              : runLive({ ...prepared, requestId }, { env }));
            context = { liveOutput };
          }
          return executeCommand(state, command, context);
        });
        return respond(res, 200, answer);
      }
      if (api) throw new StudioError("NOT_FOUND", "API route not found.", 404);
      if (!["GET", "HEAD"].includes(req.method))
        throw new StudioError("METHOD_NOT_ALLOWED", "Method not allowed.", 405);
      const shared = /^\/shared\/(engine|retrieval|seed|visuals)\.mjs$/.test(
        url.pathname,
      );
      const base = path.join(root, shared ? "shared" : "public");
      let requested;
      try {
        requested = decodeURIComponent(
          shared
            ? url.pathname.replace("/shared/", "")
            : url.pathname === "/"
              ? "index.html"
              : url.pathname.slice(1),
        );
      } catch {
        throw new StudioError("NOT_FOUND", "File not found.", 404);
      }
      const target = path.resolve(base, requested);
      if (!target.startsWith(base + path.sep))
        throw new StudioError("NOT_FOUND", "File not found.", 404);
      let file;
      try {
        file = await readFile(target);
      } catch {
        throw new StudioError("NOT_FOUND", "File not found.", 404);
      }
      res.writeHead(200, {
        "Content-Type":
          mimes[path.extname(target)] || "application/octet-stream",
        "Cache-Control": "no-cache",
      });
      res.end(req.method === "HEAD" ? undefined : file);
    } catch (error) {
      respond(res, error.status || 500, {
        error: {
          code: error.code || "INTERNAL_ERROR",
          message: error.status
            ? error.message
            : "The request could not be completed.",
          ...(error.details ? { details: error.details } : {}),
        },
      });
    }
  });
  return {
    server,
    store,
    listen(port = 4191, host = "127.0.0.1") {
      if (host !== "127.0.0.1" && host !== "::1")
        throw new Error("Bind to loopback only.");
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () =>
          resolve(`http://${host}:${server.address().port}`),
        );
      });
    },
    close() {
      return new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const port = Number(process.env.PORT || 4191);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT must be an integer from 1 to 65535.");
  const app = await createApp();
  console.log(`Brand Content Studio listening at ${await app.listen(port)}`);
}
