import type { Chatter, Media, Transcriber, Vision } from "./chat.js";
import type { Parser } from "./gemini.js";
import { handlePhoto, handleText, looksAddressed, type Reply } from "./handler.js";
import type { Repo } from "./repo.js";

/** Telegram update'dan kerakli qismi. */
export interface TgUpdate {
  message?: {
    text?: string;
    caption?: string;
    photo?: { file_id: string; file_size?: number }[];
    voice?: { file_id: string; duration?: number; mime_type?: string; file_size?: number };
    audio?: { file_id: string; duration?: number; mime_type?: string; file_size?: number };
    chat: { id: number; type?: string };
    from?: { id: number; is_bot?: boolean };
    reply_to_message?: { from?: { is_bot?: boolean; username?: string } };
  };
}

/** Gemini imkoniyatlari (chat, rasm, ovoz). Yo'q bo'lsa bot eski, faqat-hisob rejimida ishlaydi. */
export interface Ai {
  chatter?: Chatter;
  vision?: Vision;
  transcribe?: Transcriber;
  download?: (fileId: string) => Promise<Media>;
}

const MAX_PHOTO_BYTES = 6_000_000;
const MAX_VOICE_BYTES = 8_000_000;
const MAX_VOICE_SEC = 180;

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
  env: { allowedChatIds?: string; botUsername?: string; requireMention?: boolean },
  ai: Ai = {},
): Promise<{ chatId: number; reply: Reply } | null> {
  const msg = upd?.message;
  if (!msg || !msg.chat) return null;
  if (msg.from?.is_bot) return null;
  if (typeof msg.text !== "string") return processMedia(msg, repo, parse, env, ai);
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
    : await handleText(repo, parse, String(chatId), text, { quiet: group && !!env.requireMention, addressed, chatter: ai.chatter, userId: msg.from?.id });
  if (!reply.text && !reply.file) return null;
  return { chatId, reply };
}

type Msg = NonNullable<TgUpdate["message"]>;

/** Rasm va ovozli xabarlar. Guruhda faqat botga qaratilgan bo'lsa (reply yoki @bot izohi). */
async function processMedia(
  msg: Msg, repo: Repo, parse: Parser,
  env: { allowedChatIds?: string; botUsername?: string; requireMention?: boolean }, ai: Ai,
): Promise<{ chatId: number; reply: Reply } | null> {
  const chatId = msg.chat.id;
  const photo = msg.photo?.length ? msg.photo : null;
  const voice = msg.voice ?? msg.audio ?? null;
  if (!photo && !voice) return null;
  if (!isAllowed(env.allowedChatIds, chatId, msg.from?.id)) return null;
  const group = msg.chat.type === "group" || msg.chat.type === "supergroup";
  const caption = (msg.caption ?? "").trim();
  const repliedToBot = !!msg.reply_to_message?.from?.is_bot;
  if (group && env.requireMention && !(repliedToBot || looksAddressed(caption, env.botUsername))) return null;
  const say = (text: string) => ({ chatId, reply: { text } });
  if (!ai.download) return null;

  if (photo) {
    if (!ai.vision) return say("Rasm o'qish hozir yoqilmagan.");
    // eng kattasi, lekin juda og'ir bo'lmasa
    const pick = [...photo].reverse().find((p) => !p.file_size || p.file_size <= MAX_PHOTO_BYTES);
    if (!pick) return say("Rasm juda katta. Kichikroq (siqilgan) rasm yuboring.");
    let img: Media;
    try { img = await ai.download(pick.file_id); }
    catch (e) { console.error("rasm yuklash xato:", e instanceof Error ? e.message : e); return say("Rasmni yuklab bo'lmadi, qayta yuboring."); }
    return { chatId, reply: await handlePhoto(repo, ai.vision, String(chatId), { ...img, mime: img.mime || "image/jpeg" }, caption) };
  }

  if (!ai.transcribe) return say("Ovozli xabarni o'qish hozir yoqilmagan.");
  if ((voice!.duration ?? 0) > MAX_VOICE_SEC || (voice!.file_size ?? 0) > MAX_VOICE_BYTES) return say("Ovozli xabar juda uzun. 3 daqiqadan qisqa yuboring.");
  let transcript: string;
  try {
    const audio = await ai.download(voice!.file_id);
    transcript = await ai.transcribe({ ...audio, mime: voice!.mime_type || audio.mime || "audio/ogg" });
  } catch (e) {
    console.error("ovoz xato:", e instanceof Error ? e.message : e);
    return say("Ovozni hozir eshitib bo'lmadi (Gemini limiti yoki tarmoq). Keyinroq qayta yuboring yoki vaqtincha matn qilib yozing.");
  }
  if (!transcript) return say("Ovozdan gap topilmadi.");
  const esc = transcript.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const reply = await handleText(repo, parse, String(chatId), transcript, { quiet: false, addressed: true, chatter: ai.chatter, userId: msg.from?.id, voice: { userId: msg.from?.id ?? 0 } });
  return { chatId, reply: { ...reply, text: `🎤 <i>${esc}</i>\n\n${reply.text}`.trim() } };
}
