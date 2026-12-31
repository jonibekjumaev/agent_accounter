import { describe, expect, it } from "vitest";
import { handleText } from "../src/handler.js";
import { MemoryRepo } from "../src/repo.js";
import { parseItems, type Item } from "../src/gemini.js";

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
