export type Env = Record<string, string | undefined>;

const SMSGATE_URL = "https://api.sms-gate.app/3rdparty/v1/messages";
export const WHATSAPP_API = "https://graph.facebook.com/v27.0";
export const BREVO_API = "https://api.brevo.com/v3";

export function checkChannel(env: Env): "demo" | "whatsapp" | "phone" | "email" {
  const channel = env.OTP_CHANNEL || "demo";
  if (channel !== "demo" && channel !== "whatsapp" && channel !== "phone" && channel !== "email")
    throw new Error("OTP_CHANNEL must be demo, whatsapp, phone or email");
  const needed = { demo: [], whatsapp: ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID", "WHATSAPP_TEMPLATE"], phone: ["SMSGATE_USER", "SMSGATE_PASSWORD"], email: ["BREVO_API_KEY", "EMAIL_FROM"] }[channel];
  const missing = needed.filter((k) => !env[k]);
  if (missing.length) throw new Error(`OTP_CHANNEL=${channel} needs ${missing.join(", ")}`);
  return channel;
}

/** Throws when the provider did not accept the message. The error never carries the code, number or address. */
export async function sendOtp(
  env: Env,
  to: { phone: string; email: string | null },
  code: string,
  { whatsappApi = WHATSAPP_API, brevoApi = BREVO_API } = {},
): Promise<void> {
  const channel = checkChannel(env);
  if (channel === "demo") return;
  const message = `${code} is your VSI Gate sign-in code. It expires in 5 minutes. Do not share it.`;
  let url: string, auth: Record<string, string>, body: unknown;
  if (channel === "phone") {
    url = env.SMSGATE_URL || SMSGATE_URL;
    auth = { authorization: "Basic " + Buffer.from(`${env.SMSGATE_USER}:${env.SMSGATE_PASSWORD}`).toString("base64") };
    body = {
      textMessage: { text: message },
      phoneNumbers: [to.phone],
      ttl: 300, // an offline phone must not send a dead code later
      priority: 100,
    };
  } else if (channel === "email") {
    url = `${brevoApi}/smtp/email`;
    auth = { "api-key": env.BREVO_API_KEY! };
    body = {
      sender: { name: "VSI Gate", email: env.EMAIL_FROM },
      to: [{ email: to.email }],
      subject: "Your VSI Gate code",
      textContent: message,
      htmlContent: `<p>Your VSI Gate sign-in code is <strong>${code}</strong></p><p>It expires in 5 minutes. Do not share it.</p>`,
    };
  } else {
    url = `${whatsappApi}/${env.WHATSAPP_PHONE_ID}/messages`;
    auth = { authorization: `Bearer ${env.WHATSAPP_TOKEN}` };
    body = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: to.phone.slice(1),
      type: "template",
      template: {
        name: env.WHATSAPP_TEMPLATE,
        language: { code: "en_US" },
        components: [
          { type: "body", parameters: [{ type: "text", text: code }] },
          { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
        ],
      },
    };
  }
  const res = await fetch(url, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  await res.body?.cancel();
  if (!res.ok) throw new Error(`${channel} provider answered ${res.status}`);
}
