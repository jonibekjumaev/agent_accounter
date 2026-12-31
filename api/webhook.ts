import type { VercelRequest, VercelResponse } from "@vercel/node";
import { makeChatter, makeTranscriber, makeVision, splitMessage } from "../src/chat.js";
import { makeGenerator, makeGeminiParser } from "../src/gemini.js";
import { processUpdate } from "../src/update.js";
import { PgRepo } from "../src/pgrepo.js";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN!;
const API = `https://api.telegram.org/bot${TOKEN}`;
let repo: PgRepo | null = null;

async function tg(method: string, body: unknown) {
  return fetch(`${API}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

/** 4096 belgidan uzun javobni bo'lib yuboradi; HTML buzilsa oddiy matn qilib qayta yuboradi. */
async function send(chat: number, text: string) {
  for (const part of splitMessage(text)) {
    const res = await tg("sendMessage", { chat_id: chat, text: part, parse_mode: "HTML" });
    if (!res.ok) {
      const plain = part.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
      await tg("sendMessage", { chat_id: chat, text: plain });
    }
  }
}

async function download(fileId: string) {
  const info: any = await (await tg("getFile", { file_id: fileId })).json();
  const path: string | undefined = info?.result?.file_path;
  if (!path) throw new Error("getFile: yo'l yo'q");
  const res = await fetch(`https://api.telegram.org/file/bot${TOKEN}/${path}`);
  if (!res.ok) throw new Error(`file ${res.status}`);
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const mime = ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", oga: "audio/ogg", ogg: "audio/ogg", mp3: "audio/mp3", m4a: "audio/aac", wav: "audio/wav" } as Record<string, string>)[ext] ?? "";
  return { data: Buffer.from(await res.arrayBuffer()), mime };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(200).send("ok");
  const secret = process.env.WEBHOOK_SECRET;
  if (secret && req.headers["x-telegram-bot-api-secret-token"] !== secret) return res.status(401).send("no");

  const chatId: number | undefined = req.body?.message?.chat?.id;
  try {
    repo ??= new PgRepo(process.env.DATABASE_URL!);
    const key = process.env.GEMINI_API_KEY!, model = process.env.GEMINI_MODEL || undefined;
    const parse = makeGeminiParser(key, model);
    const gen = makeGenerator(key, model);
    const ai = { chatter: makeChatter(gen), vision: makeVision(gen), transcribe: makeTranscriber(gen), download };
    if (req.body?.message?.chat?.type === "private") await tg("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {});
    const out = await processUpdate(req.body, repo, parse, {
      allowedChatIds: process.env.ALLOWED_CHAT_IDS, botUsername: process.env.BOT_USERNAME || undefined,
      requireMention: /^(1|true|yes)$/i.test(process.env.GROUP_REQUIRE_MENTION ?? ""),
    }, ai);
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
