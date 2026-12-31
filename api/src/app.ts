import { randomBytes, randomInt } from "node:crypto";
import QRCode from "qrcode";
import type { Db, Query } from "./db.ts";
import { checkChannel, sendOtp, type Env } from "./otp.ts";
import { csvCell, hmac, istDateTime, istDate, istDayStart, normalizePhone, parseCsv, qrSig, qrText, safeEqual, screenKey, sha256 } from "./util.ts";

export interface Options {
  db: Db;
  env: Env;
  /** Portal file by path such as "index.html" or "fonts/a.woff2". */
  files?: (path: string) => Uint8Array | null | Promise<Uint8Array | null>;
  qrWindow?: number;
  now?: () => Date;
  whatsappApi?: string;
  brevoApi?: string;
}

class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}
const fail = (status: number, code: string, message: string): never => {
  throw new ApiError(status, code, message);
};
const notFound = () => fail(404, "not_found", "That was not found");
const signedOut = () => fail(401, "unauthorized", "Please sign in again");

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });

const MAX_BODY = 1024 * 1024;
async function readBody(req: Request): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (req.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_BODY) fail(400, "too_large", "That is too large to upload");
    chunks.push(chunk);
  }
  if (!size) return {};
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {}
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "bad_request", "The request could not be read");
  return body as Record<string, unknown>;
}

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  svg: "image/svg+xml",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
};
const CSP =
  "default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

const CATEGORIES = ["staff", "student", "visitor"];
const PERSON = "p.id, p.name, p.phone, p.code, p.category, p.department, p.email, p.active";
const person = (r: any) => ({ id: r.id, name: r.name, phone: r.phone, code: r.code, category: r.category, department: r.department, email: r.email, active: r.active });

const EVENTS = `SELECT e.id, e.direction, e.source, e.at, g.name AS gate, p.id AS person_id, p.name, p.code, p.category, p.department
  FROM events e JOIN people p ON p.id = e.person_id LEFT JOIN gates g ON g.id = e.gate_id`;
// pg returns bigint as a string, PGlite as a number.
const event = (r: any) => ({
  id: Number(r.id),
  direction: r.direction,
  source: r.source,
  at: r.at.toISOString(),
  gate: r.gate,
  person: { id: r.person_id, name: r.name, code: r.code, category: r.category, department: r.department },
});
const eventById = async (q: Query, id: unknown) => event((await q(`${EVENTS} WHERE e.id = $1`, [id]))[0]);
const lastEvent = async (q: Query, personId: number) =>
  (await q(`${EVENTS} WHERE e.person_id = $1 ORDER BY e.id DESC LIMIT 1`, [personId]))[0];

// Each person's newest event.
const LAST = "SELECT DISTINCT ON (person_id) person_id, direction, at, gate_id FROM events ORDER BY person_id, id DESC";

const like = (s: string) => `%${s.replace(/[\\%_]/g, "\\$&")}%`;
const intId = (s: string) => (/^\d{1,9}$/.test(s) ? Number(s) : notFound());

function text(value: unknown, label: string, required = true): string {
  const s = typeof value === "string" ? value.trim() : value === undefined && !required ? "" : null;
  if (s === null || (required && !s) || s.length > 100 || s.includes("\0")) fail(400, "invalid", `Enter a valid ${label}`);
  return s!;
}

function emailAddress(value: unknown): string | null {
  const s = typeof value === "string" ? value.trim().toLowerCase() : value === null ? "" : undefined;
  if (s === "") return null;
  if (!s || s.length > 100 || !/^[^\s@\0]+@[^\s@\0]+\.[^\s@\0]+$/.test(s)) fail(400, "invalid", "Enter a valid email address");
  return s!;
}

/** Validates the person fields present in body. `all` requires every field, as for a new person. */
function personFields(body: Record<string, unknown>, all: boolean) {
  const out: Record<string, string | boolean | null> = {};
  const has = (k: string) => all || body[k] !== undefined;
  if (has("name")) out.name = text(body.name, "name");
  if (has("phone")) out.phone = normalizePhone(body.phone) ?? fail(400, "invalid_phone", "Enter a 10 digit mobile number");
  if (has("code")) out.code = text(body.code, "code");
  if (has("category")) {
    const c = text(body.category, "category").toLowerCase();
    out.category = CATEGORIES.includes(c) ? c : fail(400, "invalid", "Category must be staff, student or visitor");
  }
  if (has("department")) out.department = text(body.department, "department", false);
  if (body.email !== undefined) out.email = emailAddress(body.email);
  if (!all && body.active !== undefined) {
    out.active = typeof body.active === "boolean" ? body.active : fail(400, "invalid", "Active must be true or false");
  }
  return out;
}

const DUPLICATE = "That phone number or code is already in use";
const duplicate = (e: any): never => {
  if (e?.code === "23505") fail(409, "duplicate", DUPLICATE);
  throw e;
};

export const CSV_HEADER = ["name", "phone", "code", "category", "department"];
const COLUMNS = [...CSV_HEADER, "email"];
const INSERT_PERSON = "INSERT INTO people AS p (name, phone, code, category, department, email) VALUES ($1,$2,$3,$4,$5,$6)";
const values = (f: Record<string, unknown>) => COLUMNS.map((k) => f[k] ?? null);
export async function importPeople(q: Query, csv: unknown) {
  if (typeof csv !== "string") fail(400, "bad_csv", "Choose a CSV file");
  const [header, ...rows] = parseCsv(csv as string);
  const given = header?.cells.map((c) => c.trim().toLowerCase()) ?? [];
  const columns = given.length === COLUMNS.length ? COLUMNS : CSV_HEADER;
  if (given.join() !== columns.join()) fail(400, "bad_csv", `The first line must be ${CSV_HEADER.join(",")}, with email as an optional last column`);
  if (rows.length > 2000) fail(400, "too_many_rows", "Import at most 2000 rows at a time");
  let added = 0;
  const errors: { line: number; message: string }[] = [];
  for (const { line, cells } of rows) {
    try {
      if (cells.length !== columns.length) fail(400, "invalid", `Expected ${columns.length} columns with matching quotes`);
      const f = personFields(Object.fromEntries(columns.map((k, i) => [k, cells[i]])), true);
      const inserted = await q(`${INSERT_PERSON} ON CONFLICT DO NOTHING RETURNING id`, values(f));
      if (!inserted.length) fail(409, "duplicate", DUPLICATE);
      added++;
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      errors.push({ line, message: e.message });
    }
  }
  return { added, errors };
}

type Ctx = { req: Request; url: URL; id: string; body: () => Promise<Record<string, unknown>> };
type Auth = "none" | "person" | "admin";

export function createApp({ db, env, files, qrWindow = 30, now = () => new Date(), whatsappApi, brevoApi }: Options) {
  const secret = env.APP_SECRET ?? "";
  const password = env.ADMIN_PASSWORD ?? "";
  if (secret.length < 32) throw new Error("APP_SECRET must be at least 32 characters");
  if (!password) throw new Error("ADMIN_PASSWORD is not set");
  const channel = checkChannel(env);

  const bearer = (req: Request) => /^Bearer (\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  const adminCookie = (req: Request) => /(?:^|;\s*)vsi_admin=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];

  async function newSession(personId: number | null, seconds: number) {
    const token = randomBytes(32).toString("base64url");
    await db.q("DELETE FROM sessions WHERE expires_at <= $1", [now()]);
    await db.q("INSERT INTO sessions (token_hash, person_id, is_admin, expires_at) VALUES ($1,$2,$3,$4)", [
      sha256(token),
      personId,
      personId === null,
      new Date(now().getTime() + seconds * 1000),
    ]);
    return token;
  }

  async function sessionPerson(req: Request) {
    const token = bearer(req);
    if (!token) return signedOut();
    const [row] = await db.q(
      `SELECT ${PERSON} FROM sessions s JOIN people p ON p.id = s.person_id WHERE s.token_hash = $1 AND s.expires_at > $2`,
      [sha256(token), now()],
    );
    return row ? person(row) : signedOut();
  }

  async function requireAdmin(req: Request) {
    const token = adminCookie(req);
    const rows = token ? await db.q("SELECT 1 FROM sessions WHERE token_hash = $1 AND is_admin AND expires_at > $2", [sha256(token), now()]) : [];
    if (!rows.length) signedOut();
  }

  const requireHeader = (req: Request) => {
    if (req.method !== "GET" && !req.headers.get("x-vsi")) fail(403, "forbidden", "This request was blocked");
  };

  const activePerson = async (phone: unknown) => {
    const normal = normalizePhone(phone) ?? fail(400, "invalid_phone", "Enter a 10 digit mobile number");
    const [row] = await db.q(`SELECT ${PERSON} FROM people p WHERE p.phone = $1 AND p.active`, [normal]);
    return row ? person(row) : fail(403, "not_registered", "This number is not registered. Ask the security office to add it");
  };

  const codeHash = (personId: number, code: string) => hmac(secret, `otp:${personId}:${code}`);

  const gateRow = (g: any) => ({
    id: g.id,
    name: g.name,
    active: g.active,
    screenPath: `/gate#${g.id}.${screenKey(secret, g.id, g.key_version)}`,
  });

  async function eventFilter(url: URL) {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, value: unknown) => where.push(sql.replaceAll("?", `$${params.push(value)}`));
    for (const [key, op, days] of [["from", ">=", 0], ["to", "<", 1]] as const) {
      const value = url.searchParams.get(key);
      if (!value) continue;
      const start = istDayStart(value) ?? fail(400, "invalid", "Enter dates as YYYY-MM-DD");
      add(`e.at ${op} ?`, new Date(start.getTime() + days * 86_400_000));
    }
    const q = url.searchParams.get("q")?.trim().replaceAll("\0", "");
    if (q) add("(p.name ILIKE ? OR p.code ILIKE ? OR p.phone ILIKE ? OR p.department ILIKE ?)", like(q));
    const gate = url.searchParams.get("gate")?.replaceAll("\0", "");
    if (gate) add("(g.id::text = ? OR g.name = ?)", gate);
    return { where, params, add };
  }
  const clause = (where: string[]) => (where.length ? ` WHERE ${where.join(" AND ")}` : "");

  const routes: [string, RegExp, Auth, (c: Ctx) => Promise<unknown>][] = [];
  const route = (method: string, path: string, auth: Auth, handler: (c: Ctx) => Promise<unknown>) =>
    routes.push([method, new RegExp(`^${path.replace(":id", "([^/]+)")}$`), auth, handler]);

  route("POST", "/api/otp/request", "none", async ({ body }) => {
    const p = await activePerson((await body()).phone);
    if (channel === "email" && !p.email) fail(409, "no_email", "No email is saved for this number. Ask the security office to add it");
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    const t = now();
    const id = await db.tx(async (q) => {
      await q("SELECT 1 FROM people WHERE id = $1 FOR UPDATE", [p.id]);
      const [recent] = await q(
        "SELECT count(*)::int AS hour, max(created_at) AS last FROM otps WHERE person_id = $1 AND created_at > $2",
        [p.id, new Date(t.getTime() - 3_600_000)],
      );
      if (recent.last && t.getTime() - recent.last.getTime() < 30_000) fail(429, "wait", "Wait 30 seconds before asking for another code");
      if (recent.hour >= 5) fail(429, "wait", "Too many codes requested. Try again in an hour");
      const [row] = await q(
        "INSERT INTO otps (person_id, code_hash, demo_code, created_at, expires_at) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        [p.id, codeHash(p.id, code), channel === "demo" ? code : null, t, new Date(t.getTime() + 300_000)],
      );
      return row.id;
    });
    try {
      await sendOtp(env, p, code, { whatsappApi, brevoApi });
    } catch (e) {
      await db.q("DELETE FROM otps WHERE id = $1", [id]);
      console.error("otp send failed:", e instanceof Error ? e.message : "unknown");
      fail(502, "send_failed", "The code could not be sent. Try again in a moment");
    }
    return { channel, expiresInSeconds: 300 };
  });

  route("POST", "/api/otp/verify", "none", async ({ body }) => {
    const { phone, code } = await body();
    const p = await activePerson(phone);
    const expired = () => fail(400, "code_expired", "This code is no longer valid. Ask for a new one");
    const [latest] = await db.q("SELECT id FROM otps WHERE person_id = $1 ORDER BY id DESC LIMIT 1", [p.id]);
    if (!latest) expired();
    // Count the attempt and check the limits in one statement so parallel guesses cannot exceed five.
    const [otp] = await db.q(
      "UPDATE otps SET attempts = attempts + 1 WHERE id = $1 AND NOT used AND attempts < 5 AND expires_at > $2 RETURNING code_hash",
      [latest.id, now()],
    );
    if (!otp) expired();
    if (!safeEqual(otp.code_hash, codeHash(p.id, String(code ?? "").trim()))) fail(400, "wrong_code", "That code is not correct");
    const claimed = await db.q("UPDATE otps SET used = true, demo_code = NULL WHERE id = $1 AND NOT used RETURNING id", [latest.id]);
    if (!claimed.length) expired();
    return { token: await newSession(p.id, 30 * 86_400), person: p };
  });

  route("GET", "/api/me", "person", async ({ req }) => {
    const p = await sessionPerson(req);
    if (!p.active) signedOut();
    const last = await lastEvent(db.q, p.id);
    return { person: p, inside: last?.direction === "in", last: last ? event(last) : null };
  });

  route("GET", "/api/me/events", "person", async ({ req }) => {
    const p = await sessionPerson(req);
    if (!p.active) signedOut();
    return { events: (await db.q(`${EVENTS} WHERE e.person_id = $1 ORDER BY e.id DESC LIMIT 50`, [p.id])).map(event) };
  });

  route("POST", "/api/scan", "person", async ({ req, body }) => {
    const p = await sessionPerson(req);
    const { qr } = await body();
    const bad = () => fail(400, "bad_qr", "This is not a gate QR code");
    const m = /^VSI-(\d{1,9})-(\d{1,12})-(.+)$/.exec(typeof qr === "string" ? qr : "") ?? bad();
    const gateId = Number(m[1]);
    const window = Number(m[2]);
    if (!safeEqual(m[3], qrSig(secret, gateId, window))) bad();
    const current = Math.floor(now().getTime() / 1000 / qrWindow);
    if (window !== current && window !== current - 1) fail(400, "qr_expired", "This QR code has expired. Scan the one on the screen now");
    if (!(await db.q("SELECT 1 FROM gates WHERE id = $1 AND active", [gateId])).length) bad();
    return db.tx(async (q) => {
      const [locked] = await q("SELECT active FROM people WHERE id = $1 FOR UPDATE", [p.id]);
      if (!locked.active) fail(403, "inactive", "Your access is turned off. Ask the security office");
      const t = now();
      const last = await lastEvent(q, p.id);
      if (last && t.getTime() - last.at.getTime() < 60_000) fail(429, "too_soon", "You were just recorded. Wait a minute before scanning again");
      const direction = last?.direction === "in" ? "out" : "in";
      const [row] = await q("INSERT INTO events (person_id, gate_id, direction, source, at) VALUES ($1,$2,$3,'scan',$4) RETURNING id", [
        p.id,
        gateId,
        direction,
        t,
      ]);
      return { event: await eventById(q, row.id), inside: direction === "in" };
    });
  });

  route("POST", "/api/logout", "none", async ({ req }) => {
    for (const token of [bearer(req), adminCookie(req)]) {
      if (token) await db.q("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]);
    }
    return json({ ok: true }, 200, { "set-cookie": "vsi_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0" });
  });

  route("GET", "/api/gates/:id/qr", "none", async ({ req, id }) => {
    const gateId = /^\d{1,9}$/.test(id) ? Number(id) : 0;
    const [gate] = await db.q("SELECT name, key_version FROM gates WHERE id = $1 AND active", [gateId]);
    const key = req.headers.get("x-gate-key") ?? "";
    if (!gate || !safeEqual(key, screenKey(secret, gateId, gate.key_version))) fail(401, "unauthorized", "This screen link is no longer valid");
    const window = Math.floor(now().getTime() / 1000 / qrWindow);
    const svg = await QRCode.toString(qrText(secret, gateId, window), { type: "svg", margin: 4, color: { dark: "#000000", light: "#ffffff" } });
    return { gate: gate.name, svg, expiresAt: new Date((window + 1) * qrWindow * 1000).toISOString() };
  });

  route("POST", "/api/admin/login", "none", async ({ req, body }) => {
    requireHeader(req);
    const given = (await body()).password;
    if (typeof given !== "string" || !safeEqual(given, password)) fail(401, "wrong_password", "That password is not correct");
    const token = await newSession(null, 12 * 3600);
    return json({ ok: true }, 200, { "set-cookie": `vsi_admin=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200` });
  });

  route("GET", "/api/admin/me", "admin", async () => ({ ok: true, channel }));

  route("GET", "/api/admin/summary", "admin", async () => {
    const today = istDayStart(istDate(now()))!;
    const inside = await db.q(
      `SELECT p.category, count(*)::int AS n FROM (${LAST}) l JOIN people p ON p.id = l.person_id WHERE l.direction = 'in' GROUP BY p.category`,
    );
    const byCategory = { staff: 0, student: 0, visitor: 0 } as Record<string, number>;
    for (const r of inside) byCategory[r.category] = r.n;
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, in: 0, out: 0 }));
    const counts = await db.q(
      `SELECT extract(hour FROM at AT TIME ZONE 'Asia/Kolkata')::int AS hour, direction, count(*)::int AS n
       FROM events WHERE at >= $1 AND at < $2 GROUP BY 1, 2`,
      [today, new Date(today.getTime() + 86_400_000)],
    );
    for (const r of counts) hours[r.hour][r.direction as "in" | "out"] = r.n;
    return {
      insideCount: inside.reduce((sum, r) => sum + r.n, 0),
      entriesToday: hours.reduce((sum, h) => sum + h.in, 0),
      exitsToday: hours.reduce((sum, h) => sum + h.out, 0),
      byCategory,
      hours,
      recent: (await db.q(`${EVENTS} ORDER BY e.id DESC LIMIT 12`)).map(event),
    };
  });

  route("GET", "/api/admin/inside", "admin", async () => {
    const rows = await db.q(
      `SELECT ${PERSON}, l.at AS since, g.name AS gate FROM (${LAST}) l JOIN people p ON p.id = l.person_id
       LEFT JOIN gates g ON g.id = l.gate_id WHERE l.direction = 'in' ORDER BY l.at DESC`,
    );
    return { people: rows.map((r) => ({ ...person(r), since: r.since.toISOString(), gate: r.gate })) };
  });

  route("GET", "/api/admin/people", "admin", async ({ url }) => {
    const q = url.searchParams.get("q")?.trim().replaceAll("\0", "");
    const rows = await db.q(
      `SELECT ${PERSON}, coalesce(l.direction = 'in', false) AS inside FROM people p LEFT JOIN (${LAST}) l ON l.person_id = p.id
       ${q ? "WHERE p.name ILIKE $1 OR p.code ILIKE $1 OR p.phone ILIKE $1 OR p.department ILIKE $1 OR p.email ILIKE $1" : ""} ORDER BY p.name, p.id`,
      q ? [like(q)] : [],
    );
    return { people: rows.map((r) => ({ ...person(r), inside: r.inside })) };
  });

  route("POST", "/api/admin/people", "admin", async ({ body }) => {
    const f = personFields(await body(), true);
    const [row] = await db
      .q(`${INSERT_PERSON} RETURNING ${PERSON}`, values(f))
      .catch(duplicate);
    return { person: person(row) };
  });

  route("PATCH", "/api/admin/people/:id", "admin", async ({ id, body }) => {
    const personId = intId(id);
    // Column names come from personFields, never from the request.
    const fields = Object.entries(personFields(await body(), false));
    const sql = fields.length
      ? `UPDATE people AS p SET ${fields.map(([k], i) => `${k} = $${i + 2}`)} WHERE p.id = $1 RETURNING ${PERSON}`
      : `SELECT ${PERSON} FROM people p WHERE p.id = $1`;
    return db
      .tx(async (q) => {
        const [row] = await q(sql, [personId, ...fields.map(([, v]) => v)]);
        if (!row) notFound();
        if (!row.active) await q("DELETE FROM sessions WHERE person_id = $1", [personId]);
        return { person: person(row) };
      })
      .catch(duplicate);
  });

  route("POST", "/api/admin/people/import", "admin", async ({ body }) => importPeople(db.q, (await body()).csv));

  route("POST", "/api/admin/people/:id/correct", "admin", async ({ id, body }) => {
    const personId = intId(id);
    const { direction } = await body();
    if (direction !== "in" && direction !== "out") fail(400, "invalid", "Direction must be in or out");
    return db.tx(async (q) => {
      if (!(await q("SELECT 1 FROM people WHERE id = $1 FOR UPDATE", [personId])).length) notFound();
      const inside = (await lastEvent(q, personId))?.direction === "in";
      if (inside === (direction === "in")) fail(409, "no_change", `This person is already ${inside ? "inside" : "outside"}`);
      const [row] = await q("INSERT INTO events (person_id, direction, source, at) VALUES ($1,$2,'admin',$3) RETURNING id", [
        personId,
        direction,
        now(),
      ]);
      return { event: await eventById(q, row.id) };
    });
  });

  route("GET", "/api/admin/events", "admin", async ({ url }) => {
    const { where, params, add } = await eventFilter(url);
    const before = url.searchParams.get("before");
    if (before) add("e.id < ?", /^\d{1,15}$/.test(before) ? Number(before) : fail(400, "invalid", "Invalid page"));
    const events = (await db.q(`${EVENTS}${clause(where)} ORDER BY e.id DESC LIMIT 101`, params)).map(event);
    const more = events.length > 100;
    if (more) events.pop();
    return { events, next: more ? events[99].id : null };
  });

  route("GET", "/api/admin/events\\.csv", "admin", async ({ url }) => {
    const { where, params } = await eventFilter(url);
    // shortcut: builds the whole file in memory, stream it once the register passes about 100k rows.
    const rows = await db.q(`${EVENTS}${clause(where)} ORDER BY e.id DESC`, params);
    const lines = [
      ["time", "name", "code", "category", "department", "direction", "gate", "source"],
      ...rows.map((r) => [istDateTime(r.at), r.name, r.code, r.category, r.department, r.direction === "in" ? "Entry" : "Exit", r.gate, r.source]),
    ];
    return new Response(lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n", {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="gate-register.csv"' },
    });
  });

  route("GET", "/api/admin/gates", "admin", async () => ({ gates: (await db.q("SELECT * FROM gates ORDER BY id")).map(gateRow) }));

  route("POST", "/api/admin/gates", "admin", async ({ body }) => {
    const [row] = await db.q("INSERT INTO gates (name) VALUES ($1) RETURNING *", [text((await body()).name, "gate name")]);
    return { gate: gateRow(row) };
  });

  route("PATCH", "/api/admin/gates/:id", "admin", async ({ id, body }) => {
    const gateId = intId(id);
    const { name, active } = await body();
    if (active !== undefined && typeof active !== "boolean") fail(400, "invalid", "Active must be true or false");
    const [row] = await db.q("UPDATE gates SET name = coalesce($2, name), active = coalesce($3, active) WHERE id = $1 RETURNING *", [
      gateId,
      name === undefined ? null : text(name, "gate name"),
      active ?? null,
    ]);
    return row ? { gate: gateRow(row) } : notFound();
  });

  route("POST", "/api/admin/gates/:id/rotate", "admin", async ({ id }) => {
    const [row] = await db.q("UPDATE gates SET key_version = key_version + 1 WHERE id = $1 RETURNING *", [intId(id)]);
    return row ? { gate: gateRow(row) } : notFound();
  });

  route("GET", "/api/admin/codes", "admin", async () => {
    if (channel !== "demo") notFound();
    // Only the newest code per person can be verified.
    const rows = await db.q(
      `SELECT p.name, p.phone, o.demo_code AS code, o.expires_at FROM
       (SELECT DISTINCT ON (person_id) * FROM otps ORDER BY person_id, id DESC) o JOIN people p ON p.id = o.person_id
       WHERE p.active AND NOT o.used AND o.attempts < 5 AND o.expires_at > $1 AND o.demo_code IS NOT NULL ORDER BY o.id DESC`,
      [now()],
    );
    return { codes: rows.map((r) => ({ name: r.name, phone: r.phone, code: r.code, expiresAt: r.expires_at.toISOString() })) };
  });

  async function api(req: Request, url: URL): Promise<Response> {
    for (const [method, pattern, auth, handler] of routes) {
      const m = method === req.method && pattern.exec(url.pathname);
      if (!m) continue;
      if (auth === "admin") {
        await requireAdmin(req);
        requireHeader(req);
      }
      const result = await handler({ req, url, id: m[1], body: () => readBody(req) });
      return result instanceof Response ? result : json(result);
    }
    return notFound();
  }

  async function asset(req: Request, url: URL): Promise<Response> {
    const path = url.pathname === "/" ? "index.html" : url.pathname === "/gate" ? "gate.html" : url.pathname.slice(1);
    const type = TYPES[path.slice(path.lastIndexOf(".") + 1)];
    const data = req.method === "GET" || req.method === "HEAD" ? type && (await files?.(path)) : null;
    if (!data) return new Response("Not found", { status: 404 });
    return new Response(req.method === "HEAD" ? null : (data as Uint8Array<ArrayBuffer>), {
      headers: { "content-type": type, "cache-control": "no-cache" },
    });
  }

  return async function fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const isApi = url.pathname.startsWith("/api/");
    let res: Response;
    try {
      res = isApi ? await api(req, url) : await asset(req, url);
    } catch (e: any) {
      if (e instanceof ApiError) res = json({ error: e.code, message: e.message }, e.status);
      else {
        // Messages can quote input values, so log only the kind and place.
        console.error("request failed:", e?.code ?? e?.name, String(e?.stack).split("\n").filter((l) => l.startsWith("    at ")).join("\n"));
        res = json({ error: "server_error", message: "Something went wrong. Try again" }, 500);
      }
    }
    res.headers.set("x-content-type-options", "nosniff");
    res.headers.set("referrer-policy", "no-referrer");
    if (isApi) res.headers.set("cache-control", "no-store");
    else res.headers.set("content-security-policy", CSP);
    return res;
  };
}
