# VSI Gate: shared contract

Demo entry-exit system for Vasantdada Sugar Institute, Manjari, Pune. Demo data only, not an official institute product.

People sign in to an Android app with their phone number, then scan a changing QR shown on a gate screen. The admin portal shows who is inside.

Folders: `api/` (one Neon Function, TypeScript, also serves the portal), `portal/` (static HTML, CSS, JS, no framework), `android/` (Kotlin).

## Rules

- Only phone numbers the admin added can sign in. Phones are stored as `+91XXXXXXXXXX`; input accepts 10 digits, `0`, `91` or `+91` prefixes, spaces and dashes. First digit 6 to 9.
- The server decides entry or exit: last event `in` means the next scan is `out`, otherwise `in`. Lock the person row (`SELECT ... FOR UPDATE`) in a transaction so a double scan cannot create two events.
- A second scan within 60 seconds of the person's last event is refused with `too_soon`.
- QR text: `VSI-<gateId>-<window>-<sig>`, window = floor(unix seconds / 30), sig = first 22 chars of base64url HMAC-SHA256(APP_SECRET, `qr:<gateId>:<window>`). Accept the current and previous window. Compare in constant time. sig may contain `-`, so split only on the first three dashes.
- Gate screen key = base64url HMAC-SHA256(APP_SECRET, `screen:<gateId>:<keyVersion>`). Not stored.
- Code: 6 digits from crypto random, 5 minute life, 5 attempts, 30 s between requests, 5 per hour per phone. Stored as HMAC. Single use.
- Sessions: 32 random bytes; only the SHA-256 is stored. Person 30 days (Bearer). Admin 12 hours (cookie `vsi_admin`, HttpOnly, Secure, SameSite=Strict, Path=/).
- Deactivating a person deletes their sessions and blocks sign-in and scans. History is kept.
- Email is optional per person, trimmed, lowercased, at most 100 characters. An empty string clears it. People still sign in with their phone number. Only the admin and the person themselves can read it, and it is not in events or the events CSV.
- Times are stored as timestamptz, sent as ISO 8601 UTC, shown in Asia/Kolkata. "Today" means the Kolkata day.
- `OTP_CHANNEL`: `demo` (code kept readable in `otps.demo_code` for the portal's Test codes page, nothing sent), `whatsapp` (Meta Cloud API authentication template), `phone` (SMS Gateway for Android, an institute phone's own SIM), `email` (Brevo, to the email saved for the person). `demo_code` stays null outside demo.

## Tables

- people(id serial pk, name, phone unique, code text unique, category 'staff'|'student'|'visitor', department, email null, active bool default true, created_at)
- gates(id serial pk, name, key_version int default 1, active bool default true)
- events(id bigserial pk, person_id fk, gate_id fk null, direction 'in'|'out', source 'scan'|'admin', at timestamptz default now()), index (person_id, id desc), index (at)
- otps(id bigserial pk, person_id fk, code_hash, demo_code null, attempts int default 0, used bool default false, created_at, expires_at)
- sessions(token_hash pk, person_id fk null, is_admin bool, expires_at)

## API

JSON everywhere. Errors: `{"error":"<code>","message":"<plain sentence for the user>"}` with 400, 401, 403, 404, 409 or 429.
Person = `{id,name,phone,code,category,department,email,active}` where email is a string or null. Event = `{id,direction,source,at,gate,person:{id,name,code,category,department}}` where gate is the name or null.

App
- POST /api/otp/request `{phone}` -> `{channel,expiresInSeconds:300}`. Errors: invalid_phone, not_registered (403), no_email (409, email channel with no saved email), wait (429), send_failed (502)
- POST /api/otp/verify `{phone,code}` -> `{token,person}`. Errors: wrong_code, code_expired
- GET /api/me (Bearer) -> `{person,inside,last:Event|null}`; 401 when the session is gone
- GET /api/me/events (Bearer) -> `{events:[...]}` latest 50
- POST /api/scan (Bearer) `{qr}` -> `{event,inside}`. Errors: bad_qr (400), qr_expired (400), too_soon (429), inactive (403)
- POST /api/logout (Bearer or admin cookie)

Gate screen
- GET /api/gates/:id/qr, header `X-Gate-Key` -> `{gate,svg,expiresAt}` (svg is a black on white QR with quiet zone). 401 on a wrong key or inactive gate

Admin (cookie; every non-GET also requires header `X-VSI: 1`)
- POST /api/admin/login `{password}` (compared with ADMIN_PASSWORD in constant time)
- GET /api/admin/me -> `{ok:true,channel}`
- GET /api/admin/summary -> `{insideCount,entriesToday,exitsToday,byCategory:{staff,student,visitor},hours:[{hour:0-23,in,out}],recent:[Event x 12]}`; byCategory counts people inside
- GET /api/admin/inside -> `{people:[Person + {since,gate}]}`
- GET /api/admin/people?q= -> `{people:[Person + {inside}]}`, q also matches email
- POST /api/admin/people `{name,phone,code,category,department}`; PATCH /api/admin/people/:id with any of those or `active`. Both also take an optional `email`. Errors: duplicate (409)
- POST /api/admin/people/import `{csv}` header `name,phone,code,category,department`, optionally followed by `,email` -> `{added,errors:[{line,message}]}`; good rows are added, bad rows reported; max 2000 rows
- POST /api/admin/people/:id/correct `{direction}` -> `{event}`, for a missed scan; refused with 409 if it equals the current state
- GET /api/admin/events?from=YYYY-MM-DD&to=YYYY-MM-DD&q=&gate=&before=<id> -> `{events:[100],next:<id>|null}`
- GET /api/admin/events.csv, same filters, no paging. Prefix cells starting with = + - @ tab with `'`
- GET /api/admin/gates -> `{gates:[{id,name,active,screenPath}]}`, screenPath = `/gate#<id>.<key>`
- POST /api/admin/gates `{name}`; PATCH /api/admin/gates/:id `{name?,active?}`; POST /api/admin/gates/:id/rotate (key_version + 1)
- GET /api/admin/codes -> `{codes:[{name,phone,code,expiresAt}]}` unexpired unused; 404 unless channel is demo

Pages: `/` portal, `/gate` gate screen. Static responses carry a strict CSP, nosniff, and no-store on `/api`.

## Theme (portal, gate screen and app use exactly these)

Direction. Product: records who is on a sugar research campus, for the security office and the people who work and study there. Character: official, plain, sunlit. World: the institute's navy signboard, cane fields, a paper gate register. Moments: the gate screen's QR on navy, and the register-style in/out list. Signature: the cane-joint line, a vertical line with a short node per event, used only for entry-exit history.

| token | value | use |
|---|---|---|
| paper | #F6F6F2 | page background |
| surface | #FFFFFF | cards, rows |
| sunken | #ECEDE7 | selected row, input background |
| line | #DADCD3 | hairlines |
| ink | #1B2030 | primary text |
| ink2 | #4E5566 | secondary text |
| ink3 | #676D7C | muted text |
| navy | #1F2B6C | the accent: primary button, selection, header |
| navyDark | #172154 | pressed |
| cane | #23610A | entry, inside |
| caneSoft | #E6EFDF | entry background |
| rust | #8F4312 | exit |
| rustSoft | #F5E8DD | exit background |
| error | #A3261E | errors |

Light theme only. Font Mukta 400, 500, 600 (Latin and Devanagari). Sizes 13, 15, 17, 22, 28, 40. Spacing on a 4px grid. Radius 8 controls, 12 cards. Tabular figures. Lucide line icons, 18px, stroke 1.5. Sentence case, no emoji, no gradients, no glow, no exclamation marks, no trailing period on labels. Entry and exit are always written in words as well as coloured. Wordmark is the text "VSI Gate"; do not use the institute's logo.

Words: Entry, Exit, Inside, Outside, Gate register, People, Gates, Test codes.
