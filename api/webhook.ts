import type { VercelRequest, VercelResponse } from "@vercel/node";
import { makeGeminiParser } from "../src/gemini.js";
import { processUpdate } from "../src/update.js";
import { PgRepo } from "../src/pgrepo.js";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN!;
const API = `https://api.telegram.org/bot${TOKEN}`;
let repo: PgRepo | null = null;

async function send(chat: number, text: string) {
  await fetch(`${API}/sendMessage`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML" }),
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(200).send("ok");
  const secret = process.env.WEBHOOK_SECRET;
  if (secret && req.headers["x-telegram-bot-api-secret-token"] !== secret) return res.status(401).send("no");

  const chatId: number | undefined = req.body?.message?.chat?.id;
  try {
    repo ??= new PgRepo(process.env.DATABASE_URL!);
    const parse = makeGeminiParser(process.env.GEMINI_API_KEY!, process.env.GEMINI_MODEL || undefined);
    const out = await processUpdate(req.body, repo, parse, {
      allowedChatIds: process.env.ALLOWED_CHAT_IDS, botUsername: process.env.BOT_USERNAME || undefined,
    });
    if (out) {
      const { reply } = out;
      if (reply.text) await send(out.chatId, reply.text);
      if (reply.file) {
        const form = new FormData();
        form.append("chat_id", String(out.chatId));
        form.append("document", new Blob([new Uint8Array(reply.file.data)]), reply.file.name);
        await fetch(`${API}/sendDocument`, { method: "POST", body: form });
      }
    }
  } catch (e) {
    console.error(e);
    if (chatId !== undefined) await send(chatId, "Xatolik yuz berdi, birozdan keyin urinib ko'ring.").catch(() => {});
  }
  return res.status(200).send("ok");
}
