export type Intent =
  | "sale" | "payment" | "expense" | "new_reys" | "close_reys"
  | "status" | "debts" | "excel" | "undo" | "help" | "unknown";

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
}

export type Parser = (text: string) => Promise<Item[]>;

const SYSTEM = `Sen dizel/benzin sotuvchisining hisobchi botisan. Foydalanuvchi o'zbekcha (kirill yoki lotin) norasmiy yozadi.
FAQAT JSON qaytar: {"items":[...]}. Hech qanday hisob-kitob QILMA (ko'paytirma, qo'shma) - faqat matndagi sonlarni ajrat.
Har item maydonlari: intent, reys, client, litres, price, pay, amount, currency, name, supplier, fuel, extraCost, isDebt.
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
- help: faqat salom yoki yordam so'rovi.
- unknown: oddiy suhbat yoki tushunarsiz matn (hisobga aloqasi yo'q).
Eslatma: "2000 litr dizel keldi narxi 10500" kabi xarid/kelgan tovar xabari = new_reys (litres=2000, price=10500, fuel="dizel", name va supplier matnda bo'lmasa null). Sana yozilsa e'tiborsiz qoldir.
reys maydoni: matnda reys nomi tilga olingan bo'lsa shu nom, bo'lmasa null.
Sonlarni oddiy raqam qilib ber (15 000 -> 15000; "15 минг" -> 15000). Bir xabarda bir nechta yozuv bo'lsa, har biri alohida item.`;

export const DEFAULT_MODEL = "gemini-3.8-flash";
const FALLBACK_MODELS = ["gemini-flash-latest", "gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-2.5-flash-lite"];

export function makeGeminiParser(apiKey: string, model = DEFAULT_MODEL): Parser {
  return async (text) => {
    const models = [model, ...FALLBACK_MODELS.filter((m) => m !== model)];
    let lastErr: Error | null = null;
    for (const m of models) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM }] },
            contents: [{ role: "user", parts: [{ text }] }],
            generationConfig: { responseMimeType: "application/json", temperature: 0 },
          }),
        },
      );
      if (res.ok) {
        const data: any = await res.json();
        const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
        return parseItems(raw);
      }
      const body = (await res.text()).slice(0, 300);
      lastErr = new Error(`Gemini ${res.status} (model ${m}): ${body}`);
      console.error(lastErr.message);
      // faqat "model topilmadi" bo'lsa keyingi modelga o'tamiz
      if (res.status !== 404 && res.status !== 400) break;
      if (res.status === 400 && !/model|not supported|not found/i.test(body)) break;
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
