import { clientDebts, expenseTotals, fmt, netProfit, saleTotal, summarizeReys } from "./calc.js";
import { ledgerFacts, mdToHtml, HISTORY_LIMIT, type Chatter, type Media, type Vision } from "./chat.js";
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
• Excel: <i>excel ber</i>
<b>Reyslar:</b>
• Ro'yxat: <i>reyslar</i>
• Yangi reys: <i>Янги рейс Хаётбек 2000 лт 10500</i>
• Reysni yopish: <i>Reys 1 ni yop</i>
• Reysni tanlash: <i>Reys 2 ga o'tish</i> (sotuvlar shunga yoziladi; yoki sotuvda reys nomini yozing)
• Bitta reysni o'chirish: <i>Reys 2 ni o'chir</i> (tasdiq so'raydi)
• Hammasini o'chirib boshidan boshlash: <i>hammasini o'chir</i> (tasdiq so'raydi, avval Excel zaxira yuboriladi)`;

const CHAT = `Ha, men sizning hisobchingiz (bugalter) man 🧾 Hisobni yuritaman, sonlarni kod hisoblaydi, xatosiz.
<b>Yozuv:</b> sotuv <i>Амак хаво 330 лт 15000 карз</i>, kirim <i>Янги рейс Хаётбек 2872 лт 15000</i>, xarajat <i>ремонт 50000</i>, qarz to'lovi <i>Али 2 млн берди</i>.
<b>Savol:</b> <i>qancha qoldi?</i>, <i>bugun qancha sotildi?</i>, <i>kim qarzdor?</i>, <i>Али qancha qarz?</i>, <i>xarajat qancha?</i>, <i>foyda qancha?</i>
<b>Fayl:</b> <i>excel ber</i> — hisobot Excel'da. Xato yozsangiz: <i>bekor</i>.
<b>Reyslar:</b> <i>reyslar</i>, <i>Reys 1 ni yop</i>, <i>Reys 2 ga o'tish</i>, <i>Reys 2 ni o'chir</i>, <i>hammasini o'chir</i> (boshidan boshlash, tasdiq bilan).`;

/** Savolga o'xshaydimi yoki botga qaratilganmi (Gemini "unknown" desa ham jim turmaymiz). */
export function looksAddressed(text: string, botUsername?: string): boolean {
  if (/\?/.test(text)) return true;
  if (botUsername && text.toLowerCase().includes("@" + botUsername.toLowerCase())) return true;
  return /(^|\s)(hisobchi|хисобчи|бот|bot)(\s|[,.!?]|$)/i.test(text);
}

const num = (v: unknown): number | null => (typeof v === "number" && isFinite(v) ? v : null);

/** Raqam ("2", "Reys 2") har doim BARCHA reyslar ro'yxatidagi tartib raqami; `list` — mos kelishi mumkin bo'lganlar. */
function findReys(list: Reys[], q: string | null | undefined, all: Reys[] = list): Reys | null {
  if (!q) return null;
  const m = /^\s*(?:reys|рейс|рэйс)?\s*№?\s*(\d+)\s*(?:-?\s*(?:reys|рейс))?\s*$/i.exec(q);
  if (m) { const r = all[Number(m[1]) - 1]; return r && list.some((x) => x.id === r.id) ? r : null; }
  const k = nameKey(q);
  return list.find((r) => k && (nameKey(r.name) === k || nameKey(r.name).includes(k) || k.includes(nameKey(r.name)))) ?? null;
}

/** voice: ovozdan chiqqan yozuvlar tasdiqsiz yozilmaydi; userId — faqat shu odam tasdiqlay oladi */
export interface TextOpts { quiet?: boolean; addressed?: boolean; chatter?: Chatter; voice?: { userId: number }; userId?: number }
export const CONFIRM_TTL_MS = 10 * 60_000;
/** ovozdan kelganda tasdiq talab qiladigan (hisobni o'zgartiradigan) amallar */
const NEEDS_CONFIRM = new Set(["sale", "payment", "expense", "new_reys"]);

const YES = /^(ha|xa|ҳа|ха|да|ok|okay|ок|yes|tasdiq|togri|to'g'ri|тўғри|\+|👍)[\s.!]*$/i;
const NO = /^(yo'q|yoq|йўқ|йук|нет|no|bekor|бекор|отмена|-)[\s.!]*$/i;
/** "ha, o'chir" — o'chirishni tasdiqlash (boshqa hamma narsa bekor qiladi) */
const DELETE_YES = /^(ha|xa|ҳа|ха)[\s,.:;!-]*(o['’ʻʼ`‘]?\s?chir(ing|ib\s*tashla)?|ўчир|учир|очир)[\s.!]*$/i;
/** LLM'siz ham ishlaydigan aniq iboralar */
const RESET_RE = /^(hammasini|barchasini|hamma\s*narsani|xammasini|все|ҳаммасини|хаммасини|барчасини)\s*(o['’ʻʼ`‘]?chir|tozala|ўчир|учир|очир)\w*[\s.!]*$|^(boshidan\s*boshla\w*|бошидан\s*бошла\w*|reset|\/reset)[\s.!]*$/i;
const LIST_RE = /^(reyslar|reyslarni\s*(ko['’ʻ`]?rsat|ber)|рейслар|reys\s*ro['’ʻ`]?yxati)[\s.!?]*$/i;
const plain = (h: string) => h.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export async function handleText(repo: Repo, parse: Parser, chat: string, text: string, opts: TextOpts = {}): Promise<Reply> {
  const r = await route(repo, parse, chat, text, opts);
  if (opts.chatter && r.text) {
    // qisqa suhbat xotirasi (oxirgi xabarlar bazada); xotira xatosi javobni buzmasin
    try {
      await repo.addHistory(chat, { role: "user", text: text.slice(0, 1500) });
      await repo.addHistory(chat, { role: "model", text: plain(r.text).slice(0, 1500) });
    } catch (e) { console.error("history xato:", e instanceof Error ? e.message : e); }
  }
  return r;
}

async function route(repo: Repo, parse: Parser, chat: string, text: string, opts: TextOpts): Promise<Reply> {
  const pending = await repo.getPending(chat);
  if (pending?.ask === "reset" || pending?.ask === "delete_reys") {
    await repo.setPending(chat, null);
    if (DELETE_YES.test(text.trim())) return pending.ask === "reset" ? doReset(repo, chat) : doDeleteReys(repo, chat, pending.reysId);
    return { text: "Bekor qilindi, hech narsa o'chirilmadi." };
  }
  const foreign = pending?.ask === "confirm" && pending.userId !== undefined && opts.userId !== pending.userId;
  if (pending?.ask === "confirm" && foreign) {
    // boshqa odamning tasdig'i: tegmaymiz; "ha/yo'q" ga jim turamiz
    if (YES.test(text.trim()) || NO.test(text.trim())) return { text: "" };
  } else if (pending?.ask === "confirm") {
    await repo.setPending(chat, null);
    const t = text.trim();
    const expired = pending.expiresAt !== undefined && Date.now() > pending.expiresAt;
    if (expired) {
      if (YES.test(t) || NO.test(t)) return { text: "Tasdiqlash muddati o'tdi (10 daqiqa), hech narsa yozilmadi. Yozuvni qaytadan yuboring." };
    } else {
      if (YES.test(t)) return applyConfirmed(repo, chat, pending.items as Item[]);
      if (NO.test(t)) return { text: "Bekor qilindi, hech narsa yozilmadi." };
    }
    // boshqa gap: tasdiqlanmagan yozuvlar tashlanadi, xabar odatdagidek ishlanadi
  } else if (pending?.ask === "reys") {
    const everyone = await repo.reyses(chat);
    const chosen = findReys(everyone.filter((r) => r.status === "open"), text, everyone);
    await repo.setPending(chat, null);
    if (chosen) return applyItem(repo, chat, { ...(pending.item as Item), reys: chosen.name });
  }
  const quick = text.trim();
  if (RESET_RE.test(quick)) return askReset(repo, chat);
  if (LIST_RE.test(quick)) return listReyses(repo, chat);
  let items: Item[];
  try { items = await parse(text); }
  catch (e) { console.error("parse error:", e instanceof Error ? e.message : e); return { text: "Kechirasiz, matnni tushunishda xatolik chiqdi. Qaytadan yozing." }; }
  const talk = (i: Item) => i.intent === "chat" || i.intent === "unknown";
  if (opts.quiet && items.every((i) => talk(i) || i.intent === "help")) {
    // Savol yoki botga qaratilgan gap bo'lsa hech qachon jim turmaymiz.
    if (!(opts.addressed || looksAddressed(text))) return { text: "" };
    if (!opts.chatter) return { text: CHAT };
  }
  if (opts.chatter && items.length && items.every(talk)) return freeChat(repo, opts.chatter, chat, text);
  if (items.some((i) => !talk(i))) items = items.filter((i) => !talk(i)); // yozuv + suhbat aralash bo'lsa yozuvlar bajariladi
  if (!items.length) return opts.chatter ? freeChat(repo, opts.chatter, chat, text) : { text: "Tushunmadim. /help ni bosing." };
  if (opts.voice && items.some((i) => NEEDS_CONFIRM.has(i.intent))) {
    const rec = items.filter((i) => NEEDS_CONFIRM.has(i.intent));
    await repo.setPending(chat, { items: rec, ask: "confirm", userId: opts.voice.userId, expiresAt: Date.now() + CONFIRM_TTL_MS });
    return { text: `Tushundim:\n${rec.map(describeItem).join("\n")}\n\nTo'g'rimi? Yozish uchun <b>ha</b>, bekor qilish uchun <b>yo'q</b> deng (yoki to'g'rilab qayta yozing/ayting).` };
  }
  const out: string[] = [];
  let file: Reply["file"];
  for (const it of items) {
    const r = await applyItem(repo, chat, it);
    out.push(r.text);
    if (r.file) file = r.file;
  }
  return { text: out.join("\n\n"), file };
}

const BUSY = "Hozir javob bera olmayapman (Gemini bepul limiti yoki tarmoq xatosi). Bir daqiqadan keyin qayta yozing.";

/** Erkin suhbat: oxirgi xabarlar + kod hisoblagan hisob faktlari bilan Gemini javobi. */
async function freeChat(repo: Repo, chatter: Chatter, chat: string, text: string, image?: Media): Promise<Reply> {
  try {
    const [history, facts] = await Promise.all([repo.history(chat, HISTORY_LIMIT), ledgerFacts(repo, chat)]);
    const answer = (await chatter({ history, text, facts, image })).trim();
    if (!answer) return { text: "Javob olinmadi. Savolni boshqacha yozib ko'ring." };
    return { text: mdToHtml(answer) };
  } catch (e) {
    console.error("chat xato:", e instanceof Error ? e.message : e);
    return { text: BUSY };
  }
}

const payLabel = (p?: string | null) => (p === "cash" ? "naqd" : p === "debt" ? "qarz" : "to'lov turi yo'q ❓");

function describeItem(it: Item): string {
  const l = num(it.litres), p = num(it.price), a = num(it.amount);
  switch (it.intent) {
    case "sale": return `• Sotuv: ${it.client ?? "?"}, ${l !== null ? fmt(l) : "?"} lt × ${p !== null ? fmt(p) : "?"}${l && p ? ` = ${fmt(saleTotal(l, p))}` : ""} (${payLabel(it.pay)})`;
    case "payment": return `• To'lov: ${it.client ?? "?"} ${a !== null ? fmt(a) : "?"} ${it.currency === "USD" ? "$" : "so'm"}`;
    case "expense": return `• Xarajat: ${it.name ?? "?"} ${a !== null ? fmt(a) : "?"}${it.isDebt ? " (qarz)" : ""}`;
    default: return `• Yangi reys: ${it.name ?? it.supplier ?? "?"}, ${l !== null ? fmt(l) : "?"} lt × ${p !== null ? fmt(p) : "?"}`;
  }
}

async function applyConfirmed(repo: Repo, chat: string, items: Item[]): Promise<Reply> {
  const out: string[] = [];
  for (let i = 0; i < items.length; i++) {
    out.push((await applyItem(repo, chat, items[i])).text);
    if (await repo.getPending(chat)) { // reys so'rab to'xtadi: qolganlarini yozmaymiz
      const rest = items.length - i - 1;
      if (rest > 0) out.push(`⚠️ Qolgan ${rest} ta yozuv yozilmadi. Reysni tanlagach rasmni qayta yuboring.`);
      break;
    }
  }
  return { text: out.join("\n\n") };
}

/** Rasm: yozuv bo'lsa ko'rsatib tasdiq so'raydi (hech narsa tasdiqsiz yozilmaydi); bo'lmasa oddiy javob. */
export async function handlePhoto(repo: Repo, vision: Vision, chat: string, img: Media, caption: string): Promise<Reply> {
  let res: { items: Item[]; answer: string };
  try { res = await vision(img, caption); }
  catch (e) { console.error("vision xato:", e instanceof Error ? e.message : e); return { text: "Rasmni hozir o'qib bo'lmadi (Gemini limiti yoki tarmoq). Birozdan keyin qayta yuboring." }; }
  let reply: Reply;
  if (res.items.length) {
    await repo.setPending(chat, { items: res.items, ask: "confirm" });
    reply = { text: `📷 Rasmdan ${res.items.length} ta yozuv topdim:\n${res.items.map(describeItem).join("\n")}\n\nTo'g'rimi? Yozib qo'yish uchun <b>ha</b> deng, bekor qilish uchun <b>yo'q</b>.` };
  } else {
    reply = { text: res.answer.trim() ? mdToHtml(res.answer.trim()) : "Rasmda hisob yozuvi topolmadim." };
  }
  try {
    await repo.addHistory(chat, { role: "user", text: `[rasm yuborildi] ${caption}`.slice(0, 1500) });
    await repo.addHistory(chat, { role: "model", text: plain(reply.text).slice(0, 1500) });
  } catch (e) { console.error("history xato:", e instanceof Error ? e.message : e); }
  return reply;
}

async function applyItem(repo: Repo, chat: string, it: Item): Promise<Reply> {
  const all = await repo.reyses(chat);
  const open = all.filter((r) => r.status === "open");

  switch (it.intent) {
    case "help": return { text: HELP };
    case "chat": return { text: CHAT };
    case "question": return answerQuestion(repo, chat, it, all, open);
    case "unknown": return { text: "Men hisob-kitob botiman. Masalan: <i>Янги рейс 2000 лт 10500</i>, <i>Али 100 лт 15000 нахт</i> yoki <i>qoldiq</i>. Batafsil: /help" };

    case "new_reys": {
      const litres = num(it.litres), price = num(it.price);
      if (!litres || !price) return { text: "Reys uchun litr va 1 litr narxini yozing. Masalan: <i>Янги рейс Хаётбек 2872 лт 15000</i>" };
      const r = await repo.addReys(chat, {
        name: it.name || it.supplier || `Reys ${all.length + 1}`, supplier: it.supplier ?? it.name ?? null,
        fuel: it.fuel || "dizel", litres, pricePerL: price, extraCost: num(it.extraCost) ?? 0,
      });
      await repo.setActive(chat, null);
      return { text: `✅ Yangi reys: <b>${r.name}</b>\n${fmt(litres)} lt × ${fmt(price)} = ${fmt(summarizeReys(r, []).purchaseCost)} so'm` };
    }

    case "sale": {
      const litres = num(it.litres), price = num(it.price);
      if (!it.client || !litres || !price) return { text: "Sotuvni to'liq yozing: mijoz, litr, narx. Masalan: <i>Али 100 лт 15000 нахт</i>" };
      if (!it.pay) return { text: "Naqdmi yoki qarzmi? (<i>нахт</i> / <i>карз</i>) — sotuvni qaytadan yozing." };
      if (!open.length) return { text: "Avval reys oching: <i>Янги рейс Хаётбек 2872 лт 15000</i>" };
      let reys = open.length === 1 ? open[0] : findReys(open, it.reys, all);
      if (!reys && open.length > 1 && !it.reys) { // "Reys 2 ga o'tish" bilan tanlangan reys
        const act = await repo.getActive(chat);
        reys = open.find((r) => r.id === act) ?? null;
      }
      if (!reys) {
        await repo.setPending(chat, { item: it, ask: "reys" });
        return { text: "Qaysi reysdan? Raqamini yoki nomini yozing:\n" + open.map((r) => `${all.indexOf(r) + 1}. ${r.name}`).join("\n") };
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
      if (!open.length) return { text: "Ochiq reys yo'q." };
      const r = it.reys ? findReys(open, it.reys, all) : open.length === 1 ? open[0] : null;
      if (!r) return { text: (it.reys ? `"${it.reys}" nomli ochiq reys topilmadi.` : "Qaysi reysni yopay?") + " Masalan: <i>Reys 1 ni yop</i>\nOchiq reyslar:\n" + open.map((x) => `${all.indexOf(x) + 1}. ${x.name}`).join("\n") };
      await repo.closeReys(chat, r.id);
      if ((await repo.getActive(chat)) === r.id) await repo.setActive(chat, null);
      const s = summarizeReys(r, await repo.sales(chat));
      return { text: `🔒 <b>${r.name}</b> yopildi. Qolgan: ${fmt(s.remainingLitres)} lt\nFoyda (tushum − xarid): <b>${fmt(s.profitTotal)}</b>` };
    }

    case "select_reys": {
      const r = findReys(open, it.reys, all);
      if (!r) return { text: "Qaysi reysga o'tay? Masalan: <i>Reys 2 ga o'tish</i>. Ochiq reyslar:\n" + (open.length ? open.map((x) => `${all.indexOf(x) + 1}. ${x.name}`).join("\n") : "yo'q") };
      await repo.setActive(chat, r.id);
      return { text: `➡️ Endi sotuvlar <b>${r.name}</b> reysiga yoziladi.` };
    }

    case "delete_reys": {
      const r = findReys(all, it.reys, all);
      if (!r) return { text: "Qaysi reysni o'chiray? Masalan: <i>Reys 2 ni o'chir</i>\n" + (all.length ? all.map((x, i) => `${i + 1}. ${x.name}`).join("\n") : "Hali reys yo'q.") };
      const n = (await repo.sales(chat)).filter((s) => s.reysId === r.id).length;
      await repo.setPending(chat, { ask: "delete_reys", reysId: r.id });
      return { text: `⚠️ <b>${r.name}</b> reysi va uning ${n} ta sotuvi o'chiriladi. Qaytarib bo'lmaydi.\nTasdiqlash uchun aynan <b>ha, o'chir</b> deb yozing. Boshqa har qanday javob — bekor qilish.` };
    }

    case "reset_data": return askReset(repo, chat);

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

const todayKey = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10); // Toshkent UTC+5

/** Savollarga javob: barcha sonlar kodda hisoblanadi, Gemini faqat mavzuni tanlaydi. */
async function answerQuestion(repo: Repo, chat: string, it: Item, all: Reys[], open: Reys[]): Promise<Reply> {
  const topic = it.topic ?? "summary";
  const sales = await repo.sales(chat);
  switch (topic) {
    case "remaining": {
      const list = it.reys ? [findReys(all, it.reys)].filter(Boolean) as Reys[] : open;
      if (!list.length) return { text: "Ochiq reys yo'q." };
      const lines = list.map((r) => { const s = summarizeReys(r, sales); return `<b>${r.name}</b>: xarid ${fmt(r.litres)} lt, sotildi ${fmt(s.soldLitres)}, <b>qoldi ${fmt(s.remainingLitres)} lt</b>`; });
      if (list.length > 1) lines.push(`Jami qoldi: <b>${fmt(list.reduce((a, r) => a + summarizeReys(r, sales).remainingLitres, 0))} lt</b>`);
      return { text: lines.join("\n") };
    }
    case "sales": {
      const today = it.period === "today";
      const now = todayKey(new Date());
      const rows = today ? sales.filter((s) => s.at && todayKey(new Date(s.at)) === now) : sales;
      if (!rows.length) return { text: today ? "Bugun hali sotuv yo'q." : "Hali sotuv yo'q." };
      const litres = rows.reduce((a, s) => a + s.litres, 0), total = rows.reduce((a, s) => a + s.total, 0);
      const cash = rows.filter((s) => s.kind === "cash").reduce((a, s) => a + s.total, 0);
      return { text: `<b>${today ? "Bugungi" : "Jami"} sotuv:</b> ${rows.length} ta, ${fmt(litres)} lt\nTushum: <b>${fmt(total)}</b> (naqd ${fmt(cash)}, qarz ${fmt(total - cash)})` };
    }
    case "client_debt": {
      if (!it.client) return applyItem(repo, chat, { intent: "debts" });
      const d = clientDebts(sales, await repo.payments(chat));
      const key = nameKey(it.client);
      const f = d.find((x) => nameKey(x.client) === key) ?? d.find((x) => key && (nameKey(x.client).startsWith(key) || key.startsWith(nameKey(x.client))));
      if (!f) return { text: `${it.client} bo'yicha qarz yo'q 👍` };
      return { text: `<b>${f.client}</b> qarzi: <b>${f.uzs ? fmt(f.uzs) + " so'm" : ""}${f.usd ? " " + fmt(f.usd) + " $" : ""}</b>` };
    }
    case "debts": return applyItem(repo, chat, { intent: "debts" });
    case "expenses": {
      const ex = await repo.expenses(chat);
      if (!ex.length) return { text: "Hali xarajat yozilmagan." };
      const t = expenseTotals(ex);
      const last = ex.slice(-5).map((e) => `• ${e.name}: ${fmt(e.amount)}${e.isDebt ? " (qarz)" : ""}`);
      return { text: `<b>Xarajat jami: ${fmt(t.total)}</b> (to'langan ${fmt(t.paid)}, qarz ${fmt(t.debt)})\nOxirgilari:\n${last.join("\n")}` };
    }
    case "reyses": return listReyses(repo, chat);
    case "profit":
    case "summary":
    default: return applyItem(repo, chat, { intent: "status", reys: it.reys });
  }
}

async function listReyses(repo: Repo, chat: string): Promise<Reply> {
  const all = await repo.reyses(chat);
  if (!all.length) return { text: "Hali reys yo'q. Ochish: <i>Янги рейс Хаётбек 2000 лт 10500</i>" };
  const sales = await repo.sales(chat);
  const act = await repo.getActive(chat);
  const lines = all.map((r, i) => {
    const s = summarizeReys(r, sales);
    const sup = r.supplier && r.supplier !== r.name ? ` (${r.supplier})` : "";
    return `${i + 1}. <b>${r.name}</b>${sup} — ${r.status === "open" ? "🟢 ochiq" : "🔒 yopilgan"}${act === r.id && r.status === "open" ? " ➡️ tanlangan" : ""}\n   xarid ${fmt(r.litres)} lt × ${fmt(r.pricePerL)}, sotildi ${fmt(s.soldLitres)}, <b>qoldi ${fmt(s.remainingLitres)} lt</b>`;
  });
  return { text: "<b>Reyslar:</b>\n" + lines.join("\n") };
}

/** Hammasini o'chirish: avval nima o'chishini ko'rsatadi, Excel zaxira yuboradi, tasdiq kutadi. */
async function askReset(repo: Repo, chat: string): Promise<Reply> {
  const data = { reyses: await repo.reyses(chat), sales: await repo.sales(chat), payments: await repo.payments(chat), expenses: await repo.expenses(chat) };
  if (!data.reyses.length && !data.sales.length && !data.payments.length && !data.expenses.length) return { text: "O'chiradigan ma'lumot yo'q — hisob bo'sh. Boshlash: <i>Янги рейс Хаётбек 2000 лт 10500</i>" };
  await repo.setPending(chat, { ask: "reset" });
  const debts = clientDebts(data.sales, data.payments).length;
  return {
    text: `⚠️ <b>Hamma ma'lumot o'chiriladi</b> (faqat shu chatniki):\n• reyslar: ${data.reyses.length}\n• sotuvlar: ${data.sales.length}\n• to'lovlar: ${data.payments.length}\n• xarajatlar: ${data.expenses.length}\n• qarzdor mijozlar: ${debts}\n\nQaytarib bo'lmaydi. Zaxira uchun Excel faylni biriktirdim.\nTasdiqlash uchun aynan <b>ha, o'chir</b> deb yozing. Boshqa har qanday javob — bekor qilish.`,
    file: { name: "zaxira.xlsx", data: await buildWorkbook(data) },
  };
}

async function doReset(repo: Repo, chat: string): Promise<Reply> {
  await repo.resetChat(chat);
  return { text: "🗑 Hamma ma'lumot o'chirildi. Boshidan boshlaymiz!\nYangi reys: <i>Янги рейс Хаётбек 2000 лт 10500</i>" };
}

async function doDeleteReys(repo: Repo, chat: string, id: number): Promise<Reply> {
  const r = (await repo.reyses(chat)).find((x) => x.id === id);
  if (!r) return { text: "Bu reys topilmadi (allaqachon o'chirilgan)." };
  await repo.deleteReys(chat, id);
  return { text: `🗑 <b>${r.name}</b> reysi va uning sotuvlari o'chirildi.` };
}
