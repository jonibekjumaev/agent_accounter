// Ishlatish: TELEGRAM_BOT_TOKEN=... node scripts/set-webhook.mjs https://<loyiha>.vercel.app/api/webhook [WEBHOOK_SECRET]
const [url, secret] = process.argv.slice(2);
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!url || !token) { console.error("URL va TELEGRAM_BOT_TOKEN kerak"); process.exit(1); }
const r = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ url, secret_token: secret, allowed_updates: ["message"] }),
});
console.log(await r.text());
