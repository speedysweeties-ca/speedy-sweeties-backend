import { createHash } from "node:crypto";

export type ReceiptItemSnapshot = { id: string; name: string; quantity: number };

export function validReceiptItems(value: unknown): value is ReceiptItemSnapshot[] {
  return Array.isArray(value) && value.length <= 1000 && value.every(item =>
    item && typeof item.id === "string" && item.id.length > 0 && item.id.length <= 200 &&
    typeof item.name === "string" && item.name.length <= 2000 &&
    Number.isInteger(item.quantity) && item.quantity > 0
  ) && new Set(value.map(item => item.id)).size === value.length;
}

export function sameReceiptItems(left: ReceiptItemSnapshot[], right: ReceiptItemSnapshot[]): boolean {
  if (left.length !== right.length) return false;
  const byId = new Map(right.map(item => [item.id, item]));
  return left.every(item => {
    const current = byId.get(item.id);
    return current?.name === item.name && current.quantity === item.quantity;
  });
}

export function receiptItemsFingerprint(items: ReceiptItemSnapshot[]): string {
  const canonical = items.map(({ id, name, quantity }) => [id, name, quantity])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function receiptMatchesItems(fingerprint: string | null | undefined, items: ReceiptItemSnapshot[]): boolean {
  return !!fingerprint && fingerprint === receiptItemsFingerprint(items);
}

/** Amounts are the final price paid for the entire order row, not unit prices.
 * Null represents an intentionally unentered field; no price is fabricated. */
export type ReceiptItemPrice = { id: string; amountCents: number | null };

export function normalizeReceiptItemPrices(value: unknown, items: ReceiptItemSnapshot[], itemTotalCents: number): ReceiptItemPrice[] | null {
  if (!Array.isArray(value) || value.length !== items.length) return null;
  const expected = new Set(items.map(item => item.id));
  const seen = new Set<string>();
  const result: ReceiptItemPrice[] = [];
  let total = 0;
  for (const row of value) {
    if (!row || typeof row.id !== "string" || !expected.has(row.id) || seen.has(row.id)) return null;
    const amount = row.amountCents === undefined ? null : row.amountCents;
    if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0 || amount > 5_000_000)) return null;
    seen.add(row.id);
    total += amount ?? 0;
    if (total > 5_000_000) return null;
    result.push({ id: row.id, amountCents: amount });
  }
  if (total !== itemTotalCents) return null;
  return result.sort((a, b) => a.id.localeCompare(b.id));
}
