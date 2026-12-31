import { describe, expect, it } from "vitest";
import { isAllowed, normalizeCommand, processUpdate } from "../src/update.js";
import { MemoryRepo } from "../src/repo.js";
import type { Item } from "../src/gemini.js";

const G = -1001234567890;
const parser = (items: Item[]) => async () => items;
const msg = (text: string, user = 7, chat = G, type = "supergroup") => ({ message: { text, chat: { id: chat, type }, from: { id: user } } });
const env = { botUsername: "hisob_bot" };

describe("guruh", () => {
  it("buyruq @bot qo'shimchasi", () => {
    expect(normalizeCommand("/start@hisob_bot", "hisob_bot")).toBe("/start");
    expect(normalizeCommand("/help@Hisob_Bot x", "hisob_bot")).toBe("/help x");
    expect(normalizeCommand("/start@boshqa_bot", "hisob_bot")).toBeNull();
    expect(normalizeCommand("Али 100 лт", "hisob_bot")).toBe("Али 100 лт");
  });
  it("ALLOWED_CHAT_IDS guruh ID yoki user ID", () => {
    expect(isAllowed(`${G}`, G, 5)).toBe(true);
    expect(isAllowed("7", G, 7)).toBe(true);
    expect(isAllowed("8", G, 7)).toBe(false);
    expect(isAllowed("", G, 7)).toBe(true);
  });
  it("/start@bot yordam beradi, ruxsatsiz guruh jim", async () => {
    const repo = new MemoryRepo();
    const o = await processUpdate(msg("/start@hisob_bot"), repo, parser([]), { ...env, allowedChatIds: String(G) });
    expect(o?.chatId).toBe(G);
    expect(o?.reply.text).toContain("hisobchi");
    expect(await processUpdate(msg("/start"), repo, parser([]), { ...env, allowedChatIds: "-100999" })).toBeNull();
  });
  it("turli odamlar bitta hisobni yuritadi, Excel guruhga", async () => {
    const repo = new MemoryRepo();
    await processUpdate(msg("reys", 1), repo, parser([{ intent: "new_reys", name: "Хаётбек", litres: 1000, price: 15000 }]), env);
    await processUpdate(msg("sotuv", 2), repo, parser([{ intent: "sale", client: "Али", litres: 100, price: 15000, pay: "debt" }]), env);
    const st = await processUpdate(msg("qoldiq", 1), repo, parser([{ intent: "status" }]), env);
    expect(st!.reply.text).toContain("900");
    const ex = await processUpdate(msg("excel", 2), repo, parser([{ intent: "excel" }]), env);
    expect(ex!.chatId).toBe(G);
    expect(ex!.reply.file?.name).toBe("hisobot.xlsx");
    // boshqa guruhning hisobi alohida
    const other = await processUpdate(msg("qoldiq", 1, -100555), repo, parser([{ intent: "status" }]), env);
    expect(other!.reply.text).toContain("Ochiq reys yo'q");
  });
  it("standart: guruhda har bir xabarga javob (salom ham)", async () => {
    const repo = new MemoryRepo();
    const chatter = async () => "Salom! Qalaysiz?";
    const o = await processUpdate(msg("Salom"), repo, parser([{ intent: "chat" }]), env, { chatter });
    expect(o?.reply.text).toBe("Salom! Qalaysiz?");
    // parser hech narsa qaytarmasa ham jim qolmaydi
    expect((await processUpdate(msg("Salom"), repo, parser([]), env, { chatter }))?.reply.text).toBe("Salom! Qalaysiz?");
  });
  it("GROUP_REQUIRE_MENTION: guruhda suhbatga jim, shaxsiyda javob beradi", async () => {
    const repo = new MemoryRepo();
    const env = { botUsername: "hisob_bot", requireMention: true };
    expect(await processUpdate(msg("salom, yaxshimisiz"), repo, parser([{ intent: "unknown" }]), env)).toBeNull();
    expect(await processUpdate(msg("salom", 7, 7, "private"), repo, parser([{ intent: "unknown" }]), env)).not.toBeNull();
  });
  it("matnsiz, tahrirlangan, bot xabarlari qulamaydi", async () => {
    const repo = new MemoryRepo();
    const p = parser([{ intent: "status" }]);
    for (const u of [{}, { edited_message: { text: "x", chat: { id: G } } }, { message: { chat: { id: G } } },
      { message: { text: "x", chat: { id: G }, from: { id: 1, is_bot: true } } }, null as any])
      expect(await processUpdate(u, repo, p, env)).toBeNull();
  });
});

describe("/id", () => {
  const run = (text: string, allowed?: string) =>
    processUpdate(msg(text), new MemoryRepo(), parser([]), { ...env, allowedChatIds: allowed });
  it("ruxsat ro'yxatida bo'lmasa ham chat va user ID qaytaradi", async () => {
    const out = await run("/id", "999");
    expect(out?.chatId).toBe(G);
    expect(out?.reply.text).toContain(String(G));
    expect(out?.reply.text).toContain("7");
  });
  it("/id@bot ishlaydi, boshqa botniki jim", async () => {
    expect((await run("/id@hisob_bot", "999"))?.reply.text).toContain(String(G));
    expect(await run("/id@boshqa_bot", "999")).toBeNull();
  });
  it("boshqa buyruqlar ro'yxatdan o'tmasa jim", async () => {
    expect(await run("/help", "999")).toBeNull();
    expect(await run("/idx", "999")).toBeNull();
  });
});

describe("guruhda savol", () => {
  it("requireMention: bot xabariga reply yoki ? bo'lsa javob beradi, shovqinga jim", async () => {
    const env = { botUsername: "hisob_bot", requireMention: true };
    const repo = new MemoryRepo();
    const un = parser([{ intent: "unknown" }]);
    const q = await processUpdate(msg("Hisobchi bugalter vazifasimi bajaryapsanmi ?"), repo, un, env);
    expect(q?.reply.text).toContain("hisobchingiz");
    const rep = await processUpdate({ message: { text: "mayli", chat: { id: G, type: "supergroup" }, from: { id: 7 }, reply_to_message: { from: { is_bot: true, username: "hisob_bot" } } } }, repo, un, env);
    expect(rep?.reply.text).toBeTruthy();
    expect(await processUpdate(msg("mayli"), repo, un, env)).toBeNull();
  });
});

describe("excel yorliqlari", () => {
  it("barcha yorliqlar kirillda va ustun kengligi yetarli", async () => {
    const { buildWorkbook } = await import("../src/excel.js");
    const ExcelJS = (await import("exceljs")).default;
    const buf = await buildWorkbook({
      reyses: [{ id: 1, name: "Хаётбек", supplier: "Хаёт", fuel: "dizel", litres: 1000, pricePerL: 15000, extraCost: 0, status: "open" } as any],
      sales: [{ id: 1, reysId: 1, client: "Амак хаво", litres: 100, price: 16000, total: 1600000, kind: "debt" } as any],
      payments: [], expenses: [],
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const latin = /[A-Za-z]/;
    for (const ws of wb.worksheets) {
      expect(ws.name).not.toMatch(latin);
      ws.eachRow((row) => row.eachCell((c) => {
        if (typeof c.value === "string" && c.value !== "-" && !c.value.includes("Амак")) expect(c.value).not.toMatch(latin);
        if (typeof c.value === "string") expect((ws.getColumn(Number(c.col)).width ?? 0)).toBeGreaterThanOrEqual(Math.min(c.value.length, 30));
      }));
    }
  });
});

describe("ovozli yozuv: tasdiq bilan", () => {
  const voiceMsg = (user: number) => ({ message: { voice: { file_id: "v", duration: 5 }, chat: { id: G, type: "supergroup" }, from: { id: user } } });
  const ai = { download: async () => ({ data: Buffer.from("x"), mime: "audio/ogg" }), transcribe: async () => "Али 100 литр 15000 карз" };
  const sale: Item = { intent: "sale", client: "Али", litres: 100, price: 15000, pay: "debt" };
  const setup = async () => {
    const repo = new MemoryRepo();
    await processUpdate(msg("reys", 1), repo, parser([{ intent: "new_reys", name: "Х", litres: 1000, price: 14000 }]), env);
    return repo;
  };
  it("tasdiqsiz yozmaydi, 'ha' dan keyin yozadi (jami kod hisoblaydi)", async () => {
    const repo = await setup();
    const o = await processUpdate(voiceMsg(1), repo, parser([sale]), env, ai);
    expect(o!.reply.text).toContain("Tushundim");
    expect(o!.reply.text).toContain("1 500 000".replace(/ /g, " ").trim().slice(0, 1));
    expect(await repo.sales(String(G))).toHaveLength(0);
    const y = await processUpdate(msg("ha", 1), repo, parser([{ intent: "chat" }]), env);
    expect(y!.reply.text).toContain("Али");
    expect(await repo.sales(String(G))).toHaveLength(1);
  });
  it("'yo'q' bekor qiladi", async () => {
    const repo = await setup();
    await processUpdate(voiceMsg(1), repo, parser([sale]), env, ai);
    await processUpdate(msg("yo'q", 1), repo, parser([{ intent: "chat" }]), env);
    expect(await repo.sales(String(G))).toHaveLength(0);
    expect(await repo.getPending(String(G))).toBeNull();
  });
  it("boshqa odam tasdiqlay olmaydi", async () => {
    const repo = await setup();
    await processUpdate(voiceMsg(1), repo, parser([sale]), env, ai);
    const o = await processUpdate(msg("ha", 2), repo, parser([{ intent: "chat" }]), env);
    expect(o).toBeNull();
    expect(await repo.sales(String(G))).toHaveLength(0);
    expect(await repo.getPending(String(G))).not.toBeNull();
    await processUpdate(msg("ha", 1), repo, parser([{ intent: "chat" }]), env);
    expect(await repo.sales(String(G))).toHaveLength(1);
  });
  it("muddati o'tsa yozmaydi", async () => {
    const repo = await setup();
    await processUpdate(voiceMsg(1), repo, parser([sale]), env, ai);
    const p: any = await repo.getPending(String(G));
    await repo.setPending(String(G), { ...p, expiresAt: Date.now() - 1 });
    const o = await processUpdate(msg("ha", 1), repo, parser([{ intent: "chat" }]), env);
    expect(o!.reply.text).toContain("muddati");
    expect(await repo.sales(String(G))).toHaveLength(0);
  });
  it("to'g'rilangan matn eskisini almashtiradi", async () => {
    const repo = await setup();
    await processUpdate(voiceMsg(1), repo, parser([sale]), env, ai);
    await processUpdate(msg("Али 200 лт 15000 карз", 1), repo, parser([{ ...sale, litres: 200 }]), env);
    const s = await repo.sales(String(G));
    expect(s).toHaveLength(1);
    expect(s[0].litres).toBe(200);
  });
});
