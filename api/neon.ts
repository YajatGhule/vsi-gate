import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  functions: {
    vsigate: {
      name: "VSI Gate",
      source: "src/index.ts",
      env: {
        APP_SECRET: { value: process.env.APP_SECRET, required: true },
        ADMIN_PASSWORD: { value: process.env.ADMIN_PASSWORD, required: true },
        OTP_CHANNEL: process.env.OTP_CHANNEL || "demo",
        WHATSAPP_TOKEN: { value: process.env.WHATSAPP_TOKEN, required: false },
        WHATSAPP_PHONE_ID: { value: process.env.WHATSAPP_PHONE_ID, required: false },
        WHATSAPP_TEMPLATE: { value: process.env.WHATSAPP_TEMPLATE, required: false },
        SMSGATE_URL: { value: process.env.SMSGATE_URL, required: false },
        SMSGATE_USER: { value: process.env.SMSGATE_USER, required: false },
        SMSGATE_PASSWORD: { value: process.env.SMSGATE_PASSWORD, required: false },
        BREVO_API_KEY: { value: process.env.BREVO_API_KEY, required: false },
        EMAIL_FROM: { value: process.env.EMAIL_FROM, required: false },
      },
    },
  },
});
