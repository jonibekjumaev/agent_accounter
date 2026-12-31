export type Intent =
  | "sale" | "payment" | "expense" | "new_reys" | "close_reys"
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
- close_reys: reysni yopish. reys=nomi.
- status: qoldiq/hisobot/foyda so'rovi. reys ixtiyoriy.
- debts: qarzlar ro'yxati so'rovi.
- excel: Excel fayl so'rovi ("excel ber").
- undo: oxirgi yozuvni bekor qilish/tuzatish ("bekor", "отмена", "хато").
- question: hisob-kitob bo'yicha SAVOL (yozuv emas). topic: "remaining" (qancha qoldi/qoldiq litr), "sales" (sotuvlar; period="today" agar "bugun" desa, aks holda "all"), "debts" (kim qarzdor/umumiy qarzlar), "client_debt" (aniq mijozning qarzi, client=ism), "expenses" (xarajatlar), "profit" (foyda), "reyses" (reyslar ro'yxati), "summary" (umumiy holat/hisobot). reys ixtiyoriy. Javobni o'zing HISOBLAMA, faqat topic tanla.
- chat: botga qaratilgan oddiy gap yoki savol: salom, "nima qila olasan", "bugalter vazifasini bajaryapsanmi", "rahmat", hisobga aloqador bo'lmagan savol. Bu botga yo'naltirilgan yoki savol bo'lsa chat.
- help: faqat yordam so'rovi.
- unknown: botga aloqasi yo'q shunchaki guruh gapi (savol emas, yozuv emas).
Eslatma: "2000 litr dizel keldi narxi 10500" kabi xarid/kelgan tovar xabari = new_reys (litres=2000, price=10500, fuel="dizel", name va supplier matnda bo'lmasa null). Sana yozilsa e'tiborsiz qoldir.
reys maydoni: matnda reys nomi tilga olingan bo'lsa shu nom, bo'lmasa null.
Sonlarni oddiy raqam qilib ber (15 000 -> 15000; "15 минг" -> 15000). Bir xabarda bir nechta yozuv bo'lsa, har biri alohida item.`;

export const DEFAULT_MODEL = "gemini-3.8-flash";
const FALLBACK_MODELS = ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-flash-latest"];
const REQUEST_TIMEOUT_MS = 8000;
const BUDGET_MS = 22000; // vercel maxDuration = 30s

export interface GeminiOpts { sleep?: (ms: number) => Promise<void>; passes?: number; backoffMs?: number }

export function makeGeminiParser(apiKey: string, model = DEFAULT_MODEL, opts: GeminiOpts = {}): Parser {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const passes = opts.passes ?? 2;
  const backoffMs = opts.backoffMs ?? 1000;
  return async (text) => {
    const models = [model, ...FALLBACK_MODELS.filter((m) => m !== model)];
    const started = Date.now();
    let lastErr: Error | null = null;
    for (let pass = 0; pass < passes; pass++) {
      if (pass > 0) await sleep(backoffMs * pass);
      let retryable = false;
      for (const m of models) {
        if (Date.now() - started > BUDGET_MS) throw lastErr ?? new Error("Gemini: vaqt tugadi");
        let res: Response;
        try {
          res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: SYSTEM }] },
              contents: [{ role: "user", parts: [{ text }] }],
              generationConfig: { responseMimeType: "application/json", temperature: 0 },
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
          const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
          return parseItems(raw);
        }
        const body = (await res.text()).slice(0, 300);
        lastErr = new Error(`Gemini ${res.status} (model ${m}): ${body}`);
        console.error(lastErr.message);
        // kalit/ruxsat xatosi: boshqa model yordam bermaydi
        if (res.status === 401 || res.status === 403) throw lastErr;
        if (res.status === 429 || res.status >= 500) retryable = true;
        else if (res.status === 400 && !/model|not supported|not found/i.test(body)) throw lastErr;
        // 404/429/5xx/model xatosi: keyingi modelga o'tamiz
      }
      if (!retryable) break;
    }
    throw lastErr!;
  };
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
