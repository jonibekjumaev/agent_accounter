import pg from "pg";
import type { Expense, Payment, Reys, Sale } from "./types.js";
import type { HistoryMsg, Pending, Repo } from "./repo.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS reys (
  id SERIAL PRIMARY KEY, chat TEXT NOT NULL, name TEXT NOT NULL, supplier TEXT, fuel TEXT NOT NULL DEFAULT 'dizel',
  litres NUMERIC NOT NULL, price_per_l NUMERIC NOT NULL, extra_cost NUMERIC NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open', created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sale (
  id SERIAL PRIMARY KEY, chat TEXT NOT NULL, reys_id INT NOT NULL, client TEXT NOT NULL,
  litres NUMERIC NOT NULL, price NUMERIC NOT NULL, total NUMERIC NOT NULL, kind TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS payment (
  id SERIAL PRIMARY KEY, chat TEXT NOT NULL, client TEXT NOT NULL, amount NUMERIC NOT NULL,
  currency TEXT NOT NULL DEFAULT 'UZS', created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS expense (
  id SERIAL PRIMARY KEY, chat TEXT NOT NULL, name TEXT NOT NULL, amount NUMERIC NOT NULL,
  is_debt BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS active_reys (chat TEXT PRIMARY KEY, reys_id INT NOT NULL);
CREATE TABLE IF NOT EXISTS pending (chat TEXT PRIMARY KEY, data JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS chat_history (
  id SERIAL PRIMARY KEY, chat TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS chat_history_chat_idx ON chat_history(chat, id);
`;

const n = (v: unknown) => Number(v);

export class PgRepo implements Repo {
  private pool: pg.Pool;
  private ready: Promise<unknown> | null = null;
  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: normalizeDbUrl(url), max: 1 });
  }
  private async q(text: string, params: unknown[] = []) {
    this.ready ??= this.pool.query(SCHEMA);
    await this.ready;
    return (await this.pool.query(text, params)).rows;
  }
  private reysRow = (r: any): Reys => ({ id: r.id, name: r.name, supplier: r.supplier, fuel: r.fuel, litres: n(r.litres), pricePerL: n(r.price_per_l), extraCost: n(r.extra_cost), status: r.status });
  private saleRow = (r: any): Sale => ({ id: r.id, reysId: r.reys_id, client: r.client, litres: n(r.litres), price: n(r.price), total: n(r.total), kind: r.kind, at: r.created_at ? new Date(r.created_at).toISOString() : undefined });

  async reyses(c: string) { return (await this.q("SELECT * FROM reys WHERE chat=$1 ORDER BY id", [c])).map(this.reysRow); }
  async addReys(c: string, r: Omit<Reys, "id" | "status">) {
    const [row] = await this.q("INSERT INTO reys(chat,name,supplier,fuel,litres,price_per_l,extra_cost) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *", [c, r.name, r.supplier, r.fuel, r.litres, r.pricePerL, r.extraCost]);
    return this.reysRow(row);
  }
  async closeReys(c: string, id: number) { await this.q("UPDATE reys SET status='closed' WHERE chat=$1 AND id=$2", [c, id]); }
  async deleteReys(c: string, id: number) {
    await this.q("DELETE FROM sale WHERE chat=$1 AND reys_id=$2", [c, id]);
    await this.q("DELETE FROM reys WHERE chat=$1 AND id=$2", [c, id]);
    await this.q("DELETE FROM active_reys WHERE chat=$1 AND reys_id=$2", [c, id]);
  }
  async resetChat(c: string) {
    for (const t of ["sale", "payment", "expense", "reys", "pending", "chat_history", "active_reys"]) await this.q(`DELETE FROM ${t} WHERE chat=$1`, [c]);
  }
  async getActive(c: string) { const [r] = await this.q("SELECT reys_id FROM active_reys WHERE chat=$1", [c]); return r ? Number(r.reys_id) : null; }
  async setActive(c: string, id: number | null) {
    if (id === null) await this.q("DELETE FROM active_reys WHERE chat=$1", [c]);
    else await this.q("INSERT INTO active_reys(chat,reys_id) VALUES($1,$2) ON CONFLICT (chat) DO UPDATE SET reys_id=$2", [c, id]);
  }
  async sales(c: string) { return (await this.q("SELECT * FROM sale WHERE chat=$1 ORDER BY id", [c])).map(this.saleRow); }
  async addSale(c: string, s: Omit<Sale, "id">) {
    const [row] = await this.q("INSERT INTO sale(chat,reys_id,client,litres,price,total,kind) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *", [c, s.reysId, s.client, s.litres, s.price, s.total, s.kind]);
    return this.saleRow(row);
  }
  async payments(c: string) { return (await this.q("SELECT * FROM payment WHERE chat=$1 ORDER BY id", [c])).map((r: any): Payment => ({ id: r.id, client: r.client, amount: n(r.amount), currency: r.currency })); }
  async addPayment(c: string, p: Omit<Payment, "id">) {
    const [r] = await this.q("INSERT INTO payment(chat,client,amount,currency) VALUES($1,$2,$3,$4) RETURNING *", [c, p.client, p.amount, p.currency]);
    return { id: r.id, client: r.client, amount: n(r.amount), currency: r.currency } as Payment;
  }
  async expenses(c: string) { return (await this.q("SELECT * FROM expense WHERE chat=$1 ORDER BY id", [c])).map((r: any): Expense => ({ id: r.id, name: r.name, amount: n(r.amount), isDebt: r.is_debt })); }
  async addExpense(c: string, e: Omit<Expense, "id">) {
    const [r] = await this.q("INSERT INTO expense(chat,name,amount,is_debt) VALUES($1,$2,$3,$4) RETURNING *", [c, e.name, e.amount, e.isDebt]);
    return { id: r.id, name: r.name, amount: n(r.amount), isDebt: r.is_debt } as Expense;
  }
  async undoLast(c: string) {
    const [last] = await this.q(
      `SELECT * FROM (
        SELECT 'sale' t, id, created_at, client||' '||litres||' lt' d FROM sale WHERE chat=$1
        UNION ALL SELECT 'payment', id, created_at, client||' '||amount FROM payment WHERE chat=$1
        UNION ALL SELECT 'expense', id, created_at, name||' '||amount FROM expense WHERE chat=$1
      ) x ORDER BY created_at DESC, id DESC LIMIT 1`, [c]);
    if (!last) return null;
    await this.q(`DELETE FROM ${last.t} WHERE id=$1 AND chat=$2`, [last.id, c]);
    return `${last.t}: ${last.d}`;
  }
  async getPending(c: string): Promise<Pending | null> { const [r] = await this.q("SELECT data FROM pending WHERE chat=$1", [c]); return r?.data ?? null; }
  async setPending(c: string, p: Pending | null) {
    if (!p) await this.q("DELETE FROM pending WHERE chat=$1", [c]);
    else await this.q("INSERT INTO pending(chat,data) VALUES($1,$2) ON CONFLICT (chat) DO UPDATE SET data=$2", [c, JSON.stringify(p)]);
  }
  async history(c: string, limit: number): Promise<HistoryMsg[]> {
    const rows = await this.q("SELECT role, text FROM chat_history WHERE chat=$1 ORDER BY id DESC LIMIT $2", [c, limit]);
    return rows.reverse().map((r: any) => ({ role: r.role, text: r.text }));
  }
  async addHistory(c: string, m: HistoryMsg) {
    await this.q("INSERT INTO chat_history(chat,role,text) VALUES($1,$2,$3)", [c, m.role, m.text]);
    // faqat oxirgi 30 tasi saqlanadi
    await this.q("DELETE FROM chat_history WHERE chat=$1 AND id <= (SELECT id FROM chat_history WHERE chat=$1 ORDER BY id DESC OFFSET 30 LIMIT 1)", [c]);
  }
}

/** sslmode=require/prefer/verify-ca pg'da verify-full bilan bir xil; ogohlantirishni oldini olish uchun aniq yozamiz. */
export function normalizeDbUrl(url: string): string {
  const u = url.replace(/([?&])sslmode=(require|prefer|verify-ca)(?=&|$)/, "$1sslmode=verify-full");
  return /[?&]sslmode=/.test(u) ? u : u + (u.includes("?") ? "&" : "?") + "sslmode=verify-full";
}
