import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizePhone } from "../src/util.ts";
import { mockServer, setup } from "./helpers.ts";

test("phone normalising", () => {
  for (const input of ["9000000001", "09000000001", "919000000001", "+919000000001", "+91 90000-00001", "90000 00001"])
    assert.equal(normalizePhone(input), "+919000000001", input);
  assert.equal(normalizePhone("9123456789"), "+919123456789");
  for (const input of ["5000000001", "900000000", "90000000011", "+19000000001", "abc", "", null, 9000000001])
    assert.equal(normalizePhone(input), null, String(input));
});

test("unknown and inactive numbers", async () => {
  const { call, addPerson, db } = await setup();
  const request = (phone: string) => call("POST", "/api/otp/request", { body: { phone } });
  assert.equal((await request("123")).body.error, "invalid_phone");
  assert.equal((await request("9000000001")).status, 403);
  await addPerson(1);
  await db.q("UPDATE people SET active = false");
  assert.equal((await request("9000000001")).body.error, "not_registered");
});

test("sign in: single use, wrong code, attempts, expiry", async () => {
  const { call, addPerson, demoCode, clock } = await setup();
  const p = await addPerson();
  const request = () => call("POST", "/api/otp/request", { body: { phone: p.phone } });
  const verify = (code: string) => call("POST", "/api/otp/verify", { body: { phone: p.phone, code } });

  assert.equal((await verify("000000")).body.error, "code_expired");
  assert.deepEqual((await request()).body, { channel: "demo", expiresInSeconds: 300 });
  const code = await demoCode(p.id);
  const wrong = code === "000000" ? "111111" : "000000";
  assert.equal((await verify(wrong)).body.error, "wrong_code");
  const ok = await verify(code);
  assert.equal(ok.body.person.phone, "+919000000001");
  assert.equal((await verify(code)).body.error, "code_expired");
  assert.equal((await call("GET", "/api/me", { token: ok.body.token })).body.inside, false);
  assert.equal((await call("POST", "/api/logout", { token: ok.body.token })).status, 200);
  assert.equal((await call("GET", "/api/me", { token: ok.body.token })).status, 401);

  clock.t += 31_000;
  await request();
  const second = await demoCode(p.id);
  for (let i = 0; i < 5; i++) assert.equal((await verify(second === "000000" ? "111111" : "000000")).body.error, "wrong_code");
  assert.equal((await verify(second)).body.error, "code_expired");

  clock.t += 31_000;
  await request();
  clock.t += 300_000;
  assert.equal((await verify(await demoCode(p.id))).body.error, "code_expired");
});

test("parallel verification is single use and capped at five guesses", async () => {
  const { call, addPerson, demoCode, db } = await setup();
  const a = await addPerson(1);
  const b = await addPerson(2);
  for (const p of [a, b]) await call("POST", "/api/otp/request", { body: { phone: p.phone } });
  const code = await demoCode(a.id);
  const same = await Promise.all([1, 2, 3].map(() => call("POST", "/api/otp/verify", { body: { phone: a.phone, code } })));
  assert.equal(same.filter((r) => r.status === 200).length, 1);

  const right = await demoCode(b.id);
  const guesses = await Promise.all(
    Array.from({ length: 12 }, () => call("POST", "/api/otp/verify", { body: { phone: b.phone, code: right === "000000" ? "111111" : "000000" } })),
  );
  assert.equal(guesses.filter((r) => r.body.error === "wrong_code").length, 5);
  assert.equal((await db.q("SELECT attempts FROM otps WHERE person_id = $1", [b.id]))[0].attempts, 5);
});

test("resend wait and hourly limit", async () => {
  const { call, addPerson, clock } = await setup();
  const p = await addPerson();
  const request = () => call("POST", "/api/otp/request", { body: { phone: p.phone } });
  assert.equal((await request()).status, 200);
  clock.t += 29_000;
  assert.equal((await request()).status, 429);
  for (let i = 0; i < 4; i++) {
    clock.t += 31_000;
    assert.equal((await request()).status, 200);
  }
  clock.t += 31_000;
  assert.equal((await request()).body.error, "wait");
  clock.t += 3_600_000;
  assert.equal((await request()).status, 200);
});

test("sessions expire and deactivation signs out", async () => {
  const { call, signIn, admin, clock } = await setup();
  const a = await signIn(1);
  const b = await signIn(2);
  await (await admin())("PATCH", `/api/admin/people/${a.id}`, { active: false });
  assert.equal((await call("GET", "/api/me", { token: a.token })).status, 401);
  clock.t += 30 * 86_400_000;
  assert.equal((await call("GET", "/api/me", { token: b.token })).status, 401);
});

test("phone sender posts to SMS Gateway, one segment, expiring", async (t) => {
  const mock = await mockServer(202);
  t.after(mock.close);
  const { call, addPerson, db } = await setup({ OTP_CHANNEL: "phone", SMSGATE_URL: `${mock.url}/3rdparty/v1/messages`, SMSGATE_USER: "u", SMSGATE_PASSWORD: "p" });
  const p = await addPerson();
  const res = await call("POST", "/api/otp/request", { body: { phone: p.phone } });
  assert.equal(res.body.channel, "phone");
  const [sent] = mock.requests;
  assert.equal(sent.url, "/3rdparty/v1/messages");
  assert.equal(sent.headers.authorization, "Basic " + Buffer.from("u:p").toString("base64"));
  assert.deepEqual(sent.body.phoneNumbers, ["+919000000001"]);
  assert.equal(sent.body.ttl, 300);
  assert.equal(sent.body.priority, 100);
  const { text } = sent.body.textMessage;
  assert.ok(text.length < 160 && /^[\x20-\x7e]+$/.test(text), text);
  const code = /\d{6}/.exec(text)![0];
  assert.equal((await db.q("SELECT demo_code FROM otps"))[0].demo_code, null);
  assert.equal((await call("POST", "/api/otp/verify", { body: { phone: p.phone, code } })).status, 200);
});

test("SMS Gateway cloud URL is the default", async (t) => {
  const seen: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => (seen.push(url), new Response(null, { status: 202 })));
  const { call, addPerson } = await setup({ OTP_CHANNEL: "phone", SMSGATE_USER: "u", SMSGATE_PASSWORD: "p" });
  const p = await addPerson();
  await call("POST", "/api/otp/request", { body: { phone: p.phone } });
  assert.deepEqual(seen, ["https://api.sms-gate.app/3rdparty/v1/messages"]);
});

test("whatsapp sender, and a failed send does not count", async (t) => {
  const mock = await mockServer(500);
  t.after(mock.close);
  const logged: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => logged.push(args.join(" ")));
  const env = { OTP_CHANNEL: "whatsapp", WHATSAPP_TOKEN: "tok", WHATSAPP_PHONE_ID: "42", WHATSAPP_TEMPLATE: "vsi_code" };
  const { call, addPerson, db } = await setup(env, mock.url);
  const p = await addPerson();
  const request = () => call("POST", "/api/otp/request", { body: { phone: p.phone } });

  const failed = await request();
  assert.equal(failed.status, 502);
  assert.equal(failed.body.error, "send_failed");
  assert.equal((await db.q("SELECT * FROM otps")).length, 0);
  assert.deepEqual(logged, ["otp send failed: whatsapp provider answered 500"]);

  mock.state.status = 200;
  assert.equal((await request()).status, 200); // no 30 second wait after a failure
  const sent = mock.requests[1];
  assert.equal(sent.url, "/42/messages");
  assert.equal(sent.headers.authorization, "Bearer tok");
  assert.equal(sent.body.to, "919000000001");
  assert.equal(sent.body.template.name, "vsi_code");
  const code = sent.body.template.components[0].parameters[0].text;
  assert.match(code, /^\d{6}$/);
  assert.deepEqual(sent.body.template.components[1], { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] });
});

test("a channel without its settings refuses to start", async () => {
  await assert.rejects(setup({ OTP_CHANNEL: "phone" }), /SMSGATE_USER, SMSGATE_PASSWORD/);
  await assert.rejects(setup({ OTP_CHANNEL: "sms" }), /OTP_CHANNEL/);
});

const EMAIL_ENV = { OTP_CHANNEL: "email", BREVO_API_KEY: "key", EMAIL_FROM: "gate@example.com" };

test("email sender posts to Brevo, and only the signed in person sees the address", async (t) => {
  const mock = await mockServer(201);
  t.after(mock.close);
  const { call, addPerson, db } = await setup(EMAIL_ENV, mock.url);
  const p = await addPerson();
  await db.q("UPDATE people SET email = 'asha@example.com'");
  const asked = await call("POST", "/api/otp/request", { body: { phone: p.phone } });
  assert.deepEqual(asked.body, { channel: "email", expiresInSeconds: 300 });
  const [sent] = mock.requests;
  assert.equal(sent.url, "/smtp/email");
  assert.equal(sent.headers["api-key"], "key");
  assert.deepEqual(sent.body.sender, { name: "VSI Gate", email: "gate@example.com" });
  assert.deepEqual(sent.body.to, [{ email: "asha@example.com" }]);
  assert.equal(sent.body.subject, "Your VSI Gate code");
  const code = /\d{6}/.exec(sent.body.textContent)![0];
  assert.ok(sent.body.htmlContent.includes(code));
  assert.match(sent.body.textContent, /5 minutes/);
  assert.equal((await db.q("SELECT demo_code FROM otps"))[0].demo_code, null);

  const wrong = await call("POST", "/api/otp/verify", { body: { phone: p.phone, code: code === "000000" ? "111111" : "000000" } });
  assert.ok(!wrong.text.includes("asha"));
  const ok = await call("POST", "/api/otp/verify", { body: { phone: p.phone, code } });
  assert.equal(ok.body.person.email, "asha@example.com");
  assert.equal((await call("GET", "/api/me", { token: ok.body.token })).body.person.email, "asha@example.com");
});

test("missing email and provider failure leave no code and leak nothing", async (t) => {
  const mock = await mockServer(400);
  t.after(mock.close);
  const logged: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => logged.push(args.join(" ")));
  const { call, addPerson, db } = await setup(EMAIL_ENV, mock.url);
  const p = await addPerson();
  const request = () => call("POST", "/api/otp/request", { body: { phone: p.phone } });

  const none = await request();
  assert.equal(none.status, 409);
  assert.deepEqual(none.body, { error: "no_email", message: "No email is saved for this number. Ask the security office to add it" });
  assert.equal(mock.requests.length, 0);

  await db.q("UPDATE people SET email = 'asha@example.com'");
  const failed = await request();
  assert.equal(failed.body.error, "send_failed");
  assert.ok(!failed.text.includes("asha"));
  assert.equal((await db.q("SELECT * FROM otps")).length, 0);
  assert.deepEqual(logged, ["otp send failed: email provider answered 400"]);
  await assert.rejects(setup({ OTP_CHANNEL: "email" }), /BREVO_API_KEY, EMAIL_FROM/);
});
