export type Env = Record<string, string | undefined>;

const SMSGATE_URL = "https://api.sms-gate.app/3rdparty/v1/messages";
export const WHATSAPP_API = "https://graph.facebook.com/v27.0";

export function checkChannel(env: Env): "demo" | "whatsapp" | "phone" {
  const channel = env.OTP_CHANNEL || "demo";
  if (channel !== "demo" && channel !== "whatsapp" && channel !== "phone") throw new Error("OTP_CHANNEL must be demo, whatsapp or phone");
  const needed = { demo: [], whatsapp: ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID", "WHATSAPP_TEMPLATE"], phone: ["SMSGATE_USER", "SMSGATE_PASSWORD"] }[channel];
  const missing = needed.filter((k) => !env[k]);
  if (missing.length) throw new Error(`OTP_CHANNEL=${channel} needs ${missing.join(", ")}`);
  return channel;
}

/** Throws when the provider did not accept the message. The error never carries the code or the number. */
export async function sendOtp(env: Env, phone: string, code: string, whatsappApi = WHATSAPP_API): Promise<void> {
  const channel = checkChannel(env);
  if (channel === "demo") return;
  const [url, authorization, body] =
    channel === "phone"
      ? [
          env.SMSGATE_URL || SMSGATE_URL,
          "Basic " + Buffer.from(`${env.SMSGATE_USER}:${env.SMSGATE_PASSWORD}`).toString("base64"),
          {
            textMessage: { text: `${code} is your VSI Gate sign-in code. It expires in 5 minutes. Do not share it.` },
            phoneNumbers: [phone],
            ttl: 300, // an offline phone must not send a dead code later
            priority: 100,
          },
        ]
      : [
          `${whatsappApi}/${env.WHATSAPP_PHONE_ID}/messages`,
          `Bearer ${env.WHATSAPP_TOKEN}`,
          {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: phone.slice(1),
            type: "template",
            template: {
              name: env.WHATSAPP_TEMPLATE,
              language: { code: "en_US" },
              components: [
                { type: "body", parameters: [{ type: "text", text: code }] },
                { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
              ],
            },
          },
        ];
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  await res.body?.cancel();
  if (!res.ok) throw new Error(`${channel} provider answered ${res.status}`);
}
