export interface Reys {
  id: number;
  name: string;
  supplier: string | null;
  fuel: string; // "dizel" | "benzin" ...
  litres: number; // sotib olingan litr
  pricePerL: number; // sotib olish narxi
  extraCost: number; // yo'l kira, boj va h.k. (jami tannarxga qo'shiladi)
  status: "open" | "closed";
}
export interface Sale {
  id: number;
  reysId: number;
  client: string;
  litres: number;
  price: number;
  total: number;
  kind: "cash" | "debt";
  at?: string; // ISO vaqt (bugungi sotuvlar uchun)
}
export interface Payment { id: number; client: string; amount: number; currency: "UZS" | "USD"; }
export interface Expense { id: number; name: string; amount: number; isDebt: boolean; }
