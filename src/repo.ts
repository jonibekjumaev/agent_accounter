import type { Expense, Payment, Reys, Sale } from "./types.js";

export type Pending =
  | { item: unknown; ask: "reys" }
  | { items: unknown[]; ask: "confirm"; /** ovozli yozuv: faqat shu odam tasdiqlaydi */ userId?: number; /** ms; o'tgach tasdiq kuchsiz */ expiresAt?: number }
  | { ask: "reset" }
  | { ask: "delete_reys"; reysId: number };
export interface HistoryMsg { role: "user" | "model"; text: string }

export interface Repo {
  reyses(chat: string): Promise<Reys[]>;
  addReys(chat: string, r: Omit<Reys, "id" | "status">): Promise<Reys>;
  closeReys(chat: string, id: number): Promise<void>;
  /** Reysni va uning sotuvlarini o'chiradi */
  deleteReys(chat: string, id: number): Promise<void>;
  /** Shu chatning BARCHA ma'lumotini o'chiradi */
  resetChat(chat: string): Promise<void>;
  /** Tanlangan (standart) reys: bir nechta ochiq reysda sotuv shunga yoziladi */
  getActive(chat: string): Promise<number | null>;
  setActive(chat: string, id: number | null): Promise<void>;
  sales(chat: string): Promise<Sale[]>;
  addSale(chat: string, s: Omit<Sale, "id">): Promise<Sale>;
  payments(chat: string): Promise<Payment[]>;
  addPayment(chat: string, p: Omit<Payment, "id">): Promise<Payment>;
  expenses(chat: string): Promise<Expense[]>;
  addExpense(chat: string, e: Omit<Expense, "id">): Promise<Expense>;
  /** Oxirgi yozuvni o'chiradi, tavsif qaytaradi */
  undoLast(chat: string): Promise<string | null>;
  getPending(chat: string): Promise<Pending | null>;
  setPending(chat: string, p: Pending | null): Promise<void>;
  /** Oxirgi `limit` ta suhbat xabari (eskisi oldin) */
  history(chat: string, limit: number): Promise<HistoryMsg[]>;
  addHistory(chat: string, m: HistoryMsg): Promise<void>;
}

/** Test va lokal sinov uchun xotiradagi repo */
export class MemoryRepo implements Repo {
  private seq = 0;
  private R: (Reys & { chat: string })[] = [];
  private S: (Sale & { chat: string; t: number })[] = [];
  private P: (Payment & { chat: string; t: number })[] = [];
  private E: (Expense & { chat: string; t: number })[] = [];
  private pend = new Map<string, Pending>();
  private H = new Map<string, HistoryMsg[]>();
  private A = new Map<string, number>();
  async reyses(c: string) { return this.R.filter((x) => x.chat === c); }
  async addReys(c: string, r: Omit<Reys, "id" | "status">) { const x = { ...r, id: ++this.seq, status: "open" as const, chat: c }; this.R.push(x); return x; }
  async closeReys(c: string, id: number) { const r = this.R.find((x) => x.id === id && x.chat === c); if (r) r.status = "closed"; }
  async deleteReys(c: string, id: number) {
    this.R = this.R.filter((x) => !(x.id === id && x.chat === c));
    this.S = this.S.filter((x) => !(x.reysId === id && x.chat === c));
    if (this.A.get(c) === id) this.A.delete(c);
  }
  async resetChat(c: string) {
    this.R = this.R.filter((x) => x.chat !== c); this.S = this.S.filter((x) => x.chat !== c);
    this.P = this.P.filter((x) => x.chat !== c); this.E = this.E.filter((x) => x.chat !== c);
    this.pend.delete(c); this.H.delete(c); this.A.delete(c);
  }
  async getActive(c: string) { return this.A.get(c) ?? null; }
  async setActive(c: string, id: number | null) { if (id === null) this.A.delete(c); else this.A.set(c, id); }
  async sales(c: string) { return this.S.filter((x) => x.chat === c); }
  async addSale(c: string, s: Omit<Sale, "id">) { const x = { at: new Date().toISOString(), ...s, id: ++this.seq, chat: c, t: this.seq }; this.S.push(x); return x; }
  async payments(c: string) { return this.P.filter((x) => x.chat === c); }
  async addPayment(c: string, p: Omit<Payment, "id">) { const x = { ...p, id: ++this.seq, chat: c, t: this.seq }; this.P.push(x); return x; }
  async expenses(c: string) { return this.E.filter((x) => x.chat === c); }
  async addExpense(c: string, e: Omit<Expense, "id">) { const x = { ...e, id: ++this.seq, chat: c, t: this.seq }; this.E.push(x); return x; }
  async undoLast(c: string) {
    const all = [
      ...this.S.filter((x) => x.chat === c).map((x) => ({ k: "S", x })),
      ...this.P.filter((x) => x.chat === c).map((x) => ({ k: "P", x })),
      ...this.E.filter((x) => x.chat === c).map((x) => ({ k: "E", x })),
    ].sort((a, b) => b.x.t - a.x.t);
    const last = all[0];
    if (!last) return null;
    if (last.k === "S") { this.S = this.S.filter((s) => s !== last.x); const s = last.x as Sale; return `sotuv: ${s.client} ${s.litres} lt`; }
    if (last.k === "P") { this.P = this.P.filter((s) => s !== last.x); const p = last.x as Payment; return `to'lov: ${p.client} ${p.amount}`; }
    this.E = this.E.filter((s) => s !== last.x); const e = last.x as Expense; return `xarajat: ${e.name} ${e.amount}`;
  }
  async getPending(c: string) { return this.pend.get(c) ?? null; }
  async setPending(c: string, p: Pending | null) { if (p) this.pend.set(c, p); else this.pend.delete(c); }
  async history(c: string, limit: number) { return (this.H.get(c) ?? []).slice(-limit); }
  async addHistory(c: string, m: HistoryMsg) { this.H.set(c, [...(this.H.get(c) ?? []), m].slice(-50)); }
}
