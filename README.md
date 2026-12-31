# VSI Gate

Entry-exit app and admin portal, built as a demo for Vasantdada Sugar Institute, Pune. Sample data only. Not an official institute product.

- `android/` app: sign in with a phone number, scan the gate QR
- `portal/` admin portal and the gate screen with the changing QR
- `api/` one Neon Function that serves the API and the portal
- `SPEC.md` rules, API and shared theme

## Run on a laptop

    cd api && npm ci && npm run dev

Open http://localhost:8787 and sign in with `dev-admin`. Data is in memory and resets on restart.

    npm test

## Deploy

Settings live in `api/.env.local`, which is never committed. `.env.example` lists them.

    cd api && npm run build && neon deploy --env .env.local

Run `neon link` first on a new machine, and check that it names the `vsi-gate` project.

## Build the app

    cd android && JAVA_HOME=/usr/lib/jvm/java-17-openjdk ./gradlew assembleRelease -PapiUrl=https://YOUR-FUNCTION-URL

## Send real codes by SMS

1. Put a SIM in a spare Android phone, install [SMS Gateway for Android](https://docs.sms-gate.app/) and turn on Cloud Server.
2. In `api/.env.local` set `OTP_CHANNEL=phone`, `SMSGATE_USER` and `SMSGATE_PASSWORD`.
3. Deploy again.

The phone must stay charged and online. Numbers and codes pass through the gateway's server, so use its private server mode before handling real people.

## Send codes by email

1. In [Brevo](https://www.brevo.com/), verify a sender address and create an API key.
2. In `api/.env.local` set `OTP_CHANNEL=email`, `BREVO_API_KEY` and `EMAIL_FROM` (the verified address).
3. On a database that already exists, run `cd api && npm run migrate` to add the email column.
4. Deploy again.
5. Add each person's email in the portal, or as a last `email` column in the CSV.

People still sign in with their phone number. Someone without a saved email is told to ask the security office.
