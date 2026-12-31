import ExcelJS from "exceljs";
import { clientDebts, expenseTotals, netProfit, summarizeReys } from "./calc.js";
import type { Expense, Payment, Reys, Sale } from "./types.js";

const NUM = "#,##0";
const bold = { bold: true } as const;

function sheetName(name: string, used: Set<string>): string {
  let base = name.replace(/[\\/?*[\]:]/g, " ").slice(0, 28) || "Reys";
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
    const ws = wb.addWorksheet(sheetName(`Reys ${r.name}`, used));
    ws.columns = [{ width: 6 }, { width: 26 }, { width: 12 }, { width: 14 }, { width: 18 }, { width: 10 }];
    ws.addRow(["Reys", r.name, r.status === "open" ? "ochiq" : "yopilgan"]).font = bold;
    ws.addRow(["Yetkazib beruvchi", r.supplier ?? "-"]);
    ws.addRow(["Yoqilg'i", r.fuel]);
    ws.addRow(["Xarid litr", r.litres]);
    ws.addRow(["Xarid narxi (1 lt)", r.pricePerL]);
    ws.addRow(["Qo'shimcha xarajat", r.extraCost]);
    ws.addRow(["Jami xarid", s.purchaseCost]).font = bold;
    ws.addRow([]);
    const h = ws.addRow(["№", "Mijoz", "Litr", "Narx", "Summa", "Turi"]);
    h.font = bold;
    h.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2EFDA" } }));
    let i = 1;
    for (const x of data.sales.filter((x) => x.reysId === r.id))
      ws.addRow([i++, x.client, x.litres, x.price, x.total, x.kind === "cash" ? "naqd" : "qarz"]);
    ws.addRow([]);
    const rows: [string, number][] = [
      ["Sotilgan litr", s.soldLitres], ["Qolgan litr", s.remainingLitres], ["Tushum", s.revenue],
      ["  shundan naqd", s.cashRevenue], ["  shundan qarz", s.debtRevenue],
      ["Tannarx (1 lt)", Math.round(s.costPerL)], ["Sotilganiga foyda", s.profitOnSold],
      ["Qolgan tovar qiymati", s.stockValue], ["Foyda (tushum - jami xarid)", s.profitTotal],
    ];
    for (const [k, v] of rows) { const row = ws.addRow(["", k, v]); row.getCell(2).font = bold; }
    ws.eachRow((row) => row.eachCell((c) => { if (typeof c.value === "number" && Number(c.col) > 2) c.numFmt = NUM; }));
    ws.getCell("B4").numFmt = NUM; ws.getCell("B5").numFmt = NUM; ws.getCell("B6").numFmt = NUM; ws.getCell("B7").numFmt = NUM;
  }

  const ex = wb.addWorksheet("Расхот");
  ex.columns = [{ width: 6 }, { width: 30 }, { width: 16 }, { width: 16 }];
  ex.addRow(["№", "Nomi", "Summa", "Qarz"]).font = bold;
  data.expenses.forEach((e, i) => ex.addRow([i + 1, e.name, e.amount, e.isDebt ? e.amount : ""]));
  const et = expenseTotals(data.expenses);
  ex.addRow(["", "Jami", et.total, et.debt]).font = bold;
  ex.getColumn(3).numFmt = NUM; ex.getColumn(4).numFmt = NUM;

  const kz = wb.addWorksheet("Карз");
  kz.columns = [{ width: 6 }, { width: 28 }, { width: 18 }, { width: 14 }];
  kz.addRow(["№", "Mijoz", "Qarz (so'm)", "Qarz ($)"]).font = bold;
  const debts = clientDebts(data.sales, data.payments);
  debts.forEach((d, i) => kz.addRow([i + 1, d.client, d.uzs, d.usd]));
  kz.addRow(["", "Jami", debts.reduce((a, d) => a + d.uzs, 0), debts.reduce((a, d) => a + d.usd, 0)]).font = bold;
  kz.getColumn(3).numFmt = NUM; kz.getColumn(4).numFmt = NUM;

  const sm = wb.addWorksheet("Xulosa");
  sm.columns = [{ width: 34 }, { width: 18 }];
  const add = (k: string, v: number) => sm.addRow([k, v]).getCell(2).numFmt = NUM;
  add("Jami tushum", sums.reduce((a, s) => a + s.revenue, 0));
  add("Sotilgan tovar foydasi", sums.reduce((a, s) => a + s.profitOnSold, 0));
  add("Xarajatlar", et.total);
  add("Sof foyda (xarajatdan keyin)", netProfit(sums, data.expenses));
  add("Qolgan tovar qiymati", sums.reduce((a, s) => a + s.stockValue, 0));
  add("Mijozlardan qaytadigan qarz (so'm)", debts.reduce((a, d) => a + Math.max(0, d.uzs), 0));
  sm.getColumn(1).font = bold;

  return Buffer.from(await wb.xlsx.writeBuffer());
}
