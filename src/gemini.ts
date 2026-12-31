export type Intent =
  | "sale" | "payment" | "expense" | "new_reys" | "close_reys" | "select_reys" | "delete_reys" | "reset_data"
  | "status" | "debts" | "excel" | "undo" | "help" | "question" | "chat" | "unknown";

export type Topic = "remaining" | "sales" | "debts" | "client_debt" | "expenses" | "profit" | "reyses" | "summary";

export interface Item {
  intent: Intent;
  reys?: string | null;
  client?: string | null;
  litres?: number | null;
  price?: number | null;
  pay?: "cash" | "debt" | null;
  amount?: number | null;
  currency?: "UZS" | "USD" | null;
  name?: string | null;
  supplier?: string | null;
  fuel?: string | null;
  extraCost?: number | null;
  isDebt?: boolean | null;
  topic?: Topic | null;
  period?: "today" | "all" | null;
}

export type Parser = (text: string) => Promise<Item[]>;

const SYSTEM = `Sen dizel/benzin sotuvchisining hisobchi botisan. Foydalanuvchi o'zbekcha (kirill yoki lotin) norasmiy yozadi.
FAQAT JSON qaytar: {"items":[...]}. Hech qanday hisob-kitob QILMA (ko'paytirma, qo'shma) - faqat matndagi sonlarni ajrat.
Har item maydonlari: intent, reys, client, litres, price, pay, amount, currency, name, supplier, fuel, extraCost, isDebt, topic, period.
intent qiymatlari:
- sale: sotuv. "Амак хаво 330 лт 15000 карз" -> client="Амак хаво", litres=330, price=15000, pay="debt". "нахт/накд/наличный" = pay "cash", "карз/қарз/qarz/насия" = pay "debt". Agar to'lov turi yozilmagan bo'lsa pay=null.
- payment: mijoz qarzini to'ladi ("Али 2 млн берди", "Али 500000 тулади"). client, amount (so'mda, "млн"=1000000, "минг/мин"=1000), currency UZS yoki USD ("$", "доллар").
- expense: xarajat ("солярка 200000 харажат", "ремонт 50000 карз"). name, amount, isDebt=true agar qarzga olingan bo'lsa.
- new_reys: yangi reys/xarid ("Янги рейс Хаётбек: 2872 лт 15000"). name=reys nomi, supplier, litres, price (1 litr xarid narxi), extraCost (qo'shimcha xarajat so'mda, bo'lmasa null), fuel ("dizel" yoki "benzin").
- close_reys: reysni yopish ("Reys 1 ni yop"). reys=nomi yoki raqami ("1").
- select_reys: ishlash uchun reysni tanlash ("Reys 2 ga o'tish", "Хаётбек reysiga o'tamiz"). reys=nomi yoki raqami.
- delete_reys: bitta reysni o'chirish ("Reys 2 ni o'chir"). reys=nomi yoki raqami.
- reset_data: BARCHA ma'lumotni o'chirish, boshidan boshlash ("hammasini o'chir", "boshidan boshlaymiz", "reset", "tozala"). Faqat shunday so'ralganda.
- status: qoldiq/hisobot/foyda so'rovi. reys ixtiyoriy.
- debts: qarzlar ro'yxati so'rovi.
- excel: Excel fayl so'rovi ("excel ber").
- undo: oxirgi yozuvni bekor qilish/tuzatish ("bekor", "отмена", "хато").
- question: hisob-kitob bo'yicha SAVOL (yozuv emas). topic: "remaining" (qancha qoldi/qoldiq litr), "sales" (sotuvlar; period="today" agar "bugun" desa, aks holda "all"), "debts" (kim qarzdor/umumiy qarzlar), "client_debt" (aniq mijozning qarzi, client=ism), "expenses" (xarajatlar), "profit" (foyda), "reyses" (reyslar ro'yxati), "summary" (umumiy holat/hisobot). reys ixtiyoriy. Javobni o'zing HISOBLAMA, faqat topic tanla.
- chat: hisob yozuvi yoki hisob savoli BO'LMAGAN har qanday gap/savol/iltimos: salom, "nima qila olasan", "rahmat", umumiy bilim savoli, tarjima, maslahat, matn yozish, hisob-kitob (kalkulyator) va h.k. Bot buni erkin suhbat sifatida javoblaydi.
- help: faqat yordam so'rovi.
- unknown: botga aloqasi yo'q shunchaki guruh gapi (savol emas, yozuv emas).
Eslatma: "2000 litr dizel keldi narxi 10500" kabi xarid/kelgan tovar xabari = new_reys (litres=2000, price=10500, fuel="dizel", name va supplier matnda bo'lmasa null). Sana yozilsa e'tiborsiz qoldir.
reys maydoni: matnda reys nomi tilga olingan bo'lsa shu nom, bo'lmasa null.
Sonlarni oddiy raqam qilib ber (15 000 -> 15000; "15 минг" -> 15000). Bir xabarda bir nechta yozuv bo'lsa, har biri alohida item.`;

export const DEFAULT_MODEL = "gemini-3.8-flash";
// models.list ishlamasa ishlatiladigan zaxira ro'yxat (yangisi oldin)
export const FALLBACK_MODELS = [
  "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.5-flash",
  "gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-flash-latest",
];
const API = "https://generativelanguage.googleapis.com/v1beta";
const REQUEST_TIMEOUT_MS = 8000;
const LIST_TIMEOUT_MS = 5000;
const BUDGET_MS = 22000; // vercel maxDuration = 30s
const CACHE_TTL_MS = 60 * 60 * 1000;

/** Model nomidan reyting: yuqori = yaxshi. Mos kelmasa null. */
export function rankModel(name: string): number | null {
  const id = name.replace(/^models\//, "");
  const m = /^gemini-(\d+(?:\.\d+)?)-(flash-lite|flash)(?:-(.+))?$/.exec(id);
  if (!m) return null;
  const suffix = m[3] ?? "";
  // rasm/ovoz/live/embedding va boshqa maxsus modellar kerak emas
  if (/image|tts|audio|live|embed|robot|computer|thinking|customtools|vision|native/i.test(suffix)) return null;
  const version = parseFloat(m[1]);
  const lite = m[2] === "flash-lite" ? 1 : 0; // bepul limit va tezlik uchun lite oldin
  const stable = suffix === "" ? 2 : /^\d{3}$/.test(suffix) ? 1 : 0; // preview/exp keyin
  return version * 1000 + lite * 10 + stable;
}

/** models.list javobidan generateContent qo'llaydigan modellarni reyting bo'yicha tartiblaydi. */
export function pickModels(list: any): string[] {
  const arr: any[] = Array.isArray(list?.models) ? list.models : [];
  return arr
    .filter((x) => typeof x?.name === "string" && (!Array.isArray(x.supportedGenerationMethods) || x.supportedGenerationMethods.includes("generateContent")))
    .map((x) => ({ id: String(x.name).replace(/^models\//, ""), r: rankModel(x.name) }))
    .filter((x): x is { id: string; r: number } => x.r !== null)
    .sort((a, b) => b.r - a.r)
    .map((x) => x.id);
}

let cache: { key: string; at: number; models: string[] } | null = null;
export function resetModelCache() { cache = null; }

async function discoverModels(apiKey: string): Promise<string[]> {
  if (cache && cache.key === apiKey && Date.now() - cache.at < CACHE_TTL_MS) return cache.models;
  try {
    const res = await fetch(`${API}/models?pageSize=200`, {
      headers: { "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
    });
    if (res.ok) {
      const models = pickModels(await res.json());
      if (models.length) {
        cache = { key: apiKey, at: Date.now(), models };
        return models;
      }
    } else {
      console.error(`Gemini models.list ${res.status}`);
    }
  } catch (e) {
    console.error(`Gemini models.list xato: ${e instanceof Error ? e.message : e}`);
  }
  return [];
}

export interface GeminiOpts { sleep?: (ms: number) => Promise<void>; passes?: number; backoffMs?: number }

export interface GenReq {
  system: string;
  contents: unknown[];
  json?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
  budgetMs?: number;
}
export type Generator = (req: GenReq) => Promise<string>;

/** model berilsa (GEMINI_MODEL) u birinchi sinaladi; berilmasa models.list dan avtomatik tanlanadi. */
export function makeGenerator(apiKey: string, model?: string, opts: GeminiOpts = {}): Generator {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const passes = opts.passes ?? 2;
  const backoffMs = opts.backoffMs ?? 1000;
  return async (req) => {
    const discovered = await discoverModels(apiKey);
    const models = [...new Set([...(model ? [model] : []), ...discovered, ...FALLBACK_MODELS])];
    const started = Date.now();
    const budget = req.budgetMs ?? BUDGET_MS;
    let lastErr: Error | null = null;
    for (let pass = 0; pass < passes; pass++) {
      if (pass > 0) await sleep(backoffMs * pass);
      let retryable = false;
      for (const m of models) {
        if (Date.now() - started > budget) throw lastErr ?? new Error("Gemini: vaqt tugadi");
        let res: Response;
        try {
          res = await fetch(`${API}/models/${m}:generateContent`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: req.system }] },
              contents: req.contents,
              generationConfig: {
                ...(req.json ? { responseMimeType: "application/json" } : {}),
                temperature: req.temperature ?? 0,
                ...(req.maxOutputTokens ? { maxOutputTokens: req.maxOutputTokens } : {}),
              },
            }),
          });
        } catch (e) {
          lastErr = new Error(`Gemini network (model ${m}): ${e instanceof Error ? e.message : e}`);
          console.error(lastErr.message);
          retryable = true;
          continue;
        }
        if (res.ok) {
          const data: any = await res.json();
          const parts: any[] = data?.candidates?.[0]?.content?.parts ?? [];
          return parts.filter((p) => typeof p?.text === "string" && !p.thought).map((p) => p.text).join("");
        }
        const body = (await res.text()).slice(0, 300);
        lastErr = new Error(`Gemini ${res.status} (model ${m}): ${body}`);
        console.error(lastErr.message);
        // kalit/ruxsat xatosi: boshqa model yordam bermaydi
        if (res.status === 401 || res.status === 403) throw lastErr;
        if (res.status === 404) { cache = null; continue; } // model olib tashlangan: keyingisiga, keyingi safar ro'yxat qayta olinadi
        if (res.status === 429 || res.status >= 500) retryable = true;
        else if (res.status === 400 && !/model|not supported|not found/i.test(body)) throw lastErr;
      }
      if (!retryable) break;
    }
    throw lastErr!;
  };
}

export function makeGeminiParser(apiKey: string, model?: string, opts: GeminiOpts = {}): Parser {
  const gen = makeGenerator(apiKey, model, opts);
  return async (text) =>
    parseItems((await gen({ system: SYSTEM, contents: [{ role: "user", parts: [{ text }] }], json: true })) || "{}");
}

export function parseItems(raw: string): Item[] {
  try {
    const j = JSON.parse(raw.replace(/^```json\s*|```$/g, "").trim());
    const arr = Array.isArray(j) ? j : j.items;
    if (!Array.isArray(arr)) return [];
    return arr.filter((x) => x && typeof x.intent === "string");
  } catch {
    return [];
  }
}
