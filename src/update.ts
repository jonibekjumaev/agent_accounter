import type { Parser } from "./gemini.js";
import { handleText, looksAddressed, type Reply } from "./handler.js";
import type { Repo } from "./repo.js";

/** Telegram update'dan kerakli qismi. */
export interface TgUpdate {
  message?: {
    text?: string;
    chat: { id: number; type?: string };
    from?: { id: number; is_bot?: boolean };
    reply_to_message?: { from?: { is_bot?: boolean; username?: string } };
  };
}

/** "/start@my_bot arg" -> "/start arg". Boshqa botga yo'naltirilgan buyruq -> null. */
export function normalizeCommand(text: string, botUsername?: string): string | null {
  const m = text.match(/^\/([A-Za-z0-9_]+)(?:@([A-Za-z0-9_]+))?(\s[\s\S]*)?$/);
  if (!m) return text;
  if (m[2] && botUsername && m[2].toLowerCase() !== botUsername.toLowerCase()) return null;
  return `/${m[1]}${m[3] ?? ""}`;
}

export function isAllowed(allowedCsv: string | undefined, chatId: number, userId?: number): boolean {
  const allowed = (allowedCsv ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.length) return true;
  // Guruh ID (-100...) yoki yozayotgan odamning ID'si ro'yxatda bo'lsa yetarli.
  return allowed.includes(String(chatId)) || (userId !== undefined && allowed.includes(String(userId)));
}

/** null = jim turish. */
export async function processUpdate(
  upd: TgUpdate, repo: Repo, parse: Parser,
  env: { allowedChatIds?: string; botUsername?: string },
): Promise<{ chatId: number; reply: Reply } | null> {
  const msg = upd?.message;
  if (!msg || typeof msg.text !== "string" || !msg.chat) return null;
  if (msg.from?.is_bot) return null;
  const chatId = msg.chat.id;
  // /id ruxsat ro'yxatidan oldin ishlaydi (guruh ID'sini bilish uchun) va boshqa hech narsa oshkor qilmaydi.
  const cmd = normalizeCommand(msg.text.trim(), env.botUsername);
  if (cmd && /^\/id\s*$/i.test(cmd)) {
    return { chatId, reply: { text: `Chat ID: <code>${chatId}</code>\nUser ID: <code>${msg.from?.id ?? "?"}</code>` } };
  }
  if (!isAllowed(env.allowedChatIds, chatId, msg.from?.id)) return null;
  const text = cmd;
  if (!text) return null;
  const group = msg.chat.type === "group" || msg.chat.type === "supergroup";
  const isHelp = /^\/(start|help)(\s|$)/.test(text);
  const repliedToBot = !!msg.reply_to_message?.from?.is_bot &&
    (!env.botUsername || !msg.reply_to_message.from.username || msg.reply_to_message.from.username.toLowerCase() === env.botUsername.toLowerCase());
  const addressed = repliedToBot || looksAddressed(text, env.botUsername);
  const reply = isHelp
    ? await handleText(repo, async () => [{ intent: "help" }], String(chatId), text)
    : await handleText(repo, parse, String(chatId), text, { quiet: group, addressed });
  if (!reply.text && !reply.file) return null;
  return { chatId, reply };
}
