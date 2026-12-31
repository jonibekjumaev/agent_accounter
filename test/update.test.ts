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
  it("guruhda suhbatga jim, shaxsiyda javob beradi", async () => {
    const repo = new MemoryRepo();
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
  it("bot xabariga reply yoki ? bo'lsa javob beradi, shovqinga jim", async () => {
    const repo = new MemoryRepo();
    const un = parser([{ intent: "unknown" }]);
    const q = await processUpdate(msg("Hisobchi bugalter vazifasimi bajaryapsanmi ?"), repo, un, env);
    expect(q?.reply.text).toContain("hisobchingiz");
    const rep = await processUpdate({ message: { text: "mayli", chat: { id: G, type: "supergroup" }, from: { id: 7 }, reply_to_message: { from: { is_bot: true, username: "hisob_bot" } } } }, repo, un, env);
    expect(rep?.reply.text).toBeTruthy();
    expect(await processUpdate(msg("mayli"), repo, un, env)).toBeNull();
  });
});
