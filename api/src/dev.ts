import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "./app.ts";
import { pgliteDb } from "./db.ts";
import { seed, SEED_CSV } from "./seed-data.ts";

const portal = resolve(import.meta.dirname, "../../portal");
const pg = new PGlite();
await pg.exec(readFileSync(join(import.meta.dirname, "../schema.sql"), "utf8"));
const db = pgliteDb(pg);
if (!existsSync(SEED_CSV)) console.warn("seed/people.csv is missing, seeding one person with phone 9000000001");
await seed(db, existsSync(SEED_CSV) ? undefined : "name,phone,code,category,department\nDemo person,9000000001,D1,staff,Demo");

const app = createApp({
  db,
  env: {
    ...process.env,
    APP_SECRET: "dev-only-secret-never-use-in-production",
    ADMIN_PASSWORD: "dev-admin",
  },
  files: (path) => {
    const full = resolve(portal, path);
    return full.startsWith(portal + sep) ? readFile(full).catch(() => null) : null;
  },
  qrWindow: Number(process.env.DEV_QR_WINDOW_SECONDS) || 30,
});

const port = Number(process.env.PORT) || 8787;
createServer(async (req, res) => {
  try {
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const request = new Request(new URL(`http://localhost${req.url}`), {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: hasBody ? (Readable.toWeb(req) as ReadableStream) : undefined,
      duplex: "half",
    } as RequestInit);
    const response = await app(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(400).end();
  }
}).listen(port, "0.0.0.0", () => console.log(`VSI Gate dev server on http://localhost:${port} (admin password dev-admin)`));
