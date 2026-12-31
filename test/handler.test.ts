import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleText } from "../src/handler.js";
import { normalizeDbUrl } from "../src/pgrepo.js";
import { MemoryRepo } from "../src/repo.js";
import { makeGeminiParser, parseItems, pickModels, resetModelCache, type Item } from "../src/gemini.js";

const script = (...batches: Item[][]) => { let i = 0; return async () => batches[i++] ?? []; };
const strip = (s: string) => s.replace(/<[^>]+>/g, "");

describe("handler", () => {
  it("reys, sotuv, qoldiq, qarz, to'lov, bekor", async () => {
    const repo = new MemoryRepo();
    const run = (items: Item[], t = "x") => handleText(repo, script(items), "1", t);
    await run([{ intent: "new_reys", name: "Хаётбек", litres: 2872, price: 15000 }]);
    const r = await run([{ intent: "sale", client: "Амак хаво", litres: 330, price: 15000, pay: "debt" }]);
    expect(strip(r.text)).toContain("4 950 000");
    expect(strip(r.text)).toContain("qoldi: 2 542 lt");
    await run([{ intent: "payment", client: "амак хаво", amount: 950000 }]);
    const d = await run([{ intent: "debts" }]);
    expect(strip(d.text)).toContain("Амак хаво: 4 000 000");
    const u = await run([{ intent: "undo" }]);
    expect(u.text).toContain("Bekor");
    expect(strip((await run([{ intent: "debts" }])).text)).toContain("4 950 000");
  });

  it("ikki reys bo'lsa so'raydi va javobni qo'llaydi", async () => {
    const repo = new MemoryRepo();
    const run = (items: Item[], t = "x") => handleText(repo, script(items), "1", t);
    await run([{ intent: "new_reys", name: "Хаётбек", litres: 1000, price: 15000 }]);
    await run([{ intent: "new_reys", name: "Кизил", litres: 500, price: 11800 }]);
    const q = await run([{ intent: "sale", client: "Али", litres: 100, price: 12000, pay: "cash" }]);
    expect(q.text).toContain("Qaysi reysdan");
    const ok = await handleText(repo, script(), "1", "2");
    expect(strip(ok.text)).toContain("Кизил reysda qoldi: 400 lt");
  });

  it("to'lov turi yozilmasa so'raydi, yozmaydi", async () => {
    const repo = new MemoryRepo();
    await handleText(repo, script([{ intent: "new_reys", name: "A", litres: 100, price: 1 }]), "1", "x");
    const r = await handleText(repo, script([{ intent: "sale", client: "Али", litres: 10, price: 5 }]), "1", "x");
    expect(r.text).toContain("Naqdmi");
    expect(await repo.sales("1")).toHaveLength(0);
  });

  it("excel", async () => {
    const repo = new MemoryRepo();
    await handleText(repo, script([{ intent: "new_reys", name: "A", litres: 100, price: 1000 }]), "1", "x");
    await handleText(repo, script([{ intent: "sale", client: "Али", litres: 10, price: 1500, pay: "cash" }]), "1", "x");
    const r = await handleText(repo, script([{ intent: "excel" }]), "1", "x");
    expect(r.file!.data.subarray(0, 2).toString()).toBe("PK");
  });

  it("gemini javobini o'qish", () => {
    expect(parseItems('```json\n{"items":[{"intent":"undo"}]}\n```')).toEqual([{ intent: "undo" }]);
    expect(parseItems("garbage")).toEqual([]);
  });
});

describe("gemini xatolari va suhbat", () => {
  it("oddiy suhbat xato emas, qisqa maslahat", async () => {
    const r = await handleText(new MemoryRepo(), async () => [{ intent: "unknown" }], "1", "Hey chat");
    expect(r.text).toContain("Masalan");
    expect(r.text).not.toContain("xatolik");
  });
  it("xarid xabari reys ochadi", async () => {
    const repo = new MemoryRepo();
    const r = await handleText(repo, async () => [{ intent: "new_reys", litres: 2000, price: 10500, fuel: "dizel" }], "1", "2000 litr dizel keldi narxi 10500");
    expect(strip(r.text)).toContain("21 000 000");
    expect(await repo.reyses("1")).toHaveLength(1);
  });
  it("parser xatosida generik javob va console.error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await handleText(new MemoryRepo(), async () => { throw new Error("Gemini 404"); }, "1", "x");
    expect(r.text).toContain("xatolik");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

const OK = (intent: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [{ intent }] }) }] } }] }), { status: 200 });
const LIST = new Response(JSON.stringify({ models: [
  { name: "models/gemini-2.5-flash-lite", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-3.5-flash-lite", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-3.9-flash-image", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-4.0-flash-embed", supportedGenerationMethods: ["embedContent"] },
  { name: "models/gemini-3.0-flash-preview-05", supportedGenerationMethods: ["generateContent"] },
  { name: "models/text-embedding-004", supportedGenerationMethods: ["embedContent"] },
] }), { status: 200 });
const listRes = () => LIST.clone();
const isList = (u: any) => /\/models(\?|$)/.test(String(u));

describe("pickModels", () => {
  it("generateContent qo'llaydigan flash/flash-lite modellarni yangisidan boshlab tartiblaydi", async () => {
    expect(pickModels(await listRes().json())).toEqual(["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.0-flash-preview-05", "gemini-2.5-flash-lite"]);
  });
  it("bo'sh/noto'g'ri javobda bo'sh ro'yxat", () => {
    expect(pickModels({})).toEqual([]);
    expect(pickModels(null)).toEqual([]);
  });
});

describe("makeGeminiParser", () => {
  beforeEach(() => { resetModelCache(); vi.restoreAllMocks(); vi.spyOn(console, "error").mockImplementation(() => {}); });

  it("GEMINI_MODEL berilmasa models.list dan eng yangisini tanlaydi va kalitni URLga qo'ymaydi", async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((async (u: any) => {
      urls.push(String(u));
      return isList(u) ? listRes() : OK("undo");
    }) as any);
    expect(await makeGeminiParser("KEY")("x")).toEqual([{ intent: "undo" }]);
    expect(urls[1]).toContain("/models/gemini-3.8-flash:generateContent");
    expect(urls.some((u) => u.includes("KEY"))).toBe(false);
  });
  it("ro'yxat keshlanadi (ikkinchi chaqiruvda models.list yo'q)", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation((async (u: any) => (isList(u) ? listRes() : OK("undo"))) as any);
    const p = makeGeminiParser("KEY");
    await p("a"); await p("b");
    expect(f.mock.calls.filter(([u]) => isList(u)).length).toBe(1);
  });
  it("404 bo'lsa keyingi modelga o'tadi", async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((async (u: any) => {
      urls.push(String(u));
      if (isList(u)) return listRes();
      return urls.filter((x) => !isList(x)).length === 1 ? new Response("no longer available", { status: 404 }) : OK("undo");
    }) as any);
    expect(await makeGeminiParser("KEY")("x")).toEqual([{ intent: "undo" }]);
    expect(urls[1]).toContain("gemini-3.8-flash");
    expect(urls[2]).toContain("gemini-3.5-flash-lite");
  });
  it("GEMINI_MODEL aniq berilsa birinchi o'sha sinaladi", async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((async (u: any) => {
      urls.push(String(u));
      if (isList(u)) return listRes();
      return urls.filter((x) => !isList(x)).length === 1 ? new Response("nf", { status: 404 }) : OK("undo");
    }) as any);
    await makeGeminiParser("KEY", "my-model")("x");
    expect(urls[1]).toContain("my-model");
    expect(urls[2]).toContain("gemini-3.8-flash");
  });
  it("models.list ishlamasa zaxira ro'yxatdan foydalanadi", async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((async (u: any) => {
      urls.push(String(u));
      return isList(u) ? new Response("err", { status: 500 }) : OK("debts");
    }) as any);
    expect(await makeGeminiParser("K")("x")).toEqual([{ intent: "debts" }]);
    expect(urls[1]).toContain("gemini-3.8-flash");
  });
  it("503 bo'lsa keyingi modelga o'tadi", async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((async (u: any) => {
      urls.push(String(u));
      if (isList(u)) return listRes();
      return urls.filter((x) => !isList(x)).length === 1 ? new Response("high demand", { status: 503 }) : OK("debts");
    }) as any);
    expect(await makeGeminiParser("K")("x")).toEqual([{ intent: "debts" }]);
    expect(urls[2]).toContain("gemini-3.5-flash-lite");
  });
  it("hamma model 503 bersa qisqa kutib qayta urinadi, keyin xato", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation((async (u: any) => (isList(u) ? listRes() : new Response("busy", { status: 503 }))) as any);
    const sleeps: number[] = [];
    await expect(makeGeminiParser("K", undefined, { sleep: async (ms) => { sleeps.push(ms); } })("x")).rejects.toThrow(/503/);
    expect(sleeps).toEqual([1000]);
    expect(f.mock.calls.filter(([u]) => !isList(u)).length).toBeGreaterThan(8);
  });
  it("tarmoq xatosida ham keyingi modelga o'tadi", async () => {
    let n = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((async (u: any) => {
      if (isList(u)) return listRes();
      if (n++ === 0) throw new Error("ECONNRESET");
      return OK("help");
    }) as any);
    expect(await makeGeminiParser("K")("x")).toEqual([{ intent: "help" }]);
  });
  it("401 da to'xtaydi va kalitni oshkor qilmaydi", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((async (u: any) => (isList(u) ? listRes() : new Response("bad key", { status: 401 }))) as any);
    await expect(makeGeminiParser("SECRETKEY")("x")).rejects.toThrow(/401/);
    await expect(makeGeminiParser("SECRETKEY")("x")).rejects.not.toThrow(/SECRETKEY/);
  });
});
