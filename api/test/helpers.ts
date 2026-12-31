import { readFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "../src/app.ts";
import { pgliteDb } from "../src/db.ts";
import type { Env } from "../src/otp.ts";

export const SECRET = "test-secret-test-secret-test-secret";
const schema = readFileSync(join(import.meta.dirname, "../schema.sql"), "utf8");

export async function setup(env: Env = {}, mockUrl?: string) {
  const pg = new PGlite();
  await pg.exec(schema);
  await pg.exec(schema); // idempotent
  const db = pgliteDb(pg);
  const clock = { t: Date.parse("2026-03-10T06:00:00Z") };
  const app = createApp({ db, env: { APP_SECRET: SECRET, ADMIN_PASSWORD: "pw", ...env }, now: () => new Date(clock.t), whatsappApi: mockUrl, brevoApi: mockUrl });

  async function call(method: string, path: string, opts: { body?: unknown; token?: string; cookie?: string; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { ...opts.headers };
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    if (opts.cookie) headers.cookie = opts.cookie;
    const body = opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
    const res = await app(new Request("http://localhost" + path, { method, headers, body }));
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, body: res.headers.get("content-type")?.startsWith("application/json") ? JSON.parse(text) : null };
  }

  async function admin() {
    const res = await call("POST", "/api/admin/login", { body: { password: "pw" }, headers: { "x-vsi": "1" } });
    const cookie = res.headers.get("set-cookie")!.split(";")[0];
    return (method: string, path: string, body?: unknown) => call(method, path, { body, cookie, headers: { "x-vsi": "1" } });
  }

  async function addPerson(n = 1) {
    const [row] = await db.q("INSERT INTO people (name, phone, code, category, department) VALUES ($1,$2,$3,'staff','Lab') RETURNING id", [
      `Person ${n}`,
      `+9190000000${String(n).padStart(2, "0")}`,
      `E${n}`,
    ]);
    return { id: row.id as number, phone: `90000000${String(n).padStart(2, "0")}` };
  }

  const demoCode = async (personId: number) =>
    (await db.q("SELECT demo_code FROM otps WHERE person_id = $1 ORDER BY id DESC LIMIT 1", [personId]))[0].demo_code as string;

  async function signIn(n = 1) {
    const p = await addPerson(n);
    await call("POST", "/api/otp/request", { body: { phone: p.phone } });
    const res = await call("POST", "/api/otp/verify", { body: { phone: p.phone, code: await demoCode(p.id) } });
    return { ...p, token: res.body.token as string };
  }

  return { db, clock, call, admin, addPerson, demoCode, signIn };
}

export async function mockServer(status = 200) {
  const requests: { url: string; headers: IncomingHttpHeaders; body: any }[] = [];
  const state = { status };
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    requests.push({ url: req.url!, headers: req.headers, body: JSON.parse(raw) });
    res.writeHead(state.status).end("{}");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { url, requests, state, close: () => (server.closeAllConnections(), server.close()) };
}
