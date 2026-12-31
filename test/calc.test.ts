import { describe, expect, it } from "vitest";
import { clientDebts, expenseTotals, netProfit, saleTotal, summarizeReys, fmt } from "../src/calc.js";
import { nameKey, resolveClient } from "../src/names.js";
import type { Reys, Sale } from "../src/types.js";

const reys: Reys = { id: 1, name: "Хаётбек", supplier: "Хаётбек", fuel: "dizel", litres: 2872, pricePerL: 15000, extraCost: 0, status: "open" };
const mk = (id: number, client: string, litres: number, price: number, kind: "cash" | "debt", reysId = 1): Sale =>
  ({ id, reysId, client, litres, price, total: saleTotal(litres, price), kind });

describe("calc", () => {
  it("sotuv summasi", () => expect(saleTotal(330, 15000)).toBe(4_950_000));
  it("reys xulosasi", () => {
    const s = summarizeReys(reys, [mk(1, "Амак хаво", 330, 15000, "debt"), mk(2, "Али", 200, 16000, "cash")]);
    expect(s.soldLitres).toBe(530);
    expect(s.remainingLitres).toBe(2342);
    expect(s.revenue).toBe(4_950_000 + 3_200_000);
    expect(s.cashRevenue).toBe(3_200_000);
    expect(s.debtRevenue).toBe(4_950_000);
    expect(s.purchaseCost).toBe(43_080_000);
    expect(s.profitOnSold).toBe(8_150_000 - 530 * 15000);
    expect(s.stockValue).toBe(2342 * 15000);
    expect(s.profitTotal).toBe(8_150_000 - 43_080_000);
  });
  it("qo'shimcha xarajat tannarxga kiradi", () => {
    const r = { ...reys, litres: 2872, pricePerL: 15000, extraCost: 1900 * 1000 };
    expect(summarizeReys(r, []).purchaseCost).toBe(43_080_000 + 1_900_000);
  });
  it("boshqa reys sotuvlari hisobga olinmaydi", () => {
    const s = summarizeReys(reys, [mk(1, "A", 100, 15000, "cash", 2)]);
    expect(s.soldLitres).toBe(0);
  });
  it("qarzlar va to'lovlar", () => {
    const d = clientDebts(
      [mk(1, "Али", 100, 15000, "debt"), mk(2, "Вали", 50, 15000, "cash")],
      [{ id: 1, client: "Али", amount: 500_000, currency: "UZS" }, { id: 2, client: "Ака", amount: 100, currency: "USD" }],
    );
    expect(d.find((x) => x.client === "Али")!.uzs).toBe(1_000_000);
    expect(d.find((x) => x.client === "Вали")).toBeUndefined();
    expect(d.find((x) => x.client === "Ака")!.usd).toBe(-100);
  });
  it("to'liq to'langan qarz ro'yxatdan chiqadi", () => {
    const d = clientDebts([mk(1, "Али", 100, 15000, "debt")], [{ id: 1, client: "Али", amount: 1_500_000, currency: "UZS" }]);
    expect(d).toHaveLength(0);
  });
  it("xarajat va sof foyda", () => {
    const e = [{ id: 1, name: "Ёқилғи", amount: 100_000, isDebt: false }, { id: 2, name: "Ремонт", amount: 50_000, isDebt: true }];
    expect(expenseTotals(e)).toEqual({ total: 150_000, debt: 50_000, paid: 100_000 });
    const s = summarizeReys(reys, [mk(1, "A", 100, 16000, "cash")]);
    expect(netProfit([s], e)).toBe(100 * 1000 - 150_000);
  });
  it("format", () => expect(fmt(4950000)).toBe("4 950 000"));
});

describe("names", () => {
  it("imlo farqlari bir xil mijoz", () => {
    expect(nameKey("Бобомурод")).toBe(nameKey("бобмурод"));
    expect(nameKey("Бобомурод")).toBe(nameKey("Bobomurod"));
    expect(resolveClient("бобмурод", ["Али", "Бобомурод"])).toBe("Бобомурод");
    expect(resolveClient("Янги", ["Али"])).toBe("Янги");
  });
});
