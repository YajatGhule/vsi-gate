import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { seed } from "../src/seed-data.ts";
import { parseCsv } from "../src/util.ts";
import { setup } from "./helpers.ts";

const ADMIN_ROUTES = [
  ["GET", "me"],
  ["GET", "summary"],
  ["GET", "inside"],
  ["GET", "people"],
  ["POST", "people"],
  ["PATCH", "people/1"],
  ["POST", "people/import"],
  ["POST", "people/1/correct"],
  ["GET", "events"],
  ["GET", "events.csv"],
  ["GET", "gates"],
  ["POST", "gates"],
  ["PATCH", "gates/1"],
  ["POST", "gates/1/rotate"],
  ["GET", "codes"],
];

test("every admin route needs the admin cookie, and writes need X-VSI", async () => {
  const { call, signIn, admin, clock } = await setup();
  const person = await signIn();
  await admin();
  const login = await call("POST", "/api/admin/login", { body: { password: "pw" }, headers: { "x-vsi": "1" } });
  const header = login.headers.get("set-cookie")!;
  for (const flag of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=43200"]) assert.ok(header.includes(flag), flag);
  const cookie = header.split(";")[0];
  for (const [method, path] of ADMIN_ROUTES) {
    const url = `/api/admin/${path}`;
    const headers = { "x-vsi": "1" };
    assert.equal((await call(method, url, { headers })).status, 401, `${method} ${url} anonymous`);
    assert.equal((await call(method, url, { headers, token: person.token })).status, 401, `${method} ${url} person`);
    assert.equal((await call(method, url, { headers, cookie: `vsi_admin=${person.token}` })).status, 401, `${method} ${url} person cookie`);
    if (method !== "GET") assert.equal((await call(method, url, { cookie })).status, 403, `${method} ${url} no header`);
  }
  assert.equal((await call("POST", "/api/admin/login", { body: { password: "pw" } })).status, 403);
  assert.equal((await call("POST", "/api/admin/login", { body: { password: "no" }, headers: { "x-vsi": "1" } })).status, 401);
  for (const path of ["/api/me", "/api/me/events"]) assert.equal((await call("GET", path, { cookie })).status, 401);
  assert.equal((await call("POST", "/api/scan", { cookie, body: {} })).status, 401);
  clock.t += 12 * 3_600_000;
  assert.equal((await call("GET", "/api/admin/me", { cookie })).status, 401);
});

test("body cap, bad JSON, headers", async () => {
  const { call } = await setup();
  assert.equal((await call("POST", "/api/otp/request", { body: "x".repeat(1024 * 1024 + 1) })).body.error, "too_large");
  assert.equal((await call("POST", "/api/otp/request", { body: "[1" })).body.error, "bad_request");
  const res = await call("GET", "/api/nope");
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  assert.match((await call("GET", "/")).headers.get("content-security-policy")!, /default-src 'self'/);
});

test("people: add, duplicate, patch, search", async () => {
  const a = await (await setup()).admin();
  const fields = { name: "Asha", phone: "98765 43210", code: "S1", category: "student", department: "Agronomy" };
  const added = await a("POST", "/api/admin/people", fields);
  assert.equal(added.body.person.phone, "+919876543210");
  assert.equal((await a("POST", "/api/admin/people", fields)).status, 409);
  assert.equal((await a("POST", "/api/admin/people", { ...fields, category: "boss" })).status, 400);
  const other = (await a("POST", "/api/admin/people", { ...fields, phone: "9876543211", code: "S2" })).body.person.id;
  assert.equal((await a("PATCH", `/api/admin/people/${other}`, { code: "S1" })).status, 409);
  assert.equal((await a("PATCH", `/api/admin/people/${other}`, { name: "Ravi" })).body.person.name, "Ravi");
  assert.equal((await a("PATCH", "/api/admin/people/99", { name: "Ravi" })).status, 404);
  assert.equal((await a("GET", "/api/admin/people?q=rav")).body.people.length, 1);
  assert.equal((await a("GET", "/api/admin/people?q=%25")).body.people.length, 0);
});

test("CSV import with quotes and bad rows", async () => {
  const a = await (await setup()).admin();
  const csv = [
    "\uFEFFname,phone,code,category,department",
    '"Patil, Asha",9000000001,E1,Staff,"Soil ""A"" lab"',
    "Bad phone,123,E2,staff,Lab",
    "",
    "Dup,9000000001,E3,staff,Lab",
    "Short,9000000004,E4",
    '"Two\nlines",9000000005,E5,visitor,',
    'Open,"9000000006,E6,staff,Lab',
  ].join("\r\n");
  const res = await a("POST", "/api/admin/people/import", { csv });
  assert.equal(res.body.added, 2);
  assert.deepEqual(res.body.errors.map((e: any) => e.line), [3, 5, 6, 9]);
  const names = (await a("GET", "/api/admin/people")).body.people.map((p: any) => [p.name, p.department]);
  assert.deepEqual(names, [["Patil, Asha", 'Soil "A" lab'], ["Two\nlines", ""]]);
  assert.equal((await a("POST", "/api/admin/people/import", { csv: "a,b\n1,2" })).body.error, "bad_csv");
  const many = "name,phone,code,category,department\n" + "a,1,b,staff,x\n".repeat(2001);
  assert.equal((await a("POST", "/api/admin/people/import", { csv: many })).status, 400);
  assert.equal(parseCsv("a,b").length, 1);
});

test("correct, events paging, filters and CSV formula guard", async () => {
  const { admin, addPerson, db, clock } = await setup();
  const a = await admin();
  const p = await addPerson();
  await db.q("UPDATE people SET name = '=HYPERLINK(\"x\")', department = '@dept'");
  assert.equal((await a("POST", `/api/admin/people/${p.id}/correct`, { direction: "out" })).status, 409);
  const corrected = await a("POST", `/api/admin/people/${p.id}/correct`, { direction: "in" });
  assert.equal(corrected.body.event.source, "admin");
  assert.equal(corrected.body.event.gate, null);
  await db.q("INSERT INTO gates (name) VALUES ('Main gate')");
  await db.q(
    "INSERT INTO events (person_id, gate_id, direction, source, at) SELECT $1, 1, 'in', 'scan', $2 FROM generate_series(1, 120)",
    [p.id, new Date(clock.t)],
  );
  const page = (await a("GET", "/api/admin/events")).body;
  assert.equal(page.events.length, 100);
  const rest = (await a("GET", `/api/admin/events?before=${page.next}`)).body;
  assert.equal(rest.events.length, 21);
  assert.equal(rest.next, null);
  assert.equal((await a("GET", "/api/admin/events?gate=1&q=E1")).body.events.length, 100);
  assert.equal((await a("GET", "/api/admin/events?gate=Main%20gate&before=3")).body.events.length, 1);
  assert.equal((await a("GET", "/api/admin/events?from=2026-13-01")).status, 400);
  const csv = await a("GET", "/api/admin/events.csv");
  assert.equal(csv.text.trim().split("\r\n").length, 122);
  assert.ok(csv.text.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(csv.text.includes(`"'@dept"`));
  assert.ok(csv.text.includes(`"2026-03-10 11:30:00"`));
});

test("Kolkata day boundary", async () => {
  const { admin, addPerson, db, clock } = await setup();
  const one = await addPerson(1);
  const two = await addPerson(2);
  const insert = (id: number, direction: string, at: string) =>
    db.q("INSERT INTO events (person_id, direction, source, at) VALUES ($1,$2,'scan',$3)", [id, direction, at]);
  await insert(one.id, "in", "2026-03-09T18:29:59Z"); // 23:59:59 on 9 March in Pune
  await insert(two.id, "in", "2026-03-09T18:30:00Z"); // 00:00 on 10 March
  await insert(two.id, "out", "2026-03-10T03:45:00Z"); // 09:15
  clock.t = Date.parse("2026-03-10T06:00:00Z");
  const a = await admin();
  const s = (await a("GET", "/api/admin/summary")).body;
  assert.deepEqual([s.insideCount, s.entriesToday, s.exitsToday, s.byCategory.staff], [1, 1, 1, 1]);
  assert.equal(s.hours.length, 24);
  assert.deepEqual([s.hours[0].in, s.hours[9].out], [1, 1]);
  assert.equal(s.recent.length, 3);
  assert.equal((await a("GET", "/api/admin/events?from=2026-03-10&to=2026-03-10")).body.events.length, 2);
  assert.equal((await a("GET", "/api/admin/events?to=2026-03-09")).body.events.length, 1);
  const inside = (await a("GET", "/api/admin/inside")).body.people;
  assert.equal(inside.length, 1);
  assert.equal(inside[0].since, "2026-03-09T18:29:59.000Z");
});

test("demo codes page", async () => {
  const { call, admin, addPerson, demoCode, clock } = await setup();
  const p = await addPerson();
  await call("POST", "/api/otp/request", { body: { phone: p.phone } });
  const a = await admin();
  const { codes } = (await a("GET", "/api/admin/codes")).body;
  assert.deepEqual([codes.length, codes[0].code], [1, await demoCode(p.id)]);
  clock.t += 300_000;
  assert.equal((await a("GET", "/api/admin/codes")).body.codes.length, 0);
  const other = await (await setup({ OTP_CHANNEL: "phone", SMSGATE_USER: "u", SMSGATE_PASSWORD: "p" })).admin();
  assert.equal((await other("GET", "/api/admin/codes")).status, 404);
});

test("seed", async () => {
  const { db } = await setup();
  const csv = "name,phone,code,category,department\n" + Array.from({ length: 40 }, (_, i) => `P${i},${9000000001 + i},C${i},staff,Lab`).join("\n");
  await seed(db, csv, new Date("2026-03-10T14:00:00Z"));
  const count = async (sql: string) => (await db.q(`SELECT count(*)::int AS n FROM ${sql}`))[0].n;
  assert.equal(await count("gates"), 3);
  assert.ok((await count("events")) > 300);
  assert.equal(await count("events WHERE at > '2026-03-10T14:00:00Z'"), 0);
});

test("email: add, clear, search, both CSV headers, never in the register", async () => {
  const { db, admin } = await setup();
  const a = await admin();
  const fields = { name: "Asha", phone: "9876543210", code: "S1", category: "student", department: "" };
  const added = await a("POST", "/api/admin/people", { ...fields, email: "  Asha@Example.COM " });
  const { id } = added.body.person;
  assert.equal(added.body.person.email, "asha@example.com");
  for (const email of ["asha", "a@b", "a b@c.de", "a@b@c.de", "x".repeat(95) + "@ex.com", 5])
    assert.equal((await a("PATCH", `/api/admin/people/${id}`, { email })).status, 400, String(email));
  assert.equal((await a("GET", "/api/admin/people?q=example.com")).body.people.length, 1);
  await a("POST", `/api/admin/people/${id}/correct`, { direction: "in" });
  for (const path of ["events", "events.csv", "summary"]) assert.ok(!(await a("GET", `/api/admin/${path}`)).text.includes("example.com"), path);
  assert.equal((await a("PATCH", `/api/admin/people/${id}`, { name: "Asha P" })).body.person.email, "asha@example.com");
  assert.equal((await a("PATCH", `/api/admin/people/${id}`, { email: "" })).body.person.email, null);

  const five = await a("POST", "/api/admin/people/import", { csv: "name,phone,code,category,department\nB,9000000002,B1,staff,Lab" });
  assert.equal(five.body.added, 1);
  const six = await a("POST", "/api/admin/people/import", {
    csv: "name,phone,code,category,department,email\nC,9000000003,C1,staff,Lab,C@Example.com\nD,9000000004,D1,staff,Lab,\nE,9000000005,E1,staff,Lab,nope\nF,9000000006,F1,staff,Lab",
  });
  assert.equal(six.body.added, 2);
  assert.deepEqual(six.body.errors.map((e: any) => e.line), [4, 5]);
  const rows = await db.q("SELECT email FROM people WHERE code IN ('B1','C1','D1') ORDER BY code");
  assert.deepEqual(rows.map((r) => r.email), [null, "c@example.com", null]);
});

test("schema adds email to an existing people table", async () => {
  const pg = new PGlite();
  const schema = readFileSync(join(import.meta.dirname, "../schema.sql"), "utf8");
  await pg.exec(schema);
  await pg.exec("ALTER TABLE people DROP COLUMN email; INSERT INTO people (name, phone, code, category) VALUES ('A','+919000000001','A','staff')");
  await pg.exec(schema);
  assert.deepEqual((await pg.query("SELECT name, email FROM people")).rows, [{ name: "A", email: null }]);
});
