import type { Expense, Payment, Reys, Sale } from "./types.js";

export const round = (n: number) => Math.round(n);

export function saleTotal(litres: number, price: number): number {
  return round(litres * price);
}

export function reysCost(r: Pick<Reys, "litres" | "pricePerL" | "extraCost">): number {
  return round(r.litres * r.pricePerL + r.extraCost);
}

export interface ReysSummary {
  purchaseCost: number;
  costPerL: number;
  soldLitres: number;
  remainingLitres: number;
  revenue: number;
  cashRevenue: number;
  debtRevenue: number;
  profitOnSold: number; // tushum - sotilgan litr x tannarx
  stockValue: number; // qolgan litr x tannarx
  profitTotal: number; // tushum - jami xarid (reys yopilganda yakuniy)
}

export function summarizeReys(r: Reys, sales: Sale[]): ReysSummary {
  const mine = sales.filter((s) => s.reysId === r.id);
  const purchaseCost = reysCost(r);
  const costPerL = r.litres > 0 ? purchaseCost / r.litres : 0;
  const soldLitres = mine.reduce((a, s) => a + s.litres, 0);
  const revenue = mine.reduce((a, s) => a + s.total, 0);
  const cashRevenue = mine.filter((s) => s.kind === "cash").reduce((a, s) => a + s.total, 0);
  const debtRevenue = revenue - cashRevenue;
  return {
    purchaseCost,
    costPerL,
    soldLitres: roundL(soldLitres),
    remainingLitres: roundL(r.litres - soldLitres),
    revenue,
    cashRevenue,
    debtRevenue,
    profitOnSold: round(revenue - soldLitres * costPerL),
    stockValue: round((r.litres - soldLitres) * costPerL),
    profitTotal: revenue - purchaseCost,
  };
}

const roundL = (n: number) => Math.round(n * 1000) / 1000;

export interface ClientDebt { client: string; uzs: number; usd: number }

/** Qarz = karzga sotuvlar - to'lovlar. USD qarz alohida (faqat USD to'lovlar/yozuvlar). */
export function clientDebts(sales: Sale[], payments: Payment[]): ClientDebt[] {
  const m = new Map<string, ClientDebt>();
  const get = (c: string) => {
    let d = m.get(c);
    if (!d) m.set(c, (d = { client: c, uzs: 0, usd: 0 }));
    return d;
  };
  for (const s of sales) if (s.kind === "debt") get(s.client).uzs += s.total;
  for (const p of payments) {
    const d = get(p.client);
    if (p.currency === "USD") d.usd -= p.amount;
    else d.uzs -= p.amount;
  }
  return [...m.values()].filter((d) => d.uzs !== 0 || d.usd !== 0).sort((a, b) => b.uzs - a.uzs);
}

export function expenseTotals(expenses: Expense[]) {
  const total = expenses.reduce((a, e) => a + e.amount, 0);
  const debt = expenses.filter((e) => e.isDebt).reduce((a, e) => a + e.amount, 0);
  return { total, debt, paid: total - debt };
}

/** Sof foyda = (tushum - sotilgan litr tannarxi) - xarajatlar */
export function netProfit(summaries: ReysSummary[], expenses: Expense[]): number {
  return summaries.reduce((a, s) => a + s.profitOnSold, 0) - expenseTotals(expenses).total;
}

export const fmt = (n: number): string =>
  Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
