import { clientDebts, expenseTotals, fmt, summarizeReys } from "./calc.js";
import { parseItems, type Generator, type Item } from "./gemini.js";
import type { HistoryMsg, Repo } from "./repo.js";

export interface Media { data: Buffer; mime: string }
export interface ChatInput { history: HistoryMsg[]; text: string; facts: string; image?: Media }
export type Chatter = (i: ChatInput) => Promise<string>;
export type Vision = (img: Media, caption: string) => Promise<{ items: Item[]; answer: string }>;
export type Transcriber = (audio: Media) => Promise<string>;

export const HISTORY_LIMIT = 10;
const MAX_MSG_CHARS = 1500;

const CHAT_SYSTEM = `Sen Telegramdagi universal yordamchisan (Gemini chat kabi) va shu bilan birga dizel/benzin sotuvchisining hisobchisan.
- Foydalanuvchi qaysi tilda yozsa shu tilda javob ber. Odatda o'zbek tili (lotin yozuvi), kirillda yozsa kirillda.
- Istalgan savolga javob ber: umumiy bilim, tarjima, matn yozish, maslahat, kod, kalkulyator. Qisqa va aniq yoz (odatda 1500 belgidan oshmasin), ortiqcha kirish gaplarsiz.
- Format: faqat oddiy matn, **qalin**, \`kod\` va "• " ro'yxat. Jadval va sarlavha (#) ishlatma.
- Quyidagi "HISOB MA'LUMOTLARI" bot kodi tomonidan hisoblangan. Kassa/qarz/qoldiq/foyda bo'yicha faqat shu sonlarga tayan, ularni o'zing qayta hisoblama yoki o'zgartirma. Ma'lumotda yo'q narsani bilmasangni ayt va yozuvni "Али 100 лт 15000 нахт" ko'rinishida yozishni tavsiya qil.
- Sotuv/xarajat yozishni sen bajarma: bu alohida tarzda botning o'zi yozib qo'yadi. Biror narsa yozildi deb va'da berma.`;

const VISION_SYSTEM = `Rasmni ko'r va FAQAT JSON qaytar: {"items":[...],"answer":"..."}.
Agar rasmda hisob yozuvlari bo'lsa (qo'lda yozilgan sotuv ro'yxati, chek, xarajat, qarz to'lovi, xarid), har birini item qilib ajrat. Hech narsani HISOBLAMA, faqat rasmdagi sonlarni ko'chir.
item maydonlari: intent ("sale"|"expense"|"payment"|"new_reys"), client, litres, price, pay ("cash"|"debt"|null; "нахт/накд"=cash, "карз/насия"=debt, yozilmagan bo'lsa null), amount, currency, name, supplier, fuel, extraCost, isDebt.
Agar o'qiy olmasang yoki ishonching komil bo'lmasa, o'sha satrni qoldir.
Agar rasmda hisob yozuvi yo'q bo'lsa, items=[] va "answer"ga rasm haqida foydalanuvchi izohiga (caption) mos qisqa javob yoz (izoh bo'lmasa rasmni qisqa tasvirla). Javob foydalanuvchi tilida, odatda o'zbek (lotin).`;

const STT_SYSTEM = "Ovozli xabarni so'zma-so'z matnga aylantir. Faqat matnning o'zini qaytar, izoh yozma. Til odatda o'zbek, ruscha ham bo'lishi mumkin. O'zbekcha bo'lsa kirill yozuvida yoz. Gap bo'lmasa bo'sh qator qaytar.";

export function makeChatter(gen: Generator): Chatter {
  return async ({ history, text, facts, image }) => {
    const parts: unknown[] = [];
    if (image) parts.push({ inlineData: { mimeType: image.mime, data: image.data.toString("base64") } });
    parts.push({ text });
    return gen({
      system: `${CHAT_SYSTEM}\n\nHISOB MA'LUMOTLARI:\n${facts}`,
      contents: [...history.map((h) => ({ role: h.role, parts: [{ text: h.text }] })), { role: "user", parts }],
      temperature: 0.7,
      maxOutputTokens: 1200,
      budgetMs: 15000,
    });
  };
}

export function makeVision(gen: Generator): Vision {
  return async (img, caption) => {
    const raw = await gen({
      system: VISION_SYSTEM,
      contents: [{ role: "user", parts: [{ inlineData: { mimeType: img.mime, data: img.data.toString("base64") } }, { text: caption || "(izoh yo'q)" }] }],
      json: true,
      maxOutputTokens: 2000,
      budgetMs: 20000,
    });
    let answer = "";
    try { const j = JSON.parse(raw.replace(/^```json\s*|```$/g, "").trim()); if (typeof j?.answer === "string") answer = j.answer; } catch { /* items bo'sh qoladi */ }
    const items = parseItems(raw).filter((i) => ["sale", "expense", "payment", "new_reys"].includes(i.intent));
    return { items, answer };
  };
}

export function makeTranscriber(gen: Generator): Transcriber {
  return async (audio) => (await gen({
    system: STT_SYSTEM,
    contents: [{ role: "user", parts: [{ inlineData: { mimeType: audio.mime, data: audio.data.toString("base64") } }, { text: "Matnga aylantir." }] }],
    maxOutputTokens: 800,
    budgetMs: 20000,
  })).trim();
}

/** LLM'ga beriladigan hisob faktlari: hammasi kodda hisoblangan. */
export async function ledgerFacts(repo: Repo, chat: string): Promise<string> {
  const [reyses, sales, payments, expenses] = await Promise.all([repo.reyses(chat), repo.sales(chat), repo.payments(chat), repo.expenses(chat)]);
  if (!reyses.length && !sales.length && !expenses.length) return "Hali yozuv yo'q.";
  const lines: string[] = [];
  for (const r of reyses.slice(-8)) {
    const s = summarizeReys(r, sales);
    lines.push(`Reys "${r.name}" (${r.status === "open" ? "ochiq" : "yopilgan"}): xarid ${fmt(r.litres)} lt, sotildi ${fmt(s.soldLitres)} lt, qoldi ${fmt(s.remainingLitres)} lt, tushum ${fmt(s.revenue)}, sotilganiga foyda ${fmt(s.profitOnSold)}`);
  }
  const debts = clientDebts(sales, payments);
  if (debts.length) {
    lines.push("Mijoz qarzlari: " + debts.slice(0, 15).map((d) => `${d.client} ${d.uzs ? fmt(d.uzs) + " so'm" : ""}${d.usd ? " " + fmt(d.usd) + " $" : ""}`.trim()).join("; "));
  }
  if (expenses.length) lines.push(`Xarajat jami: ${fmt(expenseTotals(expenses).total)}`);
  return lines.join("\n");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Gemini markdown'ini Telegram HTML'ga (xavfsiz): **b**, *i* emas, `kod`, ```blok```. */
export function mdToHtml(md: string): string {
  const blocks: string[] = [];
  let s = md.replace(/```[a-zA-Z0-9]*\n?([\s\S]*?)```/g, (_m, code: string) => { blocks.push(`<pre>${esc(code.replace(/\n$/, ""))}</pre>`); return `\u0000${blocks.length - 1}\u0000`; });
  s = esc(s)
    .replace(/^#{1,6}\s+(.+)$/gm, "<b>$1</b>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/^\s*[*-]\s+/gm, "• ");
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => blocks[Number(i)]);
}

/** Telegram 4096 belgi chegarasi: satr/bo'sh joyda bo'lib yuboradi. */
export function splitMessage(text: string, max = 4000): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n", max);
    if (cut < max / 2) cut = rest.lastIndexOf(" ", max);
    if (cut < max / 2) cut = max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\s+/, "");
  }
  if (rest) out.push(rest);
  return out;
}
