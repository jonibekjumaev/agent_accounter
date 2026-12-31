import { describe, expect, it, vi } from "vitest";
import { ledgerFacts, makeChatter, makeVision, mdToHtml, splitMessage } from "../src/chat.js";
import type { Item } from "../src/gemini.js";
import { handlePhoto, handleText } from "../src/handler.js";
import { MemoryRepo } from "../src/repo.js";
import { processUpdate } from "../src/update.js";

const script = (...b: Item[][]) => { let i = 0; return async () => b[i++] ?? []; };
const strip = (s: string) => s.replace(/<[^>]+>/g, "");

describe("erkin suhbat", () => {
  it("chat intenti Gemini javobini beradi va xotirani saqlaydi", async () => {
    const repo = new MemoryRepo();
    const seen: any[] = [];
    const chatter = async (i: any) => { seen.push(i); return "Toshkent — **O'zbekiston** poytaxti."; };
    const r1 = await handleText(repo, script([{ intent: "chat" }]), "1", "O'zbekiston poytaxti?", { chatter });
    expect(r1.text).toBe("Toshkent — <b>O'zbekiston</b> poytaxti.");
    await handleText(repo, script([{ intent: "unknown" }]), "1", "aholisi-chi?", { chatter });
    expect(seen[1].history.map((h: any) => h.role)).toEqual(["user", "model"]);
    expect(seen[1].history[0].text).toContain("poytaxti");
  });
  it("faqat oxirgi 10 ta xabar beriladi", async () => {
    const repo = new MemoryRepo();
    for (let i = 0; i < 20; i++) await repo.addHistory("1", { role: "user", text: String(i) });
    let h: any[] = [];
    await handleText(repo, script([{ intent: "chat" }]), "1", "x", { chatter: async (i) => { h = i.history; return "ok"; } });
    expect(h).toHaveLength(10);
    expect(h[9].text).toBe("19");
  });
  it("hisob yozuvi LLMga bormaydi, kod hisoblaydi", async () => {
    const repo = new MemoryRepo();
    const chatter = vi.fn(async () => "no");
    await handleText(repo, script([{ intent: "new_reys", name: "A", litres: 100, price: 1000 }]), "1", "x", { chatter });
    const r = await handleText(repo, script([{ intent: "sale", client: "Али", litres: 10, price: 1500, pay: "cash" }]), "1", "x", { chatter });
    expect(strip(r.text)).toContain("qoldi: 90 lt");
    expect(chatter).not.toHaveBeenCalled();
  });
  it("faktlarga kod hisoblagan sonlar kiradi", async () => {
    const repo = new MemoryRepo();
    await handleText(repo, script([{ intent: "new_reys", name: "A", litres: 100, price: 1000 }]), "1", "x");
    await handleText(repo, script([{ intent: "sale", client: "Али", litres: 10, price: 1500, pay: "debt" }]), "1", "x");
    const f = await ledgerFacts(repo, "1");
    expect(f).toContain("qoldi 90 lt");
    expect(f).toContain("Али");
  });
  it("guruhda botga qaratilmagan gapga jim", async () => {
    const chatter = vi.fn(async () => "salom");
    const r = await handleText(new MemoryRepo(), script([{ intent: "chat" }]), "1", "bugun havo yaxshi", { quiet: true, chatter });
    expect(r.text).toBe("");
    const r2 = await handleText(new MemoryRepo(), script([{ intent: "chat" }]), "1", "havo qanaqa bo'ladi?", { quiet: true, chatter });
    expect(r2.text).toBe("salom");
  });
  it("Gemini xatosida tushunarli javob (kod yiqilmaydi)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const repo = new MemoryRepo();
    const r = await handleText(repo, script([{ intent: "chat" }]), "1", "salom", { chatter: async () => { throw new Error("429"); } });
    expect(r.text).toContain("limiti");
    expect(await repo.history("1", 10)).toHaveLength(2);
  });
});

describe("rasm", () => {
  const img = { data: Buffer.from("x"), mime: "image/jpeg" };
  it("yozuvlar tasdiqdan keyingina yoziladi", async () => {
    const repo = new MemoryRepo();
    await handleText(repo, script([{ intent: "new_reys", name: "A", litres: 1000, price: 10000 }]), "1", "x");
    const vision = async () => ({ items: [{ intent: "sale", client: "Али", litres: 100, price: 15000, pay: "cash" }, { intent: "expense", name: "ремонт", amount: 50000 }] as Item[], answer: "" });
    const r = await handlePhoto(repo, vision, "1", img, "");
    expect(strip(r.text)).toContain("Али, 100 lt × 15 000 = 1 500 000 (naqd)");
    expect(await repo.sales("1")).toHaveLength(0);
    const ok = await handleText(repo, script(), "1", "ha");
    expect(strip(ok.text)).toContain("qoldi: 900 lt");
    expect(await repo.sales("1")).toHaveLength(1);
    expect(await repo.expenses("1")).toHaveLength(1);
  });
  it("'yo'q' deyilsa yozilmaydi; boshqa gap tasdiqni bekor qiladi", async () => {
    const repo = new MemoryRepo();
    await handleText(repo, script([{ intent: "new_reys", name: "A", litres: 1000, price: 10000 }]), "1", "x");
    const vision = async () => ({ items: [{ intent: "expense", name: "ремонт", amount: 50000 }] as Item[], answer: "" });
    await handlePhoto(repo, vision, "1", img, "");
    await handleText(repo, script(), "1", "yo'q");
    expect(await repo.expenses("1")).toHaveLength(0);
    await handlePhoto(repo, vision, "1", img, "");
    await handleText(repo, script([{ intent: "debts" }]), "1", "qarzlar");
    expect(await repo.expenses("1")).toHaveLength(0);
    expect(await repo.getPending("1")).toBeNull();
  });
  it("yozuvsiz rasmga oddiy javob", async () => {
    const r = await handlePhoto(new MemoryRepo(), async () => ({ items: [], answer: "Bu mushuk **rasmi**." }), "1", img, "bu nima?");
    expect(r.text).toBe("Bu mushuk <b>rasmi</b>.");
  });
  it("vision Gemini JSON'ini o'qiydi va begona intentlarni olib tashlaydi", async () => {
    const gen = async () => JSON.stringify({ items: [{ intent: "sale", client: "A", litres: 1 }, { intent: "undo" }], answer: "" });
    const v = await makeVision(gen)(img, "");
    expect(v.items.map((i) => i.intent)).toEqual(["sale"]);
  });
});

describe("telegram update: rasm va ovoz", () => {
  const ai = (over: any = {}) => ({
    download: async () => ({ data: Buffer.from("x"), mime: "" }),
    vision: async () => ({ items: [{ intent: "expense", name: "ремонт", amount: 5 }] as Item[], answer: "" }),
    transcribe: async () => "qoldiq qancha?",
    chatter: async () => "javob",
    ...over,
  });
  const photoMsg = (type = "private", caption?: string) => ({ message: { chat: { id: 5, type }, from: { id: 1 }, photo: [{ file_id: "a", file_size: 10 }, { file_id: "b", file_size: 20 }], caption } });
  it("guruhda standart hammasiga javob; requireMention bo'lsa faqat murojaat", async () => {
    const repo = new MemoryRepo();
    expect((await processUpdate(photoMsg(), repo, script(), {}, ai()))?.reply.text).toContain("1 ta yozuv");
    expect(await processUpdate(photoMsg("supergroup"), repo, script(), {}, ai())).not.toBeNull();
    const strict = { botUsername: "hisob_bot", requireMention: true };
    expect(await processUpdate(photoMsg("supergroup"), repo, script(), strict, ai())).toBeNull();
    expect(await processUpdate(photoMsg("supergroup", "@hisob_bot mana"), repo, script(), strict, ai())).not.toBeNull();
  });
  it("ovoz matnga aylanib oddiy xabardek ishlanadi", async () => {
    const repo = new MemoryRepo();
    await handleText(repo, script([{ intent: "new_reys", name: "A", litres: 100, price: 1000 }]), "5", "x");
    const o = await processUpdate({ message: { chat: { id: 5, type: "private" }, from: { id: 1 }, voice: { file_id: "v", duration: 5, mime_type: "audio/ogg" } } }, repo, script([{ intent: "status" }]), {}, ai());
    expect(o!.reply.text).toContain("🎤 <i>qoldiq qancha?</i>");
    expect(strip(o!.reply.text)).toContain("qoldi 100 lt");
  });
  it("juda uzun ovoz rad etiladi", async () => {
    const o = await processUpdate({ message: { chat: { id: 5, type: "private" }, voice: { file_id: "v", duration: 999 } } }, new MemoryRepo(), script(), {}, ai());
    expect(o!.reply.text).toContain("uzun");
  });
  it("chatter generatorga tarix va rasm yuboradi", async () => {
    const gen = vi.fn(async (_r: any) => "ok");
    await makeChatter(gen)({ history: [{ role: "user", text: "a" }], text: "b", facts: "F", image: { data: Buffer.from("x"), mime: "image/png" } });
    const req = gen.mock.calls[0][0];
    expect(req.contents).toHaveLength(2);
    expect(req.contents[1].parts[0].inlineData.mimeType).toBe("image/png");
    expect(req.system).toContain("F");
  });
});

describe("format", () => {
  it("markdown xavfsiz HTML'ga aylanadi", () => {
    expect(mdToHtml("a < b & **c**\n- `x`\n```js\n<i>\n```")).toBe("a &lt; b &amp; <b>c</b>\n• <code>x</code>\n<pre>&lt;i&gt;</pre>");
  });
  it("4096 chegarasi: uzun matn bo'linadi", () => {
    const parts = splitMessage(("qator ".repeat(100) + "\n").repeat(30));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 4000)).toBe(true);
    expect(splitMessage("x".repeat(9000)).join("")).toBe("x".repeat(9000));
  });
});
