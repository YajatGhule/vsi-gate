import assert from "node:assert/strict";
import { test } from "node:test";
import { qrText, screenKey } from "../src/util.ts";
import { SECRET, setup } from "./helpers.ts";

async function ready() {
  const s = await setup();
  await s.db.q("INSERT INTO gates (name) VALUES ('Main gate'), ('Farm gate')");
  const me = await s.signIn();
  const window = () => Math.floor(s.clock.t / 30_000);
  const scan = (qr: unknown) => s.call("POST", "/api/scan", { token: me.token, body: { qr } });
  return { ...s, me, window, scan };
}

test("QR: valid, previous window, expired, forged, other gate", async () => {
  const { scan, window, clock, db } = await ready();
  const good = qrText(SECRET, 1, window());
  assert.equal((await scan("hello")).body.error, "bad_qr");
  assert.equal((await scan(good.slice(0, -1) + (good.endsWith("A") ? "B" : "A"))).body.error, "bad_qr");
  assert.equal((await scan(good.replace("VSI-1-", "VSI-2-"))).body.error, "bad_qr"); // signature bound to the gate
  assert.equal((await scan(qrText("x".repeat(32), 1, window()))).body.error, "bad_qr");
  assert.equal((await scan(qrText(SECRET, 9, window()))).body.error, "bad_qr");
  assert.equal((await scan(qrText(SECRET, 1, window() - 2))).body.error, "qr_expired");
  assert.equal((await scan(qrText(SECRET, 1, window() + 1))).body.error, "qr_expired");
  await db.q("UPDATE gates SET active = false WHERE id = 2");
  assert.equal((await scan(qrText(SECRET, 2, window()))).body.error, "bad_qr");
  const previous = await scan(qrText(SECRET, 1, window() - 1));
  assert.equal(previous.body.event.gate, "Main gate");
  clock.t += 61_000;
  assert.equal((await scan(qrText(SECRET, 1, window()))).status, 200);
});

test("entry and exit toggle, too_soon, history", async () => {
  const { scan, window, clock, call, me } = await ready();
  const first = await scan(qrText(SECRET, 1, window()));
  assert.equal(first.body.event.direction, "in");
  assert.equal(first.body.inside, true);
  assert.equal(typeof first.body.event.id, "number");
  clock.t += 59_000;
  assert.equal((await scan(qrText(SECRET, 2, window()))).body.error, "too_soon");
  clock.t += 1_000;
  assert.equal((await scan(qrText(SECRET, 2, window()))).body.event.direction, "out");
  assert.equal((await call("GET", "/api/me", { token: me.token })).body.last.gate, "Farm gate");
  assert.equal((await call("GET", "/api/me/events", { token: me.token })).body.events.length, 2);
});

test("concurrent double scan records one event", async () => {
  const { scan, window, db } = await ready();
  const qr = qrText(SECRET, 1, window());
  const results = await Promise.all([scan(qr), scan(qr)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 429]);
  assert.equal((await db.q("SELECT * FROM events")).length, 1);
});

test("gate screen: key, svg, rotation", async () => {
  const { call, admin, clock, scan } = await ready();
  const a = await admin();
  const [gate] = (await a("GET", "/api/admin/gates")).body.gates;
  const key = gate.screenPath.split(".").slice(1).join(".");
  assert.equal(gate.screenPath, `/gate#1.${screenKey(SECRET, 1, 1)}`);
  const get = (k: string, id = 1) => call("GET", `/api/gates/${id}/qr`, { headers: { "x-gate-key": k } });
  const res = await get(key);
  assert.equal(res.body.gate, "Main gate");
  assert.match(res.body.svg, /^<svg/);
  assert.equal(Date.parse(res.body.expiresAt), (Math.floor(clock.t / 30_000) + 1) * 30_000);
  assert.equal((await get("wrong")).status, 401);
  assert.equal((await get(key, 2)).status, 401);

  const rotated = (await a("POST", "/api/admin/gates/1/rotate")).body.gate;
  assert.equal((await get(key)).status, 401);
  assert.equal((await get(rotated.screenPath.split(".")[1])).status, 200);
  await a("PATCH", "/api/admin/gates/1", { active: false });
  assert.equal((await get(rotated.screenPath.split(".")[1])).status, 401);
  assert.equal((await scan(qrText(SECRET, 1, Math.floor(clock.t / 30_000)))).body.error, "bad_qr");
});
