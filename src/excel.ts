import ExcelJS from "exceljs";
import { clientDebts, expenseTotals, netProfit, summarizeReys } from "./calc.js";
import type { Expense, Payment, Reys, Sale } from "./types.js";

const NUM = "#,##0";
const bold = { bold: true } as const;

function sheetName(name: string, used: Set<string>): string {
  let base = name.replace(/[\\/?*[\]:]/g, " ").slice(0, 28) || "Рейс";
  let n = base, i = 2;
  while (used.has(n.toLowerCase())) n = `${base} ${i++}`;
  used.add(n.toLowerCase());
  return n;
}

export async function buildWorkbook(data: { reyses: Reys[]; sales: Sale[]; payments: Payment[]; expenses: Expense[] }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const used = new Set<string>();
  const sums = [];

  for (const r of data.reyses) {
    const s = summarizeReys(r, data.sales);
    sums.push(s);
    const ws = wb.addWorksheet(sheetName(`Рейс ${r.name}`, used));
    ws.columns = [{ width: 34 }, { width: 24 }, { width: 14 }, { width: 16 }, { width: 18 }];
    ws.addRow(["Рейс", r.name, r.status === "open" ? "очиқ" : "ёпилган"]).font = bold;
    ws.addRow(["Етказиб берувчи", r.supplier ?? "-"]);
    ws.addRow(["Ёқилғи", r.fuel === "benzin" ? "бензин" : r.fuel === "dizel" ? "дизел" : r.fuel]);
    ws.addRow(["Харид литр", r.litres]);
    ws.addRow(["Харид нархи (1 лт)", r.pricePerL]);
    ws.addRow(["Қўшимча харажат", r.extraCost]);
    ws.addRow(["Жами харид", s.purchaseCost]).font = bold;
    ws.addRow([]);
    const h = ws.addRow(["Мижоз", "Литр", "Нарх", "Сумма", "Тури"]);
    h.font = bold;
    h.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2EFDA" } }));
    for (const x of data.sales.filter((x) => x.reysId === r.id))
      ws.addRow([x.client, x.litres, x.price, x.total, x.kind === "cash" ? "нақд" : "қарз"]);
    ws.addRow([]);
    const rows: [string, number][] = [
      ["Сотилган литр", s.soldLitres], ["Қолган литр", s.remainingLitres], ["Тушум", s.revenue],
      ["  шундан нақд", s.cashRevenue], ["  шундан қарз", s.debtRevenue],
      ["Таннарх (1 лт)", Math.round(s.costPerL)], ["Сотилганига фойда", s.profitOnSold],
      ["Қолган товар қиймати", s.stockValue], ["Фойда (тушум - жами харид)", s.profitTotal],
    ];
    for (const [k, v] of rows) { const row = ws.addRow([k, v]); row.getCell(1).font = bold; }
    ws.eachRow((row) => row.eachCell((c) => { if (typeof c.value === "number") c.numFmt = NUM; }));
  }

  const ex = wb.addWorksheet("Харажат");
  ex.columns = [{ width: 6 }, { width: 34 }, { width: 18 }, { width: 18 }];
  ex.addRow(["№", "Номи", "Сумма", "Қарз"]).font = bold;
  data.expenses.forEach((e, i) => ex.addRow([i + 1, e.name, e.amount, e.isDebt ? e.amount : ""]));
  const et = expenseTotals(data.expenses);
  ex.addRow(["", "Жами", et.total, et.debt]).font = bold;
  ex.getColumn(3).numFmt = NUM; ex.getColumn(4).numFmt = NUM;

  const kz = wb.addWorksheet("Қарз");
  kz.columns = [{ width: 6 }, { width: 32 }, { width: 20 }, { width: 16 }];
  kz.addRow(["№", "Мижоз", "Қарз (сўм)", "Қарз ($)"]).font = bold;
  const debts = clientDebts(data.sales, data.payments);
  debts.forEach((d, i) => kz.addRow([i + 1, d.client, d.uzs, d.usd]));
  kz.addRow(["", "Жами", debts.reduce((a, d) => a + d.uzs, 0), debts.reduce((a, d) => a + d.usd, 0)]).font = bold;
  kz.getColumn(3).numFmt = NUM; kz.getColumn(4).numFmt = NUM;

  const sm = wb.addWorksheet("Хулоса");
  sm.columns = [{ width: 44 }, { width: 20 }];
  const add = (k: string, v: number) => sm.addRow([k, v]).getCell(2).numFmt = NUM;
  add("Жами тушум", sums.reduce((a, s) => a + s.revenue, 0));
  add("Сотилган товар фойдаси", sums.reduce((a, s) => a + s.profitOnSold, 0));
  add("Харажатлар", et.total);
  add("Соф фойда (харажатдан кейин)", netProfit(sums, data.expenses));
  add("Қолган товар қиймати", sums.reduce((a, s) => a + s.stockValue, 0));
  add("Мижозлардан қайтадиган қарз (сўм)", debts.reduce((a, d) => a + Math.max(0, d.uzs), 0));
  sm.getColumn(1).font = bold;

  return Buffer.from(await wb.xlsx.writeBuffer());
}
