import { clientDebts, expenseTotals, fmt, netProfit, saleTotal, summarizeReys } from "./calc.js";
import { buildWorkbook } from "./excel.js";
import type { Item, Parser } from "./gemini.js";
import { nameKey, resolveClient } from "./names.js";
import type { Repo } from "./repo.js";
import type { Reys } from "./types.js";

export interface Reply { text: string; file?: { name: string; data: Buffer } }

const HELP = `Salom! Men hisobchi botman. Oddiy yozing:
• Sotuv: <i>Амак хаво 330 лт 15000 карз</i> (yoki <i>нахт</i>)
• Yangi reys: <i>Янги рейс Хаётбек 2872 лт 15000</i>
• Qarz to'lovi: <i>Али 2 млн берди</i>
• Xarajat: <i>ремонт 50000</i> (qarzga bo'lsa <i>карз</i>)
• Qoldiq/foyda: <i>qoldiq</i> • Qarzlar: <i>qarzlar</i>
• Oxirgisini bekor qilish: <i>bekor</i>
• Excel: <i>excel ber</i>`;

const num = (v: unknown): number | null => (typeof v === "number" && isFinite(v) ? v : null);

function findReys(list: Reys[], q: string | null | undefined): Reys | null {
  if (!q) return null;
  const k = nameKey(q);
  if (/^\d+$/.test(q.trim())) { const i = Number(q.trim()); return list[i - 1] ?? null; }
  return list.find((r) => k && (nameKey(r.name) === k || nameKey(r.name).includes(k) || k.includes(nameKey(r.name)))) ?? null;
}

export async function handleText(repo: Repo, parse: Parser, chat: string, text: string, opts: { quiet?: boolean } = {}): Promise<Reply> {
  const pending = await repo.getPending(chat);
  if (pending) {
    const open = (await repo.reyses(chat)).filter((r) => r.status === "open");
    const chosen = findReys(open, text);
    await repo.setPending(chat, null);
    if (chosen) return applyItem(repo, chat, { ...(pending.item as Item), reys: chosen.name });
  }
  let items: Item[];
  try { items = await parse(text); }
  catch (e) { console.error("parse error:", e instanceof Error ? e.message : e); return { text: "Kechirasiz, matnni tushunishda xatolik chiqdi. Qaytadan yozing." }; }
  if (opts.quiet && items.every((i) => i.intent === "unknown" || i.intent === "help")) return { text: "" };
  if (!items.length) return { text: "Tushunmadim. /help ni bosing." };
  const out: string[] = [];
  let file: Reply["file"];
  for (const it of items) {
    const r = await applyItem(repo, chat, it);
    out.push(r.text);
    if (r.file) file = r.file;
  }
  return { text: out.join("\n\n"), file };
}

async function applyItem(repo: Repo, chat: string, it: Item): Promise<Reply> {
  const all = await repo.reyses(chat);
  const open = all.filter((r) => r.status === "open");

  switch (it.intent) {
    case "help": return { text: HELP };
    case "unknown": return { text: "Men hisob-kitob botiman. Masalan: <i>Янги рейс 2000 лт 10500</i>, <i>Али 100 лт 15000 нахт</i> yoki <i>qoldiq</i>. Batafsil: /help" };

    case "new_reys": {
      const litres = num(it.litres), price = num(it.price);
      if (!litres || !price) return { text: "Reys uchun litr va 1 litr narxini yozing. Masalan: <i>Янги рейс Хаётбек 2872 лт 15000</i>" };
      const r = await repo.addReys(chat, {
        name: it.name || it.supplier || `Reys ${all.length + 1}`, supplier: it.supplier ?? it.name ?? null,
        fuel: it.fuel || "dizel", litres, pricePerL: price, extraCost: num(it.extraCost) ?? 0,
      });
      return { text: `✅ Yangi reys: <b>${r.name}</b>\n${fmt(litres)} lt × ${fmt(price)} = ${fmt(summarizeReys(r, []).purchaseCost)} so'm` };
    }

    case "sale": {
      const litres = num(it.litres), price = num(it.price);
      if (!it.client || !litres || !price) return { text: "Sotuvni to'liq yozing: mijoz, litr, narx. Masalan: <i>Али 100 лт 15000 нахт</i>" };
      if (!it.pay) return { text: "Naqdmi yoki qarzmi? (<i>нахт</i> / <i>карз</i>) — sotuvni qaytadan yozing." };
      if (!open.length) return { text: "Avval reys oching: <i>Янги рейс Хаётбек 2872 лт 15000</i>" };
      let reys = open.length === 1 ? open[0] : findReys(open, it.reys);
      if (!reys) {
        await repo.setPending(chat, { item: it, ask: "reys" });
        return { text: "Qaysi reysdan? Raqamini yoki nomini yozing:\n" + open.map((r, i) => `${i + 1}. ${r.name}`).join("\n") };
      }
      const sales = await repo.sales(chat);
      const client = resolveClient(it.client, [...new Set(sales.map((s) => s.client))]);
      await repo.addSale(chat, { reysId: reys.id, client, litres, price, total: saleTotal(litres, price), kind: it.pay });
      const s = summarizeReys(reys, await repo.sales(chat));
      return { text: `✅ ${client}: ${fmt(litres)} lt × ${fmt(price)} = <b>${fmt(saleTotal(litres, price))}</b> (${it.pay === "cash" ? "naqd" : "qarz"})\n<b>${reys.name}</b> reysda qoldi: <b>${fmt(s.remainingLitres)} lt</b>` };
    }

    case "payment": {
      const amount = num(it.amount);
      if (!it.client || !amount) return { text: "Kim va qancha to'ladi? Masalan: <i>Али 2 млн берди</i>" };
      const sales = await repo.sales(chat);
      const client = resolveClient(it.client, [...new Set(sales.map((s) => s.client))]);
      const currency = it.currency === "USD" ? "USD" : "UZS";
      await repo.addPayment(chat, { client, amount, currency });
      const d = clientDebts(sales, await repo.payments(chat)).find((x) => x.client === client);
      const left = currency === "USD" ? d?.usd ?? 0 : d?.uzs ?? 0;
      return { text: `✅ ${client} ${fmt(amount)} ${currency === "USD" ? "$" : "so'm"} to'ladi.\nQolgan qarz: <b>${fmt(left)}</b>` };
    }

    case "expense": {
      const amount = num(it.amount);
      if (!it.name || !amount) return { text: "Xarajat nomi va summasini yozing. Masalan: <i>ремонт 50000</i>" };
      await repo.addExpense(chat, { name: it.name, amount, isDebt: !!it.isDebt });
      const t = expenseTotals(await repo.expenses(chat));
      return { text: `✅ Xarajat: ${it.name} ${fmt(amount)}${it.isDebt ? " (qarz)" : ""}\nJami xarajat: <b>${fmt(t.total)}</b>` };
    }

    case "close_reys": {
      const r = findReys(open, it.reys) ?? (open.length === 1 ? open[0] : null);
      if (!r) return { text: "Qaysi reysni yopay? Nomini yozing." };
      await repo.closeReys(chat, r.id);
      const s = summarizeReys(r, await repo.sales(chat));
      return { text: `🔒 <b>${r.name}</b> yopildi. Qolgan: ${fmt(s.remainingLitres)} lt\nFoyda (tushum − xarid): <b>${fmt(s.profitTotal)}</b>` };
    }

    case "status": {
      const list = it.reys ? [findReys(all, it.reys)].filter(Boolean) as Reys[] : open;
      if (!list.length) return { text: "Ochiq reys yo'q." };
      const sales = await repo.sales(chat);
      const sums = list.map((r) => summarizeReys(r, sales));
      const lines = list.map((r, i) => { const s = sums[i];
        return `<b>${r.name}</b>: xarid ${fmt(r.litres)} lt, sotildi ${fmt(s.soldLitres)}, <b>qoldi ${fmt(s.remainingLitres)} lt</b>\nTushum ${fmt(s.revenue)} (naqd ${fmt(s.cashRevenue)}, qarz ${fmt(s.debtRevenue)})\nSotilganiga foyda ${fmt(s.profitOnSold)}, qolgan tovar ${fmt(s.stockValue)}`; });
      const exp = await repo.expenses(chat);
      lines.push(`Xarajat: ${fmt(expenseTotals(exp).total)}\n<b>Sof foyda: ${fmt(netProfit(sums, exp))}</b>`);
      return { text: lines.join("\n\n") };
    }

    case "debts": {
      const d = clientDebts(await repo.sales(chat), await repo.payments(chat));
      if (!d.length) return { text: "Qarzlar yo'q 👍" };
      const l = d.map((x) => `• ${x.client}: ${x.uzs ? fmt(x.uzs) + " so'm" : ""}${x.usd ? " " + fmt(x.usd) + " $" : ""}`);
      return { text: "<b>Qarzlar:</b>\n" + l.join("\n") + `\n\nJami: <b>${fmt(d.reduce((a, x) => a + x.uzs, 0))}</b> so'm` };
    }

    case "excel": {
      const data = { reyses: all, sales: await repo.sales(chat), payments: await repo.payments(chat), expenses: await repo.expenses(chat) };
      if (!all.length) return { text: "Hali ma'lumot yo'q." };
      return { text: "📊 Excel tayyor", file: { name: "hisobot.xlsx", data: await buildWorkbook(data) } };
    }

    case "undo": {
      const d = await repo.undoLast(chat);
      return { text: d ? `↩️ Bekor qilindi — ${d}\nTo'g'risini qaytadan yozing.` : "Bekor qiladigan yozuv yo'q." };
    }
  }
  return { text: HELP };
}
